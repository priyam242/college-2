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


def extract_supabase_object_path(external_url: Optional[str]) -> Optional[tuple[str, str]]:
    """Extract (bucket, object_path) from a Supabase Storage public URL."""
    if not external_url or not isinstance(external_url, str):
        return None
    supabase_url, _, default_bucket = _get_storage_config()
    marker = "/storage/v1/object/public/"
    if marker not in external_url:
        return None
    if supabase_url and not external_url.startswith(supabase_url):
        return None
    tail = external_url.split(marker, 1)[1].split("?", 1)[0].lstrip("/")
    if "/" not in tail:
        return None
    bucket_name, obj_path = tail.split("/", 1)
    if not bucket_name or not obj_path:
        return None
    return (bucket_name or default_bucket), obj_path


async def delete_asset_from_supabase(external_url: Optional[str]) -> bool:
    """
    Non-blocking orphan cleanup: delete object from Supabase Storage bucket
    when an image is replaced or removed. Safe no-op when unconfigured or not a bucket URL.
    """
    parsed = extract_supabase_object_path(external_url)
    if not parsed:
        return False
    supabase_url, service_key, _ = _get_storage_config()
    if not supabase_url or not service_key:
        return False
    bucket_name, object_path = parsed
    delete_url = f"{supabase_url}/storage/v1/object/{bucket_name}/{object_path}"
    headers = {
        "Authorization": f"Bearer {service_key}",
        "apikey": service_key,
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.delete(delete_url, headers=headers)
        return 200 <= resp.status_code < 300
    except Exception:
        return False
