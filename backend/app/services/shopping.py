"""Only a human-approved, current, single-recipient envelope reaches SMTP."""

import base64
from hashlib import sha256
from time import time
from uuid import uuid4

from app.domain.shopping import (
    AUTO_READ_BYTES,
    Account,
    Approval,
    CheckMail,
    Control,
    Letter,
    MailItem,
    MailPage,
    MailStatus,
    ReadLarge,
    Receipt,
    ReopenMail,
    Resolution,
    RetryMail,
    Ticket,
)
from app.persistence.models import ShoppingAccount, ShoppingSubmission
from app.persistence.shopping import MailConflict, ShoppingStore, fingerprint
from app.providers.shopping import Mailbox, MailboxChanged, MailRefused

PREVIEW_SECONDS = 600
UTC_DAY_SECONDS = 86_400
STALLED_SECONDS = 180
MAX_MESSAGES = 3


class MailUnavailable(Exception):
    """No mail credentials, content or transport details in error responses."""


class SubmissionDisabled(Exception):
    pass


class MailLedger:
    """Purchase controls and receipt recovery can operate without a provider."""

    def __init__(
        self, store: ShoppingStore, account: Account, send_enabled: bool = False
    ):
        self.store = store
        self.account = account
        self.send_enabled = send_enabled

    def receipt(self, row: ShoppingSubmission) -> Receipt:
        domain = self.account.address.partition("@")[2]
        return Receipt(
            id=row.id,
            message_id=f"<otd.{row.id}@{domain}>",
            expires_at=row.expires_at,
            listing_id=row.listing_id,
            status=row.status,
            updated_at=row.updated_at,
        )

    def status(self) -> MailStatus:
        with self.store.db.begin():
            account = self.store.account()
            contacts = self.store.contacts()
            return MailStatus(
                address=self.account.address,
                send_enabled=self.send_enabled,
                phase=account.phase,
                closed=[item.listing_id for item in contacts if item.closed],
                pinned=[item.listing_id for item in contacts],
                receipts=[
                    self.receipt(item)
                    for item in self.store.proposals()
                    if item.status != "discarded"
                ],
            )

    def control(self, action: Control) -> MailStatus:
        with self.store.locked() as account:
            if action.listing_id:
                recipient = (
                    fingerprint(action.recipient.casefold())
                    if action.recipient
                    else None
                )
                self.store.close_contact(action.listing_id, recipient)
            elif account.phase == "stopped" and action.action != "stop":
                raise MailConflict("stopped")
            else:
                account.phase = {
                    "pause": "paused",
                    "resume": "active",
                    "stop": "stopped",
                }[action.action]
                self.store.discard_previews()
        result = self.status()
        # A full ledger also blocks every unpinned listing permanently.
        # Acknowledge this stop to the caller without growing the ledger.
        if action.listing_id and action.listing_id not in result.pinned:
            result.closed.append(action.listing_id)
        return result

    def lookup(self, ticket_id: str) -> Receipt:
        with self.store.db.begin():
            self.store.account()
            return self.receipt(self.store.proposal(ticket_id))

    def resolve(self, request: Resolution) -> Receipt:
        with self.store.locked():
            row = self.store.proposal(str(request.id))
            now = int(time())
            if request.decision == "discard" and row.status == "prepared":
                row.status = "discarded"
            elif request.decision != "discard" and (
                row.status == "unknown"
                or (
                    row.status == "submitting"
                    and now - row.updated_at >= STALLED_SECONDS
                )
            ):
                # A buyer's attestation is distinct from a provider receipt.
                row.status = request.decision
            else:
                raise MailConflict("stale_preview")
            row.updated_at = now
            return self.receipt(row)


class ShoppingService(MailLedger):
    def __init__(
        self,
        store: ShoppingStore,
        provider: Mailbox,
        account: Account,
        send_enabled: bool,
    ):
        super().__init__(store, account, send_enabled)
        self.provider = provider

    def connect(self) -> MailStatus:
        try:
            return self.status()
        except MailConflict:
            # First connection must establish mailbox access before pairing.
            # A returning owner can always see a prior submission or pause it,
            # even when the provider is unavailable.
            with self.store.db.begin():
                if self.store.db.get(ShoppingAccount, self.store.key) is not None:
                    raise
        try:
            self.provider.head()
        except Exception:  # noqa: BLE001 - never expose raw provider errors
            raise MailUnavailable from None
        self.store.bind()
        return self.status()

    def check(self, request: CheckMail) -> MailPage:
        with self.store.db.begin():
            self.store.account()
        try:
            page = self.provider.read(request.cursor)
        except MailboxChanged:
            raise MailConflict("mailbox_changed") from None
        except Exception:  # noqa: BLE001 - never expose raw provider errors
            raise MailUnavailable from None
        with self.store.locked() as account:
            next_uid = None if page.more else page.cursor.uid
            if page.cursor.validity != account.validity or account.uid != next_uid:
                self.store.discard_previews()
                account.validity = page.cursor.validity
                account.uid = next_uid
        return page

    def reopen(self, request: ReopenMail | ReadLarge | RetryMail) -> MailItem:
        # A previously downloaded message must match the buyer's complete
        # copy. A first download or retry needs a completed check and
        # matching headers. No partial body can be used to verify a retry.
        position = request.position
        first_read = isinstance(request, (ReadLarge, RetryMail))
        with self.store.db.begin():
            account = self.store.account()
            if (
                account.validity != position.validity
                or (account.uid is not None and position.uid > account.uid)
                or (first_read and account.uid is None)
            ):
                raise MailConflict("original_unavailable")
        try:
            if isinstance(request, ReadLarge):
                item = self.provider.read_large(
                    position, request.size, request.header_key
                )
            elif isinstance(request, RetryMail):
                item = self.provider.read_incomplete(position, request.header_key)
            else:
                item = self.provider.reopen(position)
            data = base64.b64decode(item.raw or "", validate=True)
        except MailboxChanged:
            raise MailConflict("original_unavailable") from None
        except Exception:  # noqa: BLE001 - omit provider and message details
            raise MailUnavailable from None
        if not data or item.uid != position.uid or item.large or item.incomplete:
            raise MailConflict("original_unavailable")
        if isinstance(request, ReadLarge):
            if len(data) != request.size:
                raise MailConflict("original_unavailable")
        elif isinstance(request, RetryMail):
            if len(data) > AUTO_READ_BYTES:
                raise MailConflict("original_unavailable")
        elif (
            base64.b64encode(sha256(data).digest()).decode("ascii") != request.file_key
        ):
            raise MailConflict("original_unavailable")
        return item

    def check_contact(self, account: ShoppingAccount, mail: Letter) -> None:
        if account.phase != "active":
            raise MailConflict("stopped" if account.phase == "stopped" else "paused")
        if (account.validity, account.uid) != (mail.cursor.validity, mail.cursor.uid):
            raise MailConflict("check_mail")
        self.store.contact(mail.listing_id, fingerprint(mail.recipient.casefold()))
        prior = self.store.proposals(mail.listing_id)
        if any(row.status in {"unknown", "submitting"} for row in prior):
            raise MailConflict("unknown")
        sent = [row for row in prior if row.status in {"submitted", "verified_sent"}]
        if len(sent) >= MAX_MESSAGES:
            raise MailConflict("contact_limit")
        if any(
            row.source_id == (str(mail.source_id) if mail.source_id else None)
            for row in sent
        ):
            raise MailConflict("already_submitted")

    def prepare(self, mail: Letter) -> Ticket:
        if not self.send_enabled:
            raise SubmissionDisabled
        with self.store.locked() as account:
            self.check_contact(account, mail)
            self.store.discard_previews(mail.listing_id)
            now = int(time())
            # The date used to judge quoted prices can change during
            # approval. Revalidate after checking IMAP as well as before it.
            next_day = (now // UTC_DAY_SECONDS + 1) * UTC_DAY_SECONDS
            row = ShoppingSubmission(
                id=str(uuid4()),
                account=self.store.key,
                listing_id=mail.listing_id,
                source_id=str(mail.source_id) if mail.source_id else None,
                fingerprint=fingerprint(mail.model_dump_json()),
                status="prepared",
                expires_at=min(now + PREVIEW_SECONDS, next_day),
                updated_at=now,
            )
            self.store.db.add(row)
            receipt = self.receipt(row)
            return Ticket(
                id=receipt.id, message_id=receipt.message_id, expires_at=row.expires_at
            )

    def validate(self, request: Approval) -> ShoppingSubmission:
        row = self.store.proposal(str(request.id))
        if (
            row.status != "prepared"
            or row.expires_at <= int(time())
            or row.fingerprint != fingerprint(request.mail.model_dump_json())
        ):
            raise MailConflict("stale_preview")
        return row

    def approve(self, request: Approval) -> Receipt:
        if not self.send_enabled:
            raise SubmissionDisabled
        mail = request.mail
        with self.store.db.begin():
            self.store.account()
            self.validate(request)
        # Recheck INBOX without downloading more mail. A new reply may change
        # the question, the vehicle's availability or the appropriate recipient.
        try:
            position = self.provider.head()
        except Exception:  # noqa: BLE001 - never expose raw provider errors
            raise MailUnavailable from None
        if position != mail.cursor:
            raise MailConflict("check_mail")

        with self.store.locked() as account:
            item = self.validate(request)
            self.check_contact(account, mail)
            item.status = "submitting"
            item.updated_at = int(time())
            message_id = self.receipt(item).message_id

        # Commit the reservation before IO. If this process dies, a second
        # process cannot use the approval or release the contact automatically.
        try:
            self.provider.submit(mail, message_id)
            result = "submitted"
        except MailRefused:
            result = "refused"
        except Exception:  # noqa: BLE001 - never expose raw provider errors
            result = "unknown"
        with self.store.locked():
            item = self.store.proposal(str(request.id))
            if item.status == "submitting":
                item.status = result
                item.updated_at = int(time())
            return self.receipt(item)
