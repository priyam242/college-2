import logging
from typing import Generator
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from app.config import settings

logger = logging.getLogger("kpc.database")

Base = declarative_base()


def _normalize_db_url(raw_url: str) -> str:
    if raw_url.startswith("postgres://"):
        return raw_url.replace("postgres://", "postgresql+psycopg2://", 1)
    if raw_url.startswith("postgresql://") and "+psycopg2" not in raw_url:
        return raw_url.replace("postgresql://", "postgresql+psycopg2://", 1)
    return raw_url


def _create_resilient_engine():
    db_url = _normalize_db_url((settings.DATABASE_URL or "").strip())
    if db_url.startswith("postgresql"):
        try:
            pg_engine = create_engine(
                db_url,
                pool_pre_ping=True,
                connect_args={"connect_timeout": 2},
            )
            with pg_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            logger.info("Connected to PostgreSQL database successfully.")
            return pg_engine, "postgresql"
        except Exception as exc:
            logger.warning(
                "PostgreSQL unavailable (%s); falling back to SQLite at %s",
                exc,
                settings.SQLITE_FALLBACK_URL,
            )

    sqlite_url = (
        db_url if db_url.startswith("sqlite") else settings.SQLITE_FALLBACK_URL
    )
    sqlite_engine = create_engine(
        sqlite_url,
        connect_args={"check_same_thread": False},
        pool_pre_ping=True,
    )
    return sqlite_engine, "sqlite"


engine, ACTIVE_DB_BACKEND = _create_resilient_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db_session() -> Generator[Session, None, None]:
    """Yield a SQLAlchemy database session and close it cleanly."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
