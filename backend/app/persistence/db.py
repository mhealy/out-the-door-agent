from collections.abc import Iterator

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings
from app.persistence.models import Base


def build_engine(database_url: str) -> Engine:
    connect_args = (
        {"check_same_thread": False} if database_url.startswith("sqlite") else {}
    )
    target = create_engine(database_url, connect_args=connect_args)
    if target.dialect.name == "sqlite":
        # Enable before the first write on every physical connection. Doing
        # this only during erase would miss bytes freed by earlier updates.
        event.listen(target, "connect", _overwrite_deleted_rows)
    return target


def _overwrite_deleted_rows(connection, _record) -> None:
    connection.execute("PRAGMA secure_delete=ON").close()


engine = build_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def create_schema(target_engine: Engine = engine) -> None:
    Base.metadata.create_all(target_engine)


def get_session() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session
