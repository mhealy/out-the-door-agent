"""The dedicated shopping mailbox, separate from all demo transports."""

import re
from datetime import datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    field_validator,
    model_validator,
)

# Accept simple individual addresses, not display names, groups or header text.
_DOMAIN = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
_ADDRESS = re.compile(
    rf"[a-zA-Z0-9_+'%-]+(?:\.[a-zA-Z0-9_+'%-]+)*@(?:{_DOMAIN}\.)+{_DOMAIN}"
)
_CONTROL = re.compile(
    r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]"
)
_PARENT = r"^<[A-Za-z0-9_+%./=-]+@[A-Za-z0-9.-]+>$"


def valid_address(value: str) -> bool:
    return (
        3 <= len(value) <= 254
        and len(value.partition("@")[0]) <= 64
        and bool(_ADDRESS.fullmatch(value))
    )


def valid_host(value: str) -> bool:
    return len(value) <= 253 and bool(
        re.fullmatch(rf"{_DOMAIN}(?:\.{_DOMAIN})*", value)
    )


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Account(Record):
    purchase_id: UUID
    address: str = Field(max_length=254)

    @field_validator("address")
    @classmethod
    def address_only(cls, value: str) -> str:
        if not valid_address(value):
            raise ValueError("Enter a single mailbox address.")
        return value


class Cursor(Record):
    validity: int = Field(strict=True, gt=0, le=4294967295)
    uid: int = Field(strict=True, ge=0, le=4294967295)


class CheckMail(Account):
    cursor: Cursor | None = None


class MessagePosition(Cursor):
    uid: int = Field(strict=True, gt=0, le=4294967295)


AUTO_READ_BYTES = 2_000_000
SELECTED_MAIL_BYTES = 8_000_000
MailKey = Annotated[str, Field(pattern=r"^[A-Za-z0-9+/]{43}=$")]


class ReopenMail(Account):
    position: MessagePosition
    file_key: MailKey


class ReadLarge(Account):
    position: MessagePosition
    size: int = Field(strict=True, gt=AUTO_READ_BYTES, le=SELECTED_MAIL_BYTES)
    header_key: MailKey


class RetryMail(Account):
    position: MessagePosition
    retry: Literal["incomplete"]
    header_key: MailKey


class MailHint(Record):
    """A way to locate an unread message, never proof of who sent it."""

    header_key: MailKey | None = None
    sender: str = ""
    subject: str = ""
    date: datetime | None = None


class LargeMail(MailHint):
    size: int = Field(gt=AUTO_READ_BYTES)


class IncompleteMail(MailHint):
    problem: Literal["unavailable", "incomplete"]


class MailItem(Record):
    uid: int
    # Parse MIME once in the browser for both file imports and IMAP.
    # No remote resources or attachments are opened by the app.
    raw: str | None
    large: LargeMail | None = None
    incomplete: IncompleteMail | None = None


class MailPage(Record):
    cursor: Cursor
    more: bool
    messages: list[MailItem]


ListingID = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
Phase = Literal["active", "paused", "stopped"]
State = Literal[
    "prepared",
    "discarded",
    "submitting",
    "unknown",
    "refused",
    "submitted",
    "verified_sent",
    "verified_not_sent",
]


class Control(Account):
    action: Literal["pause", "resume", "stop", "close"]
    listing_id: ListingID | None = None
    recipient: str | None = Field(default=None, max_length=254)

    @model_validator(mode="after")
    def target(self) -> Self:
        if (self.action == "close") != bool(self.listing_id):
            raise ValueError("Choose one conversation to close.")
        if self.recipient is not None and (
            self.action != "close"
            or not valid_address(self.recipient)
            or self.recipient.casefold() == self.address.casefold()
        ):
            raise ValueError("Choose one dealer to stop contacting.")
        return self


class Letter(Account):
    listing_id: ListingID
    recipient: str = Field(max_length=254)
    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=6000)
    source_id: UUID | None
    in_reply_to: str | None = Field(default=None, max_length=255, pattern=_PARENT)
    cursor: Cursor

    @model_validator(mode="after")
    def check_headers(self) -> Self:
        if (
            not valid_address(self.recipient)
            or self.address.casefold() == self.recipient.casefold()
        ):
            raise ValueError("Choose one dealer address.")
        if self.in_reply_to and not self.source_id:
            raise ValueError("A reply must identify its source.")
        if (
            not self.body.strip()
            or not self.subject.strip()
            or _CONTROL.search(self.body)
            or _CONTROL.search(self.subject)
            or "\n" in self.subject
            or "\t" in self.subject
        ):
            raise ValueError("Use a plain text message and a single-line subject.")
        return self


class Ticket(Record):
    id: UUID
    message_id: str
    expires_at: int


class Approval(Record):
    id: UUID
    approved: StrictBool
    mail: Letter

    @field_validator("approved")
    @classmethod
    def explicit_approval(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Review and approve the exact message.")
        return value


class Lookup(Account):
    id: UUID


class Resolution(Lookup):
    decision: Literal["discard", "verified_sent", "verified_not_sent"]


class Receipt(Ticket):
    listing_id: str
    status: State
    updated_at: int


class MailStatus(Record):
    address: str
    send_enabled: bool
    phase: Phase
    closed: list[str]
    pinned: list[str]
    receipts: list[Receipt]
