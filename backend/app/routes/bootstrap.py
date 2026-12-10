from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.auth import require_roles
from app.database import ACTIVE_DB_BACKEND, get_db_session
from app.whatsapp_service import (
    get_whatsapp_config,
    get_whatsapp_template,
    serialize_notification,
    serialize_whatsapp_log,
)
from app.models import (
    AuditLog,
    CustomerOrder,
    InventoryStock,
    Notification,
    ProductionUpdate,
    Quotation,
    RFQ,
    User,
    WhatsAppOutboundLog,
)
from app.routes.admin_ai import (
    get_admin_kpis,
    get_system_settings,
    list_all_users,
    list_audit_logs,
    list_employees,
)
from app.routes.auth import _serialize_user, get_company_info
from app.routes.billing import (
    list_complaints,
    list_inquiries,
    list_invoices,
    list_notifications,
    list_payments,
)
from app.routes.catalogue import _query_categories_data, _query_products_data
from app.routes.inventory_procurement import (
    list_purchase_orders,
    list_raw_materials,
    list_suppliers,
)
from app.routes.media import list_media_assets
from app.routes.orders_production import list_orders, list_production_jobs
from app.routes.quotations import list_quotations
from app.routes.rfq import list_rfqs

router = APIRouter(prefix="/api/bootstrap", tags=["Single-Trip Portal Bootstrap"])


def compute_sync_version(db: Session) -> dict:
    """Compute monotonic DB sync fingerprint using the caller's active session."""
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


@router.get("/admin")
def bootstrap_admin_portal(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    """Return the entire Admin ERP state in 1 single HTTP request and 1 DB connection."""
    settings_data = get_system_settings(current_user=current_user, db=db)
    wa_rows = db.query(WhatsAppOutboundLog).order_by(WhatsAppOutboundLog.id.desc()).limit(50).all()
    return {
        "kpis": get_admin_kpis(current_user=current_user, db=db),
        "rfqs": list_rfqs(current_user=current_user, db=db),
        "quotations": list_quotations(current_user=current_user, db=db),
        "orders": list_orders(current_user=current_user, db=db),
        "jobs": list_production_jobs(current_user=current_user, db=db),
        "employees": list_employees(current_user=current_user, db=db),
        "users": list_all_users(current_user=current_user, db=db),
        "products": _query_products_data(db=db, include_hidden=True),
        "categories": _query_categories_data(db=db, include_hidden=True),
        "media_assets": list_media_assets(section_key=None, category_tag=None, include_inactive=True, db=db),
        "materials": list_raw_materials(current_user=current_user, db=db),
        "suppliers": list_suppliers(current_user=current_user, db=db),
        "purchase_orders": list_purchase_orders(current_user=current_user, db=db),
        "invoices": list_invoices(current_user=current_user, db=db),
        "payments": list_payments(current_user=current_user, db=db),
        "inquiries": list_inquiries(current_user=current_user, db=db),
        "complaints": list_complaints(current_user=current_user, db=db),
        "audit_logs": list_audit_logs(current_user=current_user, db=db),
        "settings": settings_data,
        "backups": settings_data.get("backups", []),
        "company": get_company_info(db=db),
        "notifications": list_notifications(current_user=current_user, db=db),
        "whatsapp_config": get_whatsapp_config(db=db, include_secrets=False),
        "whatsapp_template": get_whatsapp_template(db=db),
        "whatsapp_logs": [serialize_whatsapp_log(w) for w in wa_rows],
        "database_backend": ACTIVE_DB_BACKEND,
        "sync_version": compute_sync_version(db),
    }


@router.get("/customer")
def bootstrap_customer_portal(
    current_user: User = Depends(require_roles("CUSTOMER")),
    db: Session = Depends(get_db_session),
):
    """Return the Customer Portal state in 1 single HTTP request and 1 DB connection."""
    user_payload = _serialize_user(current_user).model_dump()
    return {
        "profile": user_payload.get("business_profile"),
        "user": user_payload,
        "rfqs": list_rfqs(current_user=current_user, db=db),
        "quotations": list_quotations(current_user=current_user, db=db),
        "orders": list_orders(current_user=current_user, db=db),
        "invoices": list_invoices(current_user=current_user, db=db),
        "products": _query_products_data(db=db, include_hidden=False),
        "inquiries": list_inquiries(current_user=current_user, db=db),
        "complaints": list_complaints(current_user=current_user, db=db),
        "notifications": list_notifications(current_user=current_user, db=db),
        "company": get_company_info(db=db),
        "sync_version": compute_sync_version(db),
    }


@router.get("/employee")
def bootstrap_employee_portal(
    current_user: User = Depends(require_roles("EMPLOYEE")),
    db: Session = Depends(get_db_session),
):
    """Return workshop jobs, stock quantities, issues & notifications (zero financial/pricing fields)."""
    jobs = list_production_jobs(current_user=current_user, db=db)
    raw_materials = list_raw_materials(current_user=current_user, db=db)
    shop_materials = [
        {
            "id": m["id"],
            "code": m["code"],
            "name": m["name"],
            "category": m["category"],
            "unit": m["unit"],
            "reorder_level": m["reorder_level"],
            "quantity_on_hand": m["quantity_on_hand"],
            "reserved_quantity": m["reserved_quantity"],
            "available_quantity": m["available_quantity"],
            "is_low_stock": m["is_low_stock"],
            "warehouse_location": m["warehouse_location"],
        }
        for m in raw_materials
    ]
    issues = []
    for j in jobs:
        for iss in j.get("issues", []):
            issues.append({"job_code": j["job_code"], "job_id": j["id"], **iss})

    return {
        "jobs": jobs,
        "materials": shop_materials,
        "issues": issues,
        "notifications": list_notifications(current_user=current_user, db=db),
        "sync_version": compute_sync_version(db),
    }


def build_initial_bootstrap(user: User, db: Session) -> dict:
    """Build role-specific initial dashboard payload in the caller's existing DB session."""
    role_name = user.role.name if user.role else "CUSTOMER"
    if role_name == "ADMIN":
        return bootstrap_admin_portal(current_user=user, db=db)
    if role_name == "EMPLOYEE":
        return bootstrap_employee_portal(current_user=user, db=db)
    return bootstrap_customer_portal(current_user=user, db=db)
