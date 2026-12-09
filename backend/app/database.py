import logging
import os
import re
from typing import Generator, Optional, Tuple
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from sqlalchemy.pool import QueuePool
from app.config import IS_VERCEL, settings

logger = logging.getLogger("kpc.database")

Base = declarative_base()

_ENV_DB_KEYS = (
    "DATABASE_URL",
    "POSTGRES_URL",
    "POSTGRES_PRISMA_URL",
    "DIRECT_URL",
    "POSTGRES_URL_NON_POOLING",
)
_UNSUPPORTED_PG_PARAMS = {"pgbouncer", "supa", "connection_limit", "pool_timeout"}


def _clean_raw_url(raw_url: Optional[str]) -> str:
    if not raw_url:
        return ""
    cleaned = raw_url.strip()
    while len(cleaned) >= 2 and (
        (cleaned.startswith('"') and cleaned.endswith('"'))
        or (cleaned.startswith("'") and cleaned.endswith("'"))
    ):
        cleaned = cleaned[1:-1].strip()
    return cleaned


def _get_raw_env_db_url() -> str:
    for key in _ENV_DB_KEYS:
        val = _clean_raw_url(os.environ.get(key))
        if val:
            return val
    return ""


def _sanitize_error_reason(exc: Exception, raw_url: str = "") -> str:
    msg = f"{type(exc).__name__}: {exc}"
    msg = re.sub(r"://([^:@/\s]+):([^@/\s]+)@", r"://\1:****@", msg)
    if raw_url:
        parsed = urlsplit(raw_url)
        if parsed.password:
            msg = msg.replace(parsed.password, "****")
    return msg[:260]


def _normalize_db_url(raw_url: str) -> Tuple[str, dict]:
    cleaned = _clean_raw_url(raw_url)
    if not cleaned:
        return "", {}

    if cleaned.startswith("postgres://"):
        cleaned = cleaned.replace("postgres://", "postgresql+psycopg2://", 1)
    elif cleaned.startswith("postgresql://") and "+psycopg2" not in cleaned:
        cleaned = cleaned.replace("postgresql://", "postgresql+psycopg2://", 1)

    if not cleaned.startswith("postgresql"):
        return cleaned, {}

    parsed = urlsplit(cleaned)
    query_pairs = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if k.lower() not in _UNSUPPORTED_PG_PARAMS
    ]
    new_query = urlencode(query_pairs)
    normalized_url = urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, new_query, parsed.fragment)
    )

    host = (parsed.hostname or "").lower()
    has_sslmode = any(k.lower() == "sslmode" for k, _ in query_pairs)
    is_supabase_or_vercel = (
        IS_VERCEL or "supabase.com" in host or "supabase.co" in host
    )
    connect_args = {"connect_timeout": 8}
    if is_supabase_or_vercel and not has_sslmode:
        connect_args["sslmode"] = "require"

    return normalized_url, connect_args


_raw_env_url = _get_raw_env_db_url()
DB_ENV_DETECTED: bool = bool(_raw_env_url)
DB_FALLBACK_REASON: Optional[str] = None


def _create_resilient_engine():
    global DB_FALLBACK_REASON
    from sqlalchemy import event
    from sqlalchemy.pool import NullPool

    candidate_raw = _raw_env_url or ("" if IS_VERCEL else _clean_raw_url(settings.DATABASE_URL))
    db_url, pg_connect_args = _normalize_db_url(candidate_raw)

    if db_url.startswith("postgresql"):
        try:
            if IS_VERCEL:
                engine_kwargs = {
                    "connect_args": pg_connect_args,
                    "poolclass": NullPool,
                }
            else:
                engine_kwargs = {
                    "connect_args": pg_connect_args,
                    "poolclass": QueuePool,
                    "pool_size": 1,
                    "max_overflow": 1,
                    "pool_timeout": 10,
                    "pool_recycle": 120,
                    "pool_pre_ping": True,
                }
            pg_engine = create_engine(db_url, **engine_kwargs)
            with pg_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            logger.info("Connected to PostgreSQL database successfully.")
            DB_FALLBACK_REASON = None
            return pg_engine, "postgresql"
        except Exception as exc:
            DB_FALLBACK_REASON = _sanitize_error_reason(exc, db_url)
            logger.warning(
                "PostgreSQL unavailable (%s); falling back to SQLite at %s",
                DB_FALLBACK_REASON,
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

    @event.listens_for(sqlite_engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return sqlite_engine, "sqlite"


engine, ACTIVE_DB_BACKEND = _create_resilient_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db_session() -> Generator[Session, None, None]:
    """Yield a SQLAlchemy database session and close it cleanly."""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
