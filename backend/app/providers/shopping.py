"""Dedicated shopping mailbox. Never used by the demo or AI tools."""

from typing import Protocol

from app.domain.shopping import Cursor, Letter, MailItem, MailPage


class MailRefused(Exception):
    """Provider explicitly rejected the envelope or SMTP never reached DATA."""


class MailboxChanged(Exception):
    """UID validity changed. The account must be checked from the beginning."""


class Mailbox(Protocol):
    def head(self) -> Cursor: ...
    def read(self, cursor: Cursor | None) -> MailPage: ...
    def reopen(self, position: Cursor) -> MailItem: ...
    def read_incomplete(self, position: Cursor, header_key: str) -> MailItem: ...
    def read_large(self, position: Cursor, size: int, header_key: str) -> MailItem: ...
    def submit(self, mail: Letter, message_id: str) -> None: ...
