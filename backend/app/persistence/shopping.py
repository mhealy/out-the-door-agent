"""Serialize controls and mail approvals. Never hold a write lock during IO."""

from collections.abc import Iterator
from contextlib import contextmanager
from hashlib import sha256
from time import time

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import Session

from app.domain.shopping import Account
from app.persistence.models import ShoppingAccount, ShoppingContact, ShoppingSubmission

MAX_CONTACTS = 25


def fingerprint(text: str) -> str:
    return sha256(text.encode()).hexdigest()


class MailConflict(Exception):
    """A stale mailbox, contact or proposal cannot authorize a submission."""


class ShoppingStore:
    def __init__(self, session: Session, account: Account):
        self.db = session
        self.key = fingerprint(account.address.casefold())
        self.purchase_id = str(account.purchase_id)

    def bind(self) -> None:
        with self.db.begin():
            self.db.execute(
                insert(ShoppingAccount)
                .values(account=self.key, purchase_id=self.purchase_id)
                .on_conflict_do_nothing()
            )
            self.account()

    def account(self) -> ShoppingAccount:
        account = self.db.get(ShoppingAccount, self.key, populate_existing=True)
        if account is None:
            raise MailConflict("pairing_missing")
        if account.purchase_id != self.purchase_id:
            raise MailConflict("purchase_mismatch")
        return account

    @contextmanager
    def locked(self) -> Iterator[ShoppingAccount]:
        with self.db.begin():
            # The first statement must be a write, including on SQLite. This
            # serializes two tabs or processes before either evaluates policy.
            self.db.execute(
                update(ShoppingAccount)
                .where(ShoppingAccount.account == self.key)
                .values(phase=ShoppingAccount.phase)
                .execution_options(synchronize_session=False)
            )
            yield self.account()

    def contacts(self) -> list[ShoppingContact]:
        return list(
            self.db.scalars(
                select(ShoppingContact).where(ShoppingContact.account == self.key)
            )
        )

    def close_contact(self, listing: str, recipient: str | None) -> None:
        """Close by the original address, without transferring its send rights."""
        contacts = self.contacts()
        pin = next((c for c in contacts if c.listing_id == listing), None)
        owner = next(
            (c for c in contacts if recipient and c.recipient == recipient), None
        )
        # A closed alias has no recipient. Only a repeated stop against an
        # already closed address can be acknowledged through that row.
        repeated = pin and not pin.recipient and pin.closed and owner and owner.closed
        if pin and recipient and pin.recipient != recipient and not repeated:
            raise MailConflict("contact_changed")
        if owner and owner is not pin:
            owner.closed = True
            self.discard_previews(owner.listing_id)
        if pin:
            pin.closed = True
        elif len(contacts) < MAX_CONTACTS:
            # Address uniqueness is unchanged. The new ID can only be closed.
            self.db.add(
                ShoppingContact(
                    account=self.key,
                    listing_id=listing,
                    recipient=None if owner else recipient,
                    closed=True,
                )
            )
        # All slots are permanent. At capacity an unseen ID/address is
        # already barred for the lifetime of this pairing.
        self.discard_previews(listing)

    def contact(self, listing: str, recipient: str) -> ShoppingContact:
        # One conversation per dealer address in a purchase. Switching either
        # side must not work around a stop, unresolved claim or round limit.
        matches = self.contacts()
        for item in matches:
            if item.listing_id == listing:
                if item.closed or item.recipient != recipient:
                    raise MailConflict("contact_changed")
                return item
            if item.recipient == recipient:
                raise MailConflict("contact_changed")
        if len(matches) >= MAX_CONTACTS:
            raise MailConflict("contact_limit")
        item = ShoppingContact(
            account=self.key, listing_id=listing, recipient=recipient
        )
        self.db.add(item)
        return item

    def proposals(self, listing: str | None = None) -> list[ShoppingSubmission]:
        query = select(ShoppingSubmission).where(ShoppingSubmission.account == self.key)
        if listing:
            query = query.where(ShoppingSubmission.listing_id == listing)
        return list(
            self.db.scalars(
                query.order_by(ShoppingSubmission.updated_at, ShoppingSubmission.id)
            )
        )

    def proposal(self, ticket_id: str) -> ShoppingSubmission:
        item = self.db.get(ShoppingSubmission, ticket_id, populate_existing=True)
        if not item or item.account != self.key:
            raise MailConflict("stale_preview")
        return item

    def discard_previews(self, listing: str | None = None) -> None:
        query = update(ShoppingSubmission).where(
            ShoppingSubmission.account == self.key,
            ShoppingSubmission.status == "prepared",
        )
        if listing:
            query = query.where(ShoppingSubmission.listing_id == listing)
        self.db.execute(query.values(status="discarded", updated_at=int(time())))

    def erase_stopped(self, confirmation: str) -> None:
        """Local owner maintenance only. Serialize against in-flight approvals."""
        with self.locked() as account:
            if confirmation != self.purchase_id or account.phase != "stopped":
                raise MailConflict("stop_and_confirm")
            if any(row.status in {"unknown", "submitting"} for row in self.proposals()):
                raise MailConflict("unknown")
            for table in (ShoppingSubmission, ShoppingContact):
                self.db.execute(delete(table).where(table.account == self.key))
            self.db.delete(account)
