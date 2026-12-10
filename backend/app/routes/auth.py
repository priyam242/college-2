from collections import defaultdict
import time
from pathlib import Path
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile, status
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload
from app.auth import (
    create_access_token,
    get_current_user,
    get_password_hash,
    require_roles,
    verify_password,
)
from app.database import get_db_session
from app.gst_utils import resolve_place_of_supply, validate_gstin
from app.whatsapp_service import queue_inapp_notification
from app.models import BusinessProfile, Company, Role, SiteMediaAsset, SystemSetting, User
from app.schemas import (
    BusinessProfileBase,
    ChangePasswordRequest,
    SelfProfileOut,
    SelfProfileUpdate,
    TokenResponse,
    UserLoginRequest,
    UserOut,
    UserRegisterRequest,
)
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/auth", tags=["Authentication & Profiles"])

MAX_FAILED_LOGIN_ATTEMPTS = 8
LOGIN_RATE_WINDOW_SECONDS = 60
_FAILED_LOGIN_ATTEMPTS: dict[tuple[str, str], list[float]] = defaultdict(list)


def clear_login_rate_limits() -> None:
    """Clear in-memory failed-login counters (used on success and in test isolation)."""
    _FAILED_LOGIN_ATTEMPTS.clear()


def _extract_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        first_ip = forwarded.split(",")[0].strip()
        if first_ip:
            return first_ip
    return request.client.host if request.client else "unknown"


def _prune_attempts(key: tuple[str, str], now: float) -> list[float]:
    cutoff = now - LOGIN_RATE_WINDOW_SECONDS
    recent = [ts for ts in _FAILED_LOGIN_ATTEMPTS.get(key, []) if ts >= cutoff]
    if recent:
        _FAILED_LOGIN_ATTEMPTS[key] = recent
    else:
        _FAILED_LOGIN_ATTEMPTS.pop(key, None)
    if len(_FAILED_LOGIN_ATTEMPTS) > 2000:
        _FAILED_LOGIN_ATTEMPTS.clear()
    return recent


def _serialize_user(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        full_name=user.full_name,
        email=user.email,
        phone=user.phone,
        department=user.department,
        status=user.status,
        role_name=user.role.name if user.role else "CUSTOMER",
        business_profile=(
            BusinessProfileBase.model_validate(user.business_profile)
            if user.business_profile
            else None
        ),
    )


def serialize_company(company: Company, db: Session) -> dict:
    price_mode_row = db.query(SystemSetting).filter(SystemSetting.key == "catalogue_price_mode").first()
    logo_len, banner_len = (
        db.query(func.length(Company.logo_data), func.length(Company.banner_data))
        .filter(Company.id == company.id)
        .first()
        or (None, None)
    )
    return {
        "id": company.id,
        "name": company.name,
        "initials": company.initials,
        "tagline": company.tagline,
        "address": company.address,
        "phone_landline": company.phone_landline,
        "phone_mobile": company.phone_mobile,
        "email": company.email,
        "whatsapp_number": (company.whatsapp_number or "").strip(),
        "maps_url": company.maps_url or "",
        "hero_badge": company.hero_badge or f"Odhav G.I.D.C., Ahmedabad • GSTIN: {company.gstin}",
        "hero_title": company.hero_title or "Precision Wooden & Metallic Foundry Patterns",
        "hero_subtitle": company.hero_subtitle
        or "Custom CNC Aluminium, Cast Iron, Match Plates, Core Boxes & Seasoned Burma Teak patterns engineered to your CAD drawings.",
        "gstin": company.gstin,
        "state_code": company.state_code or "24",
        "hsn_code": getattr(company, "hsn_code", None) or "8480",
        "gst_rate_percent": float(getattr(company, "gst_rate_percent", 18.0) or 18.0),
        "bank_name": company.bank_name or "",
        "bank_branch": getattr(company, "bank_branch", None) or "",
        "bank_account_holder": getattr(company, "bank_account_holder", None) or company.name,
        "account_number": company.account_number or "",
        "ifsc_code": company.ifsc_code or "",
        "bank_upi_id": getattr(company, "bank_upi_id", None) or "",
        "default_payment_terms": getattr(company, "default_payment_terms", None)
        or "50% Advance, 50% Against Inspection Before Dispatch",
        "default_quote_validity_days": int(getattr(company, "default_quote_validity_days", 15) or 15),
        "catalogue_price_mode": price_mode_row.value if price_mode_row else "CUSTOM_QUOTE",
        "logo_url": f"/api/auth/company/media/logo?v={logo_len}" if logo_len else None,
        "banner_url": f"/api/auth/company/media/banner?v={banner_len}" if banner_len else None,
    }


@router.get("/company")
def get_company_info(db: Session = Depends(get_db_session)):
    company = db.query(Company).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company profile not initialized")
    return serialize_company(company, db)


@router.get("/company/media/{media_type}")
def get_company_media(media_type: str, db: Session = Depends(get_db_session)):
    company = db.query(Company).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company profile not initialized")
    cache_headers = {"Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"}
    if media_type == "logo" and company.logo_data:
        return Response(content=company.logo_data, media_type=company.logo_mime or "image/png", headers=cache_headers)
    if media_type == "banner" and company.banner_data:
        return Response(content=company.banner_data, media_type=company.banner_mime or "image/jpeg", headers=cache_headers)
    raise HTTPException(status_code=404, detail=f"Company {media_type} not uploaded")


MAX_COMPANY_IMAGE_BYTES = 2 * 1024 * 1024


@router.post("/company/media")
async def upload_company_media(
    media_type: str = Form(..., pattern="^(logo|banner)$"),
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    company = db.query(Company).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company profile not initialized")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".jpg", ".jpeg", ".png", ".webp", ".svg"}:
        raise HTTPException(status_code=400, detail="Unsupported image format. Allowed: .jpg, .png, .webp, .svg")
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(data) > MAX_COMPANY_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds 2 MB limit. Please upload a compressed photo under 2 MB.")
    mime = "image/svg+xml" if ext == ".svg" else (file.content_type or "image/png")
    if media_type == "logo":
        company.logo_data = data
        company.logo_mime = mime
    else:
        company.banner_data = data
        company.banner_mime = mime
    db.commit()
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="COMPANY_MEDIA_UPDATED",
        entity_type="COMPANY",
        entity_id=str(company.id),
        details={"media_type": media_type, "size_bytes": len(data)},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"company_media": media_type})
    return get_company_info(db)


@router.delete("/company/media/{media_type}")
async def delete_company_media(
    media_type: str,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    if media_type not in {"logo", "banner"}:
        raise HTTPException(status_code=400, detail="Invalid media_type; must be logo or banner")
    company = db.query(Company).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company profile not initialized")
    if media_type == "logo":
        company.logo_data = None
        company.logo_mime = None
        db.query(SiteMediaAsset).filter(SiteMediaAsset.section_key == "LOGO").delete(synchronize_session=False)
    else:
        company.banner_data = None
        company.banner_mime = None
    db.commit()
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"company_media": media_type, "removed": True})
    await ws_manager.broadcast_event("COMPANY_UPDATED", {"company_media": media_type, "removed": True})
    return get_company_info(db)


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register_customer(payload: UserRegisterRequest, db: Session = Depends(get_db_session)):
    existing = db.query(User).filter(User.email == payload.email.lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email is already registered")

    cust_role = db.query(Role).filter(Role.name == "CUSTOMER").first()
    if not cust_role:
        raise HTTPException(status_code=500, detail="CUSTOMER role missing in database")

    user = User(
        role_id=cust_role.id,
        full_name=payload.full_name,
        email=payload.email.lower(),
        phone=payload.phone,
        password_hash=get_password_hash(payload.password),
        department="Procurement",
        status="ACTIVE",
    )
    db.add(user)
    db.flush()

    pos_code, pos_state = resolve_place_of_supply(
        gstin=payload.gstin,
        state_code=payload.place_of_supply_code,
        state_name=payload.state,
    )
    profile = BusinessProfile(
        user_id=user.id,
        company_name=payload.company_name or f"{payload.full_name} Enterprises",
        gstin=validate_gstin(payload.gstin),
        billing_address=payload.billing_address or "Ahmedabad Industrial Area",
        shipping_address=payload.billing_address or "Ahmedabad Industrial Area",
        city=payload.city or "Ahmedabad",
        state=pos_state,
        place_of_supply_code=pos_code,
        place_of_supply_state=pos_state,
        contact_person=payload.full_name,
    )
    db.add(profile)
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=user.id,
        actor_email=user.email,
        actor_role="CUSTOMER",
        action="CUSTOMER_REGISTERED",
        entity_type="USER",
        entity_id=str(user.id),
        details={"company_name": profile.company_name},
        notify_role="ADMIN",
        notify_title="New B2B Customer Registered",
        notify_message=f"{profile.company_name} ({user.email}) registered on KPC portal.",
        link_tab="users",
    )
    queue_inapp_notification(
        db=db,
        event_type="WELCOME_CUSTOMER",
        title="Welcome to Khodel Pattern Craft",
        message=(
            f"Your B2B buyer account for {profile.company_name} is now active. "
            "Browse our Pattern Catalogue, configure tooling specs, or upload custom CAD drawings anytime."
        ),
        notify_role="CUSTOMER",
        notify_user_id=user.id,
        link_tab="overview",
        entity_type="USER",
        entity_id=str(user.id),
        commit=True,
    )

    user = (
        db.query(User)
        .options(joinedload(User.role), joinedload(User.business_profile))
        .filter(User.id == user.id)
        .first()
    )
    from app.routes.bootstrap import build_initial_bootstrap

    token = create_access_token({"sub": str(user.id), "role": "CUSTOMER"})
    initial_bootstrap = build_initial_bootstrap(user, db)
    return TokenResponse(
        access_token=token,
        user=_serialize_user(user),
        initial_bootstrap=initial_bootstrap,
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: UserLoginRequest, request: Request, db: Session = Depends(get_db_session)):
    email_norm = payload.email.strip().lower()
    client_ip = _extract_client_ip(request)
    rate_key = (client_ip, email_norm)
    now = time.monotonic()
    recent_failures = _prune_attempts(rate_key, now)
    if len(recent_failures) >= MAX_FAILED_LOGIN_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Please wait 60 seconds and try again.",
        )

    user = (
        db.query(User)
        .options(joinedload(User.role), joinedload(User.business_profile))
        .filter(User.email == email_norm)
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        _FAILED_LOGIN_ATTEMPTS[rate_key] = [*recent_failures, now]
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    _FAILED_LOGIN_ATTEMPTS.pop(rate_key, None)
    if user.status != "ACTIVE":
        raise HTTPException(status_code=403, detail="Account is disabled")

    role_name = user.role.name if user.role else "CUSTOMER"
    portal = (payload.login_portal or "").strip().upper()
    if portal == "CUSTOMER" and role_name != "CUSTOMER":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid Customer account credentials.",
        )
    if portal in ("EMPLOYEE", "STAFF") and role_name not in ("EMPLOYEE", "ADMIN"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Customer accounts must sign in using the Customer tab.",
        )

    # Upgrade legacy higher-cost bcrypt hashes transparently to fast 10-round hashes on login
    from app.auth import needs_rehash
    from app.routes.bootstrap import build_initial_bootstrap

    if needs_rehash(user.password_hash):
        user.password_hash = get_password_hash(payload.password)

    token = create_access_token({"sub": str(user.id), "role": role_name})

    record_audit_and_notification(
        db=db,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=role_name,
        action="USER_LOGIN",
        entity_type="USER",
        entity_id=str(user.id),
    )

    initial_bootstrap = build_initial_bootstrap(user, db)
    return TokenResponse(
        access_token=token,
        user=_serialize_user(user),
        initial_bootstrap=initial_bootstrap,
    )


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return _serialize_user(current_user)


@router.put("/business-profile", response_model=BusinessProfileBase)
def update_business_profile(
    payload: BusinessProfileBase,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    profile = (
        db.query(BusinessProfile)
        .filter(BusinessProfile.user_id == current_user.id)
        .first()
    )
    data = payload.model_dump()
    clean_gstin = validate_gstin(data.get("gstin"))
    pos_code, pos_state = resolve_place_of_supply(
        gstin=clean_gstin,
        state_code=data.get("place_of_supply_code"),
        state_name=data.get("place_of_supply_state") or data.get("state"),
    )
    data["gstin"] = clean_gstin
    data["place_of_supply_code"] = pos_code
    data["place_of_supply_state"] = pos_state
    data["state"] = pos_state

    if not profile:
        profile = BusinessProfile(user_id=current_user.id, **data)
        db.add(profile)
    else:
        for k, v in data.items():
            setattr(profile, k, v)
    db.commit()
    db.refresh(profile)

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name,
        action="PROFILE_UPDATED",
        entity_type="BUSINESS_PROFILE",
        entity_id=str(profile.id),
        details={"gstin": profile.gstin, "company": profile.company_name},
    )
    return BusinessProfileBase.model_validate(profile)


@router.put("/profile", response_model=SelfProfileOut)
def update_own_profile(
    payload: SelfProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Allow any authenticated user (Admin, Customer, or Employee) to edit ONLY their own personal details."""
    email_changed = False
    if payload.email is not None:
        new_email = str(payload.email).strip().lower()
        old_email = (current_user.email or "").strip().lower()
        if new_email != old_email:
            if not (payload.current_password or "").strip():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Current password is required to confirm changing your login email.",
                )
            if not verify_password(payload.current_password, current_user.password_hash):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Current password is incorrect.",
                )
            existing_user = (
                db.query(User)
                .filter(func.lower(User.email) == new_email, User.id != current_user.id)
                .first()
            )
            if existing_user:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="This email address is already registered to another account.",
                )
            current_user.email = new_email
            email_changed = True

    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.phone is not None:
        current_user.phone = payload.phone
    if payload.department is not None and (current_user.role and current_user.role.name in ("EMPLOYEE", "ADMIN")):
        current_user.department = payload.department.strip()

    if any(
        val is not None
        for val in (
            payload.company_name,
            payload.gstin,
            payload.billing_address,
            payload.shipping_address,
            payload.city,
            payload.place_of_supply_code,
            payload.place_of_supply_state,
        )
    ):
        profile = db.query(BusinessProfile).filter(BusinessProfile.user_id == current_user.id).first()
        if not profile:
            profile = BusinessProfile(
                user_id=current_user.id,
                company_name=payload.company_name or current_user.full_name,
                contact_person=current_user.full_name,
            )
            db.add(profile)
        if payload.company_name is not None:
            profile.company_name = payload.company_name.strip()
        if payload.billing_address is not None:
            profile.billing_address = payload.billing_address.strip()
        if payload.shipping_address is not None:
            profile.shipping_address = payload.shipping_address.strip()
        if payload.city is not None:
            profile.city = payload.city.strip()
        clean_gstin = validate_gstin(payload.gstin) if payload.gstin is not None else profile.gstin
        pos_code, pos_state = resolve_place_of_supply(
            gstin=clean_gstin,
            state_code=payload.place_of_supply_code or profile.place_of_supply_code,
            state_name=payload.place_of_supply_state or profile.place_of_supply_state,
        )
        profile.gstin = clean_gstin
        profile.place_of_supply_code = pos_code
        profile.place_of_supply_state = pos_state
        profile.state = pos_state
        profile.contact_person = current_user.full_name

    db.commit()
    refreshed = (
        db.query(User)
        .options(joinedload(User.role), joinedload(User.business_profile))
        .filter(User.id == current_user.id)
        .first()
    )
    role_name = refreshed.role.name if refreshed.role else "CUSTOMER"
    new_token = create_access_token({"sub": str(refreshed.id), "role": role_name, "email": refreshed.email})
    record_audit_and_notification(
        db=db,
        actor_id=refreshed.id,
        actor_email=refreshed.email,
        actor_role=role_name,
        action="ADMIN_PROFILE_UPDATED" if role_name == "ADMIN" else "SELF_PROFILE_UPDATED",
        entity_type="USER",
        entity_id=str(refreshed.id),
        details={
            "full_name": refreshed.full_name,
            "email": refreshed.email,
            "email_changed": email_changed,
        },
    )
    user_out = _serialize_user(refreshed)
    return SelfProfileOut(
        **user_out.model_dump(),
        access_token=new_token,
        token_type="bearer",
        user=user_out,
        message="Profile updated successfully.",
    )


@router.post("/change-password")
def change_own_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect",
        )
    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from current password",
        )
    current_user.password_hash = get_password_hash(payload.new_password)
    db.commit()
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name if current_user.role else "CUSTOMER",
        action="PASSWORD_CHANGED",
        entity_type="USER",
        entity_id=str(current_user.id),
    )
    return {"message": "Password updated successfully"}
