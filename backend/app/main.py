from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, inspect, or_, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from app.config import settings
from app.database import (
    ACTIVE_DB_BACKEND,
    Base,
    DB_ENV_DETECTED,
    DB_FALLBACK_REASON,
    SessionLocal,
    engine,
    get_db_session,
)
from app.models import (
    AuditLog,
    CustomerOrder,
    InventoryStock,
    Notification,
    ProductionUpdate,
    Quotation,
    RFQ,
    Role,
    User,
)
from app.routes import (
    admin_ai,
    auth,
    billing,
    catalogue,
    inventory_procurement,
    media,
    orders_production,
    quotations,
    rfq,
)
from app.seed import ensure_site_media_seeded, seed_database
from app.ws_manager import ws_manager

_BOOTSTRAPPED = False


def _default_sql_literal(col) -> Optional[str]:
    if col.default is None or not getattr(col.default, "is_scalar", False):
        return None
    val = col.default.arg
    if isinstance(val, bool):
        return "TRUE" if val else "FALSE"
    if isinstance(val, (int, float)):
        return str(val)
    if isinstance(val, str):
        escaped = val.replace("'", "''")
        return f"'{escaped}'"
    return None


def ensure_schema_migrations(target_engine) -> list[str]:
    """Idempotently add any ORM-defined columns missing on pre-existing tables."""
    inspector = inspect(target_engine)
    existing_tables = set(inspector.get_table_names())
    added: list[str] = []
    with target_engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if table.name not in existing_tables:
                continue
            existing_cols = {c["name"] for c in inspector.get_columns(table.name)}
            for col in table.columns:
                if col.name in existing_cols:
                    continue
                col_type_sql = col.type.compile(dialect=target_engine.dialect)
                default_lit = _default_sql_literal(col)
                clause = ""
                if not col.nullable and default_lit is not None:
                    clause = f" NOT NULL DEFAULT {default_lit}"
                elif default_lit is not None:
                    clause = f" DEFAULT {default_lit}"
                conn.execute(
                    text(f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {col_type_sql}{clause}')
                )
                added.append(f"{table.name}.{col.name}")
    return added


def repair_legacy_owner_name(db: Session) -> int:
    """Replace any stale seeded 'Pravinbhai' proprietor name with Kaushik Mistry (Proprietor)."""
    admin_role = db.query(Role).filter(Role.name == "ADMIN").first()
    if admin_role:
        stale_users = (
            db.query(User)
            .filter(
                or_(User.role_id == admin_role.id, User.email == "admin@khodelpattern.com"),
                User.full_name.ilike("%Pravinbhai%"),
            )
            .all()
        )
    else:
        stale_users = db.query(User).filter(User.full_name.ilike("%Pravinbhai%")).all()
    updated = 0
    for u in stale_users:
        u.full_name = "Kaushik Mistry (Proprietor)"
        updated += 1
    if updated:
        db.commit()
    return updated


def cleanup_legacy_demo_rows(db: Session) -> dict:
    """One-time safe cleanup removing legacy seeded fake suppliers/materials and renaming legacy demo users."""
    from .models import InventoryStock, POItem, PurchaseOrder, RawMaterial, Supplier, User

    renamed_users = 0
    for u in db.query(User).filter(User.full_name.ilike("%Ramesh Prajapati%")).all():
        u.full_name = "Workshop Staff"
        renamed_users += 1
    for u in db.query(User).filter(User.full_name.ilike("%Rajesh Mehta%")).all():
        u.full_name = "Customer Account"
        renamed_users += 1

    removed_materials = 0
    legacy_codes = ["RM-TEAK-01", "RM-AL6061-02", "RM-CI260-03"]
    for mat in db.query(RawMaterial).filter(RawMaterial.code.in_(legacy_codes)).all():
        po_item_refs = db.query(POItem).filter(POItem.raw_material_id == mat.id).count()
        if po_item_refs == 0:
            db.query(InventoryStock).filter(InventoryStock.raw_material_id == mat.id).delete(
                synchronize_session=False
            )
            db.query(RawMaterial).filter(RawMaterial.id == mat.id).delete(synchronize_session=False)
            removed_materials += 1

    removed_suppliers = 0
    legacy_suppliers = ["Gujarat Timber & Teak Impex", "Aarav Alloys & Metal Corporation"]
    for sup in db.query(Supplier).filter(Supplier.name.in_(legacy_suppliers)).all():
        po_refs = db.query(PurchaseOrder).filter(PurchaseOrder.supplier_id == sup.id).count()
        mat_refs = db.query(RawMaterial).filter(RawMaterial.supplier_id == sup.id).count()
        if po_refs == 0 and mat_refs == 0:
            db.query(Supplier).filter(Supplier.id == sup.id).delete(synchronize_session=False)
            removed_suppliers += 1

    if renamed_users or removed_materials or removed_suppliers:
        db.commit()
    return {
        "renamed_users": renamed_users,
        "removed_materials": removed_materials,
        "removed_suppliers": removed_suppliers,
    }


def repair_seeded_media_duplicates_and_order(db: Session) -> dict:
    """Fix legacy duplicate Wood Pattern capability image and keep Portfolio Gallery numbering gap-free."""
    from .models import SiteMediaAsset

    updated_images = 0
    wood_shop = (
        db.query(SiteMediaAsset)
        .filter(
            SiteMediaAsset.section_key == "INFRASTRUCTURE",
            SiteMediaAsset.title == "Seasoned Burma Teak & Pine Pattern Shop",
        )
        .all()
    )
    for asset in wood_shop:
        if asset.image_data is None and asset.image_url == "/images/wooden-pattern.jpg":
            asset.image_url = "/images/portfolio-pump-impeller.jpg"
            updated_images += 1

    reordered_gallery = 0
    gallery_items = (
        db.query(SiteMediaAsset)
        .filter(SiteMediaAsset.section_key == "PORTFOLIO_GALLERY", SiteMediaAsset.is_active.is_(True))
        .order_by(SiteMediaAsset.display_order.asc(), SiteMediaAsset.id.asc())
        .all()
    )
    for idx, asset in enumerate(gallery_items, start=1):
        if asset.display_order != idx:
            asset.display_order = idx
            reordered_gallery += 1

    if updated_images or reordered_gallery:
        db.commit()
    return {"updated_images": updated_images, "reordered_gallery": reordered_gallery}


def ensure_database_initialized() -> None:
    global _BOOTSTRAPPED
    if _BOOTSTRAPPED:
        return
    Base.metadata.create_all(bind=engine)
    ensure_schema_migrations(engine)
    db = SessionLocal()
    try:
        seed_database(db)
        ensure_site_media_seeded(db)
        repair_legacy_owner_name(db)
        cleanup_legacy_demo_rows(db)
        repair_seeded_media_duplicates_and_order(db)
        _BOOTSTRAPPED = True
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_database_initialized()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="2.0.0",
    description="Khodel Pattern Craft — B2B E-Commerce & Manufacturing Operations ERP Platform",
    lifespan=lifespan,
)

# Ensure cold-start initialization on serverless platforms (e.g. Vercel)
ensure_database_initialized()

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    """Return RFC 7807 Problem Details JSON for HTTP errors."""
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "type": f"https://httpstatuses.com/{exc.status_code}",
            "title": "Request Error",
            "status": exc.status_code,
            "detail": exc.detail,
            "instance": str(request.url.path),
        },
    )


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(request: Request, exc: SQLAlchemyError):
    """Never expose raw database exceptions to clients; return RFC 7807 JSON."""
    return JSONResponse(
        status_code=500,
        content={
            "type": "https://httpstatuses.com/500",
            "title": "Database Operation Failed",
            "status": 500,
            "detail": "An internal persistence error occurred. Please check input constraints.",
            "instance": str(request.url.path),
        },
    )


Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")

app.include_router(auth.router)
app.include_router(catalogue.router)
app.include_router(rfq.router)
app.include_router(quotations.router)
app.include_router(orders_production.router)
app.include_router(inventory_procurement.router)
app.include_router(billing.router)
app.include_router(admin_ai.router)
app.include_router(media.router)


@app.get("/api/health")
def health_check():
    return {
        "status": "OK",
        "service": settings.APP_NAME,
        "database_backend": ACTIVE_DB_BACKEND,
        "db_env_detected": DB_ENV_DETECTED,
        "db_fallback_reason": DB_FALLBACK_REASON,
        "gstin": "24AAEFK7650C1ZM",
    }


@app.get("/api/sync/version")
def get_sync_version(db: Session = Depends(get_db_session)):
    """Lightweight DB-backed monotonic sync version for serverless polling alongside BroadcastChannel."""
    max_audit = db.query(func.coalesce(func.max(AuditLog.id), 0)).scalar() or 0
    max_notif = db.query(func.coalesce(func.max(Notification.id), 0)).scalar() or 0
    max_prog = db.query(func.coalesce(func.max(ProductionUpdate.id), 0)).scalar() or 0
    max_rfq = db.query(func.coalesce(func.max(RFQ.id), 0)).scalar() or 0
    max_quote = db.query(func.coalesce(func.max(Quotation.id), 0)).scalar() or 0
    max_order = db.query(func.coalesce(func.max(CustomerOrder.id), 0)).scalar() or 0
    stock_sum = db.query(func.coalesce(func.sum(InventoryStock.quantity_on_hand), 0.0)).scalar() or 0.0

    latest_audit = (
        db.query(AuditLog)
        .filter(AuditLog.action.notin_(["USER_LOGIN", "PASSWORD_CHANGED"]))
        .order_by(AuditLog.id.desc())
        .first()
    )
    version = int(max_audit + max_notif + max_prog + max_rfq + max_quote + max_order + round(float(stock_sum)))
    return {
        "version": version,
        "last_event": latest_audit.action if latest_audit else "INIT",
        "updated_at": (
            latest_audit.created_at.isoformat()
            if latest_audit and latest_audit.created_at
            else datetime.now(timezone.utc).isoformat()
        ),
    }


@app.websocket("/ws/updates")
async def websocket_updates(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_text('{"event":"PONG"}')
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception:
        ws_manager.disconnect(websocket)
