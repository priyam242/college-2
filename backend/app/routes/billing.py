import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload
from app.auth import get_current_user, get_optional_user, require_roles
from app.database import get_db_session
from app.whatsapp_service import (
    build_support_reply_wa_message,
    dispatch_customer_whatsapp,
    queue_inapp_notification,
    serialize_notification,
)
from app.models import (
    Company,
    Complaint,
    CustomerInvoice,
    CustomerOrder,
    Inquiry,
    Notification,
    Payment,
    User,
)
from app.schemas import (
    ComplaintCreate,
    ComplaintResolve,
    InquiryCreate,
    InquiryReply,
    PaymentCreate,
)
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/billing", tags=["Invoices, Payments & Support"])


@router.get("/invoices")
def list_invoices(
    current_user: User = Depends(require_roles("ADMIN", "CUSTOMER")),
    db: Session = Depends(get_db_session),
):
    query = db.query(CustomerInvoice).options(
        joinedload(CustomerInvoice.order).joinedload(CustomerOrder.items),
        joinedload(CustomerInvoice.order).joinedload(CustomerOrder.payments),
        joinedload(CustomerInvoice.customer).joinedload(User.business_profile),
    )
    if current_user.role.name == "CUSTOMER":
        query = query.filter(CustomerInvoice.customer_id == current_user.id)
    invoices = query.order_by(CustomerInvoice.id.desc()).all()
    company = db.query(Company).first()

    results = []
    for inv in invoices:
        paid_total = (
            sum(float(p.amount_inr) for p in inv.order.payments if p.status == "SUCCESS")
            if inv.order
            else 0.0
        )
        cust_bp = inv.customer.business_profile if inv.customer else None
        cgst_val = float(inv.cgst_inr or 0)
        sgst_val = float(inv.sgst_inr or 0)
        igst_val = float(inv.igst_inr or 0)
        tax_type = getattr(inv, "tax_type", None) or ("INTER_STATE_IGST" if igst_val > 0 else "INTRA_STATE_CGST_SGST")
        pos_code = getattr(inv, "place_of_supply_code", None) or (cust_bp.place_of_supply_code if cust_bp else "24") or "24"
        pos_state = getattr(inv, "place_of_supply_state", None) or (cust_bp.place_of_supply_state if cust_bp else "Gujarat") or "Gujarat"
        buyer_gstin = getattr(inv, "buyer_gstin", None) or (cust_bp.gstin if cust_bp else None) or "Unregistered / B2B"
        results.append(
            {
                "id": inv.id,
                "invoice_number": inv.invoice_number,
                "order_id": inv.order_id,
                "order_number": inv.order.order_number if inv.order else "",
                "subtotal_inr": float(inv.subtotal_inr),
                "cgst_inr": cgst_val,
                "sgst_inr": sgst_val,
                "igst_inr": igst_val,
                "cgst_rate": 0.0 if tax_type == "INTER_STATE_IGST" else 9.0,
                "sgst_rate": 0.0 if tax_type == "INTER_STATE_IGST" else 9.0,
                "igst_rate": 18.0 if tax_type == "INTER_STATE_IGST" else 0.0,
                "tax_type": tax_type,
                "place_of_supply_code": pos_code,
                "place_of_supply_state": pos_state,
                "total_amount_inr": float(inv.total_amount_inr),
                "paid_amount_inr": round(paid_total, 2),
                "balance_due_inr": max(0.0, round(float(inv.total_amount_inr) - paid_total, 2)),
                "hsn_sac_code": inv.hsn_sac_code or (company.hsn_code if company else "8480"),
                "status": inv.status,
                "issued_at": inv.issued_at.isoformat(),
                "seller": {
                    "name": company.name if company else "Khodel Pattern Craft",
                    "address": company.address if company else "L/564, G.I.D.C. Estate, Odhav, Ahmedabad - 382415",
                    "gstin": company.gstin if company else "24AAEFK7650C1ZM",
                    "state_code": company.state_code if company else "24",
                    "state_name": "Gujarat" if (not company or company.state_code == "24") else f"Code {company.state_code}",
                    "email": company.email if company else "info@khodelpattern.com",
                    "phone": f"{company.phone_landline} | {company.phone_mobile}" if company else "079-22971570 | +91 9979231737",
                    "whatsapp_number": (company.whatsapp_number or "") if company else "",
                    "bank_name": company.bank_name if company else "",
                    "bank_branch": getattr(company, "bank_branch", "") if company else "",
                    "bank_account_holder": getattr(company, "bank_account_holder", "") if company else "",
                    "account_number": company.account_number if company else "",
                    "ifsc_code": company.ifsc_code if company else "",
                    "bank_upi_id": getattr(company, "bank_upi_id", "") if company else "",
                },
                "buyer": {
                    "company_name": cust_bp.company_name if cust_bp else (inv.customer.full_name if inv.customer else ""),
                    "gstin": buyer_gstin,
                    "place_of_supply": f"{pos_state} ({pos_code})",
                    "address": (cust_bp.billing_address or cust_bp.shipping_address) if cust_bp else "",
                    "shipping_address": (cust_bp.shipping_address or cust_bp.billing_address) if cust_bp else "",
                    "contact": inv.customer.full_name if inv.customer else "",
                    "email": inv.customer.email if inv.customer else "",
                },
                "payments": [
                    {
                        "payment_ref": p.payment_ref,
                        "amount_inr": float(p.amount_inr),
                        "method": p.method,
                        "notes": p.notes,
                        "paid_at": p.paid_at.isoformat(),
                    }
                    for p in (inv.order.payments if inv.order else [])
                    if p.status == "SUCCESS"
                ],
                "items": [
                    {
                        "item_name": it.item_name,
                        "material": it.material,
                        "quantity": it.quantity,
                        "unit_price_inr": float(it.unit_price_inr),
                        "line_total_inr": float(it.line_total_inr),
                    }
                    for it in (inv.order.items if inv.order else [])
                ],
            }
        )
    return results


@router.get("/payments")
def list_payments(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    query = db.query(Payment).options(joinedload(Payment.order))
    if current_user.role.name == "CUSTOMER":
        query = query.join(CustomerOrder).filter(CustomerOrder.customer_id == current_user.id)
    payments = query.order_by(Payment.id.desc()).all()
    return [
        {
            "id": p.id,
            "payment_ref": p.payment_ref,
            "order_id": p.order_id,
            "order_number": p.order.order_number if p.order else "",
            "invoice_id": p.invoice_id,
            "amount_inr": float(p.amount_inr),
            "method": p.method,
            "status": p.status,
            "notes": p.notes,
            "paid_at": p.paid_at.isoformat(),
        }
        for p in payments
    ]


@router.post("/payments", status_code=status.HTTP_201_CREATED)
async def make_payment(
    payload: PaymentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    order = (
        db.query(CustomerOrder)
        .options(joinedload(CustomerOrder.payments), joinedload(CustomerOrder.invoices))
        .filter(CustomerOrder.id == payload.order_id)
        .first()
    )
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if current_user.role.name == "CUSTOMER" and order.customer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized for this order")

    inv = order.invoices[0] if order.invoices else None
    clean_utr = (payload.utr_ref or "").strip()
    ref = f"KPC-PAY-{uuid.uuid4().hex[:8].upper()}"
    note_text = payload.notes or "Online B2B Settlement"
    if clean_utr and clean_utr not in note_text:
        note_text = f"UTR: {clean_utr} | {note_text}"
    pay = Payment(
        payment_ref=ref,
        order_id=order.id,
        invoice_id=inv.id if inv else None,
        amount_inr=payload.amount_inr,
        method=payload.method,
        status="SUCCESS",
        notes=note_text,
    )
    db.add(pay)
    db.flush()

    total_paid = sum(float(p.amount_inr) for p in order.payments) + payload.amount_inr
    if total_paid >= float(order.total_amount_inr) - 1.0:
        order.payment_status = "PAID"
        if inv:
            inv.status = "PAID"
    else:
        order.payment_status = "PARTIAL"
        if inv:
            inv.status = "PARTIALLY_PAID"

    db.commit()
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name,
        action="PAYMENT_RECORDED",
        entity_type="PAYMENT",
        entity_id=str(pay.id),
        details={"payment_ref": ref, "amount_inr": payload.amount_inr, "order_number": order.order_number},
        notify_role="ADMIN",
        notify_title=f"Payment Received: {order.order_number}",
        notify_message=f"₹{payload.amount_inr:,.2f} via {payload.method} (Ref: {ref}).",
        link_tab="billing",
    )
    await ws_manager.broadcast_event(
        "PAYMENT_RECORDED",
        {"order_id": order.id, "payment_status": order.payment_status, "amount_inr": payload.amount_inr},
        target_roles=["ADMIN", "CUSTOMER"],
    )
    return {"id": pay.id, "payment_ref": ref, "payment_status": order.payment_status}


@router.get("/inquiries")
def list_inquiries(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    query = db.query(Inquiry)
    if current_user.role.name == "CUSTOMER":
        query = query.filter(Inquiry.user_id == current_user.id)
    rows = query.order_by(Inquiry.id.desc()).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "email": r.email,
            "phone": r.phone,
            "subject": r.subject,
            "message": r.message,
            "status": r.status,
            "admin_reply": r.admin_reply,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/inquiries", status_code=status.HTTP_201_CREATED)
async def create_inquiry(
    payload: InquiryCreate,
    current_user: User = Depends(get_optional_user),
    db: Session = Depends(get_db_session),
):
    inq = Inquiry(
        user_id=current_user.id if current_user else None,
        name=payload.name,
        email=payload.email,
        phone=payload.phone,
        subject=payload.subject,
        message=payload.message,
        status="OPEN",
    )
    db.add(inq)
    db.commit()
    db.refresh(inq)
    queue_inapp_notification(
        db=db,
        event_type="SUPPORT_TICKET",
        title=f"New Customer Inquiry: {inq.subject}",
        message=f"From {inq.name} ({inq.email}): {inq.message}",
        notify_role="ADMIN",
        link_tab="billing",
        entity_type="INQUIRY",
        entity_id=str(inq.id),
        commit=True,
    )
    await ws_manager.broadcast_event("INQUIRY_CREATED", {"id": inq.id, "subject": inq.subject}, target_roles=["ADMIN"])
    return {"id": inq.id, "status": inq.status}


@router.put("/inquiries/{inquiry_id}/reply")
async def reply_inquiry(
    inquiry_id: int,
    payload: InquiryReply,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    inq = db.query(Inquiry).filter(Inquiry.id == inquiry_id).first()
    if not inq:
        raise HTTPException(status_code=404, detail="Inquiry not found")
    inq.admin_reply = payload.admin_reply
    inq.status = payload.status
    db.commit()

    target_user_id = inq.user_id
    if not target_user_id and inq.email:
        matched_u = db.query(User).filter(User.email == inq.email.lower()).first()
        if matched_u:
            target_user_id = matched_u.id
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="SUPPORT_REPLY",
        entity_type="INQUIRY",
        entity_id=str(inq.id),
        details={"subject": inq.subject, "status": inq.status},
        notify_role="CUSTOMER",
        notify_user_id=target_user_id,
        recipient_email=inq.email,
        recipient_name=inq.name,
        notify_title=f"Support Reply: {inq.subject}",
        notify_message=f"Khodel Pattern Craft replied ({inq.status}): {payload.admin_reply}",
        link_tab="support",
    )
    target_phone = inq.phone
    if not target_phone and target_user_id:
        tu = db.query(User).filter(User.id == target_user_id).first()
        if tu:
            target_phone = tu.phone
    wa_log = dispatch_customer_whatsapp(
        db=db,
        event_type="SUPPORT_REPLY",
        message_text=build_support_reply_wa_message(
            ticket_ref=f"Inquiry #{inq.id}: {inq.subject}",
            reply_text=payload.admin_reply,
            status_label=inq.status,
            customer_name=inq.name,
        ),
        customer_id=target_user_id,
        customer_name=inq.name,
        customer_phone=target_phone,
        entity_type="INQUIRY",
        entity_id=str(inq.id),
        commit=True,
    )
    await ws_manager.broadcast_event("INQUIRY_UPDATED", {"id": inq.id}, target_roles=["ADMIN", "CUSTOMER"])
    return {"id": inq.id, "status": inq.status, "admin_reply": inq.admin_reply, "whatsapp_dispatch": wa_log}


@router.get("/complaints")
def list_complaints(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    query = db.query(Complaint).options(joinedload(Complaint.user))
    if current_user.role.name == "CUSTOMER":
        query = query.filter(Complaint.user_id == current_user.id)
    rows = query.order_by(Complaint.id.desc()).all()
    return [
        {
            "id": r.id,
            "order_id": r.order_id,
            "user_id": r.user_id,
            "customer_name": r.user.full_name if r.user else "",
            "customer_email": r.user.email if r.user else "",
            "subject": r.subject,
            "description": r.description,
            "priority": r.priority,
            "status": r.status,
            "resolution": r.resolution,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/complaints", status_code=status.HTTP_201_CREATED)
async def create_complaint(
    payload: ComplaintCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    comp = Complaint(
        order_id=payload.order_id,
        user_id=current_user.id,
        subject=payload.subject,
        description=payload.description,
        priority=payload.priority,
        status="OPEN",
    )
    db.add(comp)
    db.commit()
    db.refresh(comp)
    queue_inapp_notification(
        db=db,
        event_type="SUPPORT_TICKET",
        title=f"New QA Support Ticket: {comp.subject}",
        message=f"From {current_user.full_name} ({comp.priority}): {comp.description}",
        notify_role="ADMIN",
        link_tab="billing",
        entity_type="COMPLAINT",
        entity_id=str(comp.id),
        commit=True,
    )
    await ws_manager.broadcast_event("COMPLAINT_CREATED", {"id": comp.id}, target_roles=["ADMIN"])
    return {"id": comp.id, "status": comp.status}


@router.put("/complaints/{complaint_id}/resolve")
async def resolve_complaint(
    complaint_id: int,
    payload: ComplaintResolve,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    comp = db.query(Complaint).options(joinedload(Complaint.user)).filter(Complaint.id == complaint_id).first()
    if not comp:
        raise HTTPException(status_code=404, detail="Complaint not found")
    comp.status = payload.status
    comp.resolution = payload.resolution
    db.commit()
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="SUPPORT_REPLY",
        entity_type="COMPLAINT",
        entity_id=str(comp.id),
        details={"subject": comp.subject, "status": comp.status},
        notify_role="CUSTOMER",
        notify_user_id=comp.user_id,
        recipient_email=comp.user.email if comp.user else None,
        recipient_name=comp.user.full_name if comp.user else None,
        notify_title=f"QA Ticket {comp.status}: {comp.subject}",
        notify_message=f"Khodel Pattern Craft updated your ticket '{comp.subject}' ({comp.status}): {payload.resolution}",
        link_tab="support",
    )
    wa_log = dispatch_customer_whatsapp(
        db=db,
        event_type="SUPPORT_REPLY",
        message_text=build_support_reply_wa_message(
            ticket_ref=f"QA Ticket #{comp.id}: {comp.subject}",
            reply_text=payload.resolution,
            status_label=comp.status,
            customer_name=comp.user.full_name if comp.user else None,
        ),
        customer_id=comp.user_id,
        customer_name=comp.user.full_name if comp.user else "Valued Customer",
        customer_phone=comp.user.phone if comp.user else None,
        entity_type="COMPLAINT",
        entity_id=str(comp.id),
        commit=True,
    )
    await ws_manager.broadcast_event("COMPLAINT_UPDATED", {"id": comp.id}, target_roles=["ADMIN", "CUSTOMER"])
    return {"id": comp.id, "status": comp.status, "resolution": comp.resolution, "whatsapp_dispatch": wa_log}


@router.get("/notifications")
def list_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    rows = (
        db.query(Notification)
        .filter(
            Notification.is_dismissed.is_(False),
            (
                (Notification.user_id == current_user.id)
                | ((Notification.user_id.is_(None)) & (Notification.role_target == role_name))
            ),
        )
        .order_by(Notification.id.desc())
        .limit(40)
        .all()
    )
    return [serialize_notification(n) for n in rows]


@router.post("/notifications/{notif_id}/read")
def mark_single_notification_read(
    notif_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    n = (
        db.query(Notification)
        .filter(
            Notification.id == notif_id,
            (
                (Notification.user_id == current_user.id)
                | ((Notification.user_id.is_(None)) & (Notification.role_target == role_name))
            ),
        )
        .first()
    )
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_read = True
    db.commit()
    return {"id": n.id, "is_read": True}


@router.post("/notifications/read-all")
def mark_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    rows = (
        db.query(Notification)
        .filter(
            Notification.is_dismissed.is_(False),
            (
                (Notification.user_id == current_user.id)
                | ((Notification.user_id.is_(None)) & (Notification.role_target == role_name))
            ),
        )
        .all()
    )
    for n in rows:
        n.is_read = True
    db.commit()
    return {"updated": len(rows)}


@router.delete("/notifications/clear")
def clear_user_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    rows = (
        db.query(Notification)
        .filter(
            Notification.is_dismissed.is_(False),
            (
                (Notification.user_id == current_user.id)
                | ((Notification.user_id.is_(None)) & (Notification.role_target == role_name))
            ),
        )
        .all()
    )
    for n in rows:
        n.is_read = True
        n.is_dismissed = True
    db.commit()
    return {"cleared": len(rows)}
