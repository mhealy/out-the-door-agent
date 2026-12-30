"""TLS-only, owner-configured IMAP and SMTP. No polling, retries or read receipts."""

import base64
import imaplib
import re
import smtplib
import ssl
from contextlib import contextmanager, suppress
from datetime import UTC, datetime
from email.message import EmailMessage
from email.parser import BytesHeaderParser
from email.policy import SMTP, default
from email.utils import format_datetime
from hashlib import sha256

from app.config import Settings
from app.domain.shopping import (
    AUTO_READ_BYTES,
    SELECTED_MAIL_BYTES,
    Cursor,
    LargeMail,
    Letter,
    MailItem,
    MailPage,
    valid_address,
)
from app.providers.shopping import MailboxChanged, MailRefused

_TIMEOUT = 15
_MAX_MESSAGES = 12
_PAGE_BYTES = 4_000_000
_UID_WINDOW = 20_000


def _ok(result):
    status, data = result
    if status != "OK" or data is None:
        raise ValueError("Mailbox read failed.")
    return data


def _number(client: imaplib.IMAP4_SSL, name: str) -> int:
    _, data = client.response(name)
    if not data or not data[0] or not data[0].isdigit():
        raise ValueError("Missing IMAP mailbox state.")
    return int(data[0])


def _matches(header: bytes, uid: int) -> bool:
    return bool(
        re.search(rb"\bUID +" + str(uid).encode() + rb"\b", header, re.IGNORECASE)
    )


def _size(client: imaplib.IMAP4_SSL, uid: int) -> int:
    rows = _ok(client.uid("FETCH", str(uid), "(UID RFC822.SIZE)"))
    for row in rows:
        if isinstance(row, bytes) and _matches(row, uid):
            match = re.search(rb"\bRFC822\.SIZE +(\d+)\b", row, re.IGNORECASE)
            if match:
                return int(match[1])
    raise ValueError("Missing message size.")


def _literal(client: imaplib.IMAP4_SSL, uid: int, section: str, bound: int) -> bytes:
    rows = _ok(
        client.uid("FETCH", str(uid), f"(UID BODY.PEEK[{section}]<0.{bound + 1}>)")
    )
    for index, row in enumerate(rows):
        if not isinstance(row, tuple):
            continue
        header, data = row
        # A server may put UID after the literal.
        suffix = rows[index + 1] if index + 1 < len(rows) else b""
        if isinstance(suffix, bytes) and not re.match(rb"\d+ +\(", suffix):
            header += b" " + suffix
        if _matches(header, uid) and len(data) <= bound:
            return data
    raise ValueError("Incomplete or mismatched message.")


def _fetch(client: imaplib.IMAP4_SSL, uid: int, size: int) -> str:
    # Fetch a bounded literal even if the mailbox's size estimate was wrong.
    data = _literal(client, uid, "", size)
    if len(data) != size:
        raise ValueError("Incomplete message.")
    return base64.b64encode(data).decode("ascii")


def _large_hint(client: imaplib.IMAP4_SSL, uid: int, size: int) -> LargeMail:
    # Ask only for the few headers a buyer can use to locate an oversized
    # email. No body, HTML, filename or attachment from this partial read.
    section = "HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID)"
    try:
        data = _literal(client, uid, section, 8192)
    except imaplib.IMAP4.abort:
        raise
    except (imaplib.IMAP4.error, ValueError):
        return LargeMail(size=size)
    if not data.endswith((b"\r\n\r\n", b"\n\n")):
        return LargeMail(size=size)
    try:
        headers = BytesHeaderParser(policy=default).parsebytes(data)
        keys = {name.lower() for name in headers}
        if (
            headers.defects
            or len(keys) != len(headers)
            or not keys <= {"from", "subject", "date", "message-id"}
        ):
            return LargeMail(size=size)
        addresses = headers["From"].addresses if "From" in headers else []
        sender = addresses[0].addr_spec if len(addresses) == 1 else ""
        if not valid_address(sender):
            sender = ""
        subject = str(headers.get("Subject", "")).strip()
        if not subject.isprintable() or len(subject) > 500 or "\ufffd" in subject:
            subject = ""
        when = headers["Date"].datetime if "Date" in headers else None
        return LargeMail(
            size=size,
            sender=sender,
            subject=subject,
            date=when.astimezone(UTC) if when and when.tzinfo else None,
            header_key=base64.b64encode(sha256(data).digest()).decode("ascii")
            if size <= SELECTED_MAIL_BYTES and (sender or subject)
            else None,
        )
    except Exception:  # noqa: BLE001 - malformed encoded headers stay on hold
        return LargeMail(size=size)


class DedicatedMailbox:
    def __init__(self, settings: Settings):
        self.settings = settings

    @contextmanager
    def _inbox(self):
        config = self.settings
        if not config.shopping_enabled or not config.shopping_password:
            raise ValueError("Mail is disabled.")
        client = imaplib.IMAP4_SSL(
            config.shopping_imap_host,
            config.shopping_imap_port,
            ssl_context=ssl.create_default_context(),
            timeout=_TIMEOUT,
        )
        try:
            _ok(
                client.login(
                    config.shopping_address, config.shopping_password.get_secret_value()
                )
            )
            _ok(client.select("INBOX", readonly=True))
            position = Cursor(
                validity=_number(client, "UIDVALIDITY"),
                uid=_number(client, "UIDNEXT") - 1,
            )
            yield client, position
        finally:
            # No CLOSE, STORE or EXPUNGE. Logout never changes read flags.
            with suppress(OSError, imaplib.IMAP4.error):
                client.logout()

    def head(self) -> Cursor:
        with self._inbox() as (_, position):
            return position

    def read(self, cursor: Cursor | None) -> MailPage:
        with self._inbox() as (client, position):
            last = cursor.uid if cursor else 0
            if cursor and (cursor.validity != position.validity or last > position.uid):
                raise MailboxChanged
            if position.uid == last:
                return MailPage(cursor=position, messages=[], more=False)

            end = min(position.uid, last + _UID_WINDOW)
            # Do not use "last+1:*". An IMAP range can run backwards and
            # return the current last message again when no new mail exists.
            found = _ok(client.uid("SEARCH", None, "UID", f"{last + 1}:{end}"))
            ids = sorted({int(uid) for row in found if row for uid in row.split()})
            if any(uid <= last or uid > end for uid in ids):
                raise ValueError("Inconsistent mailbox range.")
            messages = []
            remaining = _PAGE_BYTES
            for uid in ids[:_MAX_MESSAGES]:
                size = _size(client, uid)
                raw = None
                if size > AUTO_READ_BYTES:
                    info = _large_hint(client, uid, size)
                    messages.append(MailItem(uid=uid, raw=None, large=info))
                    continue
                if size > 0:
                    if size > remaining:
                        break
                    raw = _fetch(client, uid, size)
                    remaining -= size
                messages.append(MailItem(uid=uid, raw=raw))
            seen = end if len(messages) == len(ids) else messages[-1].uid
            return MailPage(
                cursor=Cursor(validity=position.validity, uid=seen),
                more=seen < position.uid,
                messages=messages,
            )

    def reopen(self, position: Cursor) -> MailItem:
        """Read one prior message without searching for new mail."""
        return self._selected(position)

    def read_large(self, position: Cursor, size: int, header_key: str) -> MailItem:
        if not AUTO_READ_BYTES < size <= SELECTED_MAIL_BYTES:
            raise MailboxChanged
        return self._selected(position, (size, header_key))

    def _selected(
        self, position: Cursor, hint: tuple[int, str] | None = None
    ) -> MailItem:
        with self._inbox() as (client, current):
            uid = position.uid
            if current.validity != position.validity or not 0 < uid <= current.uid:
                raise MailboxChanged
            try:
                size = _size(client, uid)
            except ValueError:  # Deleted, moved, or no longer uniquely identifiable.
                raise MailboxChanged from None
            if hint is not None and (
                hint[0] != size or _large_hint(client, uid, size).header_key != hint[1]
            ):
                raise MailboxChanged
            raw = _fetch(client, uid, size) if 0 < size <= SELECTED_MAIL_BYTES else None
            return MailItem(uid=uid, raw=raw)

    def submit(self, mail: Letter, message_id: str) -> None:
        config = self.settings
        if (
            not config.shopping_enabled
            or not config.shopping_send_enabled
            or not config.shopping_password
            or mail.address != config.shopping_address
        ):
            raise MailRefused
        message = EmailMessage(policy=SMTP)
        message["From"] = mail.address
        message["To"] = mail.recipient
        message["Date"] = format_datetime(datetime.now(UTC))
        message["Message-ID"] = message_id
        if mail.in_reply_to:
            message["In-Reply-To"] = mail.in_reply_to
            message["References"] = mail.in_reply_to
        message["Subject"] = mail.subject
        message.set_content(mail.body, charset="utf-8", cte="base64")
        client = None
        try:
            try:
                client = smtplib.SMTP_SSL(
                    config.shopping_smtp_host,
                    config.shopping_smtp_port,
                    context=ssl.create_default_context(),
                    timeout=_TIMEOUT,
                )
                client.login(mail.address, config.shopping_password.get_secret_value())
            except (OSError, ValueError):
                # Nothing was submitted during connection or authentication.
                raise MailRefused from None
            try:
                refused = client.send_message(
                    message, from_addr=mail.address, to_addrs=[mail.recipient]
                )
                if refused:
                    raise MailRefused
            except (
                smtplib.SMTPSenderRefused,
                smtplib.SMTPRecipientsRefused,
                smtplib.SMTPDataError,
            ):
                raise MailRefused from None
            # A disconnect while waiting for the final reply is ambiguous.
            # Let it propagate. A 250 response only establishes submission.
        finally:
            if client is not None:
                with suppress(OSError):
                    client.quit()
                client.close()
