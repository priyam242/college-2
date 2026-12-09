from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func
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

_db_initialized = False


def ensure_database_initialized() -> None:
    global _db_initialized
    if _db_initialized:
        return
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
        ensure_site_media_seeded(db)
        _db_initialized = True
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
