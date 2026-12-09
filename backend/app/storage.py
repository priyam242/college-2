import os
import re
import uuid
from typing import Optional
import httpx


def _get_storage_config() -> tuple[str, str, str]:
    supabase_url = (os.environ.get("SUPABASE_URL") or "").strip().strip('"').strip("'").rstrip("/")
    service_key = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip().strip('"').strip("'")
    bucket = (os.environ.get("SUPABASE_STORAGE_BUCKET") or "kpc-assets").strip()
    return supabase_url, service_key, bucket


def is_storage_configured() -> bool:
    url, key, _ = _get_storage_config()
    return bool(url and key)


def _sanitize_filename(filename: str) -> str:
    base = os.path.basename(filename or "asset.bin")
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "asset.bin"


async def upload_asset_to_supabase(
    folder: str,
    filename: str,
    content: bytes,
    mime_type: str,
) -> Optional[str]:
    """
    Upload binary asset to Supabase Storage bucket when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
    are configured. Returns the public object URL, or None for clean local/DB fallback.
    """
    if not content:
        return None
    supabase_url, service_key, bucket = _get_storage_config()
    if not supabase_url or not service_key:
        return None

    safe_folder = folder.strip("/")
    safe_name = _sanitize_filename(filename)
    object_path = f"{safe_folder}/{uuid.uuid4().hex}_{safe_name}"
    upload_url = f"{supabase_url}/storage/v1/object/{bucket}/{object_path}"

    headers = {
        "Authorization": f"Bearer {service_key}",
        "apikey": service_key,
        "Content-Type": mime_type or "application/octet-stream",
        "x-upsert": "true",
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(upload_url, content=content, headers=headers)
        if 200 <= resp.status_code < 300:
            return f"{supabase_url}/storage/v1/object/public/{bucket}/{object_path}"
    except Exception:
        return None
    return None
