"""Dedicated shopping mailbox. Never used by the demo or AI tools."""

import socket
import ssl
from typing import Protocol

from app.domain.shopping import Cursor, Letter, MailItem, MailPage


class SignInRefused(Exception):
    """The server replied to LOGIN but did not allow access."""


class InboxRefused(Exception):
    """Sign-in succeeded but the provider refused read-only INBOX access."""


def access_problem(error: Exception) -> str:
    """Map failures to fixed guidance. Never forward provider text to the buyer."""
    if isinstance(error, SignInRefused):
        return "mail_sign_in"
    if isinstance(error, InboxRefused):
        return "mail_folder"
    if isinstance(error, socket.gaierror):
        return "mail_host"
    if isinstance(error, ConnectionRefusedError):
        return "mail_port"
    if isinstance(error, ssl.SSLCertVerificationError):
        return "mail_certificate"
    if isinstance(error, ssl.SSLError) and not isinstance(
        error, (ssl.SSLEOFError, ssl.SSLZeroReturnError)
    ):
        return "mail_tls"
    return "mail_unavailable"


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
