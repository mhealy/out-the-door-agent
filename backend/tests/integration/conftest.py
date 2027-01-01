"""Private IMAP and SMTP peers shared by transport and application tests."""

import shutil

import pytest

from app.config import Settings
from tests.loopback_mail import mail_peers


@pytest.fixture(scope="module")
def mail_servers(tmp_path_factory):
    if not shutil.which("openssl"):
        pytest.skip("The local TLS test requires the OpenSSL CLI.")
    with mail_peers(tmp_path_factory.mktemp("shopping-mail")) as peers:
        yield peers


@pytest.fixture
def loopback_inbox(mail_servers, monkeypatch):
    imap, smtp, cert = mail_servers
    imap.messages = {}
    for peer in (imap, smtp):
        peer.commands.clear()
        peer.received.clear()
        peer.mode = "normal"
    settings = Settings(
        _env_file=None,
        shopping_address="mycar@shop.example",
        shopping_password="fictional",
        shopping_access_key="fictional-local-only-key-for-protocol-checks",
        shopping_imap_host="127.0.0.1",
        shopping_imap_port=imap.server_address[1],
        shopping_smtp_host="127.0.0.1",
        shopping_smtp_port=smtp.server_address[1],
        shopping_enabled=True,
        shopping_send_enabled=True,
    )
    monkeypatch.setenv("SSL_CERT_FILE", str(cert))
    return settings, imap, smtp
