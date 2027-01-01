"""Private, opt-in mailbox flows. The recording provider never touches a network."""

import base64
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

from app.api.shopping import get_mail_provider
from app.config import Settings, get_settings
from app.domain.shopping import Cursor, MailItem, MailPage
from app.main import create_app
from app.persistence.db import build_engine, create_schema, get_session
from app.providers.shopping import MailRefused

KEY = "a-long-fictional-owner-key-for-testing-only"
ACCOUNT = {"purchase_id": str(uuid4()), "address": "mycar@shop.example"}
POSITION = {"validity": 10, "uid": 46}
MAIL = {
    **ACCOUNT,
    "listing_id": "car-1",
    "recipient": "west@dealer.example",
    "subject": "Written price · QT-17",
    "body": "Please confirm a cash offer for stock QT-17.\nThanks!",
    "in_reply_to": None,
    "source_id": None,
    "cursor": POSITION,
}


class RecordingMailbox:
    def __init__(self):
        self.position = Cursor(**POSITION)
        self.calls = []
        self.accepted = []
        self.problem = None
        self.connected = 0

    def head(self):
        self.connected += 1
        if self.problem == "read":
            raise OSError("sensitive configuration error")
        return self.position

    def read(self, cursor):
        return MailPage(cursor=self.head(), more=False, messages=[])

    def submit(self, mail, message_id):
        self.calls.append((mail, message_id))
        if self.problem == "refused":
            raise MailRefused("sensitive recipient details")
        self.accepted.append(mail)
        if self.problem == "timeout":
            raise TimeoutError("sensitive connection details")
        if self.problem == "other":
            raise ValueError("sensitive internal error")


@pytest.fixture
def mailbox(tmp_path):
    engine = build_engine(f"sqlite:///{tmp_path / 'private.db'}")
    create_schema(engine)
    sessions = sessionmaker(engine, expire_on_commit=False, autoflush=False)
    settings = Settings(
        _env_file=None,
        shopping_enabled=True,
        shopping_send_enabled=True,
        shopping_address=ACCOUNT["address"],
        shopping_imap_host="imap.shop.example",
        shopping_smtp_host="smtp.shop.example",
        shopping_access_key=KEY,
        shopping_password="fictional-password",
    )
    provider = RecordingMailbox()

    def open_session():
        with sessions() as session:
            yield session

    def fresh_app():
        app = create_app()
        app.dependency_overrides[get_session] = open_session
        app.dependency_overrides[get_settings] = lambda: settings
        app.dependency_overrides[get_mail_provider] = lambda: provider
        return TestClient(app, headers={"Authorization": f"Bearer {KEY}"})

    yield fresh_app(), provider, settings, sessions, fresh_app
    engine.dispose()


def bind(client):
    response = client.post("/shopping/connect", json=ACCOUNT)
    assert response.status_code == 200, response.text
    assert response.json()["address"] == ACCOUNT["address"]
    assert response.json()["phase"] == "active"
    check = client.post("/shopping/check", json=ACCOUNT)
    assert check.status_code == 200, check.text
    assert check.json()["cursor"] == POSITION


def preview(client, mail=MAIL):
    response = client.post("/shopping/prepare", json=mail)
    assert response.status_code == 200, response.text
    return response.json()


def approve(client, ticket, mail=MAIL, **extra):
    return client.post(
        "/shopping/approve",
        json={"id": ticket["id"], "mail": mail, "approved": True, **extra},
    )


def test_only_reopen_unchanged_email_from_this_pair_without_advancing_or_sending(
    mailbox,
):
    client, provider, settings, _, _ = mailbox
    fetched = []
    raw = b"Private existing fictional message with a quote attachment."
    position = dict(POSITION, uid=14)
    request = dict(
        ACCOUNT,
        position=position,
        file_key=base64.b64encode(hashlib.sha256(raw).digest()).decode(),
    )
    endpoint = "/shopping/reopen"

    def read(position):
        fetched.append(position)
        return MailItem(uid=position.uid, raw=base64.b64encode(raw).decode())

    provider.reopen = read
    assert client.post(endpoint, json=request).status_code == 409
    bind(client)
    ticket = preview(client)
    for change, status in [
        ({"position": dict(position, uid=0)}, 422),
        ({"position": dict(position, uid=90000)}, 409),
        ({"position": dict(position, validity=3)}, 409),
        ({"address": "elsewhere@shopping.example"}, 403),
        ({"purchase_id": str(uuid4())}, 409),
        ({"file_key": "not a fingerprint"}, 422),
    ]:
        response = client.post(endpoint, json={**request, **change})
        assert response.status_code == status, response.text
        assert request["file_key"] not in response.text
    assert not fetched
    settings.shopping_send_enabled = False
    response = client.post(endpoint, json=request)
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    assert base64.b64decode(response.json()["raw"]) == raw
    assert response.json()["uid"] == 14
    assert [item.model_dump() for item in fetched] == [position]
    assert not provider.calls
    settings.shopping_send_enabled = True
    # The position and previously checked preview were not touched.
    assert approve(client, ticket).json()["status"] == "submitted"


def test_the_selected_large_message_must_belong_to_a_completed_mail_check(mailbox):
    client, provider, settings, *_ = mailbox
    endpoint = "/shopping/reopen"
    raw = b"Fictional" * 235000
    key = "A" * 43 + "="
    position = dict(POSITION, uid=13)
    request = dict(ACCOUNT, position=position, size=len(raw), header_key=key)
    fetched = []

    def read(where, size, header_key):
        fetched.append((where.uid, size, header_key))
        return MailItem(uid=where.uid, raw=base64.b64encode(raw).decode())

    provider.read_large = read
    assert client.post(endpoint, json=request).status_code == 409
    bind(client)
    settings.shopping_send_enabled = False
    for patch, status in [
        ({"position": dict(position, uid=99)}, 409),
        ({"position": dict(position, validity=3)}, 409),
        ({"header_key": "bad key"}, 422),
        ({"size": 2_000_000}, 422),
        ({"size": 8_000_001}, 422),
        ({"purchase_id": str(uuid4())}, 409),
        ({"file_key": key}, 422),
        ({"address": "else@shop.example"}, 403),
    ]:
        response = client.post(endpoint, json={**request, **patch})
        assert response.status_code == status, response.text
        assert key not in response.text
    assert not fetched
    response = client.post(endpoint, json=request)
    assert (
        response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
    )
    assert base64.b64decode(response.json()["raw"]) == raw
    assert fetched == [(13, len(raw), key)]
    assert (
        client.post(endpoint, json={**request, "size": len(raw) - 1}).status_code == 409
    )
    provider.read = lambda _: MailPage(cursor=provider.position, more=True, messages=[])
    assert client.post("/shopping/check", json=ACCOUNT).json()["more"]
    assert client.post(endpoint, json=request).status_code == 409
    assert len(fetched) == 2
    assert not provider.calls


def test_an_incomplete_item_can_only_be_retried_for_a_checked_uid_and_header(mailbox):
    from app.providers.shopping import MailboxChanged

    client, provider, config, _, fresh = mailbox
    position = {**POSITION, "uid": 12}
    key = "D" * 43 + "="
    payload = {
        **ACCOUNT,
        "position": position,
        "header_key": key,
        "retry": "incomplete",
    }
    endpoint = "/shopping/reopen"
    raw = b"Previously unavailable email"
    reads = []

    def read(where, header_key):
        reads.append((where.uid, header_key))
        if header_key != key:
            raise MailboxChanged
        return MailItem(uid=where.uid, raw=base64.b64encode(raw).decode())

    provider.read_incomplete = read
    assert client.post(endpoint, json=payload).status_code == 409
    bind(client)
    config.shopping_send_enabled = False
    for change, expected in [
        ({"header_key": "private"}, 422),
        ({"retry": "anything"}, 422),
        ({"size": 100}, 422),
        ({"file_key": key}, 422),
        ({"position": {**position, "uid": 0}}, 422),
        ({"position": {**position, "uid": 70}}, 409),
        ({"position": {**position, "validity": 8}}, 409),
        ({"purchase_id": str(uuid4())}, 409),
        ({"address": "another@shop.example"}, 403),
    ]:
        result = client.post(endpoint, json={**payload, **change})
        assert result.status_code == expected, result.text
        assert key not in result.text
    assert not reads
    other = client.post(endpoint, json={**payload, "header_key": "E" * 43 + "="})
    assert other.status_code == 409 and other.json()["detail"] == "original_unavailable"
    approval = fresh().post(endpoint, json=payload)
    assert approval.status_code == 200
    assert approval.headers["Cache-Control"] == "no-store"
    assert base64.b64decode(approval.json()["raw"]) == raw
    assert reads[-1] == (12, key)
    for other_uid, other_text in [(12, b""), (14, raw), (12, b"f" * 2_000_001)]:
        provider.read_incomplete = lambda *_, uid=other_uid, data=other_text: MailItem(
            uid=uid, raw=base64.b64encode(data).decode()
        )
        result = client.post(endpoint, json=payload)
        assert result.status_code == 409
        assert result.json()["detail"] == "original_unavailable"
    provider.read_incomplete = read
    provider.read = lambda _: MailPage(cursor=provider.position, more=True, messages=[])
    assert client.post("/shopping/check", json=ACCOUNT).json()["more"]
    assert client.post(endpoint, json=payload).status_code == 409
    assert len(reads) == 2
    assert not provider.calls


def test_reopen_never_substitutes_another_message_or_returns_private_errors(mailbox):
    client, provider, _, _, _ = mailbox
    bind(client)
    data = b"old message"
    request = dict(
        ACCOUNT,
        position=POSITION,
        file_key=base64.b64encode(hashlib.sha256(data).digest()).decode(),
    )
    for uid, raw in [(46, b"changed message"), (46, None), (45, data)]:
        body = base64.b64encode(raw).decode() if raw else None
        provider.reopen = lambda _, uid=uid, body=body: MailItem(uid=uid, raw=body)
        response = client.post("/shopping/reopen", json=request)
        assert response.status_code == 409 and response.json() == {
            "detail": "original_unavailable"
        }

    def fail(_):
        raise OSError("fictional private error")

    provider.reopen = fail
    response = client.post("/shopping/reopen", json=request)
    assert response.status_code == 502 and response.json() == {
        "detail": "mail_unavailable"
    }


def test_doctor_explains_config_without_db_provider_or_private_values(mailbox, capsys):
    from app.shopping_admin import main

    client, provider, settings, _, _ = mailbox

    def no_database():
        pytest.fail("An offline settings check must not need the database")

    def check(mode, issues):
        result = main(["doctor"], config=settings, sessions=no_database)
        output = capsys.readouterr()
        for secret in (
            KEY,
            ACCOUNT["address"],
            "fictional-password",
            ".example",
            "https://",
        ):
            assert secret not in output.out + output.err
        assert output.err == ""
        assert result == (1 if issues else 0)
        report = json.loads(output.out)
        assert report["mode"] == mode
        assert report["provider_checked"] is False
        assert set(report["issues"]) == {"OTD_SHOPPING_" + name for name in issues}
        assert client.get("/shopping/capabilities").json() == {"enabled": mode != "off"}

    check("approval-required", [])
    settings.shopping_smtp_host = "https://smtp.shop.example"
    check("read-only", ["SMTP_HOST"])
    settings.shopping_send_enabled = False
    check("read-only", [])
    settings.shopping_enabled = False
    check("off", ["ENABLED"])
    settings.shopping_enabled = True
    settings.shopping_imap_host = "https://imap.shop.example"
    settings.shopping_address = "Buyer <buyer@shop.example>"
    settings.shopping_password = None
    settings.shopping_access_key = None
    check("off", ["ADDRESS", "PASSWORD", "ACCESS_KEY", "IMAP_HOST"])
    assert not provider.calls


def test_owner_key_must_be_separate_from_provider_credentials(mailbox):
    from pydantic import SecretStr

    client, provider, config, _, _ = mailbox
    for name in ("shopping_password", "openai_api_key", "autodev_api_key"):
        previous = getattr(config, name)
        setattr(config, name, SecretStr(KEY))
        assert client.get("/shopping/capabilities").json() == {"enabled": False}
        assert client.post("/shopping/connect", json=ACCOUNT).status_code == 404
        setattr(config, name, previous)
    assert not provider.calls


def test_doctor_reports_invalid_ports_without_echoing_environment(monkeypatch, capsys):
    from app import shopping_admin

    def invalid_settings():
        return Settings(_env_file=None, shopping_imap_port="private-wrong-port")

    monkeypatch.setattr(shopping_admin, "get_settings", invalid_settings)
    assert shopping_admin.main(["doctor"]) == 1
    output = capsys.readouterr()
    assert "OTD_SHOPPING_IMAP_PORT" in output.out + output.err
    assert "private-wrong-port" not in output.out + output.err


def test_defaults_and_opt_in_before_any_network(mailbox):
    client, provider, settings, _, _ = mailbox
    for key, value in [
        ("shopping_enabled", False),
        ("shopping_access_key", None),
        ("shopping_password", None),
        ("shopping_imap_host", ""),
        ("shopping_address", "two@a.example, three@b.example"),
    ]:
        old = getattr(settings, key)
        setattr(settings, key, value)
        assert client.get("/shopping/capabilities").json() == {"enabled": False}
        assert client.post("/shopping/connect", json=ACCOUNT).status_code == 404
        setattr(settings, key, old)
    assert client.get("/shopping/capabilities").json() == {"enabled": True}
    for auth in ["", "Bearer wrong", f"Basic {KEY}"]:
        response = client.post(
            "/shopping/connect", headers={"Authorization": auth}, json=ACCOUNT
        )
        assert response.status_code == 401
        assert response.headers["cache-control"] == "no-store"
        assert KEY not in response.text and "mycar" not in response.text
    for payload in [
        {**ACCOUNT, "address": "other@shop.example"},
        {**ACCOUNT, "host": "sensitive-host"},
    ]:
        response = client.post("/shopping/connect", json=payload)
        assert response.status_code in {403, 422}
        assert "sensitive" not in response.text
    assert client.post("/shopping/check", json=ACCOUNT).status_code == 409
    assert provider.connected == 0


def test_pairing_uses_one_dedicated_purchase_and_independent_read_and_submit(mailbox):
    client, provider, settings, _, _ = mailbox
    provider.problem = "read"
    response = client.post("/shopping/connect", json=ACCOUNT)
    assert response.status_code == 502 and "sensitive" not in response.text
    provider.problem = None
    settings.shopping_send_enabled = False
    bind(client)
    other = {**ACCOUNT, "purchase_id": str(uuid4())}
    for endpoint in ["connect", "check", "status"]:
        assert client.post(f"/shopping/{endpoint}", json=other).status_code == 409
    status = client.post("/shopping/status", json=ACCOUNT)
    assert status.json()["send_enabled"] is False
    assert status.headers["cache-control"] == "no-store"
    assert client.post("/shopping/prepare", json=MAIL).status_code == 403
    settings.shopping_send_enabled = True
    draft = preview(client)
    settings.shopping_send_enabled = False
    assert approve(client, draft).status_code == 403
    assert not provider.calls


@pytest.mark.parametrize(
    "patch",
    [
        {"recipient": "two@x.example,other@y.example"},
        {"recipient": "Name <one@x.example>"},
        {"recipient": ACCOUNT["address"]},
        {"subject": "Hello\r\nBcc: new@x.example"},
        {"subject": "Hello\u202efee"},
        {"body": " \n "},
        {"body": "Here\x00there"},
        {"body": "Hello\u2066world"},
        {"body": "x" * 6001},
        {"in_reply_to": "<real@shop.example>\r\nTo: other@x.example"},
        {"cc": ["private@shop.example"]},
        {"smtp_host": "smtp.private.example"},
    ],
)
def test_only_one_plain_text_recipient_and_no_extra_fields(mailbox, patch):
    client, provider, *_ = mailbox
    bind(client)
    response = client.post("/shopping/prepare", json={**MAIL, **patch})
    assert response.status_code == 422
    assert "private" not in response.text and MAIL["body"] not in response.text
    assert not provider.calls


def test_exact_preview_and_atomic_approval_even_across_processes(mailbox):
    client, provider, _, sessions, fresh = mailbox
    bind(client)
    draft = preview(client)
    assert not provider.calls
    assert approve(client, draft, approved=False).status_code == 422
    assert approve(client, draft, approved=1).status_code == 422
    for patch in [
        {"body": "Changed after review"},
        {"subject": "Replacement"},
        {"recipient": "other@dealer.example"},
        {"listing_id": "new"},
        {"source_id": str(uuid4())},
    ]:
        assert approve(client, draft, {**MAIL, **patch}).status_code == 409
    assert not provider.calls
    clients = [client, fresh()]
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda c: approve(c, draft), clients))
    assert sorted(r.status_code for r in results) == [200, 409]
    receipt = next(r for r in results if r.status_code == 200).json()
    assert receipt["status"] == "submitted"
    assert receipt["message_id"] == draft["message_id"]
    assert len(provider.accepted) == 1
    assert provider.calls[0][0].model_dump(mode="json") == MAIL
    assert provider.calls[0][1] == draft["message_id"]
    status = fresh().post("/shopping/status", json=ACCOUNT).json()
    assert status["receipts"] == [receipt]
    assert fresh().post("/shopping/prepare", json=MAIL).status_code == 409
    assert approve(fresh(), draft).status_code == 409
    with sessions() as session:
        all_rows = "".join(
            str(session.execute(text(f"SELECT * FROM {table}")).all())
            for table in (
                "shopping_accounts",
                "shopping_contacts",
                "shopping_submissions",
            )
        )
        for value in [
            MAIL["recipient"],
            MAIL["body"],
            MAIL["subject"],
            KEY,
            "fictional-password",
        ]:
            assert value not in all_rows


def test_offline_owner_controls_need_no_browser_or_live_mailbox(mailbox, capsys):
    from app.shopping_admin import main

    client, provider, settings, sessions, _ = mailbox
    bind(client)
    first = preview(client)
    assert approve(client, first).json()["status"] == "submitted"
    mail = {**MAIL, "source_id": str(uuid4())}
    fresh = preview(client, mail)
    reads = provider.connected

    def command(*args):
        return main(list(args), config=settings, sessions=sessions)

    assert command("status") == 0
    raw = capsys.readouterr().out
    for secret in (
        KEY,
        MAIL["recipient"],
        MAIL["body"],
        MAIL["subject"],
        "fictional-password",
        ACCOUNT["address"],
    ):
        assert secret not in raw
    data = json.loads(raw)
    assert data["purchase_id"] == ACCOUNT["purchase_id"]
    assert {row["status"] for row in data["receipts"]} == {"submitted", "prepared"}
    assert command("pause") == 0
    assert approve(client, fresh, mail).status_code == 409
    assert client.post("/shopping/status", json=ACCOUNT).json()["phase"] == "paused"
    assert command("stop") == 0
    assert client.post("/shopping/status", json=ACCOUNT).json()["phase"] == "stopped"
    assert command("erase", "--confirm-purchase", ACCOUNT["purchase_id"]) == 1
    settings.shopping_enabled = False
    assert command("erase", "--confirm-purchase", str(uuid4())) == 1
    assert command("erase", "--confirm-purchase", ACCOUNT["purchase_id"]) == 0
    assert command("status") == 1
    assert provider.connected == reads
    assert len(provider.accepted) == 1


@pytest.mark.parametrize("action,phase", [("pause", "paused"), ("stop", "stopped")])
def test_outreach_must_be_active_to_request_a_new_preview(mailbox, action, phase):
    client, provider, _, _, fresh = mailbox
    bind(client)
    # No prior preview, pinned recipient, send, unseen mail or pending outcome.
    state = client.post("/shopping/control", json={**ACCOUNT, "action": action})
    assert state.json()["phase"] == phase
    reads = provider.connected
    restarted = fresh()
    answer = restarted.post("/shopping/prepare", json=MAIL)
    assert answer.status_code == 409
    assert answer.json() == {"detail": phase}
    assert restarted.post("/shopping/status", json=ACCOUNT).json() == state.json()
    assert provider.connected == reads
    assert not provider.calls


def test_discarding_a_preview_cannot_clear_a_possible_submission(mailbox):
    client, provider, _, _, fresh = mailbox
    bind(client)
    draft = preview(client)
    discard = {**ACCOUNT, "id": draft["id"], "decision": "discard"}
    assert (
        client.post("/shopping/resolve", json=discard).json()["status"] == "discarded"
    )
    ticket = preview(client)
    provider.problem = "timeout"
    receipt = approve(client, ticket).json()
    assert receipt["status"] == "unknown"
    restarted = fresh()
    lookup = {**ACCOUNT, "id": ticket["id"]}
    answer = restarted.post("/shopping/resolve", json={**lookup, "decision": "discard"})
    assert answer.status_code == 409
    assert answer.json() == {"detail": "stale_preview"}
    assert restarted.post("/shopping/receipt", json=lookup).json() == receipt
    retry = restarted.post("/shopping/prepare", json=MAIL)
    assert retry.status_code == 409
    assert retry.json() == {"detail": "unknown"}
    assert len(provider.calls) == len(provider.accepted) == 1


def test_contact_limit_applies_to_a_new_request_on_the_26th_dealer(mailbox):
    client, provider, _, _, fresh = mailbox
    bind(client)

    def contact(index):
        return {
            **MAIL,
            "listing_id": f"car-{index}",
            "recipient": f"sales{index}@dealer.example",
        }

    for index in range(1, 26):
        preview(client, contact(index))
    before = client.post("/shopping/status", json=ACCOUNT).json()
    assert set(before["pinned"]) == {f"car-{index}" for index in range(1, 26)}
    restarted = fresh()
    answer = restarted.post("/shopping/prepare", json=contact(26))
    assert answer.status_code == 409
    assert answer.json() == {"detail": "contact_limit"}
    assert restarted.post("/shopping/status", json=ACCOUNT).json() == before
    assert not provider.calls


def test_active_settled_history_cannot_be_erased(mailbox, capsys):
    from app.shopping_admin import main

    client, provider, settings, sessions, _ = mailbox
    bind(client)
    receipt = approve(client, preview(client)).json()
    assert receipt["status"] == "submitted"
    settings.shopping_enabled = False
    reads = provider.connected

    def command(*args):
        return main(list(args), config=settings, sessions=sessions)

    erase = ("erase", "--confirm-purchase", ACCOUNT["purchase_id"])
    assert command(*erase) == 1
    assert "End outreach" in capsys.readouterr().err
    assert command("status") == 0
    saved = json.loads(capsys.readouterr().out)
    assert saved["phase"] == "active"
    assert [row["id"] for row in saved["receipts"]] == [receipt["id"]]
    assert command("stop") == 0
    assert command(*erase) == 0
    assert command("status") == 1
    assert provider.connected == reads
    assert len(provider.calls) == 1


def test_erasure_cannot_clear_a_live_or_unconfirmed_delivery(mailbox):
    from app.shopping_admin import main

    client, provider, settings, sessions, _ = mailbox
    bind(client)
    provider.problem = "timeout"
    ticket = preview(client)
    assert approve(client, ticket).json()["status"] == "unknown"
    settings.shopping_enabled = False

    def command(*args):
        return main(list(args), config=settings, sessions=sessions)

    erase = ("erase", "--confirm-purchase", ACCOUNT["purchase_id"])
    assert command(*erase) == 1
    assert command("stop") == 0
    assert command(*erase) == 1
    assert command("verify", ticket["id"], "sent") == 1
    assert command("verify", ticket["id"], "sent", "--checked-with-provider") == 0
    assert command("verify", ticket["id"], "not-sent", "--checked-with-provider") == 1
    assert command(*erase) == 0
    assert len(provider.accepted) == 1


def test_stop_before_first_request_blocks_the_address_across_cars(mailbox):
    client, provider, _, _, fresh = mailbox
    bind(client)
    stop = {
        **ACCOUNT,
        "action": "close",
        "listing_id": "car-1",
        "recipient": MAIL["recipient"],
    }
    for _ in range(2):
        result = fresh().post("/shopping/control", json=stop)
        assert result.status_code == 200, result.text
        assert result.json()["closed"] == ["car-1"]
        assert MAIL["recipient"] not in result.text
    other = {**MAIL, "listing_id": "second", "recipient": MAIL["recipient"].upper()}
    assert client.post("/shopping/prepare", json=other).status_code == 409
    assert client.post("/shopping/prepare", json=MAIL).status_code == 409
    assert (
        client.post("/shopping/control", json={**stop, "action": "pause"}).status_code
        == 422
    )
    assert not provider.calls


def test_stop_on_readded_car_closes_original_and_keeps_other_mail_active(mailbox):
    client, provider, _, _, fresh = mailbox
    bind(client)
    sent = preview(client)
    assert approve(client, sent).is_success
    follow_up = {**MAIL, "source_id": str(uuid4())}
    prepared = preview(client, follow_up)
    second = {**MAIL, "listing_id": "qt-19", "recipient": MAIL["recipient"].upper()}
    east = {**MAIL, "listing_id": "east", "recipient": "east@dealer.example"}
    unaffected = preview(client, east)
    assert client.post("/shopping/prepare", json=second).status_code == 409

    stop = {
        **ACCOUNT,
        "action": "close",
        "listing_id": second["listing_id"],
        "recipient": second["recipient"],
    }
    for _ in range(2):
        result = fresh().post("/shopping/control", json=stop)
        assert result.status_code == 200, result.text
        assert set(result.json()["closed"]) == {"car-1", "qt-19"}
        assert "dealer.example" not in result.text.lower()
    restarted = fresh()
    status = restarted.post("/shopping/status", json=ACCOUNT).json()
    assert set(status["closed"]) == {"car-1", "qt-19"}
    assert {row["id"] for row in status["receipts"]} == {sent["id"], unaffected["id"]}
    assert approve(restarted, prepared, follow_up).status_code == 409
    for mail in [MAIL, second, {**second, "recipient": "other@dealer.example"}]:
        assert restarted.post("/shopping/prepare", json=mail).status_code == 409
    assert restarted.post("/shopping/check", json=ACCOUNT).is_success
    assert approve(restarted, unaffected, east).is_success
    assert [mail.listing_id for mail in provider.accepted] == ["car-1", "east"]


def test_stop_for_readded_address_does_not_consume_a_delivery_receipt(mailbox):
    client, provider, _, _, fresh = mailbox
    bind(client)
    provider.problem = "timeout"
    ticket = preview(client)
    assert approve(client, ticket).json()["status"] == "unknown"
    close = {
        **ACCOUNT,
        "action": "close",
        "listing_id": "readded",
        "recipient": MAIL["recipient"],
    }
    assert client.post("/shopping/control", json=close).is_success
    status = fresh().post("/shopping/status", json=ACCOUNT).json()
    assert status["receipts"][0]["status"] == "unknown"
    assert approve(client, ticket).status_code == 409
    assert len(provider.calls) == 1


def test_full_contact_list_cannot_prevent_a_stop_or_admit_another_address(mailbox):
    client, provider, _, _, fresh = mailbox
    bind(client)
    ticket = preview(client)
    for index in range(24):
        preview(
            client,
            {
                **MAIL,
                "listing_id": f"other-{index}",
                "recipient": f"seller-{index}@dealer.example",
            },
        )
    close = {
        **ACCOUNT,
        "action": "close",
        "listing_id": "readded",
        "recipient": MAIL["recipient"],
    }
    response = client.post("/shopping/control", json=close)
    assert response.is_success
    assert set(response.json()["closed"]) >= {"car-1", "readded"}
    assert len(response.json()["pinned"]) == 25
    restarted = fresh()
    assert approve(restarted, ticket).status_code == 409
    newer = {**MAIL, "listing_id": "extra", "recipient": "extra@dealer.example"}
    assert restarted.post("/shopping/prepare", json=newer).status_code == 409
    assert restarted.post("/shopping/check", json=ACCOUNT).is_success
    assert not provider.calls


def test_stop_does_not_silently_change_a_pinned_recipient(mailbox):
    client, _, *_ = mailbox
    bind(client)
    ticket = preview(client)
    close = {**ACCOUNT, "action": "close", "listing_id": MAIL["listing_id"]}
    changed = {**close, "recipient": "someone-else@dealer.example"}
    assert client.post("/shopping/control", json=changed).status_code == 409
    assert (
        client.post(
            "/shopping/control", json={**close, "recipient": MAIL["recipient"]}
        ).status_code
        == 200
    )
    assert approve(client, ticket).status_code == 409


def test_new_proposal_new_mail_and_pause_all_revoke_approval(mailbox):
    client, provider, *_ = mailbox
    bind(client)
    original = preview(client)
    replacement = preview(client)
    assert approve(client, original).status_code == 409
    provider.position = Cursor(validity=10, uid=47)
    assert approve(client, replacement).status_code == 409
    assert not provider.calls
    assert client.post(
        "/shopping/check", json={**ACCOUNT, "cursor": POSITION}
    ).is_success
    assert client.post("/shopping/prepare", json=MAIL).status_code == 409
    current = {**MAIL, "cursor": {"validity": 10, "uid": 47}}
    draft = preview(client, current)
    for step in ("pause", "resume"):
        assert client.post(
            "/shopping/control", json={**ACCOUNT, "action": step}
        ).is_success
        assert approve(client, draft, current).status_code == 409
    draft = preview(client, current)
    assert client.post(
        "/shopping/control", json={**ACCOUNT, "action": "close", "listing_id": "car-1"}
    ).is_success
    assert approve(client, draft, current).status_code == 409
    assert client.post("/shopping/prepare", json=current).status_code == 409
    assert not provider.calls
    other = {**current, "recipient": "other@dealer.example", "listing_id": "car-2"}
    draft = preview(client, other)
    assert client.post(
        "/shopping/control", json={**ACCOUNT, "action": "stop"}
    ).is_success
    assert approve(client, draft, other).status_code == 409
    assert (
        client.post(
            "/shopping/control", json={**ACCOUNT, "action": "resume"}
        ).status_code
        == 409
    )
    assert not provider.calls


@pytest.mark.parametrize("problem", ["timeout", "other", "refused"])
def test_uncertainty_holds_the_whole_contact_until_a_human_verifies(mailbox, problem):
    client, provider, _, _, fresh = mailbox
    bind(client)
    provider.problem = problem
    ticket = preview(client)
    result = approve(client, ticket)
    assert result.status_code == 200
    assert "sensitive" not in result.text
    assert approve(client, ticket).status_code == 409
    other = {**MAIL, "source_id": str(uuid4())}
    if problem == "refused":
        assert result.json()["status"] == "refused"
        assert not provider.accepted
        assert preview(client)["id"] != ticket["id"]
    else:
        assert result.json()["status"] == "unknown"
        assert len(provider.accepted) == 1
        for payload in [MAIL, other, {**other, "listing_id": "new"}]:
            assert fresh().post("/shopping/prepare", json=payload).status_code == 409
        decision = {**ACCOUNT, "id": ticket["id"], "decision": "verified_sent"}
        assert (
            fresh().post("/shopping/resolve", json=decision).json()["status"]
            == "verified_sent"
        )
        assert client.post("/shopping/resolve", json=decision).status_code == 409
        assert client.post("/shopping/prepare", json=MAIL).status_code == 409
        assert preview(client, other)
    assert len(provider.calls) == 1


def test_reload_can_distinguish_no_approval_from_a_lost_acknowledgement(mailbox):
    client, provider, _, sessions, fresh = mailbox
    bind(client)
    draft = preview(client)
    lookup = {**ACCOUNT, "id": draft["id"]}
    assert fresh().post("/shopping/receipt", json=lookup).json()["status"] == "prepared"
    assert client.post(
        "/shopping/control", json={**ACCOUNT, "action": "pause"}
    ).is_success
    assert (
        fresh().post("/shopping/receipt", json=lookup).json()["status"] == "discarded"
    )
    assert approve(client, draft).status_code == 409
    assert client.post(
        "/shopping/control", json={**ACCOUNT, "action": "resume"}
    ).is_success
    next_draft = preview(client)
    lookup["id"] = next_draft["id"]
    # The process died between committing the claim and recording its result.
    with sessions() as session:
        session.execute(
            text(
                "UPDATE shopping_submissions SET status = 'submitting' WHERE id = :id"
            ),
            {"id": lookup["id"]},
        )
        session.commit()
    decision = {**lookup, "decision": "verified_not_sent"}
    assert fresh().post("/shopping/resolve", json=decision).status_code == 409
    assert fresh().post("/shopping/prepare", json=MAIL).status_code == 409
    with sessions() as session:
        session.execute(text("UPDATE shopping_submissions SET updated_at = 0"))
        session.commit()
    assert (
        fresh().post("/shopping/resolve", json=decision).json()["status"]
        == "verified_not_sent"
    )
    assert approve(client, next_draft).status_code == 409
    assert preview(fresh())["id"] != next_draft["id"]
    assert not provider.calls


def test_a_ticket_expires_before_the_comparison_day_changes(mailbox, monkeypatch):
    client, provider, *_ = mailbox
    bind(client)
    midnight = 22_000 * 86_400
    monkeypatch.setattr("app.services.shopping.time", lambda: midnight - 90)
    old = preview(client)
    assert old["expires_at"] == midnight

    monkeypatch.setattr("app.services.shopping.time", lambda: midnight)
    assert approve(client, old).status_code == 409
    assert not provider.calls
    fresh = preview(client)
    assert fresh["expires_at"] == midnight + 600
    assert approve(client, fresh).is_success
    assert len(provider.accepted) == 1


def test_a_new_day_during_the_imap_recheck_cancels_approval(mailbox, monkeypatch):
    client, provider, *_ = mailbox
    bind(client)
    midnight = 22_000 * 86_400
    monkeypatch.setattr("app.services.shopping.time", lambda: midnight - 1)
    old = preview(client)

    def next_day():
        monkeypatch.setattr("app.services.shopping.time", lambda: midnight)
        return provider.position

    monkeypatch.setattr(provider, "head", next_day)
    assert approve(client, old).status_code == 409
    assert not provider.calls


def test_expired_or_abandoned_tickets_do_not_authorize_delivery(mailbox):
    client, provider, _, sessions, _ = mailbox
    bind(client)
    draft = preview(client)
    with sessions() as session:
        session.execute(text("UPDATE shopping_submissions SET expires_at = 0"))
        session.commit()
    assert approve(client, draft).status_code == 409
    draft = preview(client)
    cancel = {**ACCOUNT, "id": draft["id"], "decision": "discard"}
    assert client.post("/shopping/resolve", json=cancel).is_success
    assert approve(client, draft).status_code == 409
    assert not provider.calls


def test_only_listing_ids_identify_pinned_contacts_even_after_discard(mailbox):
    client, provider, *_ = mailbox
    bind(client)
    assert client.post("/shopping/status", json=ACCOUNT).json()["pinned"] == []
    ticket = preview(client)
    decision = {**ACCOUNT, "id": ticket["id"], "decision": "discard"}
    assert client.post("/shopping/resolve", json=decision).is_success
    status = client.post("/shopping/status", json=ACCOUNT)
    assert status.json()["pinned"] == [MAIL["listing_id"]]
    assert not status.json()["receipts"]
    assert MAIL["recipient"] not in status.text
    assert not provider.calls


def test_pin_the_destination_limit_rounds_and_never_accept_a_reused_source(mailbox):
    client, provider, *_ = mailbox
    bind(client)
    assert approve(client, preview(client)).is_success
    for patch in [{"recipient": "new@dealer.example"}, {"listing_id": "new"}]:
        mail = {**MAIL, **patch, "source_id": str(uuid4())}
        assert client.post("/shopping/prepare", json=mail).status_code == 409
    for _ in range(2):
        mail = {**MAIL, "source_id": str(uuid4()), "in_reply_to": "<real@shop.example>"}
        assert approve(client, preview(client, mail), mail).is_success
        assert client.post("/shopping/prepare", json=mail).status_code == 409
    blocked = {**MAIL, "source_id": str(uuid4())}
    assert client.post("/shopping/prepare", json=blocked).status_code == 409
    assert len(provider.accepted) == 3
    status = client.post("/shopping/status", json=ACCOUNT)
    assert "Please confirm" not in json.dumps(status.json())


def test_missing_pairing_is_distinct_from_another_purchase_and_never_repairs_itself(
    mailbox,
):
    client, provider, *_ = mailbox
    for endpoint in ("status", "check", "prepare", "control"):
        data = MAIL if endpoint == "prepare" else ACCOUNT
        if endpoint == "control":
            data = {**ACCOUNT, "action": "pause"}
        response = client.post(f"/shopping/{endpoint}", json=data)
        assert response.status_code == 409
        assert response.json() == {"detail": "pairing_missing"}
    assert provider.connected == 0
    bind(client)
    other = {**ACCOUNT, "purchase_id": str(uuid4())}
    for endpoint in ("connect", "status", "check"):
        response = client.post(f"/shopping/{endpoint}", json=other)
        assert response.status_code == 409
        assert response.json() == {"detail": "purchase_mismatch"}


def test_doctor_flags_an_unsupported_mail_password_without_echoing_it(mailbox, capsys):
    from pydantic import SecretStr

    from app.shopping_admin import main

    client, provider, settings, _, _ = mailbox
    settings.shopping_password = SecretStr("fictional-ä-private")
    assert main(["doctor"], config=settings) == 1
    output = capsys.readouterr()
    assert "fictional" not in output.out + output.err
    issues = json.loads(output.out)["issues"]
    assert "ASCII" in issues["OTD_SHOPPING_PASSWORD"]
    assert client.get("/shopping/capabilities").json() == {"enabled": False}
    assert not provider.connected


@pytest.mark.parametrize("fault", ["check", "approve", "mail_changed", "index_reset"])
def test_failed_check_revokes_open_previews_until_a_fresh_check_and_approval(
    mailbox,
    fault,
):
    from app.providers.shopping import MailboxChanged

    client, provider, _, _, fresh = mailbox
    bind(client)
    ticket = preview(client)
    east = {**MAIL, "listing_id": "east", "recipient": "east@dealer.example"}
    other = preview(client, east)
    if fault in {"check", "approve"}:
        provider.problem = "read"
    if fault == "mail_changed":
        provider.position = Cursor(validity=10, uid=47)
    read = provider.read
    if fault == "index_reset":

        def reset(_):
            raise MailboxChanged

        provider.read = reset
    if fault in {"approve", "mail_changed"}:
        response = approve(client, ticket)
    else:
        response = client.post("/shopping/check", json={**ACCOUNT, "cursor": POSITION})
    assert response.status_code == (502 if fault in {"check", "approve"} else 409)

    # Reconnection alone is insufficient even when the server now reports
    # exactly the position in both outstanding previews.
    provider.problem = None
    provider.read = read
    provider.position = Cursor(**POSITION)
    restarted = fresh()
    for item in (ticket, other):
        query = {**ACCOUNT, "id": item["id"]}
        state = restarted.post("/shopping/receipt", json=query).json()["status"]
        assert state == "discarded"
    assert restarted.post("/shopping/prepare", json=MAIL).json() == {
        "detail": "check_mail"
    }
    assert approve(restarted, ticket).status_code == 409
    assert not provider.calls
    bind(restarted)
    assert approve(restarted, ticket).status_code == 409
    assert approve(restarted, other, east).status_code == 409
    assert approve(restarted, preview(restarted)).json()["status"] == "submitted"
    assert len(provider.calls) == 1


def test_a_late_failure_cannot_cancel_a_newer_approval(mailbox):
    client, provider, _, _, fresh = mailbox
    bind(client)
    ticket = preview(client)
    head = provider.head
    next_client = fresh()
    newer = []

    def replaced_while_waiting():
        provider.head = head
        newer.append(preview(next_client))
        raise TimeoutError("private provider details")

    provider.head = replaced_while_waiting
    assert approve(client, ticket).status_code == 502
    assert approve(next_client, newer[0]).json()["status"] == "submitted"
    assert len(provider.calls) == 1
