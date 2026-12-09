import json
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload
from app.ai_estimator import generate_ai_chat_response
from app.auth import get_current_user, get_password_hash, require_roles
from app.config import settings
from app.database import ACTIVE_DB_BACKEND, get_db_session
from app.models import (
    AIInteraction,
    AuditLog,
    BackupLog,
    Complaint,
    CustomerInvoice,
    CustomerOrder,
    Delivery,
    Inquiry,
    InventoryStock,
    Notification,
    Payment,
    Product,
    ProductionIssue,
    ProductionJob,
    ProductionUpdate,
    PurchaseOrder,
    Quotation,
    RawMaterial,
    Review,
    RFQ,
    Role,
    SystemSetting,
    User,
)
from app.schemas import (
    AIChatRequest,
    AdminResetPasswordRequest,
    EmployeeCreate,
    SystemSettingUpdate,
    UserStatusUpdate,
)
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/admin", tags=["Admin Analytics, AI Chat & Logs"])


@router.get("/kpis")
def get_admin_kpis(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    total_rfqs = db.query(RFQ).count()
    pending_rfqs = db.query(RFQ).filter(RFQ.status.in_(["SUBMITTED", "AI_ESTIMATED"])).count()
    total_quotes = db.query(Quotation).count()
    total_orders = db.query(CustomerOrder).count()
    active_jobs = db.query(ProductionJob).filter(ProductionJob.status == "ACTIVE").count()
    completed_jobs = db.query(ProductionJob).filter(ProductionJob.status == "COMPLETED").count()
    open_issues = db.query(ProductionIssue).filter(ProductionIssue.status == "OPEN").count()

    total_revenue = sum(float(p.amount_inr) for p in db.query(Payment).filter(Payment.status == "SUCCESS").all())
    order_book_value = sum(float(o.total_amount_inr) for o in db.query(CustomerOrder).all())

    low_stock_items = []
    mats = db.query(RawMaterial).options(joinedload(RawMaterial.stock)).all()
    for m in mats:
        qty = m.stock.quantity_on_hand if m.stock else 0.0
        if qty <= m.reorder_level:
            low_stock_items.append({"code": m.code, "name": m.name, "qty": qty, "reorder_level": m.reorder_level, "unit": m.unit})

    return {
        "total_rfqs": total_rfqs,
        "pending_rfqs": pending_rfqs,
        "total_quotes": total_quotes,
        "total_orders": total_orders,
        "active_jobs": active_jobs,
        "completed_jobs": completed_jobs,
        "open_issues": open_issues,
        "total_collected_inr": round(total_revenue, 2),
        "order_book_value_inr": round(order_book_value, 2),
        "low_stock_count": len(low_stock_items),
        "low_stock_items": low_stock_items,
        "total_products": db.query(Product).count(),
        "database_backend": ACTIVE_DB_BACKEND,
    }


@router.get("/employees")
def list_employees(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    emp_role = db.query(Role).filter(Role.name == "EMPLOYEE").first()
    if not emp_role:
        return []
    emps = db.query(User).filter(User.role_id == emp_role.id, User.status == "ACTIVE").all()
    return [
        {
            "id": e.id,
            "full_name": e.full_name,
            "email": e.email,
            "department": e.department,
            "phone": e.phone,
        }
        for e in emps
    ]


@router.get("/users")
def list_all_users(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    users = (
        db.query(User)
        .options(joinedload(User.role), joinedload(User.business_profile))
        .order_by(User.id.asc())
        .all()
    )
    return [
        {
            "id": u.id,
            "full_name": u.full_name,
            "email": u.email,
            "phone": u.phone,
            "department": u.department,
            "status": u.status,
            "role_name": u.role.name if u.role else "CUSTOMER",
            "company_name": u.business_profile.company_name if u.business_profile else None,
            "gstin": u.business_profile.gstin if u.business_profile else None,
            "created_at": u.created_at.isoformat() if u.created_at else None,
        }
        for u in users
    ]


@router.post("/employees", status_code=status.HTTP_201_CREATED)
async def create_employee(
    payload: EmployeeCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    existing = db.query(User).filter(User.email == payload.email.lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists")

    emp_role = db.query(Role).filter(Role.name == "EMPLOYEE").first()
    if not emp_role:
        raise HTTPException(status_code=500, detail="EMPLOYEE role missing in system")

    emp = User(
        role_id=emp_role.id,
        full_name=payload.full_name.strip(),
        email=payload.email.lower().strip(),
        phone=payload.phone.strip() if payload.phone else None,
        department=payload.department.strip(),
        password_hash=get_password_hash(payload.password),
        status="ACTIVE",
    )
    db.add(emp)
    db.flush()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="EMPLOYEE_CREATED",
        entity_type="USER",
        entity_id=str(emp.id),
        details={"email": emp.email, "department": emp.department},
    )
    db.commit()
    db.refresh(emp)

    await ws_manager.broadcast_event(
        "USER_CREATED",
        {"user_id": emp.id, "role": "EMPLOYEE", "full_name": emp.full_name},
        target_roles=["ADMIN"],
    )

    return {
        "id": emp.id,
        "full_name": emp.full_name,
        "email": emp.email,
        "phone": emp.phone,
        "department": emp.department,
        "status": emp.status,
        "role_name": "EMPLOYEE",
    }


@router.patch("/users/{user_id}/status")
async def update_user_status(
    user_id: int,
    payload: UserStatusUpdate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    user = db.query(User).options(joinedload(User.role)).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.id == current_user.id and payload.status != "ACTIVE":
        raise HTTPException(status_code=400, detail="Cannot deactivate the active administrator account")

    user.status = payload.status
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="USER_STATUS_UPDATED",
        entity_type="USER",
        entity_id=str(user.id),
        details={"email": user.email, "status": user.status},
    )
    db.commit()

    await ws_manager.broadcast_event(
        "USER_STATUS_UPDATED",
        {"user_id": user.id, "status": user.status},
        target_roles=["ADMIN"],
    )

    return {"id": user.id, "email": user.email, "status": user.status, "role_name": user.role.name if user.role else "CUSTOMER"}


@router.patch("/users/{user_id}/password")
async def reset_user_password(
    user_id: int,
    payload: AdminResetPasswordRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    user = db.query(User).options(joinedload(User.role)).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.password_hash = get_password_hash(payload.new_password)
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="USER_PASSWORD_RESET",
        entity_type="USER",
        entity_id=str(user.id),
        details={"email": user.email},
    )
    db.commit()
    return {
        "id": user.id,
        "email": user.email,
        "role_name": user.role.name if user.role else "CUSTOMER",
        "message": f"Password updated for {user.email}",
    }


@router.delete("/users/{user_id}")
async def delete_user_account(
    user_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    """Permanently delete a Customer or Employee account while safely cleaning up FK links."""
    user = db.query(User).options(joinedload(User.role)).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot delete the active administrator account")

    target_email = user.email
    target_role = user.role.name if user.role else "CUSTOMER"

    # Unlink / reassign staff references so shop-floor logs and POs remain intact
    db.query(ProductionJob).filter(ProductionJob.assigned_employee_id == user.id).update(
        {ProductionJob.assigned_employee_id: None}, synchronize_session=False
    )
    db.query(ProductionUpdate).filter(ProductionUpdate.updated_by_id == user.id).update(
        {ProductionUpdate.updated_by_id: current_user.id}, synchronize_session=False
    )
    db.query(ProductionIssue).filter(ProductionIssue.reported_by_id == user.id).update(
        {ProductionIssue.reported_by_id: current_user.id}, synchronize_session=False
    )
    db.query(PurchaseOrder).filter(PurchaseOrder.created_by_id == user.id).update(
        {PurchaseOrder.created_by_id: current_user.id}, synchronize_session=False
    )
    db.query(Quotation).filter(
        Quotation.created_by_id == user.id, Quotation.customer_id != user.id
    ).update({Quotation.created_by_id: current_user.id}, synchronize_session=False)

    # Clear user-owned nullable references
    db.query(AuditLog).filter(AuditLog.user_id == user.id).update(
        {AuditLog.user_id: None}, synchronize_session=False
    )
    db.query(Inquiry).filter(Inquiry.user_id == user.id).update(
        {Inquiry.user_id: None}, synchronize_session=False
    )
    db.query(AIInteraction).filter(AIInteraction.user_id == user.id).update(
        {AIInteraction.user_id: None}, synchronize_session=False
    )

    # Delete user-owned feedback and notifications
    db.query(Notification).filter(Notification.user_id == user.id).delete(synchronize_session=False)
    db.query(Complaint).filter(Complaint.user_id == user.id).delete(synchronize_session=False)
    db.query(Review).filter(Review.user_id == user.id).delete(synchronize_session=False)

    # Delete customer orders + child billing records safely
    customer_orders = db.query(CustomerOrder).filter(CustomerOrder.customer_id == user.id).all()
    if customer_orders:
        order_ids = [o.id for o in customer_orders]
        db.query(Payment).filter(Payment.order_id.in_(order_ids)).delete(synchronize_session=False)
        db.query(CustomerInvoice).filter(CustomerInvoice.order_id.in_(order_ids)).delete(synchronize_session=False)
        db.query(Delivery).filter(Delivery.order_id.in_(order_ids)).delete(synchronize_session=False)
        for o in customer_orders:
            db.delete(o)
        db.flush()

    db.query(CustomerInvoice).filter(CustomerInvoice.customer_id == user.id).delete(synchronize_session=False)

    for q in db.query(Quotation).filter(Quotation.customer_id == user.id).all():
        db.delete(q)
    for r in db.query(RFQ).filter(RFQ.customer_id == user.id).all():
        db.delete(r)
    db.flush()

    db.delete(user)

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="USER_DELETED",
        entity_type="USER",
        entity_id=str(user_id),
        details={"email": target_email, "role_name": target_role},
    )
    db.commit()

    await ws_manager.broadcast_event(
        "USER_DELETED",
        {"user_id": user_id, "email": target_email, "role_name": target_role},
        target_roles=["ADMIN"],
    )
    return {
        "deleted": True,
        "id": user_id,
        "email": target_email,
        "role_name": target_role,
        "message": f"Account {target_email} permanently deleted",
    }


@router.get("/audit-logs")
def list_audit_logs(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    logs = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(60).all()
    return [
        {
            "id": l.id,
            "actor_email": l.actor_email,
            "actor_role": l.actor_role,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "details": l.details_json,
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]


@router.get("/settings")
def get_system_settings(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    rows = db.query(SystemSetting).all()
    backups = db.query(BackupLog).order_by(BackupLog.id.desc()).limit(10).all()
    return {
        "database_backend": ACTIVE_DB_BACKEND,
        "settings": [{"key": r.key, "value": r.value, "description": r.description} for r in rows],
        "backups": [
            {
                "id": b.id,
                "backup_name": b.backup_name,
                "size_bytes": b.size_bytes,
                "status": b.status,
                "created_by": b.created_by,
                "created_at": b.created_at.isoformat(),
            }
            for b in backups
        ],
    }


@router.put("/settings/{setting_key}")
async def upsert_system_setting(
    setting_key: str,
    payload: SystemSettingUpdate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    row = db.query(SystemSetting).filter(SystemSetting.key == setting_key).first()
    if row:
        row.value = payload.value
        if payload.description is not None:
            row.description = payload.description
    else:
        row = SystemSetting(
            key=setting_key,
            value=payload.value,
            description=payload.description or "",
        )
        db.add(row)
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="SYSTEM_SETTING_UPDATED",
        entity_type="SYSTEM_SETTING",
        entity_id=setting_key,
        details={"key": setting_key, "value": payload.value},
    )
    db.commit()
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"setting_key": setting_key, "value": payload.value})
    return {"key": row.key, "value": row.value, "description": row.description}


@router.post("/backup")
def create_backup_snapshot(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_name = f"kpc_erp_snapshot_{ts}.json"

    payload = {
        "generated_at": ts,
        "database_backend": ACTIVE_DB_BACKEND,
        "counts": {
            "products": db.query(Product).count(),
            "rfqs": db.query(RFQ).count(),
            "quotations": db.query(Quotation).count(),
            "orders": db.query(CustomerOrder).count(),
            "jobs": db.query(ProductionJob).count(),
        },
    }
    raw = json.dumps(payload, indent=2)

    b_log = BackupLog(
        backup_name=backup_name,
        file_path=f"db://backups/{backup_name}",
        size_bytes=len(raw.encode("utf-8")),
        status="COMPLETED",
        created_by=current_user.email,
        snapshot_json=payload,
    )
    db.add(b_log)
    db.commit()
    db.refresh(b_log)
    return {"id": b_log.id, "backup_name": backup_name, "size_bytes": b_log.size_bytes, "status": "COMPLETED"}


@router.post("/ai-chat")
async def ai_assistant_chat(
    payload: AIChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    if role_name == "CUSTOMER":
        rfq_count = db.query(RFQ).filter(RFQ.customer_id == current_user.id).count()
        orders = db.query(CustomerOrder).filter(CustomerOrder.customer_id == current_user.id).all()
        order_summary = ", ".join(f"{o.order_number}:{o.status}" for o in orders[:4]) or "No active orders yet"
        context = f"Customer {current_user.full_name} has {rfq_count} RFQs; Orders: [{order_summary}]."
    else:
        open_rfqs = db.query(RFQ).filter(RFQ.status.in_(["SUBMITTED", "AI_ESTIMATED"])).count()
        active_jobs = db.query(ProductionJob).filter(ProductionJob.status == "ACTIVE").count()
        context = f"Plant has {open_rfqs} pending RFQs and {active_jobs} active production jobs."

    reply, provider, latency_ms = await generate_ai_chat_response(payload.prompt, context)

    rec = AIInteraction(
        user_id=current_user.id,
        session_id=payload.session_id or "kpc-session",
        prompt=payload.prompt,
        response=reply,
        provider=provider,
        latency_ms=latency_ms,
    )
    db.add(rec)
    db.commit()

    return {
        "id": rec.id,
        "reply": reply,
        "provider": provider,
        "latency_ms": latency_ms,
    }


@router.get("/ai-chat/history")
def ai_chat_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    rows = (
        db.query(AIInteraction)
        .filter(AIInteraction.user_id == current_user.id)
        .order_by(AIInteraction.id.asc())
        .limit(30)
        .all()
    )
    return [
        {
            "id": r.id,
            "prompt": r.prompt,
            "response": r.response,
            "provider": r.provider,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
