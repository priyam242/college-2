from datetime import datetime
import re
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from app.gst_utils import validate_gstin


def validate_indian_phone(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    raw = v.strip()
    if not raw:
        return None
    digits = re.sub(r"[\s\-().]+", "", raw)
    if digits.startswith("+91"):
        digits = digits[3:]
    elif digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if not re.match(r"^[6-9]\d{9}$", digits):
        raise ValueError(
            "Enter a valid 10-digit Indian mobile number starting with 6-9 (e.g. 9876543210 or +91 9876543210)."
        )
    return f"+91 {digits}"


class BusinessProfileBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    company_name: str = Field(..., min_length=2, max_length=150)
    gstin: Optional[str] = Field(None, max_length=50)
    pan: Optional[str] = Field(None, max_length=50)
    industry_type: Optional[str] = Field(None, max_length=100)
    billing_address: Optional[str] = None
    shipping_address: Optional[str] = None
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    place_of_supply_code: Optional[str] = Field("24", max_length=10)
    place_of_supply_state: Optional[str] = Field("Gujarat", max_length=100)
    pincode: Optional[str] = Field(None, max_length=20)
    contact_person: Optional[str] = Field(None, max_length=150)

    @field_validator("gstin")
    @classmethod
    def check_gstin(cls, v: Optional[str]) -> Optional[str]:
        return validate_gstin(v)


class UserRegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    phone: Optional[str] = Field(None, max_length=50)
    password: str = Field(..., min_length=6, max_length=128)
    company_name: Optional[str] = Field(None, max_length=150)
    gstin: Optional[str] = Field(None, max_length=50)
    billing_address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = Field("Gujarat", max_length=100)
    place_of_supply_code: Optional[str] = Field(None, max_length=10)

    @field_validator("gstin")
    @classmethod
    def check_gstin(cls, v: Optional[str]) -> Optional[str]:
        return validate_gstin(v)

    @field_validator("phone")
    @classmethod
    def check_phone(cls, v: Optional[str]) -> Optional[str]:
        return validate_indian_phone(v)


class UserLoginRequest(BaseModel):
    email: EmailStr
    password: str
    login_portal: Optional[str] = Field(None, pattern="^(CUSTOMER|EMPLOYEE|STAFF)?$")


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str
    phone: Optional[str] = None
    department: Optional[str] = None
    status: str
    role_name: str
    business_profile: Optional[BusinessProfileBase] = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
    initial_bootstrap: Optional[Dict[str, Any]] = None


class CategoryCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None
    status: str = "ACTIVE"


class CategoryUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    description: Optional[str] = None
    status: Optional[str] = None


class SubCategoryCreate(BaseModel):
    category_id: int
    name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None


class SubCategoryUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    description: Optional[str] = None


class ProductCreate(BaseModel):
    category_id: int
    sub_category_id: Optional[int] = None
    sku: str = Field(..., min_length=2, max_length=50)
    name: str = Field(..., min_length=2, max_length=150)
    pattern_type: str
    material: str
    supported_materials: Optional[str] = None
    dimensions_mm: str
    tolerance_grade: str
    surface_finish: str
    application: str
    base_price_inr: float = Field(..., gt=0)
    lead_time_days: int = Field(..., ge=1)
    min_order_qty: int = Field(1, ge=1)
    hsn_code: str = "8480"
    description: str
    image_url: Optional[str] = None
    skip_placeholder: bool = False


class ProductUpdate(BaseModel):
    category_id: Optional[int] = None
    sub_category_id: Optional[int] = None
    name: Optional[str] = None
    pattern_type: Optional[str] = None
    material: Optional[str] = None
    supported_materials: Optional[str] = None
    dimensions_mm: Optional[str] = None
    tolerance_grade: Optional[str] = None
    surface_finish: Optional[str] = None
    application: Optional[str] = None
    base_price_inr: Optional[float] = None
    lead_time_days: Optional[int] = None
    min_order_qty: Optional[int] = None
    hsn_code: Optional[str] = None
    status: Optional[str] = None
    description: Optional[str] = None


class ReviewCreate(BaseModel):
    product_id: int
    order_id: Optional[int] = None
    rating: int = Field(..., ge=1, le=5)
    title: str = Field(..., min_length=2, max_length=150)
    comment: str = Field(..., min_length=3)


class QuotationItemIn(BaseModel):
    description: str
    hsn_code: str = "8480"
    quantity: int = Field(..., ge=1)
    unit: str = "Set"
    unit_price_inr: float = Field(..., gt=0)


class QuotationCreate(BaseModel):
    rfq_id: int
    lead_time_days: int = Field(..., ge=1)
    validity_days: int = Field(15, ge=1)
    payment_terms: str = "50% Advance, 50% Against Inspection Before Dispatch"
    remarks: Optional[str] = None
    place_of_supply_code: Optional[str] = Field(None, max_length=10)
    place_of_supply_state: Optional[str] = Field(None, max_length=100)
    buyer_gstin: Optional[str] = Field(None, max_length=50)
    items: List[QuotationItemIn]

    @field_validator("buyer_gstin")
    @classmethod
    def check_buyer_gstin(cls, v: Optional[str]) -> Optional[str]:
        return validate_gstin(v)


class QuotationDecision(BaseModel):
    action: str = Field(..., pattern="^(ACCEPT|REJECT|REQUEST_MODIFICATION)$")
    feedback: Optional[str] = None
    target_price_inr: Optional[float] = Field(None, gt=0)
    advance_payment_mode: Optional[str] = Field(None, max_length=60)
    advance_utr_ref: Optional[str] = Field(None, max_length=100)
    advance_amount_inr: Optional[float] = Field(None, gt=0)
    billing_gstin: Optional[str] = Field(None, max_length=50)
    place_of_supply_code: Optional[str] = Field(None, max_length=10)
    place_of_supply_state: Optional[str] = Field(None, max_length=100)
    shipping_address: Optional[str] = None
    delivery_notes: Optional[str] = None

    @field_validator("billing_gstin")
    @classmethod
    def check_billing_gstin(cls, v: Optional[str]) -> Optional[str]:
        return validate_gstin(v)


class QuotationRevise(BaseModel):
    lead_time_days: int = Field(..., ge=1)
    validity_days: int = Field(15, ge=1)
    payment_terms: str = "50% Advance, 50% Against Inspection Before Dispatch"
    remarks: Optional[str] = None
    place_of_supply_code: Optional[str] = Field(None, max_length=10)
    place_of_supply_state: Optional[str] = Field(None, max_length=100)
    buyer_gstin: Optional[str] = Field(None, max_length=50)
    items: List[QuotationItemIn]

    @field_validator("buyer_gstin")
    @classmethod
    def check_buyer_gstin(cls, v: Optional[str]) -> Optional[str]:
        return validate_gstin(v)


class AdminDirectOrderCreate(BaseModel):
    buyer_name: str = Field(..., min_length=2, max_length=150)
    buyer_phone: Optional[str] = Field(None, max_length=50)
    buyer_email: Optional[str] = Field(None, max_length=150)
    company_name: Optional[str] = Field(None, max_length=200)
    buyer_gstin: Optional[str] = Field(None, max_length=50)
    place_of_supply_code: Optional[str] = Field("24", max_length=10)
    place_of_supply_state: Optional[str] = Field("Gujarat", max_length=100)
    shipping_address: Optional[str] = Field(None, max_length=500)
    product_id: Optional[int] = None
    pattern_title: str = Field(..., min_length=2, max_length=200)
    material: str = Field("Seasoned Burma Teak", min_length=2, max_length=120)
    dimensions_mm: Optional[str] = Field(None, max_length=120)
    quantity: int = Field(1, ge=1)
    taxable_amount_inr: float = Field(..., gt=0)
    advance_amount_inr: Optional[float] = Field(None, ge=0)
    advance_mode: Optional[str] = Field("Cash / Direct", max_length=50)
    advance_utr_ref: Optional[str] = Field(None, max_length=100)
    expected_delivery_date: Optional[str] = Field(None, max_length=50)
    assigned_employee_id: Optional[int] = None
    workstation: Optional[str] = Field("Workshop Floor", max_length=100)
    priority: str = Field("NORMAL", max_length=30)
    instructions: Optional[str] = Field(None, max_length=1000)
    notes: Optional[str] = Field(None, max_length=1000)

    @field_validator("buyer_phone")
    @classmethod
    def check_buyer_phone(cls, v: Optional[str]) -> Optional[str]:
        return validate_indian_phone(v)

    @field_validator("buyer_gstin")
    @classmethod
    def check_direct_buyer_gstin(cls, v: Optional[str]) -> Optional[str]:
        return validate_gstin(v)


class JobAssignRequest(BaseModel):
    order_id: int
    assigned_employee_id: int
    title: Optional[str] = None
    priority: str = "NORMAL"
    workstation: str = "CNC-VMC Bay 1"
    instructions: Optional[str] = None
    target_end_date: Optional[str] = None
    deduct_material_id: Optional[int] = None
    deduct_qty: Optional[float] = Field(None, gt=0)


class ProductionIssueCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=150)
    severity: str = "MEDIUM"
    description: str
    delay_days: int = Field(0, ge=0)


class ProductionIssueResolve(BaseModel):
    status: str = "RESOLVED"
    resolution_notes: str


class DeliveryCreate(BaseModel):
    order_id: int
    transporter_name: str
    challan_number: Optional[str] = None
    lr_number: Optional[str] = None
    vehicle_number: Optional[str] = None
    driver_phone: Optional[str] = Field(None, max_length=50)
    dispatch_notes: Optional[str] = Field(None, max_length=500)
    dispatch_date: Optional[str] = None
    receiver_name: Optional[str] = None

    @field_validator("driver_phone")
    @classmethod
    def check_driver_phone(cls, v: Optional[str]) -> Optional[str]:
        return validate_indian_phone(v)


class RawMaterialCreate(BaseModel):
    code: str
    name: str
    category: str
    unit: str
    unit_cost_inr: float = Field(..., gt=0)
    reorder_level: float = Field(..., ge=0)
    initial_quantity: float = Field(0.0, ge=0)
    warehouse_location: str = "Odhav Unit-1 Rack A"
    supplier_id: Optional[int] = None


class RawMaterialUpdate(BaseModel):
    code: Optional[str] = None
    name: Optional[str] = None
    category: Optional[str] = None
    unit: Optional[str] = None
    unit_cost_inr: Optional[float] = Field(None, gt=0)
    reorder_level: Optional[float] = Field(None, ge=0)
    quantity_on_hand: Optional[float] = Field(None, ge=0)
    warehouse_location: Optional[str] = None
    supplier_id: Optional[int] = None


class StockAdjustRequest(BaseModel):
    quantity_delta: float
    warehouse_location: Optional[str] = None


class SupplierCreate(BaseModel):
    name: str
    gstin: Optional[str] = None
    contact_person: Optional[str] = None
    phone: str
    email: Optional[str] = None
    address: Optional[str] = None
    city: str = "Ahmedabad"


class SupplierUpdate(BaseModel):
    name: Optional[str] = None
    gstin: Optional[str] = None
    contact_person: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    status: Optional[str] = None


class POItemIn(BaseModel):
    raw_material_id: int
    quantity: float = Field(..., gt=0)
    unit_price_inr: float = Field(..., gt=0)


class PurchaseOrderCreate(BaseModel):
    supplier_id: int
    expected_date: Optional[str] = None
    items: List[POItemIn]


class PaymentCreate(BaseModel):
    order_id: int
    amount_inr: float = Field(..., gt=0)
    method: str = "NEFT_RTGS"
    utr_ref: Optional[str] = Field(None, max_length=120)
    notes: Optional[str] = None


class InquiryCreate(BaseModel):
    name: str
    email: EmailStr
    phone: Optional[str] = None
    subject: str
    message: str


class InquiryReply(BaseModel):
    admin_reply: str
    status: str = "RESPONDED"


class ComplaintCreate(BaseModel):
    order_id: Optional[int] = None
    subject: str
    description: str
    priority: str = "MEDIUM"


class ComplaintResolve(BaseModel):
    status: str = "RESOLVED"
    resolution: str


class AIChatRequest(BaseModel):
    prompt: str = Field(..., min_length=1)
    session_id: Optional[str] = "kpc-session"


class EmployeeCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    phone: Optional[str] = Field(None, max_length=50)
    department: str = Field("CNC Metallic Pattern Shop", max_length=100)
    password: str = Field(..., min_length=6)

    @field_validator("phone")
    @classmethod
    def check_phone(cls, v: Optional[str]) -> Optional[str]:
        return validate_indian_phone(v)


class UserStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(ACTIVE|INACTIVE)$")


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=6, max_length=128)


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=6, max_length=128)


class SystemSettingUpdate(BaseModel):
    value: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = Field(None, max_length=255)


class CompanySettingsUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    initials: Optional[str] = Field(None, min_length=1, max_length=20)
    tagline: Optional[str] = Field(None, max_length=255)
    address: Optional[str] = None
    phone_landline: Optional[str] = Field(None, max_length=50)
    phone_mobile: Optional[str] = Field(None, max_length=50)
    email: Optional[EmailStr] = None
    whatsapp_number: Optional[str] = Field(None, max_length=40)
    maps_url: Optional[str] = Field(None, max_length=500)
    hero_badge: Optional[str] = Field(None, max_length=200)
    hero_title: Optional[str] = Field(None, max_length=200)
    hero_subtitle: Optional[str] = None
    gstin: Optional[str] = Field(None, max_length=50)
    state_code: Optional[str] = Field(None, max_length=10)
    hsn_code: Optional[str] = Field(None, max_length=30)
    gst_rate_percent: Optional[float] = Field(None, ge=0, le=28)
    bank_name: Optional[str] = Field(None, max_length=150)
    bank_branch: Optional[str] = Field(None, max_length=150)
    bank_account_holder: Optional[str] = Field(None, max_length=150)
    account_number: Optional[str] = Field(None, max_length=100)
    ifsc_code: Optional[str] = Field(None, max_length=50)
    bank_upi_id: Optional[str] = Field(None, max_length=120)
    default_payment_terms: Optional[str] = Field(None, max_length=255)
    default_quote_validity_days: Optional[int] = Field(None, ge=1, le=180)
    catalogue_price_mode: Optional[str] = Field(None, pattern="^(CUSTOM_QUOTE|INDICATIVE_REF)$")

    @field_validator("gstin")
    @classmethod
    def check_company_gstin(cls, v: Optional[str]) -> Optional[str]:
        return validate_gstin(v)


class SelfProfileUpdate(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=150)
    phone: Optional[str] = Field(None, max_length=50)
    department: Optional[str] = Field(None, max_length=100)
    company_name: Optional[str] = Field(None, min_length=2, max_length=150)
    gstin: Optional[str] = Field(None, max_length=50)
    billing_address: Optional[str] = None
    shipping_address: Optional[str] = None
    city: Optional[str] = Field(None, max_length=100)
    place_of_supply_code: Optional[str] = Field(None, max_length=10)
    place_of_supply_state: Optional[str] = Field(None, max_length=100)

    @field_validator("phone")
    @classmethod
    def check_self_phone(cls, v: Optional[str]) -> Optional[str]:
        return validate_indian_phone(v)

    @field_validator("gstin")
    @classmethod
    def check_self_gstin(cls, v: Optional[str]) -> Optional[str]:
        return validate_gstin(v)


class OrderCancelRequest(BaseModel):
    reason: Optional[str] = Field("Cancelled by user before fabrication", max_length=300)


class MessagingConfigUpdate(BaseModel):
    smtp_host: Optional[str] = Field(None, max_length=150)
    smtp_port: Optional[int] = Field(587, ge=1, le=65535)
    smtp_user: Optional[str] = Field(None, max_length=150)
    smtp_pass: Optional[str] = Field(None, max_length=255)
    smtp_from: Optional[str] = Field(None, max_length=150)
    webhook_url: Optional[str] = Field(None, max_length=500)
    email_enabled: Optional[bool] = None
    webhook_enabled: Optional[bool] = None


class SiteMediaAssetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    section_key: str
    title: str
    subtitle_or_spec: Optional[str] = None
    category_tag: Optional[str] = None
    display_order: int
    mime_type: Optional[str] = None
    image_url: Optional[str] = None
    is_active: bool
    created_at: datetime
