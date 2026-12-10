import json
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session, joinedload
from app.ai_estimator import generate_ai_chat_response
from app.auth import get_current_user, get_password_hash, require_roles
from app.config import settings
from app.database import ACTIVE_DB_BACKEND, get_db_session
from app.models import (
    AIInteraction,
    AuditLog,
    BackupLog,
    Category,
    Company,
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
    Supplier,
    SystemSetting,
    User,
)
from app.messaging_service import (
    dispatch_automated_message,
    get_messaging_config,
    sanitize_whatsapp_number,
    serialize_notification,
)
from app.schemas import (
    AIChatRequest,
    AdminResetPasswordRequest,
    CompanySettingsUpdate,
    EmployeeCreate,
    MessagingConfigUpdate,
    SystemSettingUpdate,
    UserStatusUpdate,
)
from app.routes.auth import serialize_company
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
            "place_of_supply_code": u.business_profile.place_of_supply_code if u.business_profile else None,
            "place_of_supply_state": u.business_profile.place_of_supply_state if u.business_profile else None,
            "state": u.business_profile.state if u.business_profile else None,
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
    """Permanently delete a Customer or Employee account while cleaning ALL FK links in strict child-first order."""
    from ..models import AIPriceEstimate, BusinessProfile, OrderItem, QuotationItem, RFQDocument

    user = db.query(User).options(joinedload(User.role)).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot delete the active administrator account")

    target_email = user.email
    target_role = user.role.name if user.role else "CUSTOMER"

    try:
        # 1. Reassign / unlink staff references so shop-floor logs and POs remain intact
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

        # 2. Clear user-owned nullable references and direct feedback/notifications
        db.query(AuditLog).filter(AuditLog.user_id == user.id).update(
            {AuditLog.user_id: None}, synchronize_session=False
        )
        db.query(Inquiry).filter(Inquiry.user_id == user.id).update(
            {Inquiry.user_id: None}, synchronize_session=False
        )
        db.query(AIInteraction).filter(AIInteraction.user_id == user.id).update(
            {AIInteraction.user_id: None}, synchronize_session=False
        )
        db.query(Notification).filter(Notification.user_id == user.id).delete(synchronize_session=False)
        db.query(Complaint).filter(Complaint.user_id == user.id).delete(synchronize_session=False)
        db.query(Review).filter(Review.user_id == user.id).delete(synchronize_session=False)

        # 3. Delete customer orders + ALL nested order child tables in strict child-first order
        order_ids = [
            oid for (oid,) in db.query(CustomerOrder.id).filter(CustomerOrder.customer_id == user.id).all()
        ]
        if order_ids:
            job_ids = [
                jid for (jid,) in db.query(ProductionJob.id).filter(ProductionJob.order_id.in_(order_ids)).all()
            ]
            if job_ids:
                db.query(ProductionIssue).filter(ProductionIssue.job_id.in_(job_ids)).delete(synchronize_session=False)
                db.query(ProductionUpdate).filter(ProductionUpdate.job_id.in_(job_ids)).delete(synchronize_session=False)
                db.query(ProductionJob).filter(ProductionJob.id.in_(job_ids)).delete(synchronize_session=False)

            db.query(Payment).filter(Payment.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(CustomerInvoice).filter(CustomerInvoice.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(Delivery).filter(Delivery.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(Complaint).filter(Complaint.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(Review).filter(Review.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(OrderItem).filter(OrderItem.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(CustomerOrder).filter(CustomerOrder.id.in_(order_ids)).delete(synchronize_session=False)

        db.query(CustomerInvoice).filter(CustomerInvoice.customer_id == user.id).delete(synchronize_session=False)

        # 4. Collect RFQs & Quotations (including quotations tied to user's RFQs or created by user)
        rfq_ids = [rid for (rid,) in db.query(RFQ.id).filter(RFQ.customer_id == user.id).all()]
        quote_filters = [Quotation.customer_id == user.id]
        if rfq_ids:
            quote_filters.append(Quotation.rfq_id.in_(rfq_ids))
        from sqlalchemy import or_
        quote_ids = [qid for (qid,) in db.query(Quotation.id).filter(or_(*quote_filters)).all()]

        if quote_ids:
            db.query(CustomerOrder).filter(CustomerOrder.quotation_id.in_(quote_ids)).update(
                {CustomerOrder.quotation_id: None}, synchronize_session=False
            )
            db.query(QuotationItem).filter(QuotationItem.quotation_id.in_(quote_ids)).delete(synchronize_session=False)
            db.query(Quotation).filter(Quotation.id.in_(quote_ids)).delete(synchronize_session=False)

        if rfq_ids:
            db.query(AIPriceEstimate).filter(AIPriceEstimate.rfq_id.in_(rfq_ids)).delete(synchronize_session=False)
            db.query(RFQDocument).filter(RFQDocument.rfq_id.in_(rfq_ids)).delete(synchronize_session=False)
            db.query(RFQ).filter(RFQ.id.in_(rfq_ids)).delete(synchronize_session=False)

        # 5. Explicitly remove 1-to-1 BusinessProfile before deleting User
        db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).delete(synchronize_session=False)
        db.flush()

        # Expire user so ORM doesn't attempt redundant stale cascades on deleted children
        db.query(User).filter(User.id == user_id).delete(synchronize_session=False)
        db.flush()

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
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Account deletion failed safely: {exc}")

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
    logs = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(25).all()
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
    rows = db.query(SystemSetting).filter(~SystemSetting.key.like("msg_%")).all()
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


@router.put("/company")
async def update_company_settings(
    payload: CompanySettingsUpdate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    """Allow Admin to dynamically configure ALL brand, WhatsApp, Hero, GST/HSN, and Bank Invoice details."""
    company = db.query(Company).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company profile not initialized")

    data = payload.model_dump(exclude_unset=True)
    price_mode = data.pop("catalogue_price_mode", None)

    for key, val in data.items():
        if key == "whatsapp_number" and val is not None:
            setattr(company, key, sanitize_whatsapp_number(val))
        elif hasattr(company, key):
            setattr(company, key, val.strip() if isinstance(val, str) else val)

    if price_mode:
        row = db.query(SystemSetting).filter(SystemSetting.key == "catalogue_price_mode").first()
        if row:
            row.value = price_mode
        else:
            db.add(SystemSetting(key="catalogue_price_mode", value=price_mode, description="Public catalogue mode"))

    if "gst_rate_percent" in data and data["gst_rate_percent"] is not None:
        gst_row = db.query(SystemSetting).filter(SystemSetting.key == "gst_rate_percent").first()
        if gst_row:
            gst_row.value = str(data["gst_rate_percent"])
        else:
            db.add(SystemSetting(key="gst_rate_percent", value=str(data["gst_rate_percent"]), description="GST Rate %"))

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="COMPANY_SETTINGS_UPDATED",
        entity_type="COMPANY",
        entity_id=str(company.id),
        details={"updated_fields": sorted(list(data.keys()))},
    )
    db.commit()
    db.refresh(company)
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"company_updated": True})
    return serialize_company(company, db)


@router.put("/users/{user_id}")
@router.patch("/users/{user_id}")
def block_admin_edit_personal_details(
    user_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
):
    """Enforce strict privacy boundary: Admin cannot edit Customer or Employee personal profile fields."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Privacy policy: Administrator cannot edit Customer or Employee personal details. Users edit their own profile.",
    )


@router.post("/backup")
def create_backup_snapshot(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    now_utc = datetime.now(timezone.utc)
    ts = now_utc.strftime("%Y%m%d_%H%M%S")
    backup_name = f"kpc-backup-{now_utc.strftime('%Y-%m-%d')}_{ts}.json"

    users_rows = db.query(User).options(joinedload(User.role)).order_by(User.id.asc()).all()
    categories_rows = db.query(Category).order_by(Category.id.asc()).all()
    products_rows = db.query(Product).order_by(Product.id.asc()).all()
    rfqs_rows = db.query(RFQ).order_by(RFQ.id.asc()).all()
    quotes_rows = db.query(Quotation).order_by(Quotation.id.asc()).all()
    orders_rows = db.query(CustomerOrder).order_by(CustomerOrder.id.asc()).all()
    invoices_rows = db.query(CustomerInvoice).order_by(CustomerInvoice.id.asc()).all()
    jobs_rows = db.query(ProductionJob).order_by(ProductionJob.id.asc()).all()
    materials_rows = db.query(RawMaterial).options(joinedload(RawMaterial.stock)).order_by(RawMaterial.id.asc()).all()
    suppliers_rows = db.query(Supplier).order_by(Supplier.id.asc()).all()
    settings_rows = db.query(SystemSetting).order_by(SystemSetting.key.asc()).all()

    payload = {
        "snapshot_version": "2.0",
        "company": "Khodel Pattern Craft (Odhav G.I.D.C., Ahmedabad)",
        "gstin": "24AAEFK7650C1ZM",
        "generated_at_utc": now_utc.isoformat(),
        "generated_by": current_user.email,
        "database_backend": ACTIVE_DB_BACKEND,
        "counts": {
            "users": len(users_rows),
            "categories": len(categories_rows),
            "products": len(products_rows),
            "rfqs": len(rfqs_rows),
            "quotations": len(quotes_rows),
            "orders": len(orders_rows),
            "invoices": len(invoices_rows),
            "jobs": len(jobs_rows),
            "raw_materials": len(materials_rows),
            "suppliers": len(suppliers_rows),
        },
        "system_settings": [
            {"key": s.key, "value": s.value, "description": s.description}
            for s in settings_rows
        ],
        "users": [
            {
                "id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "phone": u.phone,
                "role": u.role.name if u.role else "CUSTOMER",
                "department": u.department,
                "status": u.status,
            }
            for u in users_rows
        ],
        "products": [
            {
                "id": p.id,
                "sku": p.sku,
                "name": p.name,
                "pattern_type": p.pattern_type,
                "material": p.material,
                "dimensions_mm": p.dimensions_mm,
                "tolerance_grade": p.tolerance_grade,
                "base_price_inr": float(p.base_price_inr),
                "lead_time_days": p.lead_time_days,
            }
            for p in products_rows
        ],
        "rfqs": [
            {
                "id": r.id,
                "rfq_number": r.rfq_number,
                "title": r.title,
                "pattern_type": r.pattern_type,
                "material_preference": r.material_preference,
                "dimensions_mm": f"{r.length_mm}x{r.width_mm}x{r.height_mm}",
                "quantity": r.quantity,
                "status": r.status,
            }
            for r in rfqs_rows
        ],
        "quotations": [
            {
                "id": q.id,
                "quote_number": q.quote_number,
                "subtotal_inr": float(q.subtotal_inr),
                "cgst_inr": float(q.cgst_inr or 0),
                "sgst_inr": float(q.sgst_inr or 0),
                "igst_inr": float(q.igst_inr or 0),
                "total_inr": float(q.total_inr),
                "place_of_supply_code": q.place_of_supply_code,
                "place_of_supply_state": q.place_of_supply_state,
                "status": q.status,
            }
            for q in quotes_rows
        ],
        "orders": [
            {
                "id": o.id,
                "order_number": o.order_number,
                "status": o.status,
                "payment_status": o.payment_status,
                "total_amount_inr": float(o.total_amount_inr),
                "expected_delivery_date": o.expected_delivery_date,
            }
            for o in orders_rows
        ],
        "invoices": [
            {
                "id": inv.id,
                "invoice_number": inv.invoice_number,
                "hsn_sac_code": inv.hsn_sac_code,
                "subtotal_inr": float(inv.subtotal_inr),
                "cgst_inr": float(inv.cgst_inr or 0),
                "sgst_inr": float(inv.sgst_inr or 0),
                "igst_inr": float(inv.igst_inr or 0),
                "total_amount_inr": float(inv.total_amount_inr),
                "status": inv.status,
            }
            for inv in invoices_rows
        ],
        "production_jobs": [
            {
                "id": j.id,
                "job_code": j.job_code,
                "order_id": j.order_id,
                "title": j.title,
                "current_stage": j.current_stage,
                "progress_percent": j.progress_percent,
                "status": j.status,
            }
            for j in jobs_rows
        ],
        "suppliers": [
            {"id": s.id, "name": s.name, "gstin": s.gstin, "phone": s.phone, "email": s.email}
            for s in suppliers_rows
        ],
        "raw_materials": [
            {
                "id": m.id,
                "code": m.code,
                "name": m.name,
                "unit": m.unit,
                "unit_cost_inr": float(m.unit_cost_inr),
                "quantity_on_hand": float(m.stock.quantity_on_hand) if m.stock else 0.0,
            }
            for m in materials_rows
        ],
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
    return {
        "id": b_log.id,
        "backup_name": backup_name,
        "size_bytes": b_log.size_bytes,
        "status": "COMPLETED",
        "download_url": f"/api/admin/backups/{b_log.id}/download",
        "snapshot_json": payload,
    }


@router.get("/backups/{backup_id}/download")
def download_backup_snapshot(
    backup_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    b_log = db.query(BackupLog).filter(BackupLog.id == backup_id).first()
    if not b_log:
        raise HTTPException(status_code=404, detail="Backup snapshot not found")
    content = json.dumps(b_log.snapshot_json or {}, indent=2)
    filename = b_log.backup_name if b_log.backup_name.endswith(".json") else f"{b_log.backup_name}.json"
    return Response(
        content=content,
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _upsert_msg_setting(db: Session, key: str, value: str, description: str) -> None:
    row = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    if row:
        row.value = value
    else:
        db.add(SystemSetting(key=key, value=value, description=description))


@router.get("/messaging/config")
def get_admin_messaging_config(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    return get_messaging_config(db, include_secrets=False)


@router.put("/messaging/config")
async def update_admin_messaging_config(
    payload: MessagingConfigUpdate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    data = payload.model_dump(exclude_unset=True)
    if "smtp_host" in data:
        _upsert_msg_setting(db, "msg_smtp_host", (data["smtp_host"] or "").strip(), "SMTP server hostname")
    if "smtp_port" in data and data["smtp_port"] is not None:
        _upsert_msg_setting(db, "msg_smtp_port", str(int(data["smtp_port"])), "SMTP server port")
    if "smtp_user" in data:
        _upsert_msg_setting(db, "msg_smtp_user", (data["smtp_user"] or "").strip(), "SMTP username")
    if "smtp_pass" in data and data["smtp_pass"] is not None and data["smtp_pass"].strip() != "":
        _upsert_msg_setting(db, "msg_smtp_pass", data["smtp_pass"].strip(), "SMTP password secret")
    if "smtp_from" in data:
        _upsert_msg_setting(db, "msg_smtp_from", (data["smtp_from"] or "").strip(), "SMTP From address")
    if "webhook_url" in data:
        _upsert_msg_setting(db, "msg_webhook_url", (data["webhook_url"] or "").strip(), "WhatsApp / ERP webhook URL")
    if "email_enabled" in data and data["email_enabled"] is not None:
        _upsert_msg_setting(db, "msg_email_enabled", "true" if data["email_enabled"] else "false", "Enable automated SMTP email")
    if "webhook_enabled" in data and data["webhook_enabled"] is not None:
        _upsert_msg_setting(db, "msg_webhook_enabled", "true" if data["webhook_enabled"] else "false", "Enable webhook dispatch")

    db.commit()
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="MESSAGING_CONFIG_UPDATED",
        entity_type="SYSTEM_SETTING",
        entity_id="messaging",
        details={"updated_keys": [k for k in data.keys() if k != "smtp_pass"]},
    )
    return get_messaging_config(db, include_secrets=False)


@router.get("/messaging/logs")
def list_automated_dispatch_logs(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    rows = db.query(Notification).order_by(Notification.id.desc()).limit(40).all()
    return [serialize_notification(n) for n in rows]


@router.post("/messaging/test")
async def send_test_automated_message(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    notif = dispatch_automated_message(
        db=db,
        event_type="SYSTEM_TEST",
        title="Automated Messaging System Verified",
        message=(
            f"Test automated dispatch triggered by {current_user.full_name} "
            f"at Odhav G.I.D.C. Plant Command."
        ),
        notify_role="ADMIN",
        notify_user_id=current_user.id,
        recipient_email=current_user.email,
        recipient_name=current_user.full_name,
        link_tab="audit",
        entity_type="SYSTEM",
        entity_id="TEST",
        cta_hint="In-App Bell + configured Email/Webhook pipelines are active.",
        commit=True,
    )
    ws_manager.bump_sync("SYSTEM_TEST")
    return serialize_notification(notif)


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
