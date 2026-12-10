import uuid
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload
from app.auth import get_current_user, require_roles
from app.database import get_db_session
from app.gst_utils import calculate_gst_breakdown, resolve_place_of_supply, validate_gstin
from app.whatsapp_service import (
    build_order_confirmed_wa_message,
    build_quotation_wa_message,
    dispatch_customer_whatsapp,
    queue_inapp_notification,
)
from app.models import (
    BusinessProfile,
    Company,
    CustomerInvoice,
    CustomerOrder,
    OrderItem,
    Payment,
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


def _serialize_quotation(q: Quotation, company: Company | None = None) -> dict:
    bp = q.customer.business_profile if q.customer else None
    cust_company = bp.company_name if bp else (q.customer.full_name if q.customer else "")
    cgst_val = float(q.cgst_inr or 0)
    sgst_val = float(q.sgst_inr or 0)
    igst_val = float(getattr(q, "igst_inr", 0) or 0)
    pos_code = getattr(q, "place_of_supply_code", None) or (bp.place_of_supply_code if bp else "24") or "24"
    pos_state = getattr(q, "place_of_supply_state", None) or (bp.place_of_supply_state if bp else "Gujarat") or "Gujarat"
    tax_type = getattr(q, "tax_type", None) or ("INTER_STATE_IGST" if igst_val > 0 else "INTRA_STATE_CGST_SGST")
    buyer_gstin = getattr(q, "buyer_gstin", None) or (bp.gstin if bp else None)
    seller_info = (
        {
            "name": company.name,
            "address": company.address,
            "gstin": company.gstin,
            "state_code": company.state_code,
            "state_name": "Gujarat" if company.state_code == "24" else f"Code {company.state_code}",
            "email": company.email,
            "phone": f"{company.phone_landline} | {company.phone_mobile}",
            "bank_name": company.bank_name or "",
            "bank_branch": getattr(company, "bank_branch", "") or "",
            "bank_account_holder": getattr(company, "bank_account_holder", "") or company.name,
            "account_number": company.account_number or "",
            "ifsc_code": company.ifsc_code or "",
            "bank_upi_id": getattr(company, "bank_upi_id", "") or "",
        }
        if company
        else None
    )
    return {
        "id": q.id,
        "quote_number": q.quote_number,
        "rfq_id": q.rfq_id,
        "rfq_number": q.rfq.rfq_number if q.rfq else None,
        "rfq_title": q.rfq.title if q.rfq else None,
        "rfq_pattern_type": q.rfq.pattern_type if q.rfq else None,
        "rfq_material": q.rfq.material_preference if q.rfq else None,
        "rfq_dimensions": (
            f"{q.rfq.length_mm}x{q.rfq.width_mm}x{q.rfq.height_mm} mm"
            if q.rfq and q.rfq.length_mm is not None
            else None
        ),
        "rfq_shrinkage": q.rfq.shrinkage_allowance if q.rfq else None,
        "rfq_tolerance": q.rfq.tolerance_spec if q.rfq else None,
        "rfq_alloy": q.rfq.casting_alloy if q.rfq else None,
        "external_cad_url": getattr(q.rfq, "external_cad_url", None) if q.rfq else None,
        "customer_id": q.customer_id,
        "customer_name": q.customer.full_name if q.customer else "",
        "customer_phone": q.customer.phone if q.customer else None,
        "customer_company": cust_company,
        "customer_gstin": buyer_gstin,
        "buyer_gstin": buyer_gstin,
        "customer_address": bp.billing_address if bp else "",
        "place_of_supply_code": pos_code,
        "place_of_supply_state": pos_state,
        "tax_type": tax_type,
        "subtotal_inr": float(q.subtotal_inr),
        "cgst_inr": cgst_val,
        "sgst_inr": sgst_val,
        "igst_inr": igst_val,
        "cgst_rate": 0.0 if tax_type == "INTER_STATE_IGST" else 9.0,
        "sgst_rate": 0.0 if tax_type == "INTER_STATE_IGST" else 9.0,
        "igst_rate": 18.0 if tax_type == "INTER_STATE_IGST" else 0.0,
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
        "seller": seller_info,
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
            for it in sorted(q.items, key=lambda x: x.id or 0)
        ],
    }


@router.get("")
def list_quotations(
    current_user: User = Depends(require_roles("ADMIN", "CUSTOMER")),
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
    company = db.query(Company).first()
    return [_serialize_quotation(q, company) for q in quotes]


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

    cust_bp = db.query(BusinessProfile).filter(BusinessProfile.user_id == rfq.customer_id).first()
    eff_gstin = payload.buyer_gstin or (cust_bp.gstin if cust_bp else None)
    eff_code = payload.place_of_supply_code or (cust_bp.place_of_supply_code if cust_bp else None)
    eff_state = payload.place_of_supply_state or (
        (cust_bp.place_of_supply_state or cust_bp.state) if cust_bp else None
    )

    subtotal = round(sum(it.quantity * it.unit_price_inr for it in payload.items), 2)
    gst = calculate_gst_breakdown(
        subtotal,
        place_of_supply_code=eff_code,
        place_of_supply_state=eff_state,
        gstin=eff_gstin,
    )

    q_num = f"QTN-KPC-{2600 + db.query(Quotation).count() + 1}"
    quote = Quotation(
        quote_number=q_num,
        rfq_id=rfq.id,
        customer_id=rfq.customer_id,
        created_by_id=current_user.id,
        subtotal_inr=subtotal,
        cgst_inr=gst["cgst_inr"],
        sgst_inr=gst["sgst_inr"],
        igst_inr=gst["igst_inr"],
        total_inr=gst["total_inr"],
        tax_type=gst["tax_type"],
        place_of_supply_code=gst["place_of_supply_code"],
        place_of_supply_state=gst["place_of_supply_state"],
        buyer_gstin=validate_gstin(eff_gstin),
        lead_time_days=payload.lead_time_days,
        validity_days=payload.validity_days,
        payment_terms=payload.payment_terms,
        remarks=payload.remarks,
        status="SENT",
    )
    total = gst["total_inr"]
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

    valid_days = payload.validity_days or 15
    gst_label = "18% IGST" if gst["tax_type"] == "INTER_STATE_IGST" else "9% CGST + 9% SGST"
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
        notify_message=(
            f"Official GST quotation {q_num} for {rfq.title}: Total ₹{total:,.2f} incl. {gst_label} "
            f"(Valid {valid_days} days)."
        ),
        link_tab="quotes",
        cta_hint="Open My Inquiries & Quotes in your Buyer Portal to inspect, download PDF, or accept.",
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
    cust_obj = refreshed.customer if refreshed else None
    cust_name = (
        cust_obj.business_profile.company_name
        if cust_obj and cust_obj.business_profile
        else (cust_obj.full_name if cust_obj else "Valued Customer")
    )
    wa_log = dispatch_customer_whatsapp(
        db=db,
        event_type="QUOTATION_SENT",
        message_text=build_quotation_wa_message(
            quote_number=q_num,
            revision_number=quote.revision_number or 1,
            pattern_title=rfq.title,
            subtotal_inr=subtotal,
            cgst_inr=gst["cgst_inr"],
            sgst_inr=gst["sgst_inr"],
            igst_inr=gst["igst_inr"],
            tax_type=gst["tax_type"],
            total_inr=total,
            lead_time_days=payload.lead_time_days,
            validity_days=valid_days,
            customer_name=cust_name,
        ),
        customer_id=rfq.customer_id,
        customer_name=cust_name,
        customer_phone=cust_obj.phone if cust_obj else None,
        entity_type="QUOTATION",
        entity_id=str(quote.id),
        commit=True,
    )
    serialized = _serialize_quotation(refreshed, db.query(Company).first())
    serialized["whatsapp_dispatch"] = wa_log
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

        # Update buyer GSTIN / Place of Supply / Delivery Factory Address if supplied during confirmation
        cust_bp = (
            db.query(BusinessProfile)
            .filter(BusinessProfile.user_id == quote.customer_id)
            .first()
        )
        eff_gstin = validate_gstin(payload.billing_gstin) or quote.buyer_gstin or (cust_bp.gstin if cust_bp else None)
        eff_code = payload.place_of_supply_code or (
            quote.place_of_supply_code if not payload.billing_gstin and not payload.place_of_supply_state else None
        ) or (cust_bp.place_of_supply_code if cust_bp and not payload.billing_gstin else None)
        eff_state = payload.place_of_supply_state or (
            quote.place_of_supply_state if not payload.billing_gstin and not payload.place_of_supply_code else None
        ) or ((cust_bp.place_of_supply_state or cust_bp.state) if cust_bp and not payload.billing_gstin else None)

        gst = calculate_gst_breakdown(
            float(quote.subtotal_inr),
            place_of_supply_code=eff_code,
            place_of_supply_state=eff_state,
            gstin=eff_gstin,
        )
        # Keep quotation GST breakdown in sync with final Place of Supply
        quote.cgst_inr = gst["cgst_inr"]
        quote.sgst_inr = gst["sgst_inr"]
        quote.igst_inr = gst["igst_inr"]
        quote.total_inr = gst["total_inr"]
        quote.tax_type = gst["tax_type"]
        quote.place_of_supply_code = gst["place_of_supply_code"]
        quote.place_of_supply_state = gst["place_of_supply_state"]
        quote.buyer_gstin = eff_gstin

        if not cust_bp and (eff_gstin or payload.shipping_address or payload.place_of_supply_code or payload.place_of_supply_state):
            cust_bp = BusinessProfile(
                user_id=quote.customer_id,
                company_name=quote.customer.full_name if quote.customer else "Customer Account",
            )
            db.add(cust_bp)
            db.flush()
        if cust_bp:
            if eff_gstin:
                cust_bp.gstin = eff_gstin
            cust_bp.place_of_supply_code = gst["place_of_supply_code"]
            cust_bp.place_of_supply_state = gst["place_of_supply_state"]
            cust_bp.state = gst["place_of_supply_state"]
            if payload.shipping_address and payload.shipping_address.strip():
                cust_bp.shipping_address = payload.shipping_address.strip()
                if not cust_bp.billing_address:
                    cust_bp.billing_address = payload.shipping_address.strip()

        adv_mode = (payload.advance_payment_mode or "").strip()
        adv_utr = (payload.advance_utr_ref or "").strip()
        ship_addr = (payload.shipping_address or (cust_bp.shipping_address if cust_bp else "") or "").strip()
        gstin_val = (eff_gstin or "").strip()
        deliv_note = (payload.delivery_notes or "").strip()

        order_notes_parts = [
            f"Confirmed from Quotation {quote.quote_number}",
            f"Place of Supply: {gst['place_of_supply_state']} ({gst['place_of_supply_code']})",
        ]
        if gstin_val:
            order_notes_parts.append(f"GSTIN: {gstin_val}")
        if ship_addr:
            order_notes_parts.append(f"Dispatch To: {ship_addr}")
        if adv_mode or adv_utr:
            order_notes_parts.append(f"Advance: {adv_mode or 'Bank Transfer'} (Ref: {adv_utr or 'Submitted'})")
        if deliv_note:
            order_notes_parts.append(f"Delivery Note: {deliv_note}")

        order = CustomerOrder(
            order_number=ord_num,
            customer_id=quote.customer_id,
            quotation_id=quote.id,
            status="ORDER_CONFIRMED",
            subtotal_inr=quote.subtotal_inr,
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
        rfq_notes_clean = (quote.rfq.notes or "").replace("[[TYPE:STANDARD]]", "").replace("[[TYPE:CUSTOM]]", "").strip() if quote.rfq else ""
        job = ProductionJob(
            job_code=job_num,
            order_id=order.id,
            assigned_employee_id=None,
            title=quote.rfq.title if quote.rfq else f"Order {ord_num}",
            current_stage="ORDER_CONFIRMED",
            progress_percent=10,
            priority="NORMAL",
            workstation="Unassigned (Pending Shop Allocation)",
            instructions=rfq_notes_clean or quote.remarks,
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
                remarks=f"Customer accepted {quote.quote_number}; order confirmed and queued for workshop assignment.",
            )
        )

        inv_num = f"INV-KPC-26-{db.query(CustomerInvoice).count() + 1:03d}"
        invoice = CustomerInvoice(
            invoice_number=inv_num,
            order_id=order.id,
            customer_id=quote.customer_id,
            subtotal_inr=quote.subtotal_inr,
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

        # Record Advance Booking Payment if buyer submitted UTR / advance payment details
        if payload.advance_amount_inr or adv_utr:
            adv_amt = round(float(payload.advance_amount_inr or round(float(quote.total_inr) * 0.5, 2)), 2)
            pay_ref = adv_utr if adv_utr else f"KPC-ADV-{uuid.uuid4().hex[:6].upper()}"
            db.add(
                Payment(
                    payment_ref=pay_ref,
                    order_id=order.id,
                    invoice_id=invoice.id,
                    amount_inr=adv_amt,
                    method=adv_mode or "UPI / NEFT",
                    status="SUCCESS",
                    notes=f"Advance Booking Payment against {quote.quote_number}",
                )
            )
            if adv_amt >= float(quote.total_inr) - 1.0:
                order.payment_status = "PAID"
                invoice.status = "PAID"
            else:
                order.payment_status = "PARTIAL"
                invoice.status = "PARTIALLY_PAID"

        created_order = {
            "id": order.id,
            "order_number": ord_num,
            "job_code": job_num,
            "invoice_number": inv_num,
            "payment_status": order.payment_status,
        }
    elif action == "REJECT":
        quote.status = "REJECTED"
        if quote.rfq:
            quote.rfq.status = "CLOSED"
    else:
        quote.status = "MODIFICATION_REQUESTED"
        if quote.rfq:
            quote.rfq.status = "MODIFICATION_REQUESTED"

    db.commit()

    if action == "ACCEPT" and created_order:
        utr_note = f" (Advance Ref: {adv_utr})" if adv_utr else ""
        record_audit_and_notification(
            db=db,
            actor_id=current_user.id,
            actor_email=current_user.email,
            actor_role=current_user.role.name,
            action="ORDER_CONFIRMED",
            entity_type="ORDER",
            entity_id=str(created_order["id"]),
            details={"quote_number": quote.quote_number, "created_order": created_order},
            notify_role="ADMIN",
            notify_title=f"Order Confirmed: {created_order['order_number']}",
            notify_message=(
                f"{current_user.full_name} accepted {quote.quote_number} "
                f"(Total ₹{float(quote.total_inr):,.2f}){utr_note}. Invoice {created_order['invoice_number']} issued."
            ),
            link_tab="production",
            cta_hint="Open Active Orders & Jobs to assign a workshop craftsman.",
        )
        queue_inapp_notification(
            db=db,
            event_type="ORDER_CONFIRMED",
            title=f"Order {created_order['order_number']} & Invoice Generated",
            message=(
                f"Your pattern order {created_order['order_number']} (GST Invoice {created_order['invoice_number']}, "
                f"Total ₹{float(quote.total_inr):,.2f}) is confirmed and queued for workshop fabrication."
            ),
            notify_role="CUSTOMER",
            notify_user_id=quote.customer_id,
            link_tab="orders",
            entity_type="ORDER",
            entity_id=str(created_order["id"]),
            commit=False,
        )
        cust_user = db.query(User).options(joinedload(User.business_profile)).filter(User.id == quote.customer_id).first()
        cust_label = (
            cust_user.business_profile.company_name
            if cust_user and cust_user.business_profile
            else (cust_user.full_name if cust_user else current_user.full_name)
        )
        adv_txt = f"₹{float(payload.advance_amount_inr):,.2f} ({adv_utr or adv_mode})" if payload.advance_amount_inr else (adv_utr or "Logged")
        wa_log = dispatch_customer_whatsapp(
            db=db,
            event_type="ORDER_CONFIRMED",
            message_text=build_order_confirmed_wa_message(
                order_number=created_order["order_number"],
                invoice_number=created_order["invoice_number"],
                pattern_title=quote.rfq.title if quote.rfq else f"Order {created_order['order_number']}",
                total_inr=float(quote.total_inr),
                advance_info=adv_txt,
                expected_date=expected_date,
                customer_name=cust_label,
            ),
            customer_id=quote.customer_id,
            customer_name=cust_label,
            customer_phone=cust_user.phone if cust_user else current_user.phone,
            entity_type="ORDER",
            entity_id=str(created_order["id"]),
            commit=True,
        )
        created_order["whatsapp_dispatch"] = wa_log
    else:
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
            link_tab="rfqs",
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

    cust_bp = db.query(BusinessProfile).filter(BusinessProfile.user_id == quote.customer_id).first()
    eff_gstin = validate_gstin(payload.buyer_gstin) or quote.buyer_gstin or (cust_bp.gstin if cust_bp else None)
    eff_code = payload.place_of_supply_code or quote.place_of_supply_code or (cust_bp.place_of_supply_code if cust_bp else None)
    eff_state = payload.place_of_supply_state or quote.place_of_supply_state or (
        (cust_bp.place_of_supply_state or cust_bp.state) if cust_bp else None
    )

    subtotal = round(sum(it.quantity * it.unit_price_inr for it in payload.items), 2)
    gst = calculate_gst_breakdown(
        subtotal,
        place_of_supply_code=eff_code,
        place_of_supply_state=eff_state,
        gstin=eff_gstin,
    )
    total = gst["total_inr"]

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
    quote.cgst_inr = gst["cgst_inr"]
    quote.sgst_inr = gst["sgst_inr"]
    quote.igst_inr = gst["igst_inr"]
    quote.total_inr = total
    quote.tax_type = gst["tax_type"]
    quote.place_of_supply_code = gst["place_of_supply_code"]
    quote.place_of_supply_state = gst["place_of_supply_state"]
    quote.buyer_gstin = eff_gstin
    quote.lead_time_days = payload.lead_time_days
    quote.validity_days = payload.validity_days
    quote.payment_terms = payload.payment_terms
    quote.remarks = payload.remarks
    quote.revision_number = (quote.revision_number or 1) + 1
    quote.status = "SENT"
    if quote.rfq:
        quote.rfq.status = "QUOTED"

    db.commit()

    rev_valid_days = payload.validity_days or 15
    gst_label = "18% IGST" if gst["tax_type"] == "INTER_STATE_IGST" else "9% CGST + 9% SGST"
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
        notify_message=(
            f"KPC updated {quote.quote_number} (Rev {quote.revision_number}) to ₹{total:,.2f} incl. {gst_label} "
            f"(Valid {rev_valid_days} days)."
        ),
        link_tab="quotes",
        cta_hint="Open My Inquiries & Quotes to review and accept the revised GST quotation.",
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
    cust_obj = refreshed.customer if refreshed else None
    cust_name = (
        cust_obj.business_profile.company_name
        if cust_obj and cust_obj.business_profile
        else (cust_obj.full_name if cust_obj else "Valued Customer")
    )
    wa_log = dispatch_customer_whatsapp(
        db=db,
        event_type="QUOTATION_REVISED",
        message_text=build_quotation_wa_message(
            quote_number=quote.quote_number,
            revision_number=quote.revision_number or 2,
            pattern_title=quote.rfq.title if quote.rfq else f"Quotation {quote.quote_number}",
            subtotal_inr=subtotal,
            cgst_inr=gst["cgst_inr"],
            sgst_inr=gst["sgst_inr"],
            igst_inr=gst["igst_inr"],
            tax_type=gst["tax_type"],
            total_inr=total,
            lead_time_days=payload.lead_time_days,
            validity_days=rev_valid_days,
            customer_name=cust_name,
        ),
        customer_id=quote.customer_id,
        customer_name=cust_name,
        customer_phone=cust_obj.phone if cust_obj else None,
        entity_type="QUOTATION",
        entity_id=str(quote.id),
        commit=True,
    )
    serialized = _serialize_quotation(refreshed, db.query(Company).first())
    serialized["whatsapp_dispatch"] = wa_log
    await ws_manager.broadcast_event(
        "QUOTATION_SENT",
        {"quotation": serialized},
        target_roles=["CUSTOMER", "ADMIN"],
    )
    return serialized
