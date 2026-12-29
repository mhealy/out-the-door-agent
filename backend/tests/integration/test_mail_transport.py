"""Exercise the actual Python IMAP and SMTP clients over isolated local TLS."""

import base64
import email
import shutil
import socketserver
import ssl
import subprocess
import threading
from email import policy
from uuid import uuid4

import pytest

from app.config import Settings
from app.domain.shopping import Cursor, Letter
from app.providers.shopping import MailboxChanged, MailRefused
from app.providers.shopping_mailbox import DedicatedMailbox

REPLY = b"From: west@dealer.example\r\nSubject: QT-17\r\n\r\nYour cash offer is attached.\r\n"
PARENT = "<receipt.12@dealer.example>"
MESSAGE_ID = "<otd.fictional@shop.example>"
POSITION = Cursor(validity=7, uid=43)


class MailServer(socketserver.ThreadingTCPServer):
    daemon_threads = True

    def __init__(self, tls, handler):
        self.tls = tls
        self.commands = []
        self.received = []
        self.mode = "normal"
        super().__init__(("127.0.0.1", 0), handler)

    def get_request(self):
        conn, address = super().get_request()
        conn.settimeout(5)
        return self.tls.wrap_socket(conn, server_side=True), address


class Peer(socketserver.StreamRequestHandler):
    def answer(self, message: str):
        self.wfile.write(message.encode() + b"\r\n")

    def command(self):
        line = self.rfile.readline().decode().rstrip()
        self.server.commands.append(line)
        return line


class Inbound(Peer):
    def handle(self):
        self.answer("* OK mock IMAP server")
        while cmd := self.command():
            tag, verb, *args = cmd.split()
            if verb == "CAPABILITY":
                self.answer("* CAPABILITY IMAP4rev1")
            elif verb == "LOGIN":
                pass
            elif verb == "EXAMINE":
                self.answer("* 2 EXISTS")
                self.answer("* OK [UIDVALIDITY 7] OK")
                self.answer("* OK [UIDNEXT 44] OK")
            elif verb == "UID" and args[0] == "SEARCH":
                start = int(args[-1].partition(":")[0])
                self.answer(
                    "* SEARCH " + " ".join(str(n) for n in (42, 43) if n >= start)
                )
            elif verb == "UID" and args[0] == "FETCH":
                uid = int(args[1])
                if "RFC822.SIZE" in cmd:
                    size = len(REPLY) if uid == 42 else 11_000_000
                    self.answer(f"* 1 FETCH (UID {uid} RFC822.SIZE {size})")
                elif "BODY.PEEK[]" in cmd:
                    actual = 19 if self.server.mode == "different" else uid
                    self.answer(f"* 1 FETCH (UID {actual} BODY[]<0> {{{len(REPLY)}}}")
                    self.wfile.write(REPLY + b")\r\n")
                else:
                    self.answer(f"{tag} BAD must use PEEK")
                    continue
            elif verb == "LOGOUT":
                self.answer("* BYE ending")
                self.answer(f"{tag} OK done")
                return
            else:
                self.answer(f"{tag} BAD unexpected request")
                continue
            self.answer(f"{tag} OK done")


class Outbound(Peer):
    def handle(self):
        self.answer("220 mock ESMTP")
        while cmd := self.command():
            verb = cmd.partition(" ")[0].upper()
            if verb == "EHLO":
                self.answer("250-mail.shop.example")
                self.answer("250 AUTH PLAIN")
            elif verb == "AUTH":
                self.answer("235 go ahead")
            elif verb == "RCPT" and self.server.mode == "reject":
                self.answer("550 no such mailbox")
            elif verb == "DATA":
                self.answer("354 send message")
                lines = []
                while chunk := self.rfile.readline():
                    if chunk == b".\r\n":
                        break
                    lines.append(chunk[1:] if chunk.startswith(b"..") else chunk)
                if self.server.mode == "data_reject":
                    self.answer("554 rejected")
                    continue
                self.server.received.append(b"".join(lines))
                if self.server.mode == "lost":
                    return
                self.answer("250 queued")
            elif verb == "QUIT":
                self.answer("221 bye")
                return
            else:
                self.answer("250 OK")


@pytest.fixture(scope="module")
def peers(tmp_path_factory):
    openssl = shutil.which("openssl")
    if not openssl:
        pytest.skip("The local TLS test requires the OpenSSL CLI.")
    path = tmp_path_factory.mktemp("shopping-mail")
    key, cert = path / "local.key", path / "local.pem"
    subprocess.run(
        [
            openssl,
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "1",
            "-keyout",
            str(key),
            "-out",
            str(cert),
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=IP:127.0.0.1",
        ],
        check=True,
        capture_output=True,
        timeout=15,
    )
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)
    with MailServer(tls, Inbound) as imap, MailServer(tls, Outbound) as smtp:
        for server in (imap, smtp):
            threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield imap, smtp, cert
        finally:
            imap.shutdown()
            smtp.shutdown()


@pytest.fixture
def local_mail(peers, monkeypatch):
    imap, smtp, cert = peers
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
