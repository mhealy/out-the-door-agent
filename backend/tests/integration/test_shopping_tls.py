"""Owner controls with the real API, SQLite ledger and loopback TLS transports."""

import socket
import ssl
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select
from sqlalchemy.orm import sessionmaker

from app.config import get_settings
from app.main import create_app
from app.persistence.db import build_engine, create_schema, get_session
from app.persistence.models import ShoppingAccount, ShoppingContact, ShoppingSubmission
from app.persistence.shopping import fingerprint
from app.shopping_admin import main


@pytest.fixture
def ledger(tmp_path, loopback_inbox):
    settings, imap, smtp = loopback_inbox
    path = tmp_path / "ledger.db"
    engine = build_engine(f"sqlite:///{path}")
    create_schema(engine)
    sessions = sessionmaker(engine, expire_on_commit=False, autoflush=False)

    def open_session():
        with sessions() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_session] = open_session
    app.dependency_overrides[get_settings] = lambda: settings
    key = settings.shopping_access_key.get_secret_value()
    client = TestClient(app, headers={"Authorization": f"Bearer {key}"})
    yield client, settings, imap, smtp, sessions, path
    client.close()
    engine.dispose()


def paired(client, settings):
    account = {"purchase_id": str(uuid4()), "address": settings.shopping_address}
    assert client.post("/shopping/connect", json=account).is_success
    page = client.post("/shopping/check", json=account).json()
    assert page["cursor"] == {"validity": 7, "uid": 0}
    return account


def letter(account, n=1):
    return {
        **account,
        "listing_id": f"listing-{n}",
        "recipient": f"dealer{n}@shop.example",
        "subject": "Written price",
        "body": "What is the total cash price?",
        "source_id": None,
        "cursor": {"validity": 7, "uid": 0},
    }


def approval(client, mail):
    response = client.post("/shopping/prepare", json=mail)
    assert response.is_success, response.text
    return {"mail": mail, "id": response.json()["id"], "approved": True}


def control(client, account, action):
    assert client.post(
        "/shopping/control", json={**account, "action": action}
    ).is_success


def erase(settings, sessions, account):
    return main(
        ["erase", "--confirm-purchase", account["purchase_id"]],
        config=settings,
        sessions=sessions,
    )


def test_pause_and_stop_forbid_fresh_and_outstanding_approvals(ledger):
    client, settings, _, smtp, *_ = ledger
    account = paired(client, settings)
    mail = letter(account)
    for action, phase in [("pause", "paused"), ("stop", "stopped")]:
        opened = approval(client, mail)
        control(client, account, action)
        blocked = client.post("/shopping/prepare", json=mail)
        assert blocked.status_code == 409 and blocked.json()["detail"] == phase
        assert client.post("/shopping/approve", json=opened).status_code == 409
        if action == "pause":
            control(client, account, "resume")
            assert client.post("/shopping/approve", json=opened).status_code == 409
    assert not smtp.commands


def test_the_26th_destination_is_refused_before_smtp(ledger):
    client, settings, _, smtp, *_ = ledger
    account = paired(client, settings)
    for n in range(1, 26):
        approval(client, letter(account, n))
    result = client.post("/shopping/prepare", json=letter(account, 26))
    assert result.status_code == 409 and result.json()["detail"] == "contact_limit"
    assert len(client.post("/shopping/status", json=account).json()["pinned"]) == 25
    assert not smtp.commands


def test_lost_acknowledgement_cannot_be_discarded_retried_or_erased(ledger):
    client, settings, _, smtp, sessions, _ = ledger
    account = paired(client, settings)
    mail = letter(account)
    draft = approval(client, mail)
    discard = {**account, "id": draft["id"], "decision": "discard"}
    assert (
        client.post("/shopping/resolve", json=discard).json()["status"] == "discarded"
    )
    approved = approval(client, mail)
    smtp.mode = "lost"
    sent = client.post("/shopping/approve", json=approved)
    assert sent.json()["status"] == "unknown"
    discard["id"] = approved["id"]
    assert client.post("/shopping/resolve", json=discard).status_code == 409
    assert client.post("/shopping/approve", json=approved).status_code == 409
    assert client.post("/shopping/prepare", json=mail).json()["detail"] == "unknown"
    control(client, account, "stop")
    settings.shopping_enabled = False
    assert erase(settings, sessions, account) == 1
    with sessions() as session:
        assert session.get(ShoppingSubmission, approved["id"]).status == "unknown"
    assert len(smtp.received) == 1


def test_active_pairing_with_no_delivery_in_progress_survives_erase(ledger, capsys):
    client, settings, _, smtp, sessions, _ = ledger
    account = paired(client, settings)
    settings.shopping_enabled = False
    assert erase(settings, sessions, account) == 1
    assert "End outreach" in capsys.readouterr().err
    settings.shopping_enabled = True
    assert client.post("/shopping/status", json=account).json()["phase"] == "active"
    assert not smtp.commands


def test_even_an_unrelated_arrival_between_preview_and_approval_blocks_smtp(ledger):
    client, settings, imap, smtp, *_ = ledger
    approved = approval(client, letter(paired(client, settings)))
    imap.messages[1] = b"Subject: Acknowledgement\r\n\r\nThank you.\r\n"
    response = client.post("/shopping/approve", json=approved)
    assert response.status_code == 409 and response.json()["detail"] == "check_mail"
    assert not smtp.commands


def test_smtp_greeting_does_not_reveal_the_computer_name(ledger, monkeypatch):
    client, settings, _, smtp, *_ = ledger
    monkeypatch.setattr(socket, "getfqdn", lambda: "fictional-personal-device.example")
    approved = approval(client, letter(paired(client, settings)))
    assert (
        client.post("/shopping/approve", json=approved).json()["status"] == "submitted"
    )
    assert smtp.commands[0].lower() == "ehlo [127.0.0.1]"
    assert len(smtp.received) == 1


def test_erase_removes_only_the_selected_purchase_from_new_sqlite_files(ledger):
    client, settings, _, smtp, sessions, path = ledger
    with sessions() as session:
        engine = session.get_bind()

    # Reproduce builds that default to OFF even on CI hosts where it's ON.
    # Run before the application's connect hook for every new connection.
    @event.listens_for(engine, "connect", insert=True)
    def start_without_overwrite(connection, _):
        connection.execute("PRAGMA secure_delete=OFF").close()

    engine.dispose()
    purchases = []
    for n in (1, 2):
        settings.shopping_address = f"buyer{n}@shop.example"
        account = paired(client, settings)
        mail = letter(account, n)
        send = approval(client, mail)
        result = client.post("/shopping/approve", json=send)
        assert result.json()["status"] == "submitted"
        control(client, account, "stop")
        markers = (
            fingerprint(account["address"]),
            fingerprint(mail["recipient"]),
            account["purchase_id"],
            send["id"],
        )
        purchases.append((account, markers))
        # The CLI runs independently, on a fresh connection.
        engine.dispose()

    assert len(smtp.received) == 2
    before = path.read_bytes()
    for _, markers in purchases:
        assert all(value.encode() in before for value in markers)
    settings.shopping_enabled = False
    for index, (account, markers) in enumerate(purchases):
        settings.shopping_address = account["address"]
        assert erase(settings, sessions, account) == 0
        remaining = purchases[index + 1 :]
        with sessions() as session:
            for table in (ShoppingAccount, ShoppingContact, ShoppingSubmission):
                assert list(session.scalars(select(table.account))) == [
                    values[0] for _, values in remaining
                ]
        after = path.read_bytes()
        assert not any(value.encode() in after for value in markers)
        for _, keep in remaining:
            assert all(value.encode() in after for value in keep)
        engine.dispose()


@pytest.mark.parametrize(
    "problem,code",
    [
        ("refuse-login", "mail_sign_in"),
        ("drop-login", "mail_unavailable"),
        ("refuse-inbox", "mail_folder"),
        ("untrusted", "mail_certificate"),
    ],
)
def test_account_setup_reports_only_the_cause_and_leaves_no_pairing(
    ledger,
    monkeypatch,
    problem,
    code,
):
    client, settings, imap, smtp, *_ = ledger
    imap.mode = problem
    if problem == "untrusted":
        monkeypatch.delenv("SSL_CERT_FILE")
    account = {"purchase_id": str(uuid4()), "address": settings.shopping_address}
    response = client.post("/shopping/connect", json=account)
    assert response.status_code == 502
    assert response.json() == {"detail": code}
    assert response.headers["cache-control"] == "no-store"
    assert client.post("/shopping/status", json=account).status_code == 409
    assert not smtp.commands


@pytest.mark.parametrize(
    "problem,code",
    [
        (socket.gaierror, "mail_host"),
        (ConnectionRefusedError, "mail_port"),
        (TimeoutError, "mail_unavailable"),
        (ssl.SSLError, "mail_tls"),
        (ssl.SSLEOFError, "mail_unavailable"),
        (RuntimeError, "mail_unavailable"),
    ],
)
def test_network_failure_never_echoes_provider_text(
    ledger,
    monkeypatch,
    problem,
    code,
):
    client, settings, imap, smtp, *_ = ledger

    def unavailable(*args, **kwargs):
        raise problem("private host, account and connection details")

    monkeypatch.setattr(socket, "create_connection", unavailable)
    account = {"purchase_id": str(uuid4()), "address": settings.shopping_address}
    response = client.post("/shopping/connect", json=account)
    assert response.status_code == 502
    assert response.json() == {"detail": code}
    assert not imap.commands and not smtp.commands


def test_refused_login_during_approval_keeps_both_preview_and_delivery_closed(ledger):
    client, settings, imap, smtp, *_ = ledger
    account = paired(client, settings)
    approved = approval(client, letter(account))
    imap.mode = "refuse-login"
    result = client.post("/shopping/approve", json=approved)
    assert result.status_code == 502 and result.json() == {"detail": "mail_sign_in"}
    imap.mode = "normal"
    assert client.post("/shopping/approve", json=approved).status_code == 409
    assert client.post("/shopping/prepare", json=letter(account)).status_code == 409
    assert client.post("/shopping/check", json=account).is_success
    assert client.post("/shopping/approve", json=approved).status_code == 409
    assert not smtp.commands
    fresh = approval(client, letter(account))
    result = client.post("/shopping/approve", json=fresh)
    assert result.json()["status"] == "submitted"
    assert len(smtp.received) == 1
