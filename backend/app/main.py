import logging
import re
import traceback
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
    register_init_callback,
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
    SystemSetting,
    User,
)
from app.routes import (
    admin_ai,
    auth,
    billing,
    bootstrap,
    catalogue,
    inventory_procurement,
    media,
    orders_production,
    quotations,
    rfq,
)
from app.auth import get_password_hash
from app.seed import ensure_site_media_seeded, seed_database
from app.ws_manager import ws_manager

logger = logging.getLogger("kpc.main")
_BOOTSTRAPPED = False
DB_SCHEMA_VERSION = "2026.12.v12"


def _default_sql_literal(col, dialect_name: str = "") -> Optional[str]:
    if col.default is not None and getattr(col.default, "is_scalar", False):
        val = col.default.arg
        if isinstance(val, bool):
            return "TRUE" if val else "FALSE"
        if isinstance(val, (int, float)):
            return str(val)
        if isinstance(val, str):
            escaped = val.replace("'", "''")
            return f"'{escaped}'"
    if "DATE" in str(col.type).upper() or "TIME" in str(col.type).upper():
        if col.default is not None and callable(getattr(col.default, "arg", None)):
            return "CURRENT_TIMESTAMP"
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
                default_lit = _default_sql_literal(col, target_engine.dialect.name)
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


def repair_default_accounts(db: Session) -> dict:
    """Guarantee default Admin, Employee, and Customer accounts exist with valid native bcrypt hashes."""
    from .models import BusinessProfile

    roles_map = {}
    for role_name, desc in [
        ("ADMIN", "KPC Plant Owner / ERP Administrator"),
        ("EMPLOYEE", "CNC / Pattern Shop Engineer"),
        ("CUSTOMER", "Foundry / OEM B2B Buyer"),
    ]:
        role = db.query(Role).filter(Role.name == role_name).first()
        if not role:
            role = Role(name=role_name, description=desc)
            db.add(role)
            db.flush()
        roles_map[role_name] = role

    defaults = [
        ("admin@khodelpattern.com", "Admin@123", "ADMIN", "Kaushik Mistry (Proprietor)", "+91 9979231737", "Management & QA"),
        ("employee@khodelpattern.com", "Emp@123", "EMPLOYEE", "Workshop Staff", "+91 9825011223", "CNC & Pattern Shop"),
        ("customer@khodelpattern.com", "Cust@123", "CUSTOMER", "Customer Account", "+91 9879144556", "Procurement"),
    ]
    created = 0
    repaired_hashes = 0
    for email, plain_pw, role_name, full_name, phone, dept in defaults:
        user = db.query(User).filter(func.lower(User.email) == email).first()
        if not user:
            user = User(
                role_id=roles_map[role_name].id,
                full_name=full_name,
                email=email,
                phone=phone,
                password_hash=get_password_hash(plain_pw),
                department=dept,
                status="ACTIVE",
            )
            db.add(user)
            db.flush()
            created += 1
        else:
            pw_hash = user.password_hash or ""
            is_valid_bcrypt = (
                isinstance(pw_hash, str)
                and pw_hash.startswith(("$2a$", "$2b$", "$2y$"))
                and len(pw_hash) >= 59
            )
            if not is_valid_bcrypt:
                user.password_hash = get_password_hash(plain_pw)
                repaired_hashes += 1
        if role_name == "CUSTOMER":
            has_profile = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).first()
            if not has_profile:
                db.add(
                    BusinessProfile(
                        user_id=user.id,
                        company_name="Customer Account",
                        gstin="",
                        industry_type="Foundry & Engineering",
                        billing_address="G.I.D.C. Estate, Odhav, Ahmedabad - 382415",
                        shipping_address="G.I.D.C. Estate, Odhav, Ahmedabad - 382415",
                        city="Ahmedabad",
                        state="Gujarat",
                        pincode="382415",
                    )
                )
    if created or repaired_hashes:
        db.commit()
    return {"created": created, "repaired_hashes": repaired_hashes}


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
    """Ensure KPC-WD-101, #2 Woodworking, and #1 Wooden Tooling use distinct visuals, static CDN paths, and gap-free order."""
    from .models import Product, ProductImage, SiteMediaAsset

    updated_images = 0
    static_product_map = {
        "KPC-WD-101": "/images/wooden-pattern.jpg",
        "KPC-AL-201": "/images/metallic-cnc-pattern.jpg",
        "KPC-CB-301": "/images/corebox-pattern.jpg",
    }
    for sku, static_url in static_product_map.items():
        prod = db.query(Product).filter(Product.sku == sku).first()
        if not prod:
            continue
        for pimg in db.query(ProductImage).filter(ProductImage.product_id == prod.id).all():
            if (
                pimg.image_url
                and pimg.image_url.startswith("/api/catalogue/images/db/")
                and "?v=" not in pimg.image_url
            ):
                pimg.image_url = static_url
                pimg.image_data = None
                pimg.mime_type = None
                updated_images += 1

    def _is_seeded_wood_dup(asset: SiteMediaAsset) -> bool:
        if asset.image_url == "/images/wooden-pattern.jpg":
            return True
        if asset.image_url and asset.image_url.startswith("/api/media/") and asset.image_data and len(asset.image_data) == 740872:
            return True
        return False

    wood_shop = (
        db.query(SiteMediaAsset)
        .filter(
            SiteMediaAsset.section_key == "INFRASTRUCTURE",
            SiteMediaAsset.title == "Seasoned Burma Teak & Pine Pattern Shop",
        )
        .all()
    )
    for asset in wood_shop:
        if _is_seeded_wood_dup(asset):
            asset.image_url = "/images/portfolio-pump-impeller.jpg"
            asset.image_data = None
            asset.mime_type = None
            asset.external_url = None
            updated_images += 1

    valve_gallery = (
        db.query(SiteMediaAsset)
        .filter(
            SiteMediaAsset.section_key == "PORTFOLIO_GALLERY",
            SiteMediaAsset.title == "Split Burma Teak Valve Body Master Pattern",
        )
        .all()
    )
    for asset in valve_gallery:
        if _is_seeded_wood_dup(asset):
            asset.image_url = "/images/wooden-valve-portfolio.jpg"
            asset.image_data = None
            asset.mime_type = None
            asset.external_url = None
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


def fill_company_and_product_defaults(db: Session) -> None:
    """Backfill newly introduced Company & Product fields on pre-existing databases without overwriting custom values."""
    from .models import Company, Product

    company = db.query(Company).first()
    if company:
        defaults = {
            "hsn_code": "8480",
            "gst_rate_percent": 18.0,
            "whatsapp_number": "919979231737",
            "maps_url": "https://www.google.com/maps/search/?api=1&query=L%2F564+G.I.D.C.+Estate+Odhav+Ahmedabad+382415",
            "hero_badge": f"Odhav G.I.D.C., Ahmedabad • GSTIN: {company.gstin or '24AAEFK7650C1ZM'}",
            "hero_title": "Precision Wooden & Metallic Foundry Patterns",
            "hero_subtitle": "Custom CNC Aluminium, Cast Iron, Match Plates, Core Boxes & Seasoned Burma Teak patterns engineered to your CAD drawings.",
            "bank_branch": "Odhav Industrial Estate Branch",
            "bank_account_holder": company.name or "Khodel Pattern Craft",
            "bank_upi_id": "khodelpattern@sbi",
            "default_payment_terms": "50% Advance, 50% Against Inspection Before Dispatch",
            "default_quote_validity_days": 15,
        }
        changed = False
        for attr, val in defaults.items():
            cur = getattr(company, attr, None)
            if cur is None or cur == "":
                setattr(company, attr, val)
                changed = True
        if changed:
            db.commit()

    products = db.query(Product).all()
    prod_changed = False
    for p in products:
        if not p.supported_materials:
            if "teak" in (p.material or "").lower() or "wood" in (p.material or "").lower():
                p.supported_materials = f"{p.material}, Pine / Hardwood, Epoxy / Resin"
            elif "aluminium" in (p.material or "").lower() or "aluminum" in (p.material or "").lower():
                p.supported_materials = f"{p.material}, Cast Iron / SG Iron, Mild Steel"
            else:
                p.supported_materials = f"{p.material}, CNC Aluminium 6061, Seasoned Burma Teak"
            prod_changed = True
    if prod_changed:
        db.commit()


def ensure_database_initialized() -> None:
    global _BOOTSTRAPPED
    if _BOOTSTRAPPED:
        return

    # Fast Schema Version Short-Circuit (<15ms on already-initialized DBs)
    fast_db = SessionLocal()
    try:
        row = fast_db.execute(
            text("SELECT value FROM system_settings WHERE key = 'db_schema_version' LIMIT 1")
        ).first()
        if row and row[0] == DB_SCHEMA_VERSION:
            _BOOTSTRAPPED = True
            return
    except Exception:
        fast_db.rollback()
    finally:
        fast_db.close()

    db = None
    try:
        Base.metadata.create_all(bind=engine)
        ensure_schema_migrations(engine)
        db = SessionLocal()
        seed_database(db)
        ensure_site_media_seeded(db)
        repair_legacy_owner_name(db)
        repair_default_accounts(db)
        cleanup_legacy_demo_rows(db)
        repair_seeded_media_duplicates_and_order(db)
        fill_company_and_product_defaults(db)
        ver_row = db.query(SystemSetting).filter(SystemSetting.key == "db_schema_version").first()
        if ver_row:
            ver_row.value = DB_SCHEMA_VERSION
        else:
            db.add(
                SystemSetting(
                    key="db_schema_version",
                    value=DB_SCHEMA_VERSION,
                    description="Internal bootstrap schema & seed revision",
                )
            )
        db.commit()
        _BOOTSTRAPPED = True
    except Exception as exc:
        logger.exception("Database initialization failed during bootstrap: %s", exc)
        if db is not None:
            db.rollback()
    finally:
        if db is not None:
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

register_init_callback(ensure_database_initialized)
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
    traceback.print_exc()
    return JSONResponse(
        status_code=500,
        content={
            "type": "https://httpstatuses.com/500",
            "title": "Database Operation Failed",
            "status": 500,
            "detail": f"Database error ({type(exc).__name__}). Please verify schema/constraints.",
            "instance": str(request.url.path),
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Return structured sanitized JSON instead of opaque unformatted 500 responses."""
    traceback.print_exc()
    safe_msg = re.sub(r"://[^@\s]+@", "://***@", str(exc))[:200]
    return JSONResponse(
        status_code=500,
        content={
            "type": "https://httpstatuses.com/500",
            "title": "Internal Server Error",
            "status": 500,
            "detail": f"{type(exc).__name__}: {safe_msg}",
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
app.include_router(bootstrap.router)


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
def get_sync_version():
    """Zero-SQL in-memory sync version for lightweight serverless polling alongside BroadcastChannel."""
    return ws_manager.get_sync_snapshot()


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
