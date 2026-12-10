import json
import logging
import os
import smtplib
import threading
import urllib.request
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session, joinedload

from app.models import Notification, Role, SystemSetting, User

logger = logging.getLogger("kpc.messaging")


def sanitize_whatsapp_number(val: Optional[str]) -> str:
    """Normalize WhatsApp numbers by stripping formatting and defaulting 10-digit Indian mobiles to +91."""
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


def _get_setting_map(db: Optional[Session]) -> Dict[str, str]:
    if db is None:
        return {}
    try:
        rows = db.query(SystemSetting).filter(SystemSetting.key.like("msg_%")).all()
        return {r.key: (r.value or "") for r in rows}
    except Exception:
        return {}


def get_messaging_config(db: Optional[Session] = None, include_secrets: bool = False) -> Dict[str, Any]:
    """Resolve effective SMTP and Webhook messaging settings from DB overrides or environment variables."""
    db_map = _get_setting_map(db)

    smtp_host = (db_map.get("msg_smtp_host") or os.environ.get("SMTP_HOST", "")).strip()
    port_raw = (db_map.get("msg_smtp_port") or os.environ.get("SMTP_PORT", "587")).strip()
    try:
        smtp_port = int(port_raw or 587)
    except ValueError:
        smtp_port = 587
    smtp_user = (db_map.get("msg_smtp_user") or os.environ.get("SMTP_USER", "")).strip()
    smtp_pass = (db_map.get("msg_smtp_pass") or os.environ.get("SMTP_PASS", "")).strip()
    smtp_from = (db_map.get("msg_smtp_from") or os.environ.get("SMTP_FROM", "") or smtp_user).strip()
    webhook_url = (db_map.get("msg_webhook_url") or os.environ.get("WEBHOOK_URL", "") or os.environ.get("WHATSAPP_WEBHOOK_URL", "")).strip()

    email_enabled_raw = db_map.get("msg_email_enabled")
    email_enabled = True if email_enabled_raw is None or email_enabled_raw == "" else email_enabled_raw.lower() in ("1", "true", "yes")

    webhook_enabled_raw = db_map.get("msg_webhook_enabled")
    webhook_enabled = True if webhook_enabled_raw is None or webhook_enabled_raw == "" else webhook_enabled_raw.lower() in ("1", "true", "yes")

    smtp_configured = bool(smtp_host and smtp_user and smtp_pass)
    webhook_configured = bool(webhook_url and webhook_url.startswith(("http://", "https://")))

    cfg: Dict[str, Any] = {
        "smtp_host": smtp_host,
        "smtp_port": smtp_port,
        "smtp_user": smtp_user,
        "smtp_from": smtp_from,
        "has_smtp_pass": bool(smtp_pass),
        "email_enabled": email_enabled,
        "webhook_url": webhook_url,
        "webhook_enabled": webhook_enabled,
        "smtp_configured": smtp_configured,
        "webhook_configured": webhook_configured,
    }
    if include_secrets:
        cfg["smtp_pass"] = smtp_pass
    return cfg


def build_kpc_email_html(
    title: str,
    message: str,
    event_type: str,
    recipient_name: Optional[str] = None,
    cta_hint: Optional[str] = None,
) -> str:
    """Build clean Khodel Pattern Craft branded HTML transactional email."""
    greeting = f"Dear {recipient_name}," if recipient_name else "Hello,"
    cta_block = (
        f'<p style="margin-top:16px;font-size:13px;color:#0F172A;"><strong>Next Action:</strong> {cta_hint}</p>'
        if cta_hint
        else ""
    )
    return f"""
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;background:#FFFFFF;">
      <div style="background:#0B132B;color:#FFFFFF;padding:16px 20px;">
        <div style="font-size:11px;letter-spacing:1px;color:#F59E0B;font-weight:bold;">KHODEL PATTERN CRAFT &bull; AUTOMATED ERP ALERT</div>
        <h2 style="margin:6px 0 0 0;font-size:18px;color:#FFFFFF;">{title}</h2>
      </div>
      <div style="padding:20px;color:#1E293B;font-size:14px;line-height:1.55;">
        <p style="margin-top:0;">{greeting}</p>
        <p style="background:#F8FAFC;border-left:4px solid #0077C8;padding:12px 14px;border-radius:4px;margin:14px 0;">
          {message}
        </p>
        {cta_block}
        <p style="margin-top:20px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;padding-top:12px;">
          Event Code: <code>{event_type}</code><br/>
          Khodel Pattern Craft &bull; L/564, G.I.D.C. Estate, Odhav, Ahmedabad - 382415
        </p>
      </div>
    </div>
    """


def _send_smtp_background(cfg: Dict[str, Any], to_email: str, subject: str, html_body: str, text_body: str) -> None:
    host = cfg.get("smtp_host") or ""
    user = cfg.get("smtp_user") or ""
    password = cfg.get("smtp_pass") or ""
    if not (host and user and password and to_email):
        return
    port = int(cfg.get("smtp_port") or 587)
    sender = cfg.get("smtp_from") or user
    use_tls = os.environ.get("SMTP_USE_TLS", "true").strip().lower() not in ("0", "false", "no")

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"Khodel Pattern Craft <{sender}>"
    msg["To"] = to_email
    msg.attach(MIMEText(text_body, "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    try:
        with smtplib.SMTP(host, port, timeout=3) as server:
            if use_tls:
                server.starttls()
            server.login(user, password)
            server.sendmail(sender, [to_email], msg.as_string())
    except Exception as exc:
        logger.warning("Optional SMTP delivery skipped for %s: %s", to_email, exc.__class__.__name__)


def _send_webhook_background(webhook_url: str, payload: Dict[str, Any]) -> None:
    if not webhook_url or not webhook_url.startswith(("http://", "https://")):
        return
    try:
        req = urllib.request.Request(
            webhook_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=3):
            pass
    except Exception as exc:
        logger.warning("Optional webhook delivery skipped: %s", exc.__class__.__name__)


def _resolve_recipient(
    db: Session,
    notify_user_id: Optional[int],
    notify_role: Optional[str],
    recipient_email: Optional[str],
    recipient_name: Optional[str],
) -> tuple[Optional[str], Optional[str]]:
    email = recipient_email
    name = recipient_name
    if notify_user_id and (not email or not name):
        u = db.query(User).filter(User.id == notify_user_id).first()
        if u:
            email = email or u.email
            name = name or u.full_name
    elif notify_role == "ADMIN" and not email:
        admin_u = (
            db.query(User)
            .join(Role, User.role_id == Role.id)
            .filter(Role.name == "ADMIN", User.status == "ACTIVE")
            .order_by(User.id.asc())
            .first()
        )
        if admin_u:
            email = admin_u.email
            name = name or admin_u.full_name
    return email, name


def dispatch_automated_message(
    db: Session,
    *,
    event_type: str,
    title: str,
    message: str,
    notify_role: Optional[str] = None,
    notify_user_id: Optional[int] = None,
    recipient_email: Optional[str] = None,
    recipient_name: Optional[str] = None,
    link_tab: Optional[str] = None,
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    email_subject: Optional[str] = None,
    email_html: Optional[str] = None,
    cta_hint: Optional[str] = None,
    commit: bool = False,
) -> Notification:
    """Persist in-app automated message and dispatch non-blocking email / webhook notifications."""
    resolved_email, resolved_name = _resolve_recipient(
        db=db,
        notify_user_id=notify_user_id,
        notify_role=notify_role,
        recipient_email=recipient_email,
        recipient_name=recipient_name,
    )
    cfg = get_messaging_config(db, include_secrets=True)

    channels = ["IN_APP"]
    if cfg["email_enabled"] and cfg["smtp_configured"] and resolved_email:
        html = email_html or build_kpc_email_html(
            title=title,
            message=message,
            event_type=event_type,
            recipient_name=resolved_name,
            cta_hint=cta_hint,
        )
        threading.Thread(
            target=_send_smtp_background,
            args=(cfg, resolved_email, email_subject or f"[KPC ERP] {title}", html, message),
            daemon=True,
        ).start()
        channels.append("EMAIL_SENT")

    if cfg["webhook_enabled"] and cfg["webhook_configured"]:
        webhook_payload = {
            "event_type": event_type,
            "title": title,
            "message": message,
            "role_target": notify_role,
            "recipient_email": resolved_email,
            "entity_type": entity_type,
            "entity_id": str(entity_id) if entity_id is not None else None,
            "link_tab": link_tab,
        }
        threading.Thread(
            target=_send_webhook_background,
            args=(cfg["webhook_url"], webhook_payload),
            daemon=True,
        ).start()
        channels.append("WEBHOOK_SENT")

    channel_status = "IN_APP_DELIVERED" if len(channels) == 1 else " + ".join(channels)
    notif = Notification(
        user_id=notify_user_id,
        role_target=notify_role,
        title=title[:150],
        message=message,
        event_type=event_type[:50],
        link_tab=link_tab,
        entity_type=entity_type[:50] if entity_type else None,
        entity_id=str(entity_id)[:50] if entity_id is not None else None,
        channel_status=channel_status,
        recipient_email=resolved_email,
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
        "recipient_email": getattr(n, "recipient_email", None),
        "is_read": n.is_read,
        "created_at": n.created_at.isoformat() if n.created_at else None,
    }
