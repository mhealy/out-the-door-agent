"""Send the synthetic three-message practice packet to a local invitation.

Install the optional assistant extra first. This uses the official MCP client
without a model, mailbox, or any purchase information. No real dealer contact.
"""

import asyncio
import json
import re
from pathlib import Path

from mcp import Client


async def propose(code: str) -> int:
    packet = json.loads(Path(__file__).with_name("assistant-update.json").read_text())
    async with Client(
        "http://127.0.0.1:8189/mcp", read_timeout_seconds=10
    ) as client:
        result = await client.call_tool(
            "stage_inbox_update",
            {"invitation": code, "messages": packet["messages"]},
        )
    receipt = result.structured_content
    if result.is_error or not receipt or receipt["status"] != "awaiting_review":
        raise SystemExit("Check the open tab. If necessary, create a new invitation.")
    return receipt["count"]


if __name__ == "__main__":
    code = input("Enter only the 24-character invitation code from the tab > ").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{24}", code):
        raise SystemExit("Use the code only. No message text is needed.")
    try:
        count = asyncio.run(propose(code))
    except Exception:
        raise SystemExit("Check that the local helper is running with --inbox.") from None
    print(f"{count} replies await review. Check the open OutTheDoor tab.")
