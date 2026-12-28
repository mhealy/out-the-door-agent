"""Reserve before each fetch. Timeouts and failures count against the local cap."""

from datetime import UTC, datetime

from sqlalchemy import Engine, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import SQLAlchemyError

from app.domain.dealer_search import Status
from app.persistence.models import InventoryUsage


def calls_left(engine: Engine, limit: int, now: datetime) -> int | None:
    """Advisory local balance. Only reserve_call can authorize a fetch."""
    if engine.dialect.name != "sqlite":
        return None
    month = now.astimezone(UTC).strftime("%Y-%m")
    table = InventoryUsage.__table__
    try:
        with engine.connect() as conn:
            used = conn.scalar(select(table.c.calls).where(table.c.month == month))
        return max(0, limit - (used or 0))
    except SQLAlchemyError:
        return None


def reserve_call(engine: Engine, limit: int, now: datetime) -> Status | None:
    if limit <= 0:
        return "quota"
    if engine.dialect.name != "sqlite":
        return "unavailable"
    month = now.astimezone(UTC).strftime("%Y-%m")
    millis = int(now.timestamp() * 1000)
    table = InventoryUsage.__table__
    # One SQL write reserves the slot across workers and simultaneous buyers.
    # Keep start times 250ms apart even if the server is restarted.
    stmt = insert(table).values(month=month, calls=1, last_ms=millis)
    stmt = stmt.on_conflict_do_update(
        index_elements=[table.c.month],
        set_={"calls": table.c.calls + 1, "last_ms": millis},
        where=(table.c.calls < limit) & (table.c.last_ms <= millis - 250),
    )
    try:
        with engine.begin() as conn:
            if conn.execute(stmt).rowcount == 1:
                return None
            count = conn.scalar(select(table.c.calls).where(table.c.month == month))
            return "quota" if count is None or count >= limit else "rate_limited"
    except SQLAlchemyError:
        return "unavailable"
