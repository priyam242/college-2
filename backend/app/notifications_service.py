import logging
import os
import smtplib
import threading
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

logger = logging.getLogger("kpc.notifications")


def is_smtp_configured() -> bool:
    return bool(
        os.environ.get("SMTP_HOST", "").strip()
        and os.environ.get("SMTP_USER", "").strip()
        and os.environ.get("SMTP_PASS", "").strip()
    )


def _send_smtp_sync(to_email: str, subject: str, html_body: str, text_body: Optional[str] = None) -> bool:
    host = os.environ.get("SMTP_HOST", "").strip()
    user = os.environ.get("SMTP_USER", "").strip()
    password = os.environ.get("SMTP_PASS", "").strip()
    if not (host and user and password and to_email):
        return False

    port = int(os.environ.get("SMTP_PORT", "587") or 587)
    sender = os.environ.get("SMTP_FROM", user).strip() or user
    use_tls = os.environ.get("SMTP_USE_TLS", "true").strip().lower() not in ("0", "false", "no")

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"Khodel Pattern Craft <{sender}>"
    msg["To"] = to_email

    if text_body:
        msg.attach(MIMEText(text_body, "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    try:
        with smtplib.SMTP(host, port, timeout=10) as server:
            if use_tls:
                server.starttls()
            server.login(user, password)
            server.sendmail(sender, [to_email], msg.as_string())
        return True
    except Exception as exc:
        logger.warning("Optional SMTP delivery skipped for %s: %s", to_email, exc.__class__.__name__)
        return False


def send_transactional_email(
    to_email: Optional[str],
    subject: str,
    html_body: str,
    text_body: Optional[str] = None,
) -> bool:
    """Dispatch non-blocking transactional email when SMTP env vars are configured; safe no-op otherwise."""
    if not to_email or not is_smtp_configured():
        return False
    t = threading.Thread(
        target=_send_smtp_sync,
        args=(to_email, subject, html_body, text_body),
        daemon=True,
    )
    t.start()
    return True


def notify_rfq_submitted(
    rfq_number: str,
    title: str,
    customer_name: str,
    customer_email: Optional[str],
    admin_email: Optional[str] = None,
) -> None:
    target_admin = admin_email or os.environ.get("KPC_ADMIN_EMAIL", "admin@khodelpattern.com")
    send_transactional_email(
        target_admin,
        f"[KPC ERP] New Pattern RFQ {rfq_number}: {title}",
        f"""
        <h3>New Pattern Order Inquiry / RFQ Received</h3>
        <p><strong>RFQ #:</strong> {rfq_number}<br/>
        <strong>Pattern:</strong> {title}<br/>
        <strong>Customer:</strong> {customer_name} ({customer_email or 'N/A'})</p>
        <p>Log in to the Admin Portal to review engineering specs and send an official GST Quotation.</p>
        """,
    )
    if customer_email:
        send_transactional_email(
            customer_email,
            f"Khodel Pattern Craft — Inquiry {rfq_number} Received",
            f"""
            <p>Dear {customer_name},</p>
            <p>Thank you for submitting Pattern Inquiry <strong>{rfq_number}</strong> for <strong>{title}</strong>.</p>
            <p>Our Odhav G.I.D.C. engineering desk is reviewing your specifications and will issue your GST quotation shortly.</p>
            <p>Regards,<br/><strong>Khodel Pattern Craft</strong> | Odhav G.I.D.C., Ahmedabad</p>
            """,
        )


def notify_quotation_sent(
    quote_number: str,
    rfq_number: str,
    total_inr: float,
    tax_type: str,
    customer_email: Optional[str],
    customer_name: str,
) -> None:
    if not customer_email:
        return
    gst_label = "18% IGST" if tax_type == "INTER_STATE_IGST" else "9% CGST + 9% SGST"
    send_transactional_email(
        customer_email,
        f"Official GST Quotation {quote_number} from Khodel Pattern Craft",
        f"""
        <p>Dear {customer_name},</p>
        <p>Your official quotation <strong>{quote_number}</strong> (Ref: {rfq_number}) is ready in your Customer Portal.</p>
        <p><strong>Grand Total (incl. {gst_label}):</strong> INR {total_inr:,.2f}</p>
        <p>Sign in to accept, request revision, or print your A4 GST Quotation.</p>
        <p>Regards,<br/><strong>Khodel Pattern Craft</strong> | +91 9979231737</p>
        """,
    )


def notify_order_confirmed(
    order_number: str,
    total_inr: float,
    customer_email: Optional[str],
    customer_name: str,
) -> None:
    if not customer_email:
        return
    send_transactional_email(
        customer_email,
        f"Order Confirmed: {order_number} — Khodel Pattern Craft",
        f"""
        <p>Dear {customer_name},</p>
        <p>Your Foundry Pattern Order <strong>{order_number}</strong> (Total INR {total_inr:,.2f}) has been confirmed and queued for shop-floor fabrication.</p>
        <p>Track live machining stages and dimensional QC photos inside your Customer Portal.</p>
        """,
    )


def notify_ready_for_dispatch(
    order_number: str,
    job_code: str,
    title: str,
    customer_email: Optional[str],
    customer_name: str,
    transporter: Optional[str] = None,
    lr_number: Optional[str] = None,
) -> None:
    if not customer_email:
        return
    dispatch_extra = (
        f"<p><strong>Dispatched via:</strong> {transporter} (LR: {lr_number or 'N/A'})</p>"
        if transporter
        else "<p>Your tooling passed final QC inspection and is ready for dispatch from our Odhav G.I.D.C. plant.</p>"
    )
    send_transactional_email(
        customer_email,
        f"Dispatch Update for Order {order_number} ({job_code}) — Khodel Pattern Craft",
        f"""
        <p>Dear {customer_name},</p>
        <p>Pattern order <strong>{order_number}</strong> (<em>{title}</em>) has reached dispatch status.</p>
        {dispatch_extra}
        <p>Regards,<br/><strong>Khodel Pattern Craft</strong> | L/564, G.I.D.C. Estate, Odhav, Ahmedabad</p>
        """,
    )
