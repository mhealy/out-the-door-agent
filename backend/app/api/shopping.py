"""Single-owner mail endpoints. Never set cookies or accept client mail servers."""

import hmac
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.domain.shopping import (
    Account,
    Approval,
    CheckMail,
    Control,
    Letter,
    Lookup,
    MailPage,
    MailStatus,
    Receipt,
    Resolution,
    Ticket,
    valid_address,
    valid_host,
)
from app.persistence.db import get_session
from app.persistence.shopping import MailConflict, ShoppingStore
from app.providers.shopping import Mailbox
from app.services.shopping import MailUnavailable, ShoppingService, SubmissionDisabled


class PrivateRoute(APIRoute):
    def get_route_handler(self):
        handle = super().get_route_handler()

        async def private(request: Request):
            try:
                response = await handle(request)
            except RequestValidationError:
                response = JSONResponse({"detail": "invalid_mail"}, 422)
            except MailConflict as exc:
                response = JSONResponse({"detail": str(exc)}, 409)
            except MailUnavailable:
                response = JSONResponse({"detail": "mail_unavailable"}, 502)
            except SubmissionDisabled:
                response = JSONResponse({"detail": "submission_disabled"}, 403)
            except HTTPException as exc:
                response = JSONResponse({"detail": exc.detail}, exc.status_code)
            response.headers["Cache-Control"] = "no-store"
            return response

        return private


router = APIRouter(prefix="/shopping", tags=["shopping"], route_class=PrivateRoute)
Config = Annotated[Settings, Depends(get_settings)]


def enabled(config: Settings) -> bool:
    key = (
        config.shopping_access_key.get_secret_value()
        if config.shopping_access_key
        else ""
    )
    return bool(
        config.shopping_enabled
        and len(key) >= 32
        and key.isascii()
        and key.isprintable()
        and not any(c.isspace() for c in key)
        and config.shopping_password
        and config.shopping_password.get_secret_value().strip()
        and valid_address(config.shopping_address)
        and valid_host(config.shopping_imap_host)
    )


@router.get("/capabilities")
def capabilities(config: Config) -> dict[str, bool]:
    return {"enabled": enabled(config)}


def owner(request: Request, config: Config) -> Settings:
    if not enabled(config) or not config.shopping_access_key:
        raise HTTPException(404, "disabled")
    actual = request.headers.get("authorization", "").encode()
    expected = f"Bearer {config.shopping_access_key.get_secret_value()}".encode()
    if not hmac.compare_digest(actual, expected):
        raise HTTPException(401, "owner_required")
    return config


def get_mail_provider(config: Annotated[Settings, Depends(owner)]) -> Mailbox:
    from app.providers.shopping_mailbox import DedicatedMailbox

    return DedicatedMailbox(config)


class OwnerMailbox:
    def __init__(
        self,
        config: Annotated[Settings, Depends(owner)],
        session: Annotated[Session, Depends(get_session)],
        provider: Annotated[Mailbox, Depends(get_mail_provider)],
    ):
        self.config = config
        self.session = session
        self.provider = provider

    def __call__(self, account: Account) -> ShoppingService:
        if account.address != self.config.shopping_address:
            raise HTTPException(403, "address_mismatch")
        can_submit = self.config.shopping_send_enabled and valid_host(
            self.config.shopping_smtp_host
        )
        return ShoppingService(
            ShoppingStore(self.session, account), self.provider, account, can_submit
        )


Private = Annotated[OwnerMailbox, Depends(OwnerMailbox)]


@router.post("/connect")
def connect(account: Account, mailbox: Private) -> MailStatus:
    return mailbox(account).connect()


@router.post("/status")
def status(account: Account, mailbox: Private) -> MailStatus:
    return mailbox(account).status()


@router.post("/check")
def check(request: CheckMail, mailbox: Private) -> MailPage:
    return mailbox(request).check(request)


@router.post("/control")
def control(action: Control, mailbox: Private) -> MailStatus:
    return mailbox(action).control(action)


@router.post("/prepare")
def prepare(mail: Letter, mailbox: Private) -> Ticket:
    return mailbox(mail).prepare(mail)


@router.post("/approve")
def approve(request: Approval, mailbox: Private) -> Receipt:
    return mailbox(request.mail).approve(request)


@router.post("/receipt")
def receipt(request: Lookup, mailbox: Private) -> Receipt:
    return mailbox(request).lookup(str(request.id))


@router.post("/resolve")
def resolve(request: Resolution, mailbox: Private) -> Receipt:
    return mailbox(request).resolve(request)
