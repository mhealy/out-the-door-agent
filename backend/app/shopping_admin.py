"""Local owner checks and recovery. No browser, mail transport or remote API."""

import argparse
import json
import sys
from uuid import UUID

from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings, get_settings
from app.domain.shopping import Account, Control, Resolution, valid_address
from app.persistence.models import ShoppingAccount
from app.persistence.shopping import MailConflict, ShoppingStore, fingerprint
from app.services.shopping import MailLedger
from app.services.shopping_settings import mail_readiness

_WARNINGS = {
    "unknown": "Resolve all uncertain submissions before erasing this purchase.",
    "stop_and_confirm": "End outreach and confirm the exact purchase ID first.",
    "disable": "Disable the connector and stop its server before erasing records.",
    "unverified": "Only use --checked-with-provider after independently verifying submission.",
    "stale_preview": "The receipt is missing, already resolved or still in progress.",
    "stopped": "Outreach has already ended.",
}


def _arguments(argv: list[str] | None):
    parser = argparse.ArgumentParser(
        description="Check shopping mailbox setup and manage the local pairing."
    )
    commands = parser.add_subparsers(required=True, dest="command")
    commands.add_parser(
        "doctor", help="Check configuration without network or database access"
    )
    commands.add_parser("status", help="Show pairing and receipts, even when offline")
    commands.add_parser("pause", help="Pause submissions and cancel open previews")
    commands.add_parser("stop", help="Permanently end outreach for this purchase")
    verify = commands.add_parser(
        "verify", help="Record an independently verified outcome"
    )
    verify.add_argument("receipt", type=UUID)
    verify.add_argument("outcome", choices=("sent", "not-sent"))
    verify.add_argument("--checked-with-provider", action="store_true")
    erase = commands.add_parser(
        "erase", help="Remove a stopped purchase's mailbox records"
    )
    erase.add_argument("--confirm-purchase", type=UUID, required=True)
    return parser.parse_args(argv)


def _run(args: argparse.Namespace, config: Settings, db: Session):
    address = config.shopping_address
    if not valid_address(address):
        raise MailConflict("address")
    with db.begin():
        row = db.get(ShoppingAccount, fingerprint(address.casefold()))
        if row is None:
            raise MailConflict("purchase_mismatch")
        account = Account(address=address, purchase_id=UUID(row.purchase_id))
    store = ShoppingStore(db, account)
    ledger = MailLedger(store, account)
    if args.command == "erase":
        if config.shopping_enabled:
            raise MailConflict("disable")
        store.erase_stopped(str(args.confirm_purchase))
        return {"erased": True}
    if args.command == "verify":
        if not args.checked_with_provider:
            raise MailConflict("unverified")
        ledger.resolve(
            Resolution(
                **account.model_dump(),
                id=args.receipt,
                decision="verified_sent"
                if args.outcome == "sent"
                else "verified_not_sent",
            )
        )
    if args.command in {"pause", "stop"}:
        status = ledger.control(Control(**account.model_dump(), action=args.command))
    else:
        status = ledger.status()
    return {
        "purchase_id": str(account.purchase_id),
        "phase": status.phase,
        "closed_contacts": len(status.closed),
        "receipts": [
            receipt.model_dump(
                mode="json", include={"id", "message_id", "status", "updated_at"}
            )
            for receipt in status.receipts
        ],
    }


def main(
    argv: list[str] | None = None,
    *,
    config: Settings | None = None,
    sessions: sessionmaker[Session] | None = None,
) -> int:
    args = _arguments(argv)
    try:
        settings = config or get_settings()
        if args.command == "doctor":
            ready = mail_readiness(settings)
            print(
                json.dumps(
                    {
                        "mode": ready.mode,
                        "provider_checked": False,
                        "issues": ready.issues,
                    },
                    indent=2,
                )
            )
            return int(bool(ready.issues))

        if sessions is None:
            from app.persistence.db import SessionLocal

            sessions = SessionLocal
        with sessions() as db:
            result = _run(args, settings, db)
    except MailConflict as error:
        print(
            _WARNINGS.get(
                str(error), "No pairing for the configured shopping address."
            ),
            file=sys.stderr,
        )
        return 1
    except ValidationError as error:
        # Report only known field names, never Pydantic's raw input or context.
        fields = {
            "OTD_" + field.upper()
            for issue in error.errors(include_input=False, include_context=False)
            for field in issue["loc"][:1]
            if field in Settings.model_fields and str(field).startswith("shopping_")
        }
        detail = (
            "Check " + ", ".join(sorted(fields))
            if fields
            else "Check the server settings"
        )
        print(detail + ".", file=sys.stderr)
        return 1
    except (SQLAlchemyError, ValueError):
        print(
            "Check the server configuration and local shopping database.",
            file=sys.stderr,
        )
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
