"""Exercise the actual Python IMAP and SMTP clients over isolated local TLS."""

import base64
import email
import shutil
import ssl
from email import policy
from uuid import uuid4

import pytest

from app.config import Settings
from app.domain.shopping import Cursor, Letter
from app.providers.shopping import MailboxChanged, MailRefused
from app.providers.shopping_mailbox import DedicatedMailbox
from tests.loopback_mail import mail_peers

REPLY = b"From: west@dealer.example\r\nSubject: QT-17\r\n\r\nYour cash offer is attached.\r\n"
PARENT = "<receipt.12@dealer.example>"
MESSAGE_ID = "<otd.fictional@shop.example>"
POSITION = Cursor(validity=7, uid=43)


@pytest.fixture(scope="module")
def peers(tmp_path_factory):
    if not shutil.which("openssl"):
        pytest.skip("The local TLS test requires the OpenSSL CLI.")
    with mail_peers(tmp_path_factory.mktemp("shopping-mail")) as peers:
        yield peers


@pytest.fixture
def local_mail(peers, monkeypatch):
    imap, smtp, cert = peers
    imap.messages = {42: REPLY, 43: None}
    for peer in (imap, smtp):
        peer.commands.clear()
        peer.received.clear()
        peer.mode = "normal"
    settings = Settings(
        _env_file=None,
        shopping_address="mycar@shop.example",
        shopping_password="fictional",
        shopping_imap_host="127.0.0.1",
        shopping_imap_port=imap.server_address[1],
        shopping_smtp_host="127.0.0.1",
        shopping_smtp_port=smtp.server_address[1],
        shopping_enabled=True,
        shopping_send_enabled=True,
    )
    monkeypatch.setenv("SSL_CERT_FILE", str(cert))
    return DedicatedMailbox(settings), imap, smtp


def letter():
    return Letter(
        purchase_id=uuid4(),
        listing_id="qt-17",
        address="mycar@shop.example",
        recipient="west@dealer.example",
        subject="Price · QT-17",
        source_id=uuid4(),
        in_reply_to=PARENT,
        cursor=POSITION,
        body="Please confirm $30,540 — no financing.\n.Extras?\nThanks!",
    )


def test_tls_cannot_be_downgraded_and_untrusted_certificates_fail(
    local_mail, monkeypatch
):
    transport, imap, smtp = local_mail
    monkeypatch.delenv("SSL_CERT_FILE")
    with pytest.raises(ssl.SSLCertVerificationError):
        transport.head()
    with pytest.raises(MailRefused):
        transport.submit(letter(), MESSAGE_ID)
    assert imap.commands == smtp.commands == []


def test_reopen_reads_only_the_requested_message_without_changing_inbox(local_mail):
    transport, imap, smtp = local_mail
    original = Cursor(validity=7, uid=42)
    imap.messages[87] = b"newer quote"
    same = transport.reopen(original)
    assert same.uid == 42 and base64.b64decode(same.raw) == REPLY
    assert any("EXAMINE" in line for line in imap.commands)
    assert all("UID FETCH 42 " in line for line in imap.commands if "UID " in line)
    assert sum("BODY.PEEK[]" in line for line in imap.commands) == 1
    assert not smtp.commands
    with pytest.raises(MailboxChanged):
        transport.reopen(Cursor(validity=6, uid=42))
    with pytest.raises(MailboxChanged):
        transport.reopen(Cursor(validity=7, uid=92))
    with pytest.raises(MailboxChanged):
        transport.reopen(Cursor(validity=7, uid=41))  # Deleted since the check
    assert transport.reopen(POSITION).raw is None  # Oversized
    assert sum("BODY.PEEK[]" in line for line in imap.commands) == 1
    imap.mode = "different"
    with pytest.raises(ValueError):
        transport.reopen(original)


def test_readonly_inbox_bounded_fetch_uid_binding_and_no_replays(local_mail):
    transport, imap, smtp = local_mail
    assert transport.head() == POSITION
    page = transport.read(None)
    assert page.cursor == POSITION and not page.more
    assert [item.uid for item in page.messages] == [42, 43]
    assert base64.b64decode(page.messages[0].raw) == REPLY
    assert page.messages[1].raw is None
    assert transport.read(page.cursor).messages == []
    with pytest.raises(MailboxChanged):
        transport.read(Cursor(validity=6, uid=43))
    with pytest.raises(MailboxChanged):
        transport.read(Cursor(validity=7, uid=44))
    assert any("EXAMINE" in line for line in imap.commands)
    assert sum("BODY.PEEK[]" in line for line in imap.commands) == 1
    assert not any(
        word in line
        for word in (" SELECT", " STORE", "BODY[]", "EXPUNGE")
        for line in imap.commands
    )
    assert not smtp.commands
    imap.mode = "different"
    with pytest.raises(ValueError):
        transport.read(None)


LARGE = (
    b"From: Sales <west@dealer.example>\r\n"
    b"Date: Mon, 04 Jan 2027 06:10:57 -0700\r\n"
    b"Subject: =?utf-8?Q?Price_=E2=80=93_West?=\r\n"
    b"Message-ID: <fictional@dealer.example>\r\n"
    b"X-Private: omitted\r\n\r\nPrivate body\r\n" + b"z" * 2_000_000
)


PARTIAL = LARGE.partition(b"z" * 100)[0]


@pytest.mark.parametrize(
    "fault,problem",
    [
        ("no-body", "unavailable"),
        ("no-size", "unavailable"),
        ("bad-size", "incomplete"),
        ("short-size", "incomplete"),
        ("truncated", "incomplete"),
    ],
)
def test_one_failed_item_keeps_its_place_and_later_mail_is_read(
    local_mail, fault, problem
):
    transport, imap, smtp = local_mail
    imap.messages = {42: PARTIAL, 43: REPLY}
    imap.mode = fault
    batch = transport.read(None)
    assert batch.cursor == POSITION and not batch.more
    first, later = batch.messages
    assert first.uid == 42 and first.raw is None and first.large is None
    info = first.incomplete
    assert info.problem == problem
    assert info.sender == "west@dealer.example"
    assert info.subject == "Price – West"
    assert info.date.isoformat() == "2027-01-04T13:10:57+00:00"
    assert info.header_key
    assert later.uid == 43 and base64.b64decode(later.raw) == REPLY
    for secret in ("omitted", "Private body", "private reason", "fictional@"):
        assert secret not in batch.model_dump_json()
    assert not transport.read(batch.cursor).messages
    assert sum("FETCH 42 (UID BODY.PEEK[]" in cmd for cmd in imap.commands) == int(
        fault != "no-size"
    )
    assert sum("FETCH 42 (UID BODY.PEEK[HEADER." in cmd for cmd in imap.commands) == 1
    assert not any(
        word in cmd for cmd in imap.commands for word in ("STORE", "EXPUNGE")
    )
    assert not smtp.commands


def test_headerless_hold_never_guesses_who_sent_a_failed_item(local_mail):
    transport, imap, _ = local_mail
    imap.messages = {42: PARTIAL, 43: REPLY}
    imap.mode = "no-body-or-headers"
    first, later = transport.read(None).messages
    assert first.raw is None and first.incomplete.problem == "unavailable"
    assert not first.incomplete.sender and not first.incomplete.subject
    assert not first.incomplete.header_key
    assert base64.b64decode(later.raw) == REPLY


def test_lost_connection_still_fails_the_page(local_mail):
    import imaplib

    transport, imap, _ = local_mail
    imap.messages = {42: PARTIAL, 43: REPLY}
    imap.mode = "interrupted"
    with pytest.raises((OSError, imaplib.IMAP4.abort)):
        transport.read(None)
    assert not any("FETCH 43 " in cmd for cmd in imap.commands)


def test_retry_reads_only_the_requested_held_item_and_requires_the_original_header(
    local_mail,
):
    transport, imap, smtp = local_mail
    imap.messages = {42: PARTIAL, 43: REPLY}
    imap.mode = "bad-size"
    first, _ = transport.read(None).messages
    key = first.incomplete.header_key
    position = Cursor(validity=7, uid=42)
    imap.commands.clear()
    with pytest.raises(MailboxChanged):
        transport.read_incomplete(position, key)
    imap.mode = "normal"
    imap.commands.clear()
    for patch in ({"validity": 6}, {"uid": 44}, {"uid": 41}):
        with pytest.raises(MailboxChanged):
            transport.read_incomplete(position.model_copy(update=patch), key)
    for changed in (PARTIAL.replace(b"West", b"East"), PARTIAL + b"z" * 2_000_000):
        imap.messages[42] = changed
        with pytest.raises(MailboxChanged):
            transport.read_incomplete(position, key)
    assert not any("BODY.PEEK[]" in cmd for cmd in imap.commands)
    imap.commands.clear()
    imap.messages[42] = PARTIAL
    fetched = transport.read_incomplete(position, key)
    assert fetched.uid == 42 and base64.b64decode(fetched.raw) == PARTIAL
    assert all("UID FETCH 42 " in cmd for cmd in imap.commands if "UID " in cmd)
    assert sum("BODY.PEEK[]" in cmd for cmd in imap.commands) == 1
    assert not smtp.commands


def test_only_get_identifying_headers_until_the_owner_selects_a_large_message(
    local_mail,
):
    transport, imap, smtp = local_mail
    imap.messages = {43: LARGE}
    page = transport.read(None)
    (item,) = page.messages
    assert item.raw is None and not page.more and item.uid == page.cursor.uid
    info = item.large
    assert info.size == len(LARGE)
    assert info.sender == "west@dealer.example"
    assert info.subject == "Price – West"
    assert info.date.isoformat() == "2027-01-04T13:10:57+00:00"
    assert (
        "omitted" not in page.model_dump_json()
        and "Private body" not in page.model_dump_json()
    )
    assert info.header_key and len(info.header_key) == 44
    assert all("BODY.PEEK[]" not in cmd for cmd in imap.commands)
    fetched = transport.read_large(page.cursor, info.size, info.header_key)
    assert base64.b64decode(fetched.raw) == LARGE
    assert sum("BODY.PEEK[]" in cmd for cmd in imap.commands) == 1
    assert base64.b64decode(transport.reopen(page.cursor).raw) == LARGE
    assert not smtp.commands


@pytest.mark.parametrize(
    "change", ["uid", "cycle", "removed", "shorter", "title", "too-large", "key"]
)
def test_never_download_a_substitute_for_a_selected_large_message(local_mail, change):
    transport, imap, smtp = local_mail
    imap.messages = {43: LARGE}
    page = transport.read(None)
    hint = page.messages[0].large
    position = page.cursor
    if change == "uid":
        imap.mode = "different"
    elif change == "cycle":
        position = Cursor(validity=100, uid=43)
    elif change == "removed":
        imap.messages = {44: REPLY}
    elif change == "shorter":
        imap.messages[43] = LARGE[:-1]
    elif change == "title":
        imap.messages[43] = LARGE.replace(b"Price", b"Terms")
    elif change == "too-large":
        imap.messages[43] = None
        hint = hint.model_copy(update={"size": 11_000_000})
    else:
        hint = hint.model_copy(update={"header_key": "a" * 43 + "="})
    with pytest.raises(MailboxChanged):
        transport.read_large(position, hint.size, hint.header_key)
    assert all("BODY.PEEK[]" not in cmd for cmd in imap.commands)
    assert not smtp.commands


@pytest.mark.parametrize("reason", ["refused", "too long"])
def test_a_missing_or_oversized_header_leaves_a_hold_and_allows_the_rest_of_the_batch(
    local_mail, reason
):
    transport, imap, _ = local_mail
    imap.mode = "no-headers" if reason == "refused" else "normal"
    imap.messages = {42: LARGE.replace(b"Price", b"b" * 9000), 43: REPLY}
    first, second = transport.read(None).messages
    assert first.raw is None and first.large.size > 2_000_000
    assert not first.large.header_key and not first.large.subject
    assert base64.b64decode(second.raw) == REPLY


def test_ambiguous_headers_cannot_identify_a_download_and_huge_mail_stays_remote(
    local_mail,
):
    transport, imap, _ = local_mail
    imap.messages = {
        41: b"From: othersales@dealer.example\r\n" + LARGE,
        42: LARGE.replace(b"Price", b"Bad\x07"),
        43: LARGE + b"x" * 6_000_000,
    }
    duplicated, unsafe, huge = transport.read(None).messages
    assert not duplicated.large.header_key and not duplicated.large.sender
    assert not unsafe.large.subject
    assert huge.large.sender == "west@dealer.example" and not huge.large.header_key
    assert all("BODY.PEEK[]" not in cmd for cmd in imap.commands)


def test_only_the_exact_envelope_and_plain_text_are_accepted(local_mail):
    transport, imap, smtp = local_mail
    mail = letter()
    transport.submit(mail, MESSAGE_ID)
    assert not imap.commands
    assert len(smtp.received) == 1
    parsed = email.message_from_bytes(smtp.received[0], policy=policy.default)
    assert parsed["From"] == mail.address
    assert parsed["To"] == mail.recipient
    assert parsed["Subject"] == mail.subject
    assert parsed["Message-ID"] == MESSAGE_ID
    assert parsed["In-Reply-To"] == PARENT
    assert parsed.get_content_type() == "text/plain"
    assert parsed.get_content().replace("\r\n", "\n").rstrip() == mail.body
    assert not any(parsed[name] for name in ("Cc", "Bcc", "X-Unsent"))
    assert [s for s in smtp.commands if s.lower().startswith("rcpt ")] == [
        "rcpt TO:<west@dealer.example>"
    ]


@pytest.mark.parametrize("mode", ["reject", "data_reject", "lost"])
def test_refusal_is_distinct_from_disconnect_after_acceptance(local_mail, mode):
    transport, _, smtp = local_mail
    smtp.mode = mode
    with pytest.raises(OSError if mode == "lost" else MailRefused):
        transport.submit(letter(), MESSAGE_ID)
    assert len(smtp.received) == int(mode == "lost")
