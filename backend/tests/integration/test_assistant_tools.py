"""Exercise the optional assistant transport through the official MCP client."""

import sys
from pathlib import Path

import pytest

mcp = pytest.importorskip(
    "mcp", reason="Install the assistant extra for the MCP transport"
)
BACKEND = Path(__file__).resolve().parents[2]

QUOTE = (
    "Selling price $28,000. Doc fee $250. Tax, title and registration $1,850. "
    "No required add-ons. No trade or financing required. OTD $30,100."
)


async def test_assistant_client_can_check_and_prepare_but_cannot_access_the_garage(
    tmp_path,
):
    # Run with a clean working directory, no application database or model key.
    process = mcp.StdioServerParameters(
        command=sys.executable,
        args=["-m", "app.assistant"],
        env={
            "PYTHONPATH": str(BACKEND),
            "OTD_OPENAI_API_KEY": "",
            "OPENAI_API_KEY": "",
        },
        cwd=str(tmp_path),
    )
    async with mcp.Client(process, read_timeout_seconds=10) as client:
        tools = {t.name: t for t in (await client.list_tools()).tools}
        assert set(tools) == {"check_dealer_reply", "prepare_inbox_update"}
        for tool in tools.values():
            hints = tool.annotations.model_dump(by_alias=True)
            assert hints["readOnlyHint"] and hints["idempotentHint"]
            assert not hints["openWorldHint"] and not hints["destructiveHint"]
        check = await client.call_tool("check_dealer_reply", {"message": QUOTE})
        assert not check.is_error
        assert check.structured_content["written_total_usd"] == "30100.00"
        assert check.structured_content["outcome"] == "review_needed"
        declined = await client.call_tool(
            "check_dealer_reply", {"message": QUOTE + " Sorry, already sold."}
        )
        assert "unconfirmed" in declined.structured_content["blockers"]
        assert declined.structured_content["written_total_usd"] is None
        texts = [QUOTE, "Dealer says: please ask before arriving. It’s a new quote."]
        prepared = await client.call_tool("prepare_inbox_update", {"messages": texts})
        assert not prepared.is_error
        assert prepared.structured_content == {
            "format": "out-the-door-inbox",
            "version": 1,
            "messages": texts,
        }
        for messages in ([], ["  "], [QUOTE] * 9, ["0" * 20_001], [{"reviewed": True}]):
            invalid = await client.call_tool(
                "prepare_inbox_update", {"messages": messages}
            )
            assert invalid.is_error and not invalid.structured_content
        assert (await client.call_tool("send_message", {})).is_error
    assert not list(tmp_path.iterdir())


def test_http_is_explicit_local_stateless_and_speaks_streamable_mcp(monkeypatch):
    from starlette.testclient import TestClient

    from app import assistant

    calls = []
    monkeypatch.setattr(assistant, "run_http", lambda: calls.append("http"))
    monkeypatch.setattr(
        assistant.server, "run", lambda transport: calls.append(transport)
    )
    assistant.main([])
    assistant.main(["--http"])
    assert calls == ["stdio", "http"]

    headers = {"Accept": "application/json, text/event-stream"}
    with TestClient(
        assistant.http_app(), base_url="http://127.0.0.1:8179", headers=headers
    ) as client:
        init = client.post(
            "/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-11-25",
                    "capabilities": {},
                    "clientInfo": {"name": "buyer-test", "version": "0.1"},
                },
            },
        )
        assert init.status_code == 200
        assert "mcp-session-id" not in init.headers
        info = init.json()["result"]
        assert info["serverInfo"]["name"] == "OutTheDoor"
        call = client.post(
            "/mcp",
            headers={"MCP-Protocol-Version": info["protocolVersion"]},
            json={
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {
                    "name": "check_dealer_reply",
                    "arguments": {"message": QUOTE},
                },
            },
        )
        assert (
            call.json()["result"]["structuredContent"]["written_total_usd"]
            == "30100.00"
        )
        assert client.get("/docs").status_code == 404


def test_example_inbox_matches_official_tool_output():
    import json

    from app.assistant import prepare_inbox_update

    packet = json.loads(
        (BACKEND.parent / "demo/inbox/assistant-update.json").read_text()
    )
    assert prepare_inbox_update(packet["messages"]).model_dump(mode="json") == packet
