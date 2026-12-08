import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent
IS_VERCEL = bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Khodel Pattern Craft B2B ERP"
    DATABASE_URL: str = (
        ""
        if IS_VERCEL
        else "postgresql+psycopg2://postgres:postgres@localhost:5432/kpc_erp"
    )
    SQLITE_FALLBACK_URL: str = (
        "sqlite:////tmp/kpc_erp.db"
        if IS_VERCEL
        else f"sqlite:///{(BASE_DIR / 'kpc_erp.db').as_posix()}"
    )
    SECRET_KEY: str = "kpc-odhav-gidc-ahmedabad-super-secret-jwt-key-2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720
    OPENAI_API_KEY: str = ""
    UPLOAD_DIR: str = "/tmp/kpc_uploads" if IS_VERCEL else str(BASE_DIR / "uploads")


settings = Settings()
for sub in ("", "rfq_docs", "production_photos", "product_images", "backups"):
    target = Path(settings.UPLOAD_DIR) / sub if sub else Path(settings.UPLOAD_DIR)
    target.mkdir(parents=True, exist_ok=True)
