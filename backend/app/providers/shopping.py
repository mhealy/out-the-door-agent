"""Dedicated shopping mailbox. Never used by the demo or AI tools."""

from typing import Protocol

from app.domain.shopping import Cursor, Letter, MailPage


class MailRefused(Exception):
    """Provider explicitly rejected the envelope or SMTP never reached DATA."""


class MailboxChanged(Exception):
    """UID validity changed. The account must be checked from the beginning."""


class Mailbox(Protocol):
    def head(self) -> Cursor: ...
    def read(self, cursor: Cursor | None) -> MailPage: ...
    def submit(self, mail: Letter, message_id: str) -> None: ...
