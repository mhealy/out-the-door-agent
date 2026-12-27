"""Browser side of the local MCP handoff. Never included in app.main."""

import asyncio
import json
import re
from dataclasses import asdict

from starlette.applications import Starlette
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from app.services.assistant_exchange import Exchange, Unavailable

HOST = "127.0.0.1"
PORT = 8189
NO_STORE = {"Cache-Control": "no-store"}


def browser_origin(value: str) -> str:
    match = re.fullmatch(r"http://(?:localhost|127\.0\.0\.1):([1-9]\d{3,4})", value)
    if not match or not 1024 <= int(match[1]) <= 65535 or int(match[1]) == PORT:
        raise ValueError("Use the local OutTheDoor origin, e.g. http://127.0.0.1:5173")
    return value


def browser_routes(exchange: Exchange, origin: str) -> CORSMiddleware:
    browser_origin(origin)
    timers: dict[str, asyncio.TimerHandle] = {}

    def discard(receiver: str) -> None:
        exchange.close(receiver)
        if timer := timers.pop(receiver, None):
            timer.cancel()

    async def handoff(request: Request) -> Response:
        def empty(status: int) -> Response:
            return Response(status_code=status, headers=NO_STORE)

        if request.headers.getlist("origin") != [origin] or request.headers.getlist(
            "host"
        ) != [f"{HOST}:{PORT}"]:
            return empty(403)
        if (
            request.headers.get("content-type", "").split(";")[0].strip().lower()
            != "application/json"
        ):
            return empty(415)
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > 512:
                return empty(413)
            raw.extend(chunk)
        try:
            data = json.loads(raw)
        except (ValueError, UnicodeError):
            return empty(400)
        action = request.path_params["action"]
        if action == "open":
            if data != {}:
                return empty(400)
            try:
                ticket = exchange.invite()
            except Unavailable:
                return empty(429)
            # Drop abandoned transfers even if the browser stops polling or
            # closes without telling us. Reads also enforce the deadline.
            timers[ticket.receiver] = asyncio.get_running_loop().call_later(
                ticket.seconds, discard, ticket.receiver
            )
            return JSONResponse(asdict(ticket), headers=NO_STORE)
        if action not in ("close", "collect"):
            return empty(404)
        if not isinstance(data, dict) or set(data) != {"receiver"}:
            return empty(400)
        receiver = data["receiver"]
        if not isinstance(receiver, str) or not re.fullmatch(
            r"[A-Za-z0-9_-]{43}", receiver
        ):
            return empty(400)
        if action == "close":
            discard(receiver)
            return empty(204)
        try:
            batch = exchange.collect(receiver)
        except Unavailable:
            return empty(410)
        if batch is None:
            return JSONResponse({"status": "waiting"}, headers=NO_STORE)
        return JSONResponse(
            {"status": "ready", "update": batch.model_dump(mode="json")},
            headers=NO_STORE,
        )

    # CORS lets the selected development tab read our responses. The explicit
    # Origin and Host checks above apply to the actual POST as well.
    app = Starlette(routes=[Route("/{action}", handoff, methods=["POST"])])
    return CORSMiddleware(app, allow_origins=[origin], allow_methods=["POST"])
