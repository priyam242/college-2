import time
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.responses import RedirectResponse
from starlette.datastructures import UploadFile as StarletteUploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import require_roles
from app.database import get_db_session
from app.models import Company, SiteMediaAsset, User
from app.storage import delete_asset_from_supabase, upload_asset_to_supabase
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/media", tags=["Centralized Media Hub"])


class MediaReorderRequest(BaseModel):
    section_key: str
    ordered_ids: list[int]

VALID_SECTIONS = {"LOGO", "HERO_BANNER", "INFRASTRUCTURE", "PORTFOLIO_GALLERY"}
ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".svg"}
MIME_BY_EXT = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
}


def _serialize_media(asset: SiteMediaAsset) -> dict:
    resolved_url = getattr(asset, "external_url", None) or asset.image_url or f"/api/media/{asset.id}/image"
    has_blob = resolved_url.startswith("/api/media/") or bool(getattr(asset, "external_url", None))
    size_hint = 0
    if has_blob and "?v=" in resolved_url:
        try:
            size_hint = int(resolved_url.split("?v=")[-1].split("&")[0])
        except ValueError:
            size_hint = 1
    return {
        "id": asset.id,
        "section_key": asset.section_key,
        "title": asset.title,
        "subtitle_or_spec": asset.subtitle_or_spec,
        "category_tag": asset.category_tag,
        "display_order": asset.display_order,
        "mime_type": asset.mime_type,
        "image_url": resolved_url,
        "is_active": asset.is_active,
        "has_binary": has_blob,
        "size_bytes": size_hint,
        "created_at": asset.created_at.isoformat() if asset.created_at else None,
    }


async def _validate_upload(upload: UploadFile) -> tuple[bytes, str]:
    filename = upload.filename or ""
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported image format '{ext}'. Allowed: .jpg, .jpeg, .png, .webp, .svg",
        )
    content = await upload.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty")
    if len(content) > 2 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="Image exceeds 2 MB limit. Please upload a compressed image under 2 MB.",
        )
    mime = "image/svg+xml" if ext == ".svg" else (upload.content_type or MIME_BY_EXT.get(ext, "image/jpeg"))
    return content, mime


def _sync_company_branding_if_needed(db: Session, section_key: str, content: bytes, mime: str, is_active: bool) -> None:
    if not is_active or section_key not in {"LOGO", "HERO_BANNER"}:
        return
    company = db.query(Company).first()
    if not company:
        return
    if section_key == "LOGO":
        company.logo_data = content
        company.logo_mime = mime
    elif section_key == "HERO_BANNER":
        company.banner_data = content
        company.banner_mime = mime


@router.get("")
def list_media_assets(
    section_key: Optional[str] = Query(None),
    category_tag: Optional[str] = Query(None),
    include_inactive: bool = Query(False),
    db: Session = Depends(get_db_session),
):
    query = db.query(SiteMediaAsset)
    if section_key:
        sec = section_key.strip().upper()
        if sec not in VALID_SECTIONS:
            raise HTTPException(status_code=400, detail=f"Invalid section_key '{section_key}'")
        query = query.filter(SiteMediaAsset.section_key == sec)
    if category_tag:
        query = query.filter(SiteMediaAsset.category_tag == category_tag)
    if not include_inactive:
        query = query.filter(SiteMediaAsset.is_active.is_(True))
    assets = query.order_by(SiteMediaAsset.display_order.asc(), SiteMediaAsset.id.asc()).all()
    return [_serialize_media(a) for a in assets]


@router.get("/{asset_id}/image")
def get_media_asset_image(asset_id: int, db: Session = Depends(get_db_session)):
    asset = db.query(SiteMediaAsset).filter(SiteMediaAsset.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Media asset image not found")
    if getattr(asset, "external_url", None):
        return RedirectResponse(
            url=asset.external_url,
            status_code=302,
            headers={"Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"},
        )
    if asset.image_data:
        return Response(
            content=asset.image_data,
            media_type=asset.mime_type or "image/jpeg",
            headers={"Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"},
        )
    if asset.image_url and asset.image_url.startswith("/images/"):
        return RedirectResponse(
            url=asset.image_url,
            status_code=302,
            headers={"Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"},
        )
    raise HTTPException(status_code=404, detail="Media asset image not found")


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_media_asset(
    section_key: str = Form(...),
    title: str = Form(...),
    subtitle_or_spec: Optional[str] = Form(None),
    category_tag: Optional[str] = Form(None),
    display_order: int = Form(1),
    is_active: bool = Form(True),
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    sec = section_key.strip().upper()
    if sec not in VALID_SECTIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid section_key '{section_key}'. Allowed: {sorted(VALID_SECTIONS)}",
        )
    clean_title = title.strip()
    if len(clean_title) < 2:
        raise HTTPException(status_code=400, detail="Title must be at least 2 characters")

    content, mime = await _validate_upload(file)
    external_url = await upload_asset_to_supabase(
        f"site-media/{sec.lower()}", file.filename or "media.jpg", content, mime
    )
    asset = SiteMediaAsset(
        section_key=sec,
        title=clean_title,
        subtitle_or_spec=subtitle_or_spec.strip() if subtitle_or_spec else None,
        category_tag=category_tag.strip() if category_tag else None,
        display_order=display_order,
        image_data=None if external_url else content,
        mime_type=mime,
        image_url=external_url or "db://pending",
        external_url=external_url,
        is_active=is_active,
    )
    db.add(asset)
    db.flush()
    if not external_url:
        asset.image_url = f"/api/media/{asset.id}/image?v={len(content)}"

    _sync_company_branding_if_needed(db, sec, content, mime, is_active)

    db.commit()
    db.refresh(asset)

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="MEDIA_ASSET_CREATED",
        entity_type="SITE_MEDIA",
        entity_id=str(asset.id),
        details={"section_key": sec, "title": asset.title},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"media_id": asset.id, "section_key": sec})
    return _serialize_media(asset)


@router.post("/reorder")
async def reorder_media_assets(
    payload: MediaReorderRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    sec = payload.section_key.strip().upper()
    if sec not in VALID_SECTIONS:
        raise HTTPException(status_code=400, detail=f"Invalid section_key '{payload.section_key}'")
    assets = (
        db.query(SiteMediaAsset)
        .filter(SiteMediaAsset.section_key == sec)
        .order_by(SiteMediaAsset.display_order.asc(), SiteMediaAsset.id.asc())
        .all()
    )
    by_id = {a.id: a for a in assets}
    seen: list[int] = []
    for aid in payload.ordered_ids:
        if aid in by_id and aid not in seen:
            seen.append(aid)
    for a in assets:
        if a.id not in seen:
            seen.append(a.id)
    for idx, aid in enumerate(seen, start=1):
        by_id[aid].display_order = idx
    db.commit()
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"section_key": sec, "reordered": True})
    return [_serialize_media(by_id[aid]) for aid in seen]


@router.put("/{asset_id}")
async def update_media_asset(
    asset_id: int,
    request: Request,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    asset = db.query(SiteMediaAsset).filter(SiteMediaAsset.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Media asset not found")

    content_type = (request.headers.get("content-type") or "").lower()
    if "multipart/form-data" in content_type:
        form = await request.form()
        if "section_key" in form and form["section_key"]:
            sec = str(form["section_key"]).strip().upper()
            if sec not in VALID_SECTIONS:
                raise HTTPException(status_code=400, detail=f"Invalid section_key '{sec}'")
            asset.section_key = sec
        if "title" in form and form["title"] is not None:
            t = str(form["title"]).strip()
            if len(t) < 2:
                raise HTTPException(status_code=400, detail="Title must be at least 2 characters")
            asset.title = t
        if "subtitle_or_spec" in form:
            val = form["subtitle_or_spec"]
            asset.subtitle_or_spec = str(val).strip() if val is not None else None
        if "category_tag" in form:
            val = form["category_tag"]
            asset.category_tag = str(val).strip() if val else None
        if "display_order" in form and form["display_order"] not in (None, ""):
            try:
                asset.display_order = int(str(form["display_order"]))
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="display_order must be an integer") from exc
        if "is_active" in form and form["is_active"] not in (None, ""):
            asset.is_active = str(form["is_active"]).lower() in {"true", "1", "yes", "on"}
        maybe_file = form.get("file")
        if isinstance(maybe_file, StarletteUploadFile) and maybe_file.filename:
            old_external_url = getattr(asset, "external_url", None)
            content, mime = await _validate_upload(maybe_file)
            external_url = await upload_asset_to_supabase(
                f"site-media/{asset.section_key.lower()}",
                maybe_file.filename,
                content,
                mime,
            )
            asset.image_data = None if external_url else content
            asset.external_url = external_url
            asset.mime_type = mime
            asset.image_url = external_url or f"/api/media/{asset.id}/image?v={len(content)}&t={int(time.time() * 1000)}"
            _sync_company_branding_if_needed(db, asset.section_key, content, mime, asset.is_active)
            if old_external_url and old_external_url != external_url:
                await delete_asset_from_supabase(old_external_url)
    else:
        try:
            body = await request.json()
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid request body") from exc
        if not isinstance(body, dict):
            raise HTTPException(status_code=400, detail="JSON body must be an object")
        if "section_key" in body and body["section_key"]:
            sec = str(body["section_key"]).strip().upper()
            if sec not in VALID_SECTIONS:
                raise HTTPException(status_code=400, detail=f"Invalid section_key '{sec}'")
            asset.section_key = sec
        if "title" in body and body["title"] is not None:
            t = str(body["title"]).strip()
            if len(t) < 2:
                raise HTTPException(status_code=400, detail="Title must be at least 2 characters")
            asset.title = t
        if "subtitle_or_spec" in body:
            asset.subtitle_or_spec = body["subtitle_or_spec"]
        if "category_tag" in body:
            asset.category_tag = body["category_tag"]
        if "display_order" in body and body["display_order"] is not None:
            asset.display_order = int(body["display_order"])
        if "is_active" in body and body["is_active"] is not None:
            asset.is_active = bool(body["is_active"])

    if asset.is_active and asset.section_key in {"LOGO", "HERO_BANNER"} and (asset.image_url or "").startswith("/api/media/") and asset.image_data:
        _sync_company_branding_if_needed(
            db, asset.section_key, asset.image_data, asset.mime_type or "image/jpeg", asset.is_active
        )

    db.commit()
    db.refresh(asset)

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="MEDIA_ASSET_UPDATED",
        entity_type="SITE_MEDIA",
        entity_id=str(asset.id),
        details={"section_key": asset.section_key, "title": asset.title, "is_active": asset.is_active},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"media_id": asset.id, "section_key": asset.section_key})
    return _serialize_media(asset)


@router.delete("/{asset_id}")
async def delete_media_asset(
    asset_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    asset = db.query(SiteMediaAsset).filter(SiteMediaAsset.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Media asset not found")

    sec = asset.section_key
    title = asset.title
    old_external_url = getattr(asset, "external_url", None)
    db.delete(asset)
    db.flush()

    if sec in {"LOGO", "HERO_BANNER"}:
        company = db.query(Company).first()
        if company:
            fallback = (
                db.query(SiteMediaAsset)
                .filter(SiteMediaAsset.section_key == sec, SiteMediaAsset.is_active.is_(True))
                .order_by(SiteMediaAsset.display_order.asc(), SiteMediaAsset.id.asc())
                .first()
            )
            if sec == "LOGO":
                company.logo_data = fallback.image_data if fallback else None
                company.logo_mime = fallback.mime_type if fallback else None
            else:
                company.banner_data = fallback.image_data if fallback else None
                company.banner_mime = fallback.mime_type if fallback else None

    db.commit()
    if old_external_url:
        await delete_asset_from_supabase(old_external_url)
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="MEDIA_ASSET_DELETED",
        entity_type="SITE_MEDIA",
        entity_id=str(asset_id),
        details={"section_key": sec, "title": title},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"deleted_media_id": asset_id, "section_key": sec})
    return {"message": f"Media asset '{title}' deleted", "id": asset_id}
