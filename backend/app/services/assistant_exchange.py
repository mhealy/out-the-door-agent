"""Bounded, short-lived handoff for an explicitly enabled local MCP server.

The assistant knows only the sender code. The receiving browser keeps a
different capability in memory. No purchase, user, model or mailbox access.
"""

from collections.abc import Callable
from dataclasses import dataclass
from secrets import token_urlsafe
from threading import Lock
from time import monotonic

from app.domain.inbox import InboxUpdate


class Unavailable(Exception):
    """No invitation, expired, occupied or already closed."""


@dataclass(frozen=True, repr=False, slots=True)
class Invitation:
    sender: str
    receiver: str
    seconds: int = 300


@dataclass(repr=False, slots=True)
class _Pending:
    sender: str
    deadline: float
    batch: InboxUpdate | None = None


class Exchange:
    def __init__(self, clock: Callable[[], float] = monotonic) -> None:
        self._clock = clock
        self._waiting: dict[str, _Pending] = {}
        self._lock = Lock()

    def _expire(self) -> None:
        now = self._clock()
        self._waiting = {
            key: item for key, item in self._waiting.items() if item.deadline > now
        }

    def invite(self) -> Invitation:
        with self._lock:
            self._expire()
            if len(self._waiting) >= 8:
                raise Unavailable
            ticket = Invitation(sender=token_urlsafe(18), receiver=token_urlsafe(32))
            self._waiting[ticket.receiver] = _Pending(
                ticket.sender, self._clock() + ticket.seconds
            )
            return ticket

    def stage(self, sender: str, packet: InboxUpdate) -> None:
        with self._lock:
            self._expire()
            for slot in self._waiting.values():
                if slot.sender == sender and slot.batch is None:
                    slot.batch = packet.model_copy(deep=True)
                    return
            raise Unavailable

    def collect(self, receiver: str) -> InboxUpdate | None:
        # Retain the proposal for retry if the response is lost. Close on
        # browser acknowledgement, cancellation or expiry, never on polling.
        with self._lock:
            self._expire()
            if receiver not in self._waiting:
                raise Unavailable
            batch = self._waiting[receiver].batch
            return batch.model_copy(deep=True) if batch else None

    def close(self, receiver: str) -> None:
        with self._lock:
            self._waiting.pop(receiver, None)
