from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload
from app.auth import get_current_user, require_roles
from app.database import get_db_session
from app.models import (
    CustomerInvoice,
    CustomerOrder,
    Delivery,
    OrderItem,
    PRODUCTION_STAGES,
    Product,
    ProductionIssue,
    ProductionJob,
    ProductionUpdate,
    Quotation,
    RFQ,
    User,
)
from app.schemas import (
    DeliveryCreate,
    DirectCheckoutRequest,
    JobAssignRequest,
    ProductionIssueCreate,
    ProductionIssueResolve,
)
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/orders", tags=["Orders & Production Tracking"])


def _serialize_job(job: ProductionJob) -> dict:
    rfq_docs = []
    if job.order and job.order.quotation and job.order.quotation.rfq:
        rfq_docs = [
            {
                "id": d.id,
                "file_name": d.file_name,
                "file_path": d.file_path,
                "file_ext": d.file_ext,
            }
            for d in job.order.quotation.rfq.documents
        ]
    return {
        "id": job.id,
        "job_code": job.job_code,
        "order_id": job.order_id,
        "order_number": job.order.order_number if job.order else "",
        "customer_company": (
            job.order.customer.business_profile.company_name
            if job.order and job.order.customer and job.order.customer.business_profile
            else (job.order.customer.full_name if job.order and job.order.customer else "")
        ),
        "assigned_employee_id": job.assigned_employee_id,
        "assigned_employee_name": job.assigned_employee.full_name if job.assigned_employee else "Unassigned",
        "title": job.title,
        "current_stage": job.current_stage,
        "progress_percent": job.progress_percent,
        "priority": job.priority,
        "workstation": job.workstation,
        "instructions": job.instructions,
        "status": job.status,
        "target_end_date": job.target_end_date,
        "rfq_documents": rfq_docs,
        "updates": [
            {
                "id": u.id,
                "stage": u.stage,
                "progress_percent": u.progress_percent,
                "remarks": u.remarks,
                "photo_path": u.photo_path,
                "updated_by": u.updated_by.full_name if u.updated_by else "Staff",
                "created_at": u.created_at.isoformat(),
            }
            for u in sorted(job.updates, key=lambda x: x.id, reverse=True)
        ],
        "issues": [
            {
                "id": iss.id,
                "title": iss.title,
                "severity": iss.severity,
                "description": iss.description,
                "delay_days": iss.delay_days,
                "status": iss.status,
                "resolution_notes": iss.resolution_notes,
                "reported_by": iss.reported_by.full_name if iss.reported_by else "Employee",
                "created_at": iss.created_at.isoformat(),
            }
            for iss in sorted(job.issues, key=lambda x: x.id, reverse=True)
        ],
    }


def _serialize_order(o: CustomerOrder) -> dict:
    return {
        "id": o.id,
        "order_number": o.order_number,
        "customer_id": o.customer_id,
        "customer_name": o.customer.full_name if o.customer else "",
        "customer_company": (
            o.customer.business_profile.company_name
            if o.customer and o.customer.business_profile
            else (o.customer.full_name if o.customer else "")
        ),
        "quotation_id": o.quotation_id,
        "status": o.status,
        "subtotal_inr": float(o.subtotal_inr),
        "gst_inr": float(o.gst_inr),
        "total_amount_inr": float(o.total_amount_inr),
        "payment_status": o.payment_status,
        "expected_delivery_date": o.expected_delivery_date,
        "notes": o.notes,
        "created_at": o.created_at.isoformat(),
        "items": [
            {
                "id": it.id,
                "item_name": it.item_name,
                "material": it.material,
                "quantity": it.quantity,
                "unit_price_inr": float(it.unit_price_inr),
                "line_total_inr": float(it.line_total_inr),
            }
            for it in o.items
        ],
        "jobs": [_serialize_job(j) for j in o.production_jobs],
        "deliveries": [
            {
                "id": d.id,
                "transporter_name": d.transporter_name,
                "lr_number": d.lr_number,
                "vehicle_number": d.vehicle_number,
                "dispatch_date": d.dispatch_date,
                "delivered_date": d.delivered_date,
                "receiver_name": d.receiver_name,
                "status": d.status,
            }
            for d in o.deliveries
        ],
    }


@router.get("/stages")
def get_production_stages():
    return {"stages": PRODUCTION_STAGES}


@router.get("")
def list_orders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    query = db.query(CustomerOrder).options(
        joinedload(CustomerOrder.customer).joinedload(User.business_profile),
        joinedload(CustomerOrder.items),
        joinedload(CustomerOrder.deliveries),
        joinedload(CustomerOrder.quotation).joinedload(Quotation.rfq).joinedload(RFQ.documents),
        joinedload(CustomerOrder.production_jobs).joinedload(ProductionJob.assigned_employee),
        joinedload(CustomerOrder.production_jobs).joinedload(ProductionJob.updates).joinedload(ProductionUpdate.updated_by),
        joinedload(CustomerOrder.production_jobs).joinedload(ProductionJob.issues).joinedload(ProductionIssue.reported_by),
    )
    if current_user.role.name == "CUSTOMER":
        query = query.filter(CustomerOrder.customer_id == current_user.id)
    orders = query.order_by(CustomerOrder.id.desc()).all()
    return [_serialize_order(o) for o in orders]


@router.get("/jobs")
def list_production_jobs(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    query = db.query(ProductionJob).options(
        joinedload(ProductionJob.order).joinedload(CustomerOrder.customer).joinedload(User.business_profile),
        joinedload(ProductionJob.order).joinedload(CustomerOrder.quotation).joinedload(Quotation.rfq).joinedload(RFQ.documents),
        joinedload(ProductionJob.assigned_employee),
        joinedload(ProductionJob.updates).joinedload(ProductionUpdate.updated_by),
        joinedload(ProductionJob.issues).joinedload(ProductionIssue.reported_by),
    )
    if current_user.role.name == "EMPLOYEE":
        query = query.filter(ProductionJob.assigned_employee_id == current_user.id)
    elif current_user.role.name == "CUSTOMER":
        query = query.join(CustomerOrder).filter(CustomerOrder.customer_id == current_user.id)
    jobs = query.order_by(ProductionJob.id.desc()).all()
    return [_serialize_job(j) for j in jobs]


@router.post("/jobs/assign")
async def assign_production_job(
    payload: JobAssignRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    order = db.query(CustomerOrder).filter(CustomerOrder.id == payload.order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    emp = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(User.id == payload.assigned_employee_id)
        .first()
    )
    if not emp:
        raise HTTPException(status_code=404, detail="Assigned employee not found")

    job = db.query(ProductionJob).filter(ProductionJob.order_id == order.id).first()
    if job:
        job.assigned_employee_id = emp.id
        job.priority = payload.priority
        job.workstation = payload.workstation
        if payload.instructions:
            job.instructions = payload.instructions
        if payload.target_end_date:
            job.target_end_date = payload.target_end_date
        if job.current_stage in ("ORDER_CREATED", "ORDER_CONFIRMED"):
            job.current_stage = "PRE_PRODUCTION_PLANNING"
            job.progress_percent = max(job.progress_percent, 15)
            order.status = "PRE_PRODUCTION_PLANNING"
    else:
        job_num = f"JOB-KPC-{100 + db.query(ProductionJob).count() + 1}"
        job = ProductionJob(
            job_code=job_num,
            order_id=order.id,
            assigned_employee_id=emp.id,
            title=payload.title or f"Pattern Job for {order.order_number}",
            current_stage="PRE_PRODUCTION_PLANNING",
            progress_percent=15,
            priority=payload.priority,
            workstation=payload.workstation,
            instructions=payload.instructions,
            target_end_date=payload.target_end_date or order.expected_delivery_date,
        )
        db.add(job)
        db.flush()
        order.status = "PRE_PRODUCTION_PLANNING"

    db.add(
        ProductionUpdate(
            job_id=job.id,
            updated_by_id=current_user.id,
            stage=job.current_stage,
            progress_percent=job.progress_percent,
            remarks=f"Assigned to {emp.full_name} at {job.workstation}.",
        )
    )
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="JOB_ASSIGNED",
        entity_type="PRODUCTION_JOB",
        entity_id=str(job.id),
        details={"job_code": job.job_code, "employee": emp.full_name, "order_number": order.order_number},
        notify_role="EMPLOYEE",
        notify_user_id=emp.id,
        notify_title=f"Job {job.job_code} Assigned",
        notify_message=f"You have been assigned {job.title} ({order.order_number}) on {job.workstation}.",
        link_tab="jobs",
    )

    await ws_manager.broadcast_event(
        "JOB_ASSIGNED",
        {
            "job_id": job.id,
            "job_code": job.job_code,
            "order_id": order.id,
            "assigned_employee_id": emp.id,
            "assigned_employee_name": emp.full_name,
            "current_stage": job.current_stage,
            "progress_percent": job.progress_percent,
        },
        target_roles=["ADMIN", "EMPLOYEE", "CUSTOMER"],
    )

    return {"job_id": job.id, "job_code": job.job_code, "assigned_employee": emp.full_name, "stage": job.current_stage}


@router.post("/jobs/{job_id}/progress")
async def update_job_progress(
    job_id: int,
    stage: str = Form(...),
    progress_percent: int = Form(...),
    remarks: str = Form(...),
    photo: Optional[UploadFile] = File(None),
    current_user: User = Depends(require_roles("EMPLOYEE", "ADMIN")),
    db: Session = Depends(get_db_session),
):
    if stage not in PRODUCTION_STAGES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid stage '{stage}'. Allowed: {', '.join(PRODUCTION_STAGES)}",
        )
    if not (0 <= progress_percent <= 100):
        raise HTTPException(status_code=400, detail="progress_percent must be between 0 and 100")

    job = (
        db.query(ProductionJob)
        .options(joinedload(ProductionJob.order))
        .filter(ProductionJob.id == job_id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=404, detail="Production job not found")

    photo_bytes = None
    photo_mime = None
    if photo and photo.filename:
        photo_bytes = await photo.read()
        photo_mime = photo.content_type or "image/png"

    job.current_stage = stage
    job.progress_percent = progress_percent
    if stage == "ORDER_COMPLETED" or progress_percent == 100:
        job.status = "COMPLETED"
        job.progress_percent = 100
        job.completed_at = datetime.now(timezone.utc)
    else:
        job.status = "ACTIVE"

    if job.order:
        job.order.status = stage

    update = ProductionUpdate(
        job_id=job.id,
        updated_by_id=current_user.id,
        stage=stage,
        progress_percent=job.progress_percent,
        remarks=remarks,
        photo_path=None,
        photo_mime=photo_mime,
        photo_data=photo_bytes,
    )
    db.add(update)
    db.flush()
    if photo_bytes is not None:
        update.photo_path = f"/api/orders/updates/{update.id}/photo"
    db.commit()
    photo_path = update.photo_path

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name,
        action="PRODUCTION_PROGRESS_UPDATED",
        entity_type="PRODUCTION_JOB",
        entity_id=str(job.id),
        details={"job_code": job.job_code, "stage": stage, "progress_percent": job.progress_percent},
        notify_role="CUSTOMER",
        notify_user_id=job.order.customer_id if job.order else None,
        notify_title=f"Order {job.order.order_number if job.order else ''} -> {stage}",
        notify_message=f"{job.job_code} reached {stage} ({job.progress_percent}%): {remarks}",
        link_tab="orders",
    )

    await ws_manager.broadcast_event(
        "PRODUCTION_UPDATED",
        {
            "job_id": job.id,
            "job_code": job.job_code,
            "order_id": job.order_id,
            "order_number": job.order.order_number if job.order else "",
            "stage": stage,
            "progress_percent": job.progress_percent,
            "remarks": remarks,
            "photo_path": photo_path,
        },
        target_roles=["ADMIN", "CUSTOMER", "EMPLOYEE"],
    )

    return {
        "job_id": job.id,
        "job_code": job.job_code,
        "stage": job.current_stage,
        "progress_percent": job.progress_percent,
        "status": job.status,
        "photo_path": photo_path,
    }


@router.get("/updates/{update_id}/photo")
def get_production_update_photo(update_id: int, db: Session = Depends(get_db_session)):
    upd = db.query(ProductionUpdate).filter(ProductionUpdate.id == update_id).first()
    if not upd or upd.photo_data is None:
        raise HTTPException(status_code=404, detail="Photo not found")
    return Response(content=upd.photo_data, media_type=upd.photo_mime or "image/png")


@router.post("/jobs/{job_id}/issues", status_code=status.HTTP_201_CREATED)
async def report_production_issue(
    job_id: int,
    payload: ProductionIssueCreate,
    current_user: User = Depends(require_roles("EMPLOYEE", "ADMIN")),
    db: Session = Depends(get_db_session),
):
    job = db.query(ProductionJob).filter(ProductionJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Production job not found")

    issue = ProductionIssue(
        job_id=job.id,
        reported_by_id=current_user.id,
        title=payload.title,
        severity=payload.severity.upper(),
        description=payload.description,
        delay_days=payload.delay_days,
        status="OPEN",
    )
    db.add(issue)
    db.commit()
    db.refresh(issue)

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name,
        action="PRODUCTION_ISSUE_REPORTED",
        entity_type="PRODUCTION_ISSUE",
        entity_id=str(issue.id),
        details={"job_code": job.job_code, "severity": issue.severity, "delay_days": issue.delay_days},
        notify_role="ADMIN",
        notify_title=f"Shop Floor Issue on {job.job_code}",
        notify_message=f"[{issue.severity}] {issue.title} (Est. delay: {issue.delay_days}d)",
        link_tab="production",
    )

    await ws_manager.broadcast_event(
        "PRODUCTION_ISSUE",
        {"job_id": job.id, "issue_id": issue.id, "title": issue.title, "severity": issue.severity},
        target_roles=["ADMIN", "EMPLOYEE"],
    )
    return {"id": issue.id, "status": issue.status, "title": issue.title}


@router.put("/issues/{issue_id}/resolve")
async def resolve_production_issue(
    issue_id: int,
    payload: ProductionIssueResolve,
    current_user: User = Depends(require_roles("ADMIN", "EMPLOYEE")),
    db: Session = Depends(get_db_session),
):
    issue = db.query(ProductionIssue).filter(ProductionIssue.id == issue_id).first()
    if not issue:
        raise HTTPException(status_code=404, detail="Issue not found")
    issue.status = payload.status
    issue.resolution_notes = payload.resolution_notes
    db.commit()
    await ws_manager.broadcast_event("PRODUCTION_ISSUE_RESOLVED", {"issue_id": issue.id})
    return {"id": issue.id, "status": issue.status}


@router.post("/deliveries", status_code=status.HTTP_201_CREATED)
async def create_delivery(
    payload: DeliveryCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    order = db.query(CustomerOrder).filter(CustomerOrder.id == payload.order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    delivery = Delivery(
        order_id=order.id,
        transporter_name=payload.transporter_name,
        lr_number=payload.lr_number,
        vehicle_number=payload.vehicle_number,
        dispatch_date=payload.dispatch_date or datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        receiver_name=payload.receiver_name,
        status="IN_TRANSIT",
    )
    order.status = "SHIPPED_IN_TRANSIT"
    job = db.query(ProductionJob).filter(ProductionJob.order_id == order.id).first()
    if job:
        job.current_stage = "SHIPPED_IN_TRANSIT"
        job.progress_percent = max(job.progress_percent, 85)
        db.add(
            ProductionUpdate(
                job_id=job.id,
                updated_by_id=current_user.id,
                stage="SHIPPED_IN_TRANSIT",
                progress_percent=job.progress_percent,
                remarks=f"Dispatched via {payload.transporter_name} (LR: {payload.lr_number or 'N/A'}).",
            )
        )
    db.add(delivery)
    db.commit()
    db.refresh(delivery)

    await ws_manager.broadcast_event(
        "PRODUCTION_UPDATED",
        {"order_id": order.id, "stage": "SHIPPED_IN_TRANSIT", "progress_percent": 85},
        target_roles=["ADMIN", "CUSTOMER", "EMPLOYEE"],
    )
    return {"id": delivery.id, "status": delivery.status}


@router.post("/direct-checkout", status_code=status.HTTP_201_CREATED)
async def create_direct_checkout_order(
    payload: DirectCheckoutRequest,
    current_user: User = Depends(require_roles("CUSTOMER", "ADMIN")),
    db: Session = Depends(get_db_session),
):
    """Amazon/Flipkart-style instant Buy Now or Multi-Item Cart checkout creating Order + Job + GST Invoice."""
    if not payload.items:
        raise HTTPException(status_code=400, detail="Checkout cart cannot be empty")

    resolved_items = []
    subtotal_inr = 0.0
    max_lead_days = 5

    for entry in payload.items:
        product = db.query(Product).filter(Product.id == entry.product_id).first()
        if not product:
            raise HTTPException(status_code=404, detail=f"Product #{entry.product_id} not found")
        unit_price = round(float(product.base_price_inr), 2)
        line_total = round(unit_price * entry.quantity, 2)
        subtotal_inr += line_total
        max_lead_days = max(max_lead_days, int(product.lead_time_days or 7))
        material_label = (entry.material_option or product.material or "Standard Grade").strip()
        note_suffix = f" ({entry.remarks.strip()})" if entry.remarks and entry.remarks.strip() else ""
        resolved_items.append(
            {
                "product": product,
                "quantity": entry.quantity,
                "material": material_label,
                "item_name": f"{product.name}{note_suffix}",
                "unit_price": unit_price,
                "line_total": line_total,
            }
        )

    subtotal_inr = round(subtotal_inr, 2)
    cgst_inr = round(subtotal_inr * 0.09, 2)
    sgst_inr = round(subtotal_inr * 0.09, 2)
    gst_inr = round(cgst_inr + sgst_inr, 2)
    total_inr = round(subtotal_inr + gst_inr, 2)

    next_order_seq = (db.query(func.coalesce(func.max(CustomerOrder.id), 0)).scalar() or 0) + 1
    ord_num = f"ORD-KPC-{2600 + next_order_seq}"
    expected_date = (datetime.now(timezone.utc) + timedelta(days=max_lead_days)).strftime("%Y-%m-%d")

    company_tag = payload.company_name.strip() if payload.company_name else (
        current_user.business_profile.company_name if current_user.business_profile else current_user.full_name
    )
    gstin_tag = f" | GSTIN: {payload.gstin.strip()}" if payload.gstin and payload.gstin.strip() else ""
    user_notes = f" | Buyer Note: {payload.notes.strip()}" if payload.notes and payload.notes.strip() else ""
    order_notes = (
        f"Direct E-Commerce Checkout | Buyer: {company_tag}{gstin_tag} | "
        f"Phone: {payload.contact_phone.strip()} | Dispatch To: {payload.shipping_address.strip()} | "
        f"Payment: {payload.payment_method}{user_notes}"
    )

    order = CustomerOrder(
        order_number=ord_num,
        customer_id=current_user.id,
        quotation_id=None,
        status="ORDER_CREATED",
        subtotal_inr=subtotal_inr,
        gst_inr=gst_inr,
        total_amount_inr=total_inr,
        payment_status="PENDING",
        expected_delivery_date=expected_date,
        notes=order_notes,
    )
    db.add(order)
    db.flush()

    for item in resolved_items:
        db.add(
            OrderItem(
                order_id=order.id,
                product_id=item["product"].id,
                item_name=item["item_name"],
                material=item["material"],
                quantity=item["quantity"],
                unit_price_inr=item["unit_price"],
                line_total_inr=item["line_total"],
            )
        )

    next_job_seq = (db.query(func.coalesce(func.max(ProductionJob.id), 0)).scalar() or 0) + 1
    job_num = f"JOB-KPC-{100 + next_job_seq}"
    first_title = resolved_items[0]["product"].name
    title_summary = first_title if len(resolved_items) == 1 else f"{first_title} + {len(resolved_items) - 1} more"

    job = ProductionJob(
        job_code=job_num,
        order_id=order.id,
        assigned_employee_id=None,
        title=title_summary[:150],
        current_stage="ORDER_CREATED",
        progress_percent=5,
        priority="NORMAL",
        workstation="Unassigned (Pending Shop Allocation)",
        instructions=order_notes,
        status="ACTIVE",
        target_end_date=expected_date,
    )
    db.add(job)
    db.flush()

    db.add(
        ProductionUpdate(
            job_id=job.id,
            updated_by_id=current_user.id,
            stage="ORDER_CREATED",
            progress_percent=5,
            remarks=f"Direct online order {ord_num} placed via Store Checkout ({payload.payment_method}).",
        )
    )

    next_inv_seq = (db.query(func.coalesce(func.max(CustomerInvoice.id), 0)).scalar() or 0) + 1
    inv_num = f"INV-KPC-26-{next_inv_seq:03d}"
    invoice = CustomerInvoice(
        invoice_number=inv_num,
        order_id=order.id,
        customer_id=current_user.id,
        subtotal_inr=subtotal_inr,
        cgst_inr=cgst_inr,
        sgst_inr=sgst_inr,
        igst_inr=0,
        total_amount_inr=total_inr,
        hsn_sac_code="8480",
        status="ISSUED",
    )
    db.add(invoice)
    db.flush()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name if current_user.role else "CUSTOMER",
        action="DIRECT_CHECKOUT_ORDER",
        entity_type="ORDER",
        entity_id=str(order.id),
        details={
            "order_number": ord_num,
            "invoice_number": inv_num,
            "total_amount_inr": total_inr,
            "items_count": len(resolved_items),
        },
        notify_role="ADMIN",
        notify_title=f"New Online Order {ord_num}",
        notify_message=f"{company_tag} placed direct order {ord_num} (INR {total_inr:,.2f} incl. GST).",
        link_tab="orders",
    )
    db.commit()

    refreshed = (
        db.query(CustomerOrder)
        .options(
            joinedload(CustomerOrder.customer).joinedload(User.business_profile),
            joinedload(CustomerOrder.items),
            joinedload(CustomerOrder.deliveries),
            joinedload(CustomerOrder.production_jobs).joinedload(ProductionJob.assigned_employee),
            joinedload(CustomerOrder.production_jobs).joinedload(ProductionJob.updates).joinedload(ProductionUpdate.updated_by),
            joinedload(CustomerOrder.production_jobs).joinedload(ProductionJob.issues).joinedload(ProductionIssue.reported_by),
        )
        .filter(CustomerOrder.id == order.id)
        .first()
    )
    serialized = _serialize_order(refreshed)
    serialized["invoice"] = {
        "id": invoice.id,
        "invoice_number": invoice.invoice_number,
        "subtotal_inr": float(invoice.subtotal_inr),
        "cgst_inr": float(invoice.cgst_inr),
        "sgst_inr": float(invoice.sgst_inr),
        "total_amount_inr": float(invoice.total_amount_inr),
        "status": invoice.status,
    }

    await ws_manager.broadcast_event(
        "ORDER_CREATED",
        {"order_id": order.id, "order_number": ord_num},
        target_roles=["ADMIN", "CUSTOMER"],
    )
    return serialized
