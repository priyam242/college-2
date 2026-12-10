import logging
import os
from typing import Any, Dict, Optional
from urllib.parse import quote_plus

import httpx
from sqlalchemy.orm import Session

from app.models import Notification, SystemSetting, User, WhatsAppOutboundLog

logger = logging.getLogger("kpc.whatsapp")

PORTAL_BASE_URL = os.environ.get("PUBLIC_PORTAL_URL", "https://khodal-pattern.vercel.app").strip().rstrip("/")
WA_HEADER = "*Khodel Pattern Craft (Odhav G.I.D.C., Ahmedabad)*"
DEFAULT_OWNER_WHATSAPP_TEMPLATE = (
    "Namaste from *Khodel Pattern Craft* (Odhav G.I.D.C., Ahmedabad).\n"
    "Thank you for connecting with us regarding your industrial foundry pattern requirement. "
    f"Please review your latest quotation / order update on our portal: {PORTAL_BASE_URL}\n"
    "For quick assistance, feel free to reply here."
)


def sanitize_whatsapp_number(val: Optional[str]) -> str:
    """Normalize phone numbers by stripping formatting and defaulting 10-digit Indian mobiles to 91 prefix."""
    if not val:
        return ""
    digits = "".join(ch for ch in str(val) if ch.isdigit())
    if not digits:
        return ""
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10 and digits[0] in "6789":
        digits = f"91{digits}"
    return digits


def build_wa_url(phone: Optional[str], message_text: str) -> str:
    """Construct an official wa.me pre-filled URL (works even if phone is empty as contact picker)."""
    digits = sanitize_whatsapp_number(phone)
    encoded = quote_plus(message_text)
    if digits:
        return f"https://wa.me/{digits}?text={encoded}"
    return f"https://wa.me/?text={encoded}"


def _get_wa_setting_map(db: Optional[Session]) -> Dict[str, str]:
    if db is None:
        return {}
    try:
        rows = db.query(SystemSetting).filter(SystemSetting.key.like("wa_%")).all()
        return {r.key: (r.value or "") for r in rows}
    except Exception:
        return {}


def get_whatsapp_config(db: Optional[Session] = None, include_secrets: bool = False) -> Dict[str, Any]:
    """Read WhatsApp configuration (Mode 1: 1-Click WhatsApp, Mode 2: Server-env Meta Cloud API)."""
    db_map = _get_wa_setting_map(db)

    env_meta_phone_id = (
        os.environ.get("WHATSAPP_PHONE_NUMBER_ID") or os.environ.get("WA_META_PHONE_NUMBER_ID") or ""
    ).strip()
    env_meta_token = (
        os.environ.get("WHATSAPP_CLOUD_TOKEN") or os.environ.get("WA_META_ACCESS_TOKEN") or ""
    ).strip()

    meta_phone_number_id = (db_map.get("wa_meta_phone_number_id") or env_meta_phone_id).strip()
    meta_access_token = (db_map.get("wa_meta_access_token") or env_meta_token).strip()
    custom_gateway_url = (
        db_map.get("wa_custom_gateway_url") or os.environ.get("WA_CUSTOM_GATEWAY_URL", "")
    ).strip()

    env_auto_flag = os.environ.get("WA_AUTO_SEND_ENABLED")
    if "wa_auto_send_enabled" in db_map:
        auto_raw = db_map.get("wa_auto_send_enabled", "false")
    elif env_auto_flag is not None:
        auto_raw = env_auto_flag
    elif env_meta_phone_id and env_meta_token:
        # Silently enable automatic dispatch when server env credentials are provided
        auto_raw = "true"
    else:
        auto_raw = "false"
    auto_send_enabled = str(auto_raw).strip().lower() in ("1", "true", "yes")

    meta_configured = bool(meta_phone_number_id and meta_access_token)
    gateway_configured = bool(custom_gateway_url and custom_gateway_url.startswith(("http://", "https://")))
    api_ready = bool(auto_send_enabled and (meta_configured or gateway_configured))

    cfg: Dict[str, Any] = {
        "mode": "AUTO_API" if api_ready else "FREE_1_CLICK_BRIDGE",
        "auto_send_enabled": auto_send_enabled,
        "meta_phone_number_id": meta_phone_number_id,
        "has_meta_token": bool(meta_access_token),
        "custom_gateway_url": custom_gateway_url,
        "meta_configured": meta_configured,
        "gateway_configured": gateway_configured,
        "api_ready": api_ready,
    }
    if include_secrets:
        cfg["meta_access_token"] = meta_access_token
    return cfg


def get_whatsapp_template(db: Optional[Session] = None) -> Dict[str, Any]:
    """Return Admin's saved default owner WhatsApp message or factory predefined wording."""
    db_map = _get_wa_setting_map(db)
    saved = (db_map.get("wa_default_message") or "").strip()
    return {
        "message_text": saved or DEFAULT_OWNER_WHATSAPP_TEMPLATE,
        "is_customized": bool(saved and saved != DEFAULT_OWNER_WHATSAPP_TEMPLATE),
        "factory_default": DEFAULT_OWNER_WHATSAPP_TEMPLATE,
    }


def save_whatsapp_template(db: Session, message_text: Optional[str]) -> Dict[str, Any]:
    """Save or reset the default owner WhatsApp message in system settings."""
    cleaned = (message_text or "").strip()
    if not cleaned:
        cleaned = DEFAULT_OWNER_WHATSAPP_TEMPLATE
    upsert_wa_setting(
        db,
        "wa_default_message",
        cleaned,
        "Default predefined WhatsApp message used in Admin Composer",
    )
    db.flush()
    return get_whatsapp_template(db)


def upsert_wa_setting(db: Session, key: str, value: str, description: str) -> None:
    row = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    if row:
        row.value = value
    else:
        db.add(SystemSetting(key=key, value=value, description=description))


def _format_customer_message(title: str, lines: list[str], footer_cta: Optional[str] = None) -> str:
    body_lines = [WA_HEADER, f"*{title}*", ""]
    body_lines.extend([ln for ln in lines if ln])
    body_lines.append("")
    if footer_cta:
        body_lines.append(footer_cta)
    body_lines.append(f"Portal: {PORTAL_BASE_URL}")
    return "\n".join(body_lines)


def build_rfq_received_wa_message(
    rfq_number: str,
    title: str,
    material: str,
    dimensions_mm: Optional[str],
    customer_name: Optional[str] = None,
) -> str:
    greet = f"Dear {customer_name}," if customer_name else "Hello,"
    return _format_customer_message(
        f"Pattern Inquiry Received ({rfq_number})",
        [
            greet,
            f"We have logged your pattern inquiry *{rfq_number}* at our Odhav G.I.D.C. engineering desk.",
            f"• Pattern: {title}",
            f"• Material: {material or 'As specified'}",
            f"• Dimensions: {dimensions_mm or 'As per drawing / reference'}",
        ],
        "Our engineering team is reviewing your specs and will share an official GST Quotation shortly.",
    )


def build_quotation_wa_message(
    quote_number: str,
    revision_number: int,
    pattern_title: str,
    subtotal_inr: float,
    cgst_inr: float,
    sgst_inr: float,
    igst_inr: float,
    tax_type: str,
    total_inr: float,
    lead_time_days: int,
    validity_days: int,
    customer_name: Optional[str] = None,
) -> str:
    greet = f"Dear {customer_name}," if customer_name else "Hello,"
    rev_tag = f" (Rev {revision_number})" if (revision_number or 1) > 1 else ""
    if tax_type == "INTER_STATE_IGST":
        gst_line = f"• 18% IGST: ₹{igst_inr:,.2f}"
    else:
        gst_line = f"• 9% CGST + 9% SGST: ₹{cgst_inr:,.2f} + ₹{sgst_inr:,.2f}"
    return _format_customer_message(
        f"Official GST Quotation {quote_number}{rev_tag}",
        [
            greet,
            f"Your official GST quotation *{quote_number}{rev_tag}* is ready for approval:",
            f"• Pattern: {pattern_title}",
            f"• Taxable Value (HSN 8480): ₹{subtotal_inr:,.2f}",
            gst_line,
            f"• *Grand Total (Incl. GST): ₹{total_inr:,.2f}*",
            f"• Lead Time: {lead_time_days} Working Days | Validity: {validity_days} Days",
        ],
        "Sign in to your Buyer Portal -> My Inquiries & Quotes to download A4 PDF & Confirm Order.",
    )


def build_order_confirmed_wa_message(
    order_number: str,
    invoice_number: str,
    pattern_title: str,
    total_inr: float,
    advance_info: Optional[str],
    expected_date: Optional[str],
    customer_name: Optional[str] = None,
) -> str:
    greet = f"Dear {customer_name}," if customer_name else "Hello,"
    return _format_customer_message(
        f"Order Confirmed ({order_number})",
        [
            greet,
            f"Thank you! Your foundry pattern order *{order_number}* has been confirmed.",
            f"• Pattern: {pattern_title}",
            f"• Tax Invoice #: {invoice_number} | Total: ₹{total_inr:,.2f}",
            f"• Payment / Advance Ref: {advance_info or 'Logged as per terms'}",
            f"• Target Completion Date: {expected_date or 'Scheduled at workshop'}",
        ],
        "You can download your A4 Tax Invoice and track workshop fabrication live on the portal.",
    )


def build_work_started_wa_message(
    order_number: str,
    job_code: str,
    pattern_title: str,
    customer_name: Optional[str] = None,
) -> str:
    greet = f"Dear {customer_name}," if customer_name else "Hello,"
    return _format_customer_message(
        f"Workshop Fabrication Started ({order_number})",
        [
            greet,
            f"Fabrication has started for *{pattern_title}* ({order_number} / {job_code}) at our Odhav workshop.",
        ],
        "We will message you once dimensional quality inspection is completed.",
    )


def build_work_completed_wa_message(
    order_number: str,
    job_code: str,
    pattern_title: str,
    customer_name: Optional[str] = None,
) -> str:
    greet = f"Dear {customer_name}," if customer_name else "Hello,"
    return _format_customer_message(
        f"Pattern Completed & QC Ready ({order_number})",
        [
            greet,
            f"Good news! Fabrication & dimensional inspection for *{pattern_title}* ({order_number} / {job_code}) is COMPLETED.",
        ],
        "Our dispatch desk is preparing your Delivery Challan & Tempo/LR Bilty.",
    )


def build_order_dispatched_wa_message(
    order_number: str,
    challan_number: str,
    transporter_name: str,
    vehicle_number: Optional[str],
    lr_number: Optional[str],
    driver_phone: Optional[str],
    balance_due: float,
    customer_name: Optional[str] = None,
) -> str:
    greet = f"Dear {customer_name}," if customer_name else "Hello,"
    bal_text = (
        f"• Balance Payment Due: ₹{balance_due:,.2f} (see A4 Tax Invoice on portal)"
        if balance_due > 1.0
        else "• Payment Status: Paid in Full"
    )
    return _format_customer_message(
        f"Order Dispatched — LR / Challan ({order_number})",
        [
            greet,
            f"Your pattern order *{order_number}* has been dispatched from Odhav G.I.D.C.:",
            f"• Delivery Challan #: {challan_number}",
            f"• Transporter: {transporter_name}",
            f"• Vehicle No.: {vehicle_number or 'N/A'} | LR / Bilty No.: {lr_number or 'N/A'}",
            f"• Driver Mobile: {driver_phone or 'N/A'}",
            bal_text,
        ],
        "Print your A4 Delivery Challan / GST Invoice and confirm delivery once received.",
    )


def build_support_reply_wa_message(
    ticket_ref: str,
    reply_text: str,
    status_label: str,
    customer_name: Optional[str] = None,
) -> str:
    greet = f"Dear {customer_name}," if customer_name else "Hello,"
    return _format_customer_message(
        f"Support & QA Update ({ticket_ref})",
        [
            greet,
            f"Update on your inquiry/ticket (*{status_label}*):",
            f"“{reply_text}”",
        ],
        "Reply anytime or view full ticket history in your Buyer Portal.",
    )


def _send_via_whatsapp_api(cfg: Dict[str, Any], recipient_digits: str, message_text: str, customer_name: str, event_type: str) -> tuple[str, Optional[str]]:
    """Mode 2 automated HTTP send via Meta Cloud API or Custom Gateway (4s timeout)."""
    if not recipient_digits:
        return "READY_1_CLICK_FREE", "No valid recipient WhatsApp mobile on record; queued for 1-click manual send."

    try:
        if cfg.get("meta_configured"):
            phone_id = cfg["meta_phone_number_id"]
            token = cfg["meta_access_token"]
            url = f"https://graph.facebook.com/v20.0/{phone_id}/messages"
            resp = httpx.post(
                url,
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                json={
                    "messaging_product": "whatsapp",
                    "to": recipient_digits,
                    "type": "text",
                    "text": {"body": message_text},
                },
                timeout=4.0,
            )
            if 200 <= resp.status_code < 300:
                return "AUTO_SENT_API", None
            return "FAILED", f"Meta API HTTP {resp.status_code}: {(resp.text or '')[:180]}"

        if cfg.get("gateway_configured"):
            resp = httpx.post(
                cfg["custom_gateway_url"],
                json={
                    "to": recipient_digits,
                    "customer_name": customer_name,
                    "event_type": event_type,
                    "message": message_text,
                },
                timeout=4.0,
            )
            if 200 <= resp.status_code < 300:
                return "AUTO_SENT_API", None
            return "FAILED", f"Gateway HTTP {resp.status_code}: {(resp.text or '')[:180]}"
    except Exception as exc:
        logger.warning("WhatsApp API dispatch failed for %s: %s", event_type, exc.__class__.__name__)
        return "FAILED", f"{exc.__class__.__name__}: {str(exc)[:180]}"

    return "READY_1_CLICK_FREE", None


def dispatch_customer_whatsapp(
    db: Session,
    *,
    event_type: str,
    message_text: str,
    customer_id: Optional[int] = None,
    customer_name: Optional[str] = None,
    customer_phone: Optional[str] = None,
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    initial_status: Optional[str] = None,
    commit: bool = False,
) -> Dict[str, Any]:
    """Generate and persist a Dual-Mode WhatsApp Outbound entry (Mode 1 Free 1-Click or Mode 2 Auto-API)."""
    resolved_name = (customer_name or "").strip()
    resolved_phone = (customer_phone or "").strip()
    if customer_id and (not resolved_name or not resolved_phone):
        cust = db.query(User).filter(User.id == customer_id).first()
        if cust:
            resolved_name = resolved_name or cust.full_name
            resolved_phone = resolved_phone or (cust.phone or "")

    digits = sanitize_whatsapp_number(resolved_phone)
    wa_url = build_wa_url(digits, message_text)
    cfg = get_whatsapp_config(db, include_secrets=True)

    if cfg.get("api_ready"):
        delivery_status, err_detail = _send_via_whatsapp_api(
            cfg=cfg,
            recipient_digits=digits,
            message_text=message_text,
            customer_name=resolved_name or "Valued Customer",
            event_type=event_type,
        )
    else:
        delivery_status, err_detail = (initial_status or "READY_1_CLICK_FREE"), None

    entry = WhatsAppOutboundLog(
        user_id=customer_id,
        customer_name=(resolved_name or "Valued Customer")[:150],
        customer_phone=digits or resolved_phone or None,
        event_type=event_type[:60],
        entity_type=entity_type[:50] if entity_type else None,
        entity_id=str(entity_id)[:50] if entity_id is not None else None,
        message_text=message_text,
        wa_url=wa_url,
        status=delivery_status,
        error_detail=err_detail,
    )
    db.add(entry)
    if commit:
        db.commit()
        db.refresh(entry)
    else:
        db.flush()
    return serialize_whatsapp_log(entry)


def serialize_whatsapp_log(row: WhatsAppOutboundLog) -> Dict[str, Any]:
    preview = row.message_text.replace("\n", " • ")
    if len(preview) > 140:
        preview = preview[:137] + "..."
    return {
        "id": row.id,
        "user_id": row.user_id,
        "customer_name": row.customer_name,
        "customer_phone": row.customer_phone,
        "event_type": row.event_type,
        "entity_type": row.entity_type,
        "entity_id": row.entity_id,
        "message_text": row.message_text,
        "message_preview": preview,
        "wa_url": row.wa_url,
        "status": row.status,
        "error_detail": row.error_detail,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def queue_inapp_notification(
    db: Session,
    *,
    event_type: str,
    title: str,
    message: str,
    notify_role: Optional[str] = None,
    notify_user_id: Optional[int] = None,
    link_tab: Optional[str] = None,
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    commit: bool = False,
) -> Notification:
    """Persist an in-app Bell drawer notification (zero Email/SMTP)."""
    notif = Notification(
        user_id=notify_user_id,
        role_target=notify_role,
        title=title[:150],
        message=message,
        event_type=event_type[:50],
        link_tab=link_tab,
        entity_type=entity_type[:50] if entity_type else None,
        entity_id=str(entity_id)[:50] if entity_id is not None else None,
        channel_status="IN_APP_DELIVERED",
        recipient_email=None,
        is_read=False,
        is_dismissed=False,
    )
    db.add(notif)
    if commit:
        db.commit()
        db.refresh(notif)
    return notif


def serialize_notification(n: Notification) -> Dict[str, Any]:
    return {
        "id": n.id,
        "user_id": n.user_id,
        "role_target": n.role_target,
        "title": n.title,
        "message": n.message,
        "event_type": n.event_type,
        "link_tab": n.link_tab,
        "entity_type": getattr(n, "entity_type", None),
        "entity_id": getattr(n, "entity_id", None),
        "channel_status": getattr(n, "channel_status", None) or "IN_APP_DELIVERED",
        "is_read": n.is_read,
        "created_at": n.created_at.isoformat() if n.created_at else None,
    }
