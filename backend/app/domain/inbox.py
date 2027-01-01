"""Strict, portable handoff between a buyer's assistant and a local garage."""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator


class DataOnly(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)


Message = Annotated[str, StringConstraints(min_length=1, max_length=20_000)]


class InboxUpdate(DataOnly):
    """Evidence only. Never include an account, approval or execution request."""

    format: Literal["out-the-door-inbox"] = "out-the-door-inbox"
    version: Literal[1] = 1
    messages: list[Message] = Field(min_length=1, max_length=8)

    @field_validator("version", mode="before")
    @classmethod
    def validate_version(cls, value: object) -> object:
        # True == 1 in Python, but a JSON boolean isn't a version number.
        if value is True:
            raise ValueError("Use the numeric inbox version.")
        return value

    @field_validator("messages")
    @classmethod
    def validate_messages(cls, values: list[str]) -> list[str]:
        for value in values:
            if not value.strip() or any(
                char in "\0\ufffd"
                or "\u202a" <= char <= "\u202e"
                or "\u2066" <= char <= "\u2069"
                or "\ud800" <= char <= "\udfff"
                for char in value
            ):
                raise ValueError("Provide one readable dealer reply per message.")
            # The web editor measures UTF-16 code units and never trims
            # away a long footer. Match its limit before creating a file.
            if len(value.encode("utf-16-le")) > 40_000:
                raise ValueError("A reply is longer than the editor can review.")
        return values


class ReplyCheck(DataOnly):
    checked_on: date
    outcome: Literal["ask_dealer", "review_needed"]
    written_total_usd: str | None
    itemized_total_usd: str | None
    blockers: list[str]
    questions: list[str]
    next_step: str
