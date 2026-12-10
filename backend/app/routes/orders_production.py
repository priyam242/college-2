import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from fastapi.responses import RedirectResponse
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload
from app.auth import get_current_user, get_password_hash, require_roles
from app.database import get_db_session
from app.gst_utils import calculate_gst_breakdown, validate_gstin
from app.storage import upload_asset_to_supabase
from app.models import (
    BusinessProfile,
    CustomerInvoice,
    CustomerOrder,
    Delivery,
    InventoryStock,
    Notification,
    OrderItem,
    Payment,
    PRODUCTION_STAGES,
    ProductionIssue,
    ProductionJob,
    ProductionUpdate,
    Quotation,
    RawMaterial,
    RFQ,
    Role,
    User,
)
from app.schemas import (
    AdminDirectOrderCreate,
    DeliveryCreate,
    JobAssignRequest,
    OrderCancelRequest,
    ProductionIssueCreate,
    ProductionIssueResolve,
)
from app.whatsapp_service import (
    build_order_confirmed_wa_message,
    build_order_dispatched_wa_message,
    build_work_completed_wa_message,
    build_work_started_wa_message,
    dispatch_customer_whatsapp,
    queue_inapp_notification,
)
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/orders", tags=["Orders & Production Tracking"])


def _compute_simple_job_status(job: ProductionJob) -> str:
    if (
        job.status == "COMPLETED"
        or job.completed_at is not None
        or job.current_stage in ("ORDER_COMPLETED", "DELIVERED_ACCEPTED")
    ):
        return "COMPLETED"
    if (
        getattr(job, "started_at", None) is not None
        or job.progress_percent >= 25
        or job.current_stage not in ("ORDER_CREATED", "ORDER_CONFIRMED", "CAD_CAM_LAYOUT")
    ):
        return "PENDING"
    return "NEW_INSTRUCTION"


def _serialize_job(job: ProductionJob) -> dict:
    rfq = job.order.quotation.rfq if (job.order and job.order.quotation) else None
    rfq_docs = []
    if rfq:
        rfq_docs = [
            {
                "id": d.id,
                "file_name": d.file_name,
                "file_path": d.file_path,
                "file_ext": d.file_ext,
            }
            for d in rfq.documents
        ]
    raw_notes = (rfq.notes or "") if rfq else ""
    clean_notes = raw_notes.replace("[[TYPE:STANDARD]]", "").replace("[[TYPE:CUSTOM]]", "").strip()
    consumed_parts = []
    for u in sorted(job.updates, key=lambda x: x.id):
        if getattr(u, "consumed_material_name", None) and getattr(u, "consumed_qty", None):
            unit_str = f" {u.consumed_unit}" if getattr(u, "consumed_unit", None) else ""
            consumed_parts.append(f"{u.consumed_qty}{unit_str} {u.consumed_material_name}")
    return {
        "id": job.id,
        "job_code": job.job_code,
        "order_id": job.order_id,
        "order_number": job.order.order_number if job.order else "",
        "order_status": job.order.status if job.order else "",
        "status": job.status,
        "simple_status": _compute_simple_job_status(job),
        "start_date": job.start_date.isoformat() if job.start_date else None,
        "started_at": job.started_at.isoformat() if getattr(job, "started_at", None) else None,
        "completed_at": job.completed_at.isoformat() if job.completed_at else None,
        "consumed_materials_summary": ", ".join(consumed_parts) if consumed_parts else None,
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
        "rfq_number": rfq.rfq_number if rfq else None,
        "pattern_type": rfq.pattern_type if rfq else None,
        "material_preference": rfq.material_preference if rfq else None,
        "casting_alloy": rfq.casting_alloy if rfq else None,
        "length_mm": float(rfq.length_mm) if rfq and rfq.length_mm is not None else None,
        "width_mm": float(rfq.width_mm) if rfq and rfq.width_mm is not None else None,
        "height_mm": float(rfq.height_mm) if rfq and rfq.height_mm is not None else None,
        "shrinkage_allowance": rfq.shrinkage_allowance if rfq else None,
        "draft_angle": rfq.draft_angle if rfq else None,
        "core_box_required": bool(rfq.core_box_required) if rfq else False,
        "core_boxes_count": rfq.core_boxes_count if rfq else 0,
        "quantity": rfq.quantity if rfq else 1,
        "tolerance_spec": rfq.tolerance_spec if rfq else "ISO 2768-f (±0.05 mm)",
        "rfq_notes": clean_notes or None,
        "external_cad_url": getattr(rfq, "external_cad_url", None) if rfq else None,
        "rfq_documents": rfq_docs,
        "updates": [
            {
                "id": u.id,
                "stage": u.stage,
                "progress_percent": u.progress_percent,
                "remarks": u.remarks,
                "photo_path": u.photo_path,
                "consumed_material_id": getattr(u, "consumed_material_id", None),
                "consumed_material_name": getattr(u, "consumed_material_name", None),
                "consumed_qty": getattr(u, "consumed_qty", None),
                "consumed_unit": getattr(u, "consumed_unit", None),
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
    bp = o.customer.business_profile if o.customer else None
    return {
        "id": o.id,
        "order_number": o.order_number,
        "customer_id": o.customer_id,
        "customer_name": o.customer.full_name if o.customer else "",
        "customer_phone": o.customer.phone if o.customer else None,
        "customer_company": (
            bp.company_name
            if bp
            else (o.customer.full_name if o.customer else "")
        ),
        "buyer_address": (bp.billing_address or "") if bp else "",
        "shipping_address": (bp.shipping_address or bp.billing_address or "") if bp else "",
        "quotation_id": o.quotation_id,
        "rfq_id": o.quotation.rfq_id if o.quotation else None,
        "status": o.status,
        "subtotal_inr": float(o.subtotal_inr),
        "gst_inr": float(o.gst_inr),
        "cgst_inr": float(getattr(o, "cgst_inr", 0) or 0),
        "sgst_inr": float(getattr(o, "sgst_inr", 0) or 0),
        "igst_inr": float(getattr(o, "igst_inr", 0) or 0),
        "tax_type": getattr(o, "tax_type", "INTRA_STATE_CGST_SGST"),
        "place_of_supply_code": getattr(o, "place_of_supply_code", "24"),
        "place_of_supply_state": getattr(o, "place_of_supply_state", "Gujarat"),
        "buyer_gstin": getattr(o, "buyer_gstin", None),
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
            for it in sorted(o.items, key=lambda x: x.id or 0)
        ],
        "jobs": [_serialize_job(j) for j in o.production_jobs],
        "deliveries": [
            {
                "id": d.id,
                "challan_number": getattr(d, "challan_number", None) or f"DC-KPC-{d.id:04d}",
                "transporter_name": d.transporter_name,
                "lr_number": d.lr_number,
                "vehicle_number": d.vehicle_number,
                "driver_phone": getattr(d, "driver_phone", None),
                "dispatch_notes": getattr(d, "dispatch_notes", None),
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
    current_user: User = Depends(require_roles("ADMIN", "CUSTOMER")),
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


@router.post("/admin-direct", status_code=status.HTTP_201_CREATED)
async def create_admin_direct_order(
    payload: AdminDirectOrderCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    """Create a walk-in or telephone factory order directly from the Admin Portal."""
    emp = None
    if payload.assigned_employee_id:
        emp = (
            db.query(User)
            .options(joinedload(User.role))
            .filter(User.id == payload.assigned_employee_id)
            .first()
        )
        if not emp or not emp.role or emp.role.name != "EMPLOYEE":
            raise HTTPException(status_code=404, detail="Assigned workshop employee not found")

    eff_gstin = validate_gstin(payload.buyer_gstin)
    gst = calculate_gst_breakdown(
        float(payload.taxable_amount_inr),
        place_of_supply_code=payload.place_of_supply_code,
        place_of_supply_state=payload.place_of_supply_state,
        gstin=eff_gstin,
    )

    customer = None
    clean_email = (payload.buyer_email or "").strip().lower()
    if clean_email:
        customer = (
            db.query(User)
            .options(joinedload(User.role))
            .filter(User.email == clean_email)
            .first()
        )
    if not customer and payload.buyer_phone:
        customer = (
            db.query(User)
            .options(joinedload(User.role))
            .filter(User.phone == payload.buyer_phone)
            .first()
        )

    if not customer:
        cust_role = db.query(Role).filter(Role.name == "CUSTOMER").first()
        if not cust_role:
            raise HTTPException(status_code=500, detail="CUSTOMER role missing in database")
        gen_email = clean_email or f"walkin.{uuid.uuid4().hex[:8]}@walkin.khodelpattern.local"
        customer = User(
            email=gen_email,
            password_hash=get_password_hash(uuid.uuid4().hex),
            full_name=payload.buyer_name.strip(),
            phone=payload.buyer_phone,
            role_id=cust_role.id,
            department="Customer",
            status="ACTIVE",
        )
        db.add(customer)
        db.flush()
        db.add(
            BusinessProfile(
                user_id=customer.id,
                company_name=(payload.company_name or payload.buyer_name).strip(),
                gstin=eff_gstin,
                state=gst["place_of_supply_state"],
                place_of_supply_code=gst["place_of_supply_code"],
                place_of_supply_state=gst["place_of_supply_state"],
                billing_address=(payload.shipping_address or "").strip() or None,
                shipping_address=(payload.shipping_address or "").strip() or None,
            )
        )
        db.flush()

    max_ord_id = db.query(func.max(CustomerOrder.id)).scalar() or 0
    ord_num = f"ORD-KPC-{2600 + max_ord_id + 1}"
    while db.query(CustomerOrder).filter(CustomerOrder.order_number == ord_num).first():
        ord_num = f"ORD-KPC-{uuid.uuid4().hex[:5].upper()}"

    expected_date = (payload.expected_delivery_date or "").strip() or (
        datetime.now(timezone.utc) + timedelta(days=14)
    ).strftime("%Y-%m-%d")

    order_notes_parts = ["Direct Walk-In / Phone Factory Order"]
    if payload.company_name and payload.company_name.strip():
        order_notes_parts.append(f"Buyer: {payload.company_name.strip()}")
    else:
        order_notes_parts.append(f"Buyer: {payload.buyer_name.strip()}")
    if payload.buyer_phone:
        order_notes_parts.append(f"Ph: {payload.buyer_phone}")
    order_notes_parts.append(f"Place of Supply: {gst['place_of_supply_state']} ({gst['place_of_supply_code']})")
    if eff_gstin:
        order_notes_parts.append(f"GSTIN: {eff_gstin}")
    if payload.shipping_address and payload.shipping_address.strip():
        order_notes_parts.append(f"Dispatch To: {payload.shipping_address.strip()}")
    if payload.notes and payload.notes.strip():
        order_notes_parts.append(payload.notes.strip())

    order_status = "CAD_CAM_LAYOUT" if emp else "ORDER_CONFIRMED"
    order = CustomerOrder(
        order_number=ord_num,
        customer_id=customer.id,
        quotation_id=None,
        status=order_status,
        subtotal_inr=round(float(payload.taxable_amount_inr), 2),
        gst_inr=gst["gst_total_inr"],
        cgst_inr=gst["cgst_inr"],
        sgst_inr=gst["sgst_inr"],
        igst_inr=gst["igst_inr"],
        total_amount_inr=gst["total_inr"],
        tax_type=gst["tax_type"],
        place_of_supply_code=gst["place_of_supply_code"],
        place_of_supply_state=gst["place_of_supply_state"],
        buyer_gstin=eff_gstin,
        payment_status="PENDING",
        expected_delivery_date=expected_date,
        notes=" | ".join(order_notes_parts),
    )
    db.add(order)
    db.flush()

    clean_title = payload.pattern_title.strip()
    clean_dims = (payload.dimensions_mm or "").strip()
    item_label = f"{clean_title} ({clean_dims})" if clean_dims else clean_title
    db.add(
        OrderItem(
            order_id=order.id,
            product_id=payload.product_id,
            item_name=item_label,
            material=payload.material.strip(),
            quantity=payload.quantity,
            unit_price_inr=round(float(payload.taxable_amount_inr) / payload.quantity, 2),
            line_total_inr=round(float(payload.taxable_amount_inr), 2),
        )
    )

    max_job_id = db.query(func.max(ProductionJob.id)).scalar() or 0
    job_num = f"JOB-KPC-{100 + max_job_id + 1}"
    while db.query(ProductionJob).filter(ProductionJob.job_code == job_num).first():
        job_num = f"JOB-KPC-{uuid.uuid4().hex[:5].upper()}"

    instr_parts = []
    if clean_dims:
        instr_parts.append(f"Size: {clean_dims}")
    instr_parts.append(f"Material: {payload.material.strip()} (Qty {payload.quantity})")
    if payload.instructions and payload.instructions.strip():
        instr_parts.append(payload.instructions.strip())

    job = ProductionJob(
        job_code=job_num,
        order_id=order.id,
        assigned_employee_id=emp.id if emp else None,
        title=clean_title,
        current_stage="CAD_CAM_LAYOUT" if emp else "ORDER_CONFIRMED",
        progress_percent=15 if emp else 10,
        priority=(payload.priority or "NORMAL").upper(),
        workstation=(payload.workstation or "").strip() or ("Workshop Floor" if emp else "Unassigned (Pending Shop Allocation)"),
        instructions=" | ".join(instr_parts),
        status="ACTIVE",
        target_end_date=expected_date,
    )
    db.add(job)
    db.flush()
    db.add(
        ProductionUpdate(
            job_id=job.id,
            updated_by_id=current_user.id,
            stage=job.current_stage,
            progress_percent=job.progress_percent,
            remarks=(
                f"Direct order created by Admin and assigned to {emp.full_name} at {job.workstation}."
                if emp
                else f"Direct walk-in/phone order {ord_num} created by Admin."
            ),
        )
    )

    max_inv_id = db.query(func.max(CustomerInvoice.id)).scalar() or 0
    inv_num = f"INV-KPC-26-{max_inv_id + 1:03d}"
    while db.query(CustomerInvoice).filter(CustomerInvoice.invoice_number == inv_num).first():
        inv_num = f"INV-KPC-26-{uuid.uuid4().hex[:4].upper()}"

    invoice = CustomerInvoice(
        invoice_number=inv_num,
        order_id=order.id,
        customer_id=customer.id,
        subtotal_inr=round(float(payload.taxable_amount_inr), 2),
        cgst_inr=gst["cgst_inr"],
        sgst_inr=gst["sgst_inr"],
        igst_inr=gst["igst_inr"],
        total_amount_inr=gst["total_inr"],
        hsn_sac_code="8480",
        tax_type=gst["tax_type"],
        place_of_supply_code=gst["place_of_supply_code"],
        place_of_supply_state=gst["place_of_supply_state"],
        buyer_gstin=eff_gstin,
        status="ISSUED",
    )
    db.add(invoice)
    db.flush()

    adv_amt = float(payload.advance_amount_inr or 0)
    if adv_amt > 0:
        pay_ref = (payload.advance_utr_ref or "").strip() or f"KPC-WLK-{uuid.uuid4().hex[:6].upper()}"
        db.add(
            Payment(
                payment_ref=pay_ref,
                order_id=order.id,
                invoice_id=invoice.id,
                amount_inr=round(adv_amt, 2),
                method=(payload.advance_mode or "Cash / Direct").strip(),
                status="SUCCESS",
                notes=f"Direct order advance against {ord_num}",
            )
        )
        if adv_amt >= float(gst["total_inr"]) - 1.0:
            order.payment_status = "PAID"
            invoice.status = "PAID"
        else:
            order.payment_status = "PARTIAL"
            invoice.status = "PARTIALLY_PAID"

    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="ADMIN_DIRECT_ORDER_CREATED",
        entity_type="ORDER",
        entity_id=str(order.id),
        details={
            "order_number": ord_num,
            "job_code": job_num,
            "buyer_name": payload.buyer_name,
            "total_inr": gst["total_inr"],
            "assigned_employee_id": emp.id if emp else None,
        },
        notify_role="EMPLOYEE" if emp else "CUSTOMER",
        notify_user_id=emp.id if emp else customer.id,
        notify_title=f"Job {job_num} Assigned: {clean_title}" if emp else f"Order Confirmed: {ord_num}",
        notify_message=(
            f"Pattern: {clean_title} | Dims: {clean_dims or 'As specified'} | Target: {expected_date} | Instructions: {job.instructions or 'Follow standard QC'}"
            if emp
            else f"Direct factory order {ord_num} (Invoice {inv_num}, Total ₹{gst['total_inr']:,.2f}) created for {payload.company_name or payload.buyer_name}."
        ),
        link_tab="jobs" if emp else "orders",
        event_type_override="JOB_ASSIGNED" if emp else "ORDER_CONFIRMED",
    )
    if emp:
        queue_inapp_notification(
            db=db,
            event_type="ORDER_CONFIRMED",
            title=f"Order Confirmed: {ord_num}",
            message=f"Direct order {ord_num} (Invoice {inv_num}, Total ₹{gst['total_inr']:,.2f}) created for {payload.company_name or payload.buyer_name}.",
            notify_role="CUSTOMER",
            notify_user_id=customer.id,
            link_tab="orders",
            entity_type="ORDER",
            entity_id=str(order.id),
            commit=False,
        )
    adv_txt = f"₹{adv_amt:,.2f} ({payload.advance_utr_ref or payload.advance_mode or 'Cash/Direct'})" if adv_amt > 0 else "Logged as per terms"
    cust_display = (payload.company_name or payload.buyer_name).strip()
    wa_log = dispatch_customer_whatsapp(
        db=db,
        event_type="ORDER_CONFIRMED",
        message_text=build_order_confirmed_wa_message(
            order_number=ord_num,
            invoice_number=inv_num,
            pattern_title=clean_title,
            total_inr=float(gst["total_inr"]),
            advance_info=adv_txt,
            expected_date=expected_date,
            customer_name=cust_display,
        ),
        customer_id=customer.id,
        customer_name=cust_display,
        customer_phone=payload.buyer_phone or customer.phone,
        entity_type="ORDER",
        entity_id=str(order.id),
        commit=True,
    )
    await ws_manager.broadcast_event(
        "ORDER_DIRECT_CREATED",
        {"order_id": order.id, "order_number": ord_num, "job_code": job_num},
        target_roles=["ADMIN", "EMPLOYEE", "CUSTOMER"],
    )

    fresh_order = (
        db.query(CustomerOrder)
        .options(
            joinedload(CustomerOrder.customer).joinedload(User.business_profile),
            joinedload(CustomerOrder.items),
            joinedload(CustomerOrder.deliveries),
            joinedload(CustomerOrder.quotation).joinedload(Quotation.rfq).joinedload(RFQ.documents),
            joinedload(CustomerOrder.production_jobs).joinedload(ProductionJob.assigned_employee),
            joinedload(CustomerOrder.production_jobs).joinedload(ProductionJob.updates).joinedload(ProductionUpdate.updated_by),
            joinedload(CustomerOrder.production_jobs).joinedload(ProductionJob.issues).joinedload(ProductionIssue.reported_by),
        )
        .filter(CustomerOrder.id == order.id)
        .first()
    )
    res = _serialize_order(fresh_order)
    res["invoice_number"] = inv_num
    res["job_code"] = job_num
    res["whatsapp_dispatch"] = wa_log
    return res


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
    order = (
        db.query(CustomerOrder)
        .options(
            joinedload(CustomerOrder.customer).joinedload(User.business_profile),
            joinedload(CustomerOrder.payments),
            joinedload(CustomerOrder.items),
            joinedload(CustomerOrder.quotation).joinedload(Quotation.rfq),
        )
        .filter(CustomerOrder.id == payload.order_id)
        .first()
    )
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
            job.current_stage = "CAD_CAM_LAYOUT"
            job.progress_percent = max(job.progress_percent, 15)
            order.status = "CAD_CAM_LAYOUT"
    else:
        job_num = f"JOB-KPC-{100 + db.query(ProductionJob).count() + 1}"
        job = ProductionJob(
            job_code=job_num,
            order_id=order.id,
            assigned_employee_id=emp.id,
            title=payload.title or f"Pattern Job for {order.order_number}",
            current_stage="CAD_CAM_LAYOUT",
            progress_percent=15,
            priority=payload.priority,
            workstation=payload.workstation,
            instructions=payload.instructions,
            target_end_date=payload.target_end_date or order.expected_delivery_date,
        )
        db.add(job)
        db.flush()
        order.status = "CAD_CAM_LAYOUT"

    mat_note = ""
    if payload.deduct_material_id and payload.deduct_qty:
        stock = (
            db.query(InventoryStock)
            .filter(InventoryStock.raw_material_id == payload.deduct_material_id)
            .first()
        )
        if stock:
            stock.quantity_on_hand = max(0.0, round(stock.quantity_on_hand - float(payload.deduct_qty), 2))
            mat_note = f" | Material allocated: -{payload.deduct_qty} units (ID #{payload.deduct_material_id})"

    db.add(
        ProductionUpdate(
            job_id=job.id,
            updated_by_id=current_user.id,
            stage=job.current_stage,
            progress_percent=job.progress_percent,
            remarks=f"Assigned to {emp.full_name} at {job.workstation}.{mat_note}",
        )
    )
    db.commit()
    if mat_note:
        await ws_manager.broadcast_event("INVENTORY_UPDATED", {"material_id": payload.deduct_material_id})

    rfq_obj = order.quotation.rfq if order.quotation else None
    dims_summary = (
        f"{int(rfq_obj.length_mm)}x{int(rfq_obj.width_mm)}x{int(rfq_obj.height_mm)} mm"
        if rfq_obj and rfq_obj.length_mm
        else (order.items[0].dimensions_mm if order.items and order.items[0].dimensions_mm else "As per drawing")
    )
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
        recipient_email=emp.email,
        recipient_name=emp.full_name,
        notify_title=f"Job {job.job_code} Assigned: {job.title}",
        notify_message=(
            f"Pattern: {job.title} | Dims: {dims_summary} | Target: {job.target_end_date or 'TBD'} | "
            f"Instructions: {job.instructions or 'Standard workshop QC'}"
        ),
        link_tab="jobs",
        cta_hint="Open Workshop Tasks & History to inspect instructions/CAD drawing and click Start Work.",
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


async def _apply_progress_update(
    *,
    job: ProductionJob,
    stage: str,
    progress_percent: int,
    remarks: str,
    consumed_material_id: Optional[int],
    consumed_qty: Optional[float],
    photo: Optional[UploadFile],
    current_user: User,
    db: Session,
    force_complete: bool = False,
) -> dict:
    consumed_name = None
    consumed_unit = None
    consumed_val = None
    remaining_stock = None
    is_low_stock = False
    if consumed_material_id is not None and consumed_qty is not None and float(consumed_qty) > 0:
        mat = (
            db.query(RawMaterial)
            .options(joinedload(RawMaterial.stock))
            .filter(RawMaterial.id == consumed_material_id)
            .first()
        )
        if not mat:
            raise HTTPException(status_code=404, detail="Selected raw material not found in store")
        stock = mat.stock
        if not stock:
            raise HTTPException(status_code=400, detail=f"No store stock record found for {mat.name}")
        qty_to_deduct = round(float(consumed_qty), 2)
        if qty_to_deduct > float(stock.quantity_on_hand):
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for {mat.name}: available {stock.quantity_on_hand} {mat.unit}, requested {qty_to_deduct} {mat.unit}.",
            )
        stock.quantity_on_hand = round(float(stock.quantity_on_hand) - qty_to_deduct, 2)
        consumed_name = mat.name
        consumed_unit = mat.unit
        consumed_val = qty_to_deduct
        remaining_stock = stock.quantity_on_hand
        is_low_stock = stock.quantity_on_hand <= float(mat.reorder_level)
        if is_low_stock:
            queue_inapp_notification(
                db=db,
                event_type="LOW_STOCK_ALERT",
                title=f"Low Stock Alert: {mat.name}",
                message=(
                    f"Job {job.job_code} consumed {qty_to_deduct} {mat.unit}. "
                    f"Remaining: {remaining_stock} {mat.unit} (Reorder level: {mat.reorder_level} {mat.unit})."
                ),
                notify_role="ADMIN",
                link_tab="inventory",
                entity_type="INVENTORY",
                entity_id=str(mat.id),
                commit=False,
            )

    photo_bytes = None
    photo_mime = None
    external_url = None
    if photo and photo.filename:
        photo_bytes = await photo.read()
        if len(photo_bytes) > 2 * 1024 * 1024:
            raise HTTPException(
                status_code=413,
                detail="QC photo exceeds 2 MB limit. Please upload a compressed image under 2 MB.",
            )
        photo_mime = photo.content_type or "image/png"
        external_url = await upload_asset_to_supabase(
            "production-qc", photo.filename, photo_bytes, photo_mime
        )

    now = datetime.now(timezone.utc)
    if getattr(job, "started_at", None) is None and (
        progress_percent >= 25 or stage not in ("ORDER_CREATED", "ORDER_CONFIRMED", "CAD_CAM_LAYOUT")
    ):
        job.started_at = now

    job.current_stage = stage
    job.progress_percent = progress_percent
    if force_complete or stage == "ORDER_COMPLETED" or progress_percent == 100:
        job.status = "COMPLETED"
        job.progress_percent = 100
        job.completed_at = now
        if getattr(job, "started_at", None) is None:
            job.started_at = job.start_date or now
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
        photo_path=external_url,
        photo_mime=photo_mime,
        photo_data=None if external_url else photo_bytes,
        external_url=external_url,
        consumed_material_id=consumed_material_id if consumed_val else None,
        consumed_material_name=consumed_name,
        consumed_qty=consumed_val,
        consumed_unit=consumed_unit,
    )
    db.add(update)
    db.flush()
    if photo_bytes is not None and not external_url:
        update.photo_path = f"/api/orders/updates/{update.id}/photo"
    db.commit()
    photo_path = update.photo_path

    if consumed_val is not None:
        await ws_manager.broadcast_event(
            "INVENTORY_UPDATED",
            {"material_id": consumed_material_id, "remaining_stock": remaining_stock, "is_low_stock": is_low_stock},
            target_roles=["ADMIN", "EMPLOYEE"],
        )

    is_done_stage = force_complete or stage in ("READY_FOR_DISPATCH", "ORDER_COMPLETED") or job.progress_percent == 100
    ord_num = job.order.order_number if job.order else job.job_code
    if is_done_stage:
        record_audit_and_notification(
            db=db,
            actor_id=current_user.id,
            actor_email=current_user.email,
            actor_role=current_user.role.name,
            action="WORK_COMPLETED",
            entity_type="PRODUCTION_JOB",
            entity_id=str(job.id),
            details={
                "job_code": job.job_code,
                "stage": stage,
                "progress_percent": job.progress_percent,
                "consumed_material": consumed_name,
                "consumed_qty": consumed_val,
            },
            notify_role="ADMIN",
            notify_title=f"Job {job.job_code} Completed — Ready for Dispatch",
            notify_message=f"{current_user.full_name} marked {job.title} ({ord_num}) completed & QC ready: {remarks}",
            link_tab="production",
            cta_hint="Open Active Orders & Jobs to schedule Dispatch & LR/Challan.",
        )
        if job.order and job.order.customer_id:
            queue_inapp_notification(
                db=db,
                event_type="WORK_COMPLETED",
                title=f"Pattern Fabrication & QC Completed: {ord_num}",
                message=f"Your pattern {job.title} ({ord_num}) completed fabrication and dimensional QC inspection at our Odhav workshop.",
                notify_role="CUSTOMER",
                notify_user_id=job.order.customer_id,
                link_tab="orders",
                entity_type="ORDER",
                entity_id=str(job.order.id),
                commit=False,
            )
            cust_u = job.order.customer
            cust_label = (
                cust_u.business_profile.company_name
                if cust_u and getattr(cust_u, "business_profile", None)
                else (cust_u.full_name if cust_u else "Valued Customer")
            )
            dispatch_customer_whatsapp(
                db=db,
                event_type="WORK_COMPLETED",
                message_text=build_work_completed_wa_message(
                    order_number=ord_num,
                    job_code=job.job_code,
                    pattern_title=job.title,
                    customer_name=cust_label,
                ),
                customer_id=job.order.customer_id,
                customer_name=cust_label,
                customer_phone=cust_u.phone if cust_u else None,
                entity_type="ORDER",
                entity_id=str(job.order.id),
                commit=True,
            )
    else:
        record_audit_and_notification(
            db=db,
            actor_id=current_user.id,
            actor_email=current_user.email,
            actor_role=current_user.role.name,
            action="PRODUCTION_PROGRESS_UPDATED",
            entity_type="PRODUCTION_JOB",
            entity_id=str(job.id),
            details={
                "job_code": job.job_code,
                "stage": stage,
                "progress_percent": job.progress_percent,
                "consumed_material": consumed_name,
                "consumed_qty": consumed_val,
            },
            notify_role="CUSTOMER",
            notify_user_id=job.order.customer_id if job.order else None,
            notify_title=f"Order {ord_num} Progress Updated",
            notify_message=f"{job.job_code} updated ({job.progress_percent}%): {remarks}",
            link_tab="orders",
        )

    await ws_manager.broadcast_event(
        "PRODUCTION_UPDATED",
        {
            "job_id": job.id,
            "job_code": job.job_code,
            "order_id": job.order_id,
            "order_number": ord_num,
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
        "simple_status": _compute_simple_job_status(job),
        "photo_path": photo_path,
        "consumed_material_name": consumed_name,
        "consumed_qty": consumed_val,
        "consumed_unit": consumed_unit,
        "remaining_stock": remaining_stock,
        "is_low_stock": is_low_stock,
    }


@router.post("/jobs/{job_id}/start")
async def start_production_job(
    job_id: int,
    current_user: User = Depends(require_roles("EMPLOYEE", "ADMIN")),
    db: Session = Depends(get_db_session),
):
    job = (
        db.query(ProductionJob)
        .options(joinedload(ProductionJob.order))
        .filter(ProductionJob.id == job_id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=404, detail="Production job not found")
    if current_user.role.name == "EMPLOYEE" and job.assigned_employee_id != current_user.id:
        raise HTTPException(status_code=403, detail="This job is not assigned to you")

    now = datetime.now(timezone.utc)
    if getattr(job, "started_at", None) is None:
        job.started_at = now
    job.status = "ACTIVE"
    job.completed_at = None
    if job.current_stage in ("ORDER_CREATED", "ORDER_CONFIRMED", "CAD_CAM_LAYOUT"):
        job.current_stage = "WOOD_CNC_MACHINING"
    job.progress_percent = max(job.progress_percent or 0, 40)
    if job.order and job.order.status in ("ORDER_CREATED", "ORDER_CONFIRMED", "CAD_CAM_LAYOUT"):
        job.order.status = job.current_stage

    db.add(
        ProductionUpdate(
            job_id=job.id,
            updated_by_id=current_user.id,
            stage=job.current_stage,
            progress_percent=job.progress_percent,
            remarks=f"Work started on workshop floor by {current_user.full_name}.",
        )
    )
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name,
        action="WORK_STARTED",
        entity_type="PRODUCTION_JOB",
        entity_id=str(job.id),
        details={"job_code": job.job_code, "started_by": current_user.full_name},
        notify_role="ADMIN",
        notify_title=f"Job {job.job_code} Started",
        notify_message=f"{current_user.full_name} started fabrication for {job.title} at Odhav workshop.",
        link_tab="production",
    )
    if job.order and job.order.customer_id:
        queue_inapp_notification(
            db=db,
            event_type="WORK_STARTED",
            title=f"Fabrication Started: {job.order.order_number}",
            message=f"Pattern fabrication for '{job.title}' ({job.order.order_number}) has started at our Odhav G.I.D.C. workshop.",
            notify_role="CUSTOMER",
            notify_user_id=job.order.customer_id,
            link_tab="orders",
            entity_type="ORDER",
            entity_id=str(job.order.id),
            commit=False,
        )
        cust_u = job.order.customer
        cust_label = (
            cust_u.business_profile.company_name
            if cust_u and getattr(cust_u, "business_profile", None)
            else (cust_u.full_name if cust_u else "Valued Customer")
        )
        dispatch_customer_whatsapp(
            db=db,
            event_type="WORK_STARTED",
            message_text=build_work_started_wa_message(
                order_number=job.order.order_number,
                job_code=job.job_code,
                pattern_title=job.title,
                customer_name=cust_label,
            ),
            customer_id=job.order.customer_id,
            customer_name=cust_label,
            customer_phone=cust_u.phone if cust_u else None,
            entity_type="ORDER",
            entity_id=str(job.order.id),
            commit=True,
        )
    await ws_manager.broadcast_event(
        "PRODUCTION_UPDATED",
        {"job_id": job.id, "job_code": job.job_code, "simple_status": "PENDING"},
        target_roles=["ADMIN", "CUSTOMER", "EMPLOYEE"],
    )
    return {
        "job_id": job.id,
        "job_code": job.job_code,
        "status": job.status,
        "simple_status": "PENDING",
        "started_at": job.started_at.isoformat(),
    }


@router.post("/jobs/{job_id}/complete")
async def complete_production_job(
    job_id: int,
    remarks: Optional[str] = Form("Pattern fabrication and workshop quality check completed."),
    consumed_material_id: Optional[int] = Form(None),
    consumed_qty: Optional[float] = Form(None),
    photo: Optional[UploadFile] = File(None),
    current_user: User = Depends(require_roles("EMPLOYEE", "ADMIN")),
    db: Session = Depends(get_db_session),
):
    job = (
        db.query(ProductionJob)
        .options(joinedload(ProductionJob.order))
        .filter(ProductionJob.id == job_id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=404, detail="Production job not found")
    if current_user.role.name == "EMPLOYEE" and job.assigned_employee_id != current_user.id:
        raise HTTPException(status_code=403, detail="This job is not assigned to you")

    clean_remarks = (remarks or "").strip() or "Pattern fabrication and workshop quality check completed."
    return await _apply_progress_update(
        job=job,
        stage="READY_FOR_DISPATCH",
        progress_percent=100,
        remarks=clean_remarks,
        consumed_material_id=consumed_material_id,
        consumed_qty=consumed_qty,
        photo=photo,
        current_user=current_user,
        db=db,
        force_complete=True,
    )


@router.post("/jobs/{job_id}/reopen")
async def reopen_production_job(
    job_id: int,
    payload: Optional[OrderCancelRequest] = None,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    job = (
        db.query(ProductionJob)
        .options(joinedload(ProductionJob.order), joinedload(ProductionJob.assigned_employee))
        .filter(ProductionJob.id == job_id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=404, detail="Production job not found")

    reason = (payload.reason if payload and payload.reason else "").strip() or "Reopened by Admin for QC / rework."
    now = datetime.now(timezone.utc)
    job.status = "ACTIVE"
    job.completed_at = None
    if getattr(job, "started_at", None) is None:
        job.started_at = now
    job.current_stage = "WOOD_CNC_MACHINING"
    job.progress_percent = 60
    if job.order and job.order.status in ("READY_FOR_DISPATCH", "ORDER_COMPLETED", "DELIVERED_ACCEPTED"):
        job.order.status = "WOOD_CNC_MACHINING"

    db.add(
        ProductionUpdate(
            job_id=job.id,
            updated_by_id=current_user.id,
            stage=job.current_stage,
            progress_percent=job.progress_percent,
            remarks=f"Reopened to Pending by Admin: {reason}",
        )
    )
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="JOB_REOPENED",
        entity_type="PRODUCTION_JOB",
        entity_id=str(job.id),
        details={"job_code": job.job_code, "reason": reason},
        notify_role="EMPLOYEE",
        notify_user_id=job.assigned_employee_id,
        recipient_email=job.assigned_employee.email if job.assigned_employee else None,
        recipient_name=job.assigned_employee.full_name if job.assigned_employee else None,
        notify_title=f"Job {job.job_code} Reopened: {job.title}",
        notify_message=(
            f"Admin reopened {job.job_code} ({job.title}) to Pending | Target: {job.target_end_date or 'TBD'} | "
            f"Instructions: {reason}"
        ),
        link_tab="jobs",
    )
    await ws_manager.broadcast_event(
        "PRODUCTION_UPDATED",
        {"job_id": job.id, "job_code": job.job_code, "simple_status": "PENDING"},
        target_roles=["ADMIN", "CUSTOMER", "EMPLOYEE"],
    )
    return {
        "job_id": job.id,
        "job_code": job.job_code,
        "status": job.status,
        "simple_status": "PENDING",
    }


@router.post("/jobs/{job_id}/progress")
async def update_job_progress(
    job_id: int,
    stage: str = Form(...),
    progress_percent: int = Form(...),
    remarks: str = Form(...),
    consumed_material_id: Optional[int] = Form(None),
    consumed_qty: Optional[float] = Form(None),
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

    return await _apply_progress_update(
        job=job,
        stage=stage,
        progress_percent=progress_percent,
        remarks=remarks,
        consumed_material_id=consumed_material_id,
        consumed_qty=consumed_qty,
        photo=photo,
        current_user=current_user,
        db=db,
        force_complete=False,
    )


@router.get("/updates/{update_id}/photo")
def get_production_update_photo(update_id: int, db: Session = Depends(get_db_session)):
    upd = db.query(ProductionUpdate).filter(ProductionUpdate.id == update_id).first()
    if not upd:
        raise HTTPException(status_code=404, detail="Photo not found")
    if getattr(upd, "external_url", None):
        return RedirectResponse(url=upd.external_url, status_code=302)
    if upd.photo_data is None:
        raise HTTPException(status_code=404, detail="Photo not found")
    return Response(
        content=upd.photo_data,
        media_type=upd.photo_mime or "image/png",
        headers={"Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"},
    )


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
    issue = (
        db.query(ProductionIssue)
        .options(joinedload(ProductionIssue.job))
        .filter(ProductionIssue.id == issue_id)
        .first()
    )
    if not issue:
        raise HTTPException(status_code=404, detail="Issue not found")
    issue.status = payload.status
    issue.resolution_notes = payload.resolution_notes
    db.commit()
    target_emp_id = issue.reported_by_id or (issue.job.assigned_employee_id if issue.job else None)
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name,
        action="PRODUCTION_ISSUE_RESOLVED",
        entity_type="PRODUCTION_ISSUE",
        entity_id=str(issue.id),
        details={"status": issue.status, "resolution_notes": payload.resolution_notes},
        notify_role="EMPLOYEE",
        notify_user_id=target_emp_id,
        notify_title=f"Workshop Issue Resolved: {issue.title}",
        notify_message=f"Status: {issue.status} — Note: {payload.resolution_notes or 'Resolved by Administration.'}",
        link_tab="issues",
        event_type_override="SUPPORT_REPLY",
    )
    await ws_manager.broadcast_event("PRODUCTION_ISSUE_RESOLVED", {"issue_id": issue.id})
    return {"id": issue.id, "status": issue.status}


@router.post("/deliveries", status_code=status.HTTP_201_CREATED)
async def create_delivery(
    payload: DeliveryCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    order = (
        db.query(CustomerOrder)
        .options(
            joinedload(CustomerOrder.customer).joinedload(User.business_profile),
            joinedload(CustomerOrder.payments),
            joinedload(CustomerOrder.items),
            joinedload(CustomerOrder.quotation).joinedload(Quotation.rfq),
        )
        .filter(CustomerOrder.id == payload.order_id)
        .first()
    )
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    challan_no = (payload.challan_number or "").strip() or f"DC-KPC-{100 + db.query(Delivery).count() + 1}"
    delivery = Delivery(
        order_id=order.id,
        challan_number=challan_no,
        transporter_name=payload.transporter_name,
        lr_number=payload.lr_number,
        vehicle_number=payload.vehicle_number,
        driver_phone=payload.driver_phone,
        dispatch_notes=payload.dispatch_notes,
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
                remarks=f"Challan {challan_no} dispatched via {payload.transporter_name} (LR: {payload.lr_number or 'N/A'}, Vehicle: {payload.vehicle_number or 'Tempo'}).",
            )
        )
    db.add(delivery)
    db.commit()
    db.refresh(delivery)

    paid_sum = sum(float(p.amount_inr or 0) for p in (order.payments or []) if p.status == "SUCCESS")
    balance_due = max(0.0, round(float(order.total_amount_inr or 0) - paid_sum, 2))
    bal_msg = (
        f" Balance due: ₹{balance_due:,.2f} (check A4 GST Invoice)."
        if balance_due > 1.0
        else " Full payment received."
    )
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="ORDER_DISPATCHED",
        entity_type="DELIVERY",
        entity_id=str(delivery.id),
        details={"order_number": order.order_number, "challan_number": challan_no, "lr_number": payload.lr_number},
        notify_role="CUSTOMER",
        notify_user_id=order.customer_id,
        notify_title=f"Order Dispatched: {order.order_number} (LR: {payload.lr_number or challan_no})",
        notify_message=(
            f"Dispatched via {payload.transporter_name} | Vehicle: {payload.vehicle_number or 'N/A'} | "
            f"LR/Bilty: {payload.lr_number or 'N/A'} | Driver Ph: {payload.driver_phone or 'N/A'} | "
            f"Challan: {challan_no}.{bal_msg}"
        ),
        link_tab="orders",
    )
    cust_u = order.customer
    cust_label = (
        cust_u.business_profile.company_name
        if cust_u and getattr(cust_u, "business_profile", None)
        else (cust_u.full_name if cust_u else "Valued Customer")
    )
    wa_log = dispatch_customer_whatsapp(
        db=db,
        event_type="ORDER_DISPATCHED",
        message_text=build_order_dispatched_wa_message(
            order_number=order.order_number,
            challan_number=challan_no,
            transporter_name=payload.transporter_name,
            vehicle_number=payload.vehicle_number,
            lr_number=payload.lr_number,
            driver_phone=payload.driver_phone,
            balance_due=balance_due,
            customer_name=cust_label,
        ),
        customer_id=order.customer_id,
        customer_name=cust_label,
        customer_phone=cust_u.phone if cust_u else None,
        entity_type="DELIVERY",
        entity_id=str(delivery.id),
        commit=True,
    )

    await ws_manager.broadcast_event(
        "PRODUCTION_UPDATED",
        {"order_id": order.id, "stage": "SHIPPED_IN_TRANSIT", "progress_percent": 85},
        target_roles=["ADMIN", "CUSTOMER", "EMPLOYEE"],
    )
    return {
        "id": delivery.id,
        "challan_number": delivery.challan_number,
        "transporter_name": delivery.transporter_name,
        "lr_number": delivery.lr_number,
        "vehicle_number": delivery.vehicle_number,
        "driver_phone": delivery.driver_phone,
        "status": delivery.status,
        "whatsapp_dispatch": wa_log,
    }


PRE_MACHINING_STAGES = {"ORDER_CREATED", "ORDER_CONFIRMED", "CAD_CAM_LAYOUT"}


@router.post("/{order_id}/cancel")
async def cancel_order(
    order_id: int,
    payload: OrderCancelRequest,
    current_user: User = Depends(require_roles("CUSTOMER", "ADMIN")),
    db: Session = Depends(get_db_session),
):
    """Customer can cancel an order strictly BEFORE fabrication machining begins; afterwards requires Admin."""
    order = (
        db.query(CustomerOrder)
        .options(joinedload(CustomerOrder.production_jobs))
        .filter(CustomerOrder.id == order_id)
        .first()
    )
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    if role_name == "CUSTOMER" and order.customer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized for this order")
    if order.status == "CANCELLED":
        return {"order_id": order.id, "order_number": order.order_number, "status": "CANCELLED"}

    active_job = order.production_jobs[0] if order.production_jobs else None
    current_stage = active_job.current_stage if active_job else order.status

    if role_name == "CUSTOMER" and current_stage not in PRE_MACHINING_STAGES:
        raise HTTPException(
            status_code=400,
            detail="Fabrication machining has already started; cancellation now requires Admin approval.",
        )

    order.status = "CANCELLED"
    if active_job:
        active_job.status = "CANCELLED"
        db.add(
            ProductionUpdate(
                job_id=active_job.id,
                updated_by_id=current_user.id,
                stage=active_job.current_stage,
                progress_percent=active_job.progress_percent,
                remarks=f"Order cancelled by {role_name}: {payload.reason or 'Pre-machining cancellation'}",
            )
        )
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=role_name,
        action="ORDER_CANCELLED",
        entity_type="ORDER",
        entity_id=str(order.id),
        details={"order_number": order.order_number, "reason": payload.reason},
        notify_role="ADMIN" if role_name == "CUSTOMER" else "CUSTOMER",
        notify_user_id=None if role_name == "CUSTOMER" else order.customer_id,
        notify_title=f"Order {order.order_number} Cancelled",
        notify_message=f"{order.order_number} was cancelled ({payload.reason or 'Pre-machining'}).",
        link_tab="orders",
    )
    await ws_manager.broadcast_event(
        "ORDER_CANCELLED",
        {"order_id": order.id, "order_number": order.order_number},
        target_roles=["ADMIN", "CUSTOMER", "EMPLOYEE"],
    )
    return {"order_id": order.id, "order_number": order.order_number, "status": "CANCELLED"}


@router.post("/{order_id}/confirm-delivery")
async def confirm_order_delivery(
    order_id: int,
    current_user: User = Depends(require_roles("CUSTOMER", "ADMIN")),
    db: Session = Depends(get_db_session),
):
    """Customer confirms pattern receipt & dimensional acceptance, marking order delivered/completed."""
    order = (
        db.query(CustomerOrder)
        .options(joinedload(CustomerOrder.production_jobs), joinedload(CustomerOrder.deliveries))
        .filter(CustomerOrder.id == order_id)
        .first()
    )
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    if role_name == "CUSTOMER" and order.customer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized for this order")

    final_stage = "ORDER_COMPLETED" if order.payment_status == "PAID" else "DELIVERED_ACCEPTED"
    final_pct = 100 if final_stage == "ORDER_COMPLETED" else 97
    order.status = final_stage
    for d in order.deliveries:
        d.status = "DELIVERED"
        d.delivered_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    for job in order.production_jobs:
        job.current_stage = final_stage
        job.progress_percent = final_pct
        if final_stage == "ORDER_COMPLETED":
            job.status = "COMPLETED"
            job.completed_at = datetime.now(timezone.utc)
        db.add(
            ProductionUpdate(
                job_id=job.id,
                updated_by_id=current_user.id,
                stage=final_stage,
                progress_percent=final_pct,
                remarks="Customer confirmed pattern delivery & acceptance.",
            )
        )
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=role_name,
        action="DELIVERY_CONFIRMED",
        entity_type="ORDER",
        entity_id=str(order.id),
        details={"order_number": order.order_number, "stage": final_stage},
        notify_role="ADMIN",
        notify_title=f"Delivery Accepted: {order.order_number}",
        notify_message=f"Customer confirmed receipt of {order.order_number} ({final_stage}).",
        link_tab="orders",
    )
    await ws_manager.broadcast_event(
        "PRODUCTION_UPDATED",
        {"order_id": order.id, "stage": final_stage, "progress_percent": final_pct},
        target_roles=["ADMIN", "CUSTOMER", "EMPLOYEE"],
    )
    return {"order_id": order.id, "status": order.status, "progress_percent": final_pct}
