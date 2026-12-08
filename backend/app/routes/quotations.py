from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload
from app.auth import get_current_user, require_roles
from app.database import get_db_session
from app.models import (
    CustomerInvoice,
    CustomerOrder,
    OrderItem,
    ProductionJob,
    ProductionUpdate,
    Quotation,
    QuotationItem,
    RFQ,
    User,
)
from app.schemas import QuotationCreate, QuotationDecision, QuotationRevise
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/quotations", tags=["Quotations"])


def _serialize_quotation(q: Quotation) -> dict:
    cust_company = (
        q.customer.business_profile.company_name
        if q.customer and q.customer.business_profile
        else (q.customer.full_name if q.customer else "")
    )
    return {
        "id": q.id,
        "quote_number": q.quote_number,
        "rfq_id": q.rfq_id,
        "rfq_number": q.rfq.rfq_number if q.rfq else None,
        "rfq_title": q.rfq.title if q.rfq else None,
        "customer_id": q.customer_id,
        "customer_name": q.customer.full_name if q.customer else "",
        "customer_company": cust_company,
        "subtotal_inr": float(q.subtotal_inr),
        "cgst_inr": float(q.cgst_inr),
        "sgst_inr": float(q.sgst_inr),
        "total_inr": float(q.total_inr),
        "lead_time_days": q.lead_time_days,
        "validity_days": q.validity_days,
        "payment_terms": q.payment_terms,
        "remarks": q.remarks,
        "customer_feedback": q.customer_feedback,
        "target_price_inr": float(q.target_price_inr) if q.target_price_inr is not None else None,
        "revision_number": q.revision_number or 1,
        "status": q.status,
        "created_at": q.created_at.isoformat(),
        "items": [
            {
                "id": it.id,
                "description": it.description,
                "hsn_code": it.hsn_code,
                "quantity": it.quantity,
                "unit": it.unit,
                "unit_price_inr": float(it.unit_price_inr),
                "line_total_inr": float(it.line_total_inr),
            }
            for it in q.items
        ],
    }


@router.get("")
def list_quotations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    query = db.query(Quotation).options(
        joinedload(Quotation.rfq),
        joinedload(Quotation.customer).joinedload(User.business_profile),
        joinedload(Quotation.items),
    )
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    if role_name == "CUSTOMER":
        query = query.filter(Quotation.customer_id == current_user.id)
    quotes = query.order_by(Quotation.id.desc()).all()
    return [_serialize_quotation(q) for q in quotes]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_and_send_quotation(
    payload: QuotationCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    rfq = db.query(RFQ).filter(RFQ.id == payload.rfq_id).first()
    if not rfq:
        raise HTTPException(status_code=404, detail="RFQ not found")
    if not payload.items:
        raise HTTPException(status_code=400, detail="Quotation must include at least one item")

    subtotal = round(sum(it.quantity * it.unit_price_inr for it in payload.items), 2)
    cgst = round(subtotal * 0.09, 2)
    sgst = round(subtotal * 0.09, 2)
    total = round(subtotal + cgst + sgst, 2)

    q_num = f"QTN-KPC-{2600 + db.query(Quotation).count() + 1}"
    quote = Quotation(
        quote_number=q_num,
        rfq_id=rfq.id,
        customer_id=rfq.customer_id,
        created_by_id=current_user.id,
        subtotal_inr=subtotal,
        cgst_inr=cgst,
        sgst_inr=sgst,
        total_inr=total,
        lead_time_days=payload.lead_time_days,
        validity_days=payload.validity_days,
        payment_terms=payload.payment_terms,
        remarks=payload.remarks,
        status="SENT",
    )
    db.add(quote)
    db.flush()

    for it in payload.items:
        db.add(
            QuotationItem(
                quotation_id=quote.id,
                description=it.description,
                hsn_code=it.hsn_code,
                quantity=it.quantity,
                unit=it.unit,
                unit_price_inr=it.unit_price_inr,
                line_total_inr=round(it.quantity * it.unit_price_inr, 2),
            )
        )

    rfq.status = "QUOTED"
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="QUOTATION_SENT",
        entity_type="QUOTATION",
        entity_id=str(quote.id),
        details={"quote_number": q_num, "total_inr": total},
        notify_role="CUSTOMER",
        notify_user_id=rfq.customer_id,
        notify_title=f"Quotation {q_num} Received",
        notify_message=f"Khodel Pattern Craft sent quotation {q_num} (Total ₹{total:,.2f} incl. GST) for {rfq.title}.",
        link_tab="quotations",
    )

    refreshed = (
        db.query(Quotation)
        .options(
            joinedload(Quotation.rfq),
            joinedload(Quotation.customer).joinedload(User.business_profile),
            joinedload(Quotation.items),
        )
        .filter(Quotation.id == quote.id)
        .first()
    )
    serialized = _serialize_quotation(refreshed)
    await ws_manager.broadcast_event(
        "QUOTATION_SENT",
        {"quotation": serialized},
        target_roles=["CUSTOMER", "ADMIN"],
    )
    return serialized


@router.post("/{quotation_id}/decision")
async def decide_quotation(
    quotation_id: int,
    payload: QuotationDecision,
    current_user: User = Depends(require_roles("CUSTOMER", "ADMIN")),
    db: Session = Depends(get_db_session),
):
    quote = (
        db.query(Quotation)
        .options(joinedload(Quotation.rfq), joinedload(Quotation.items))
        .filter(Quotation.id == quotation_id)
        .first()
    )
    if not quote:
        raise HTTPException(status_code=404, detail="Quotation not found")

    if current_user.role.name == "CUSTOMER" and quote.customer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized for this quotation")

    action = payload.action.upper()
    quote.customer_feedback = payload.feedback
    if payload.target_price_inr is not None:
        quote.target_price_inr = payload.target_price_inr

    created_order = None
    if action == "ACCEPT":
        if quote.status == "ACCEPTED":
            raise HTTPException(status_code=400, detail="Quotation already accepted")
        quote.status = "ACCEPTED"
        if quote.rfq:
            quote.rfq.status = "CONVERTED_TO_ORDER"

        ord_num = f"ORD-KPC-{2600 + db.query(CustomerOrder).count() + 1}"
        expected_date = (
            datetime.now(timezone.utc) + timedelta(days=quote.lead_time_days)
        ).strftime("%Y-%m-%d")
        order = CustomerOrder(
            order_number=ord_num,
            customer_id=quote.customer_id,
            quotation_id=quote.id,
            status="ORDER_CONFIRMED",
            subtotal_inr=quote.subtotal_inr,
            gst_inr=float(quote.cgst_inr) + float(quote.sgst_inr),
            total_amount_inr=quote.total_inr,
            payment_status="PENDING",
            expected_delivery_date=expected_date,
            notes=f"Auto-created from accepted quotation {quote.quote_number}",
        )
        db.add(order)
        db.flush()

        for it in quote.items:
            db.add(
                OrderItem(
                    order_id=order.id,
                    product_id=quote.rfq.product_id if quote.rfq else None,
                    item_name=it.description,
                    material=quote.rfq.material_preference if quote.rfq else "Custom",
                    quantity=it.quantity,
                    unit_price_inr=it.unit_price_inr,
                    line_total_inr=it.line_total_inr,
                )
            )

        job_num = f"JOB-KPC-{100 + db.query(ProductionJob).count() + 1}"
        job = ProductionJob(
            job_code=job_num,
            order_id=order.id,
            assigned_employee_id=None,
            title=quote.rfq.title if quote.rfq else f"Order {ord_num}",
            current_stage="ORDER_CONFIRMED",
            progress_percent=10,
            priority="NORMAL",
            workstation="Unassigned (Pending Shop Allocation)",
            instructions=quote.rfq.notes if quote.rfq else quote.remarks,
            status="ACTIVE",
            target_end_date=expected_date,
        )
        db.add(job)
        db.flush()
        db.add(
            ProductionUpdate(
                job_id=job.id,
                updated_by_id=current_user.id,
                stage="ORDER_CONFIRMED",
                progress_percent=10,
                remarks=f"Customer accepted {quote.quote_number}; order confirmed and queued for job assignment.",
            )
        )

        inv_num = f"INV-KPC-26-{db.query(CustomerInvoice).count() + 1:03d}"
        db.add(
            CustomerInvoice(
                invoice_number=inv_num,
                order_id=order.id,
                customer_id=quote.customer_id,
                subtotal_inr=quote.subtotal_inr,
                cgst_inr=quote.cgst_inr,
                sgst_inr=quote.sgst_inr,
                igst_inr=0,
                total_amount_inr=quote.total_inr,
                hsn_sac_code="8480",
                status="ISSUED",
            )
        )
        created_order = {"id": order.id, "order_number": ord_num, "job_code": job_num, "invoice_number": inv_num}
    elif action == "REJECT":
        quote.status = "REJECTED"
        if quote.rfq:
            quote.rfq.status = "CLOSED"
    else:
        quote.status = "MODIFICATION_REQUESTED"
        if quote.rfq:
            quote.rfq.status = "MODIFICATION_REQUESTED"

    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name,
        action=f"QUOTATION_{action}",
        entity_type="QUOTATION",
        entity_id=str(quote.id),
        details={"quote_number": quote.quote_number, "created_order": created_order},
        notify_role="ADMIN",
        notify_title=f"Quotation {quote.quote_number}: {quote.status}",
        notify_message=f"Customer responded {action} on {quote.quote_number}.",
        link_tab="orders" if action == "ACCEPT" else "rfqs",
    )

    await ws_manager.broadcast_event(
        "QUOTATION_DECISION",
        {
            "quotation_id": quote.id,
            "status": quote.status,
            "created_order": created_order,
        },
        target_roles=["ADMIN", "CUSTOMER", "EMPLOYEE"],
    )

    return {
        "quotation_id": quote.id,
        "status": quote.status,
        "created_order": created_order,
    }


@router.put("/{quotation_id}/revise")
async def revise_and_resend_quotation(
    quotation_id: int,
    payload: QuotationRevise,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    quote = (
        db.query(Quotation)
        .options(
            joinedload(Quotation.rfq),
            joinedload(Quotation.customer).joinedload(User.business_profile),
            joinedload(Quotation.items),
        )
        .filter(Quotation.id == quotation_id)
        .first()
    )
    if not quote:
        raise HTTPException(status_code=404, detail="Quotation not found")
    if quote.status == "ACCEPTED":
        raise HTTPException(status_code=400, detail="Cannot revise an already accepted quotation")
    if not payload.items:
        raise HTTPException(status_code=400, detail="Quotation must include at least one item")

    subtotal = round(sum(it.quantity * it.unit_price_inr for it in payload.items), 2)
    cgst = round(subtotal * 0.09, 2)
    sgst = round(subtotal * 0.09, 2)
    total = round(subtotal + cgst + sgst, 2)

    db.query(QuotationItem).filter(QuotationItem.quotation_id == quote.id).delete()
    for it in payload.items:
        db.add(
            QuotationItem(
                quotation_id=quote.id,
                description=it.description,
                hsn_code=it.hsn_code,
                quantity=it.quantity,
                unit=it.unit,
                unit_price_inr=it.unit_price_inr,
                line_total_inr=round(it.quantity * it.unit_price_inr, 2),
            )
        )

    quote.subtotal_inr = subtotal
    quote.cgst_inr = cgst
    quote.sgst_inr = sgst
    quote.total_inr = total
    quote.lead_time_days = payload.lead_time_days
    quote.validity_days = payload.validity_days
    quote.payment_terms = payload.payment_terms
    quote.remarks = payload.remarks
    quote.revision_number = (quote.revision_number or 1) + 1
    quote.status = "SENT"
    if quote.rfq:
        quote.rfq.status = "QUOTED"

    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="QUOTATION_REVISED",
        entity_type="QUOTATION",
        entity_id=str(quote.id),
        details={
            "quote_number": quote.quote_number,
            "revision_number": quote.revision_number,
            "total_inr": total,
        },
        notify_role="CUSTOMER",
        notify_user_id=quote.customer_id,
        notify_title=f"Revised Quotation {quote.quote_number} (Rev {quote.revision_number})",
        notify_message=f"KPC updated {quote.quote_number} to ₹{total:,.2f} incl. GST.",
        link_tab="quotations",
    )

    refreshed = (
        db.query(Quotation)
        .options(
            joinedload(Quotation.rfq),
            joinedload(Quotation.customer).joinedload(User.business_profile),
            joinedload(Quotation.items),
        )
        .filter(Quotation.id == quote.id)
        .first()
    )
    serialized = _serialize_quotation(refreshed)
    await ws_manager.broadcast_event(
        "QUOTATION_SENT",
        {"quotation": serialized},
        target_roles=["CUSTOMER", "ADMIN"],
    )
    return serialized
