"""A buyer starts a local invitation. The MCP client can only leave evidence."""

import pytest
from starlette.testclient import TestClient

pytest.importorskip("mcp", reason="Install the assistant extra for MCP")

HOST = "http://127.0.0.1:8189"
WEB = "http://127.0.0.1:5173"
POST = {"Origin": WEB, "Content-Type": "application/json"}
MCP = {
    "Accept": "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-11-25",
}
REPLIES = [
    "Stock #PS415. Cash total $29,500.",
    "This replaces that offer. New total $30,500.",
]


def rpc(client, method, params):
    result = client.post(
        "/mcp",
        headers=MCP,
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": method,
            "params": params,
        },
    )
    assert result.status_code == 200
    return result.json()["result"]


def stage(client, sender, messages):
    return rpc(
        client,
        "tools/call",
        {
            "name": "stage_inbox_update",
            "arguments": {"invitation": sender, "messages": messages},
        },
    )


def connect():
    from app.assistant import inbox_app

    return TestClient(inbox_app(WEB), base_url=HOST)


def test_local_inbox_is_opt_in_and_independent_from_the_original_tools():
    from app.assistant import http_app
    from app.main import app

    with connect() as local:
        tools = {row["name"]: row for row in rpc(local, "tools/list", {})["tools"]}
        assert set(tools) == {
            "check_dealer_reply",
            "prepare_inbox_update",
            "stage_inbox_update",
        }
        hints = tools["stage_inbox_update"]["annotations"]
        assert not hints["readOnlyHint"] and not hints["destructiveHint"]
        assert set(tools["stage_inbox_update"]["inputSchema"]["properties"]) == {
            "invitation",
            "messages",
        }
    with TestClient(http_app(), base_url=HOST) as client:
        assert client.post("/handoff/open", headers=POST, json={}).status_code == 404
        assert {tool["name"] for tool in rpc(client, "tools/list", {})["tools"]} == {
            "check_dealer_reply",
            "prepare_inbox_update",
        }
    assert not any(
        route.path.startswith(("/mcp", "/handoff"))
        for route in app.routes
        if hasattr(route, "path")
    )


def test_exact_browser_origin_and_short_receiver_only_requests():
    with connect() as client:
        cors = client.options(
            "/handoff/open",
            headers={
                "Origin": WEB,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert cors.headers["access-control-allow-origin"] == WEB
        assert "access-control-allow-credentials" not in cors.headers
        for origin in (
            "null",
            WEB + "0",
            "http://localhost:5173",
            "https://example.test",
            "",
        ):
            request = client.post("/handoff/open", headers={"Origin": origin}, json={})
            assert request.status_code == 403
            assert "access-control-allow-origin" not in request.headers
        assert client.post(
            "/handoff/open", headers={**POST, "Host": "example.test"}, json={}
        ).status_code in {400, 403}
        assert client.get("/handoff/open", headers=POST).status_code == 405
        assert (
            client.post(
                "/handoff/open", headers={"Origin": WEB}, content="{}"
            ).status_code
            == 415
        )
        for body in ("{", "null", '{"sender":"a"}', '{"account":"XY"}', "[]", "1"):
            assert (
                client.post("/handoff/open", headers=POST, content=body).status_code
                == 400
            )
        assert (
            client.post("/handoff/open", headers=POST, content=" " * 513).status_code
            == 413
        )


def test_assistant_stages_one_batch_without_receiving_the_handling_key_or_a_saved_offer(
    caplog,
):
    with connect() as client:
        opened = client.post("/handoff/open", headers=POST, json={})
        assert opened.status_code == 200
        assert opened.headers["cache-control"] == "no-store"
        data = opened.json()
        assert set(data) == {"sender", "receiver", "seconds"} and data["seconds"] == 300
        receipt = {"receiver": data["receiver"]}
        assert client.post("/handoff/collect", headers=POST, json=receipt).json() == {
            "status": "waiting"
        }
        response = stage(client, data["sender"], REPLIES)
        assert not response.get("isError")
        assert response["structuredContent"] == {
            "status": "awaiting_review",
            "count": 2,
        }
        assert REPLIES[0] not in str(response)
        assert data["receiver"] not in str(response)
        assert (
            stage(client, data["sender"], ["Another dealer."])["structuredContent"][
                "status"
            ]
            == "unavailable"
        )
        # Only the private browser capability reads staged words.
        rejected = client.post(
            "/handoff/collect", headers=POST, json={"receiver": data["sender"]}
        )
        assert rejected.status_code in {400, 410}
        assert REPLIES[0] not in rejected.text
        local = client.post("/handoff/collect", headers=POST, json=receipt)
        assert local.headers["cache-control"] == "no-store"
        assert local.json() == {
            "status": "ready",
            "update": {
                "format": "out-the-door-inbox",
                "version": 1,
                "messages": REPLIES,
            },
        }
        assert (
            client.post("/handoff/close", headers=POST, json=receipt).status_code == 204
        )
        assert (
            client.post("/handoff/collect", headers=POST, json=receipt).status_code
            == 410
        )
    assert all(
        item not in caplog.text for item in (*REPLIES, data["receiver"], data["sender"])
    )


def test_invalid_delivery_never_fills_a_slot_and_cancellation_blocks_late_arrivals():
    with connect() as client:
        invitation = client.post("/handoff/open", headers=POST, json={}).json()
        for messages in (["   "], ["Untrusted\u202edata"], ["📎" * 10_001]):
            result = stage(client, invitation["sender"], messages)
            assert result["structuredContent"]["status"] == "invalid"
        assert (
            client.post(
                "/handoff/close",
                headers=POST,
                json={"receiver": invitation["receiver"]},
            ).status_code
            == 204
        )
        assert (
            stage(client, invitation["sender"], REPLIES)["structuredContent"]["status"]
            == "unavailable"
        )


def test_cli_requires_an_explicit_loopback_browser_origin(monkeypatch):
    from app import assistant

    commands = []
    monkeypatch.setattr(assistant, "run_inbox", lambda origin: commands.append(origin))
    assistant.main(["--inbox", WEB])
    assistant.main(["--inbox", "http://localhost:5200"])
    for bad in (
        "*",
        "https://example.test",
        WEB + "/account",
        WEB + "/",
        "http://127.0.0.1:99999",
        "http://0.0.0.0:5173",
        HOST,
        "http://localhost",
    ):
        with pytest.raises(SystemExit):
            assistant.main(["--inbox", bad])
    with pytest.raises(SystemExit):
        assistant.main(["--http", "--inbox", WEB])
    assert commands == [WEB, "http://localhost:5200"]
