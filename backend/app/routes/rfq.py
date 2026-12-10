from pathlib import Path
from typing import List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session, joinedload
from app.ai_estimator import ai_estimator
from app.auth import get_current_user, require_roles
from app.database import get_db_session
from app.models import AIPriceEstimate, RFQ, RFQDocument, User
from app.storage import upload_asset_to_supabase
from app.whatsapp_service import (
    build_rfq_received_wa_message,
    dispatch_customer_whatsapp,
    queue_inapp_notification,
)
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/rfqs", tags=["Pattern Order Inquiries & RFQs"])

ALLOWED_CAD_EXTS = {".step", ".stp", ".stl", ".dwg", ".dxf", ".igs", ".iges", ".pdf", ".png", ".jpg", ".jpeg", ".svg"}
MAX_CAD_BYTES = 10 * 1024 * 1024

MIME_BY_CAD_EXT = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
}


def _extract_order_type_and_notes(raw_notes: Optional[str]) -> tuple[str, str]:
    text_val = raw_notes or ""
    if text_val.startswith("[[TYPE:STANDARD]]"):
        return "STANDARD", text_val.replace("[[TYPE:STANDARD]]", "", 1).strip()
    if text_val.startswith("[[TYPE:CUSTOM]]"):
        return "CUSTOM", text_val.replace("[[TYPE:CUSTOM]]", "", 1).strip()
    return "CUSTOM", text_val


def _serialize_rfq(rfq: RFQ) -> dict:
    latest_est = sorted(rfq.ai_estimates, key=lambda x: x.id, reverse=True)
    note_type, clean_notes = _extract_order_type_and_notes(rfq.notes)
    explicit_type = getattr(rfq, "order_type", None)
    order_type = explicit_type if explicit_type in {"STANDARD", "CUSTOM"} else note_type
    if "[[TYPE:" not in (rfq.notes or "") and explicit_type in {"STANDARD", "CUSTOM"}:
        order_type = explicit_type
    elif "[[TYPE:STANDARD]]" in (rfq.notes or "") and (not explicit_type or explicit_type == "CUSTOM"):
        order_type = "STANDARD"
    cust_bp = rfq.customer.business_profile if rfq.customer else None
    cust_company = (
        cust_bp.company_name
        if cust_bp
        else (rfq.customer.full_name if rfq.customer else "Customer")
    )
    return {
        "id": rfq.id,
        "rfq_number": rfq.rfq_number,
        "customer_id": rfq.customer_id,
        "customer_name": rfq.customer.full_name if rfq.customer else "",
        "customer_company": cust_company,
        "customer_email": rfq.customer.email if rfq.customer else "",
        "customer_gstin": cust_bp.gstin if cust_bp else None,
        "place_of_supply_code": cust_bp.place_of_supply_code if cust_bp else "24",
        "place_of_supply_state": (cust_bp.place_of_supply_state or cust_bp.state) if cust_bp else "Gujarat",
        "product_id": rfq.product_id,
        "order_type": order_type,
        "title": rfq.title,
        "pattern_type": rfq.pattern_type,
        "material_preference": rfq.material_preference,
        "length_mm": rfq.length_mm,
        "width_mm": rfq.width_mm,
        "height_mm": rfq.height_mm,
        "complexity": rfq.complexity,
        "core_boxes_count": rfq.core_boxes_count,
        "quantity": rfq.quantity,
        "tolerance_spec": rfq.tolerance_spec,
        "casting_alloy": rfq.casting_alloy,
        "shrinkage_allowance": rfq.shrinkage_allowance,
        "draft_angle": rfq.draft_angle,
        "core_box_required": rfq.core_box_required,
        "application_industry": rfq.application_industry,
        "notes": clean_notes,
        "target_delivery_date": rfq.target_delivery_date,
        "external_cad_url": getattr(rfq, "external_cad_url", None),
        "status": rfq.status,
        "created_at": rfq.created_at.isoformat(),
        "documents": [
            {
                "id": d.id,
                "file_name": d.file_name,
                "file_path": d.file_path,
                "file_ext": d.file_ext,
                "file_size_bytes": d.file_size_bytes,
            }
            for d in rfq.documents
        ],
        "ai_estimate": (
            {
                "id": latest_est[0].id,
                "estimated_price_inr": float(latest_est[0].estimated_price_inr),
                "min_price_inr": float(latest_est[0].min_price_inr),
                "max_price_inr": float(latest_est[0].max_price_inr),
                "estimated_lead_days": latest_est[0].estimated_lead_days,
                "confidence_score": latest_est[0].confidence_score,
                "model_version": latest_est[0].model_version,
                "breakdown": latest_est[0].breakdown_json,
            }
            if latest_est
            else None
        ),
    }


@router.get("")
def list_rfqs(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    query = db.query(RFQ).options(
        joinedload(RFQ.customer).joinedload(User.business_profile),
        joinedload(RFQ.documents),
        joinedload(RFQ.ai_estimates),
    )
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    if role_name == "CUSTOMER":
        query = query.filter(RFQ.customer_id == current_user.id)
    rfqs = query.order_by(RFQ.id.desc()).all()
    return [_serialize_rfq(r) for r in rfqs]


@router.post("", status_code=status.HTTP_201_CREATED)
async def submit_rfq(
    title: str = Form(...),
    pattern_type: str = Form("Split Pattern"),
    material_preference: str = Form("Aluminium 6061"),
    length_mm: float = Form(450.0),
    width_mm: float = Form(350.0),
    height_mm: float = Form(220.0),
    complexity: str = Form("MEDIUM"),
    core_boxes_count: int = Form(1),
    quantity: int = Form(1),
    tolerance_spec: str = Form("±0.10 mm"),
    casting_alloy: str = Form("Grey Cast Iron"),
    shrinkage_allowance: str = Form("1.0%"),
    draft_angle: str = Form("1.5°"),
    core_box_required: bool = Form(True),
    application_industry: Optional[str] = Form("Foundry Casting"),
    notes: Optional[str] = Form(""),
    target_delivery_date: Optional[str] = Form(None),
    product_id: Optional[int] = Form(None),
    order_type: Optional[str] = Form("CUSTOM"),
    external_cad_url: Optional[str] = Form(None),
    files: List[UploadFile] = File(default=[]),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    rfq_num = f"RFQ-KPC-{2600 + db.query(RFQ).count() + 1}"
    norm_type = "STANDARD" if (order_type or "").strip().upper() == "STANDARD" else "CUSTOM"
    clean_notes = (notes or "").strip()
    clean_ext_cad = (external_cad_url or "").strip() or None
    if clean_ext_cad and not clean_ext_cad.lower().startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="External CAD URL must start with http:// or https://")
    rfq = RFQ(
        rfq_number=rfq_num,
        customer_id=current_user.id,
        product_id=product_id,
        order_type=norm_type,
        title=title,
        pattern_type=pattern_type,
        material_preference=material_preference,
        length_mm=length_mm,
        width_mm=width_mm,
        height_mm=height_mm,
        complexity=complexity.upper(),
        core_boxes_count=core_boxes_count,
        quantity=quantity,
        tolerance_spec=tolerance_spec,
        casting_alloy=casting_alloy,
        shrinkage_allowance=shrinkage_allowance,
        draft_angle=draft_angle,
        core_box_required=core_box_required,
        application_industry=application_industry,
        notes=clean_notes or None,
        target_delivery_date=target_delivery_date,
        external_cad_url=clean_ext_cad,
        status="SUBMITTED",
    )
    db.add(rfq)
    db.flush()

    for upload in files:
        if not upload.filename:
            continue
        ext = Path(upload.filename).suffix.lower()
        if ext and ext not in ALLOWED_CAD_EXTS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file format '{ext}'. Allowed: .step, .stl, .dwg, .pdf, .png, .jpg",
            )
        clean_name = Path(upload.filename).name
        content = await upload.read()
        if len(content) > MAX_CAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"File '{clean_name}' exceeds 10 MB upload limit. Please use the External Cloud CAD Link field for large 3D assemblies.",
            )
        mime_type = upload.content_type or "application/octet-stream"
        external_url = await upload_asset_to_supabase("rfq-cads", clean_name, content, mime_type)
        doc = RFQDocument(
            rfq_id=rfq.id,
            file_name=clean_name,
            file_path="db://rfq_docs",
            file_ext=ext or ".bin",
            mime_type=mime_type,
            file_size_bytes=len(content),
            file_data=None if external_url else content,
            external_url=external_url,
        )
        db.add(doc)
        db.flush()
        doc.file_path = f"/api/rfqs/documents/{doc.id}/download"

    db.commit()

    cust_company = (
        current_user.business_profile.company_name
        if current_user.business_profile
        else current_user.full_name
    )
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name,
        action="RFQ_SUBMITTED",
        entity_type="RFQ",
        entity_id=str(rfq.id),
        details={"rfq_number": rfq.rfq_number, "title": rfq.title},
        notify_role="ADMIN",
        notify_title=f"New Pattern Inquiry {rfq.rfq_number}",
        notify_message=f"New Pattern Inquiry {rfq.rfq_number} from {cust_company}: '{rfq.title}' ({rfq.material_preference}).",
        link_tab="rfqs",
        cta_hint="Open Customer RFQs & Quotations to review engineering specs and send an official GST quote.",
    )
    queue_inapp_notification(
        db=db,
        event_type="RFQ_SUBMITTED",
        title=f"Inquiry {rfq.rfq_number} Received",
        message=f"Thank you! Your pattern inquiry '{rfq.title}' ({rfq.rfq_number}) has been received by our Odhav G.I.D.C. engineering desk.",
        notify_role="CUSTOMER",
        notify_user_id=current_user.id,
        link_tab="quotes",
        entity_type="RFQ",
        entity_id=str(rfq.id),
        commit=False,
    )
    dims_summary = (
        f"{length_mm:g} × {width_mm:g} × {height_mm:g} mm"
        if (length_mm and width_mm and height_mm)
        else "As per drawing / reference"
    )
    wa_log = dispatch_customer_whatsapp(
        db=db,
        event_type="RFQ_SUBMITTED",
        message_text=build_rfq_received_wa_message(
            rfq_number=rfq.rfq_number,
            title=rfq.title,
            material=rfq.material_preference,
            dimensions_mm=dims_summary,
            customer_name=cust_company,
        ),
        customer_id=current_user.id,
        customer_name=cust_company,
        customer_phone=current_user.phone,
        entity_type="RFQ",
        entity_id=str(rfq.id),
        commit=True,
    )

    refreshed = (
        db.query(RFQ)
        .options(
            joinedload(RFQ.customer).joinedload(User.business_profile),
            joinedload(RFQ.documents),
            joinedload(RFQ.ai_estimates),
        )
        .filter(RFQ.id == rfq.id)
        .first()
    )
    serialized = _serialize_rfq(refreshed)
    await ws_manager.broadcast_event(
        "RFQ_SUBMITTED",
        {"rfq": serialized},
        target_roles=["ADMIN", "CUSTOMER"],
    )
    return serialized


@router.post("/{rfq_id}/ai-estimate")
async def run_ai_price_estimate(
    rfq_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    rfq = (
        db.query(RFQ)
        .options(joinedload(RFQ.documents))
        .filter(RFQ.id == rfq_id)
        .first()
    )
    if not rfq:
        raise HTTPException(status_code=404, detail="RFQ not found")

    result = ai_estimator.estimate(
        material=rfq.material_preference,
        pattern_type=rfq.pattern_type,
        length_mm=rfq.length_mm,
        width_mm=rfq.width_mm,
        height_mm=rfq.height_mm,
        complexity=rfq.complexity,
        core_boxes_count=rfq.core_boxes_count,
        quantity=rfq.quantity,
        tolerance_spec=rfq.tolerance_spec,
        has_cad_file=len(rfq.documents) > 0,
    )

    estimate = AIPriceEstimate(rfq_id=rfq.id, **result)
    db.add(estimate)
    if rfq.status == "SUBMITTED":
        rfq.status = "AI_ESTIMATED"
    db.commit()
    db.refresh(estimate)

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="AI_ESTIMATE_RUN",
        entity_type="RFQ",
        entity_id=str(rfq.id),
        details={
            "estimated_price_inr": float(estimate.estimated_price_inr),
            "estimated_lead_days": estimate.estimated_lead_days,
            "confidence_score": estimate.confidence_score,
        },
    )

    await ws_manager.broadcast_event(
        "RFQ_AI_ESTIMATED",
        {"rfq_id": rfq.id, "estimated_price_inr": float(estimate.estimated_price_inr)},
        target_roles=["ADMIN"],
    )

    return {
        "id": estimate.id,
        "rfq_id": rfq.id,
        "rfq_number": rfq.rfq_number,
        "estimated_price_inr": float(estimate.estimated_price_inr),
        "min_price_inr": float(estimate.min_price_inr),
        "max_price_inr": float(estimate.max_price_inr),
        "estimated_lead_days": estimate.estimated_lead_days,
        "confidence_score": estimate.confidence_score,
        "model_version": estimate.model_version,
        "breakdown": estimate.breakdown_json,
    }


@router.get("/documents/{doc_id}/download")
def download_rfq_document(
    doc_id: int,
    preview: bool = Query(False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    doc = db.query(RFQDocument).filter(RFQDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="CAD document not found")
    if getattr(doc, "external_url", None):
        return RedirectResponse(url=doc.external_url, status_code=302)
    if doc.file_data is not None:
        media_type = MIME_BY_CAD_EXT.get(doc.file_ext.lower(), doc.mime_type or "application/octet-stream")
        disposition = "inline" if preview else "attachment"
        return Response(
            content=doc.file_data,
            media_type=media_type,
            headers={"Content-Disposition": f'{disposition}; filename="{doc.file_name}"'},
        )
    raise HTTPException(status_code=404, detail="Document payload missing in database")


@router.post("/{rfq_id}/cancel")
async def cancel_rfq_inquiry(
    rfq_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Cancel a Pattern Order Inquiry (RFQ) before an order enters fabrication."""
    rfq = (
        db.query(RFQ)
        .options(joinedload(RFQ.quotations))
        .filter(RFQ.id == rfq_id)
        .first()
    )
    if not rfq:
        raise HTTPException(status_code=404, detail="RFQ inquiry not found")
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    if role_name == "CUSTOMER" and rfq.customer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized to cancel this RFQ")
    if rfq.status in ("ACCEPTED", "IN_PRODUCTION", "COMPLETED"):
        raise HTTPException(
            status_code=400,
            detail="Quotation already accepted into a Production Order; use Order cancellation before machining begins.",
        )
    if rfq.status == "CANCELLED":
        return {"id": rfq.id, "rfq_number": rfq.rfq_number, "status": "CANCELLED"}

    rfq.status = "CANCELLED"
    for q in rfq.quotations:
        if q.status in ("SENT", "MODIFICATION_REQUESTED"):
            q.status = "CANCELLED"
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=role_name,
        action="RFQ_CANCELLED",
        entity_type="RFQ",
        entity_id=str(rfq.id),
        details={"rfq_number": rfq.rfq_number},
        notify_role="ADMIN" if role_name == "CUSTOMER" else "CUSTOMER",
        notify_user_id=None if role_name == "CUSTOMER" else rfq.customer_id,
        notify_title=f"Inquiry {rfq.rfq_number} Cancelled",
        notify_message=f"Pattern inquiry {rfq.rfq_number} ({rfq.title}) was cancelled before production.",
        link_tab="rfqs",
    )
    await ws_manager.broadcast_event(
        "RFQ_CANCELLED",
        {"rfq_id": rfq.id, "rfq_number": rfq.rfq_number},
        target_roles=["ADMIN", "CUSTOMER"],
    )
    return {"id": rfq.id, "rfq_number": rfq.rfq_number, "status": "CANCELLED"}


@router.post("/{rfq_id}/repeat", status_code=status.HTTP_201_CREATED)
async def repeat_rfq_inquiry(
    rfq_id: int,
    current_user: User = Depends(require_roles("CUSTOMER", "ADMIN")),
    db: Session = Depends(get_db_session),
):
    """Clone an existing Pattern Inquiry / Order's specification into a fresh repeat RFQ in 1 click."""
    src = (
        db.query(RFQ)
        .options(joinedload(RFQ.documents), joinedload(RFQ.customer).joinedload(User.business_profile))
        .filter(RFQ.id == rfq_id)
        .first()
    )
    if not src:
        raise HTTPException(status_code=404, detail="Source RFQ not found")
    role_name = current_user.role.name if current_user.role else "CUSTOMER"
    if role_name == "CUSTOMER" and src.customer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized to repeat another customer's RFQ")

    rfq_num = f"RFQ-KPC-{2600 + db.query(RFQ).count() + 1}"
    if db.query(RFQ).filter(RFQ.rfq_number == rfq_num).first():
        rfq_num = f"RFQ-KPC-{2600 + (db.query(RFQ.id).order_by(RFQ.id.desc()).first()[0] if db.query(RFQ.id).first() else 1) + 1}"

    note_type, clean_notes = _extract_order_type_and_notes(src.notes)
    repeat_prefix = f"[Repeat of {src.rfq_number}]"
    merged_notes = f"{repeat_prefix} {clean_notes}".strip() if repeat_prefix not in clean_notes else clean_notes

    cloned = RFQ(
        rfq_number=rfq_num,
        customer_id=src.customer_id if role_name == "ADMIN" else current_user.id,
        product_id=src.product_id,
        order_type=getattr(src, "order_type", None) or note_type,
        title=src.title if "(Repeat)" in (src.title or "") else f"{src.title} (Repeat)",
        pattern_type=src.pattern_type,
        material_preference=src.material_preference,
        length_mm=src.length_mm,
        width_mm=src.width_mm,
        height_mm=src.height_mm,
        complexity=src.complexity,
        core_boxes_count=src.core_boxes_count,
        quantity=src.quantity,
        tolerance_spec=src.tolerance_spec,
        casting_alloy=src.casting_alloy,
        shrinkage_allowance=src.shrinkage_allowance,
        draft_angle=src.draft_angle,
        core_box_required=src.core_box_required,
        application_industry=src.application_industry,
        notes=merged_notes,
        target_delivery_date=src.target_delivery_date,
        external_cad_url=getattr(src, "external_cad_url", None),
        status="SUBMITTED",
    )
    db.add(cloned)
    db.flush()

    for d in src.documents:
        cloned_doc = RFQDocument(
            rfq_id=cloned.id,
            file_name=d.file_name,
            file_path="db://rfq_docs",
            file_ext=d.file_ext,
            mime_type=d.mime_type,
            file_size_bytes=d.file_size_bytes,
            file_data=d.file_data,
            external_url=getattr(d, "external_url", None),
        )
        db.add(cloned_doc)
        db.flush()
        cloned_doc.file_path = getattr(d, "external_url", None) or f"/api/rfqs/documents/{cloned_doc.id}/download"

    db.commit()
    cloned = (
        db.query(RFQ)
        .options(
            joinedload(RFQ.customer).joinedload(User.business_profile),
            joinedload(RFQ.documents),
            joinedload(RFQ.ai_estimates),
        )
        .filter(RFQ.id == cloned.id)
        .first()
    )

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=role_name,
        action="RFQ_REPEATED",
        entity_type="RFQ",
        entity_id=str(cloned.id),
        details={"rfq_number": cloned.rfq_number, "source_rfq": src.rfq_number},
        notify_role="ADMIN",
        notify_title=f"Repeat Order Inquiry: {cloned.rfq_number}",
        notify_message=f"Repeat pattern inquiry {cloned.rfq_number} cloned from {src.rfq_number} ({cloned.title}).",
        link_tab="rfqs",
        event_type_override="RFQ_SUBMITTED",
    )
    queue_inapp_notification(
        db=db,
        event_type="RFQ_SUBMITTED",
        title=f"Repeat Inquiry {cloned.rfq_number} Submitted",
        message=f"Your repeat pattern inquiry {cloned.rfq_number} (cloned from {src.rfq_number}) has been submitted to KPC Engineering.",
        notify_role="CUSTOMER",
        notify_user_id=current_user.id,
        link_tab="quotes",
        entity_type="RFQ",
        entity_id=str(cloned.id),
        commit=False,
    )
    repeat_dims = (
        f"{cloned.length_mm:g} × {cloned.width_mm:g} × {cloned.height_mm:g} mm"
        if (cloned.length_mm and cloned.width_mm and cloned.height_mm)
        else "As per repeat reference"
    )
    cust_label = (
        current_user.business_profile.company_name
        if current_user.business_profile
        else current_user.full_name
    )
    dispatch_customer_whatsapp(
        db=db,
        event_type="RFQ_SUBMITTED",
        message_text=build_rfq_received_wa_message(
            rfq_number=cloned.rfq_number,
            title=cloned.title,
            material=cloned.material_preference,
            dimensions_mm=repeat_dims,
            customer_name=cust_label,
        ),
        customer_id=current_user.id,
        customer_name=cust_label,
        customer_phone=current_user.phone,
        entity_type="RFQ",
        entity_id=str(cloned.id),
        commit=True,
    )
    await ws_manager.broadcast_event(
        "RFQ_SUBMITTED",
        {"id": cloned.id, "rfq_number": cloned.rfq_number, "repeat_from": src.rfq_number},
        target_roles=["ADMIN", "CUSTOMER"],
    )
    return _serialize_rfq(cloned)
