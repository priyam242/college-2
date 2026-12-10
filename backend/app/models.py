from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
    JSON,
)
from sqlalchemy.orm import deferred, relationship
from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


PRODUCTION_STAGES = [
    "ORDER_CREATED",
    "ORDER_CONFIRMED",
    "CAD_CAM_LAYOUT",
    "WOOD_CNC_MACHINING",
    "CORE_BOX_DOWEL_ASSEMBLY",
    "PUTTY_SANDING_PATTERN_COAT",
    "DIMENSIONAL_QC_INSPECTION",
    "READY_FOR_DISPATCH",
    "SHIPPED_IN_TRANSIT",
    "DELIVERED_ACCEPTED",
    "ORDER_COMPLETED",
]


class Role(Base):
    __tablename__ = "roles"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(50), unique=True, nullable=False, index=True)
    description = Column(String(255), nullable=True)

    users = relationship("User", back_populates="role")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    role_id = Column(Integer, ForeignKey("roles.id"), nullable=False)
    full_name = Column(String(150), nullable=False)
    email = Column(String(150), unique=True, nullable=False, index=True)
    phone = Column(String(50), nullable=True)
    password_hash = Column(String(255), nullable=False)
    department = Column(String(100), nullable=True)
    status = Column(String(50), default="ACTIVE", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    role = relationship("Role", back_populates="users")
    business_profile = relationship(
        "BusinessProfile", back_populates="user", uselist=False, cascade="all, delete-orphan"
    )


class BusinessProfile(Base):
    __tablename__ = "business_profiles"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False)
    company_name = Column(String(150), nullable=False)
    gstin = Column(String(50), nullable=True)
    pan = Column(String(50), nullable=True)
    industry_type = Column(String(100), nullable=True)
    billing_address = Column(Text, nullable=True)
    shipping_address = Column(Text, nullable=True)
    city = Column(String(100), nullable=True)
    state = Column(String(100), nullable=True)
    place_of_supply_code = Column(String(10), default="24", nullable=False)
    place_of_supply_state = Column(String(100), default="Gujarat", nullable=False)
    pincode = Column(String(20), nullable=True)
    contact_person = Column(String(150), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="business_profile")


class Company(Base):
    __tablename__ = "companies"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    initials = Column(String(20), nullable=False)
    tagline = Column(String(255), nullable=False)
    address = Column(Text, nullable=False)
    phone_landline = Column(String(50), nullable=False)
    phone_mobile = Column(String(50), nullable=False)
    email = Column(String(150), nullable=False)
    gstin = Column(String(50), nullable=False)
    state_code = Column(String(10), default="24", nullable=False)
    hsn_code = Column(String(30), default="8480", nullable=False)
    gst_rate_percent = Column(Float, default=18.0, nullable=False)
    whatsapp_number = Column(String(40), nullable=True)
    maps_url = Column(String(500), nullable=True)
    hero_badge = Column(String(200), nullable=True)
    hero_title = Column(String(200), nullable=True)
    hero_subtitle = Column(Text, nullable=True)
    bank_name = Column(String(150), nullable=True)
    bank_branch = Column(String(150), nullable=True)
    bank_account_holder = Column(String(150), nullable=True)
    account_number = Column(String(100), nullable=True)
    ifsc_code = Column(String(50), nullable=True)
    bank_upi_id = Column(String(120), nullable=True)
    default_payment_terms = Column(String(255), nullable=True)
    default_quote_validity_days = Column(Integer, default=15, nullable=False)
    logo_data = deferred(Column(LargeBinary, nullable=True))
    logo_mime = Column(String(100), nullable=True)
    banner_data = deferred(Column(LargeBinary, nullable=True))
    banner_mime = Column(String(100), nullable=True)


class Category(Base):
    __tablename__ = "categories"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), unique=True, nullable=False)
    slug = Column(String(150), unique=True, nullable=False)
    description = Column(Text, nullable=True)
    status = Column(String(50), default="ACTIVE", nullable=False)

    sub_categories = relationship(
        "SubCategory", back_populates="category", cascade="all, delete-orphan"
    )
    products = relationship("Product", back_populates="category")


class SubCategory(Base):
    __tablename__ = "sub_categories"

    id = Column(Integer, primary_key=True, index=True)
    category_id = Column(Integer, ForeignKey("categories.id"), nullable=False)
    name = Column(String(150), nullable=False)
    slug = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)

    category = relationship("Category", back_populates="sub_categories")
    products = relationship("Product", back_populates="sub_category")


class Product(Base):
    __tablename__ = "products"

    id = Column(Integer, primary_key=True, index=True)
    category_id = Column(Integer, ForeignKey("categories.id"), nullable=False)
    sub_category_id = Column(Integer, ForeignKey("sub_categories.id"), nullable=True)
    sku = Column(String(50), unique=True, nullable=False, index=True)
    name = Column(String(150), nullable=False)
    pattern_type = Column(String(100), nullable=False)
    material = Column(String(100), nullable=False)
    supported_materials = Column(String(500), nullable=True)
    dimensions_mm = Column(String(150), nullable=False)
    tolerance_grade = Column(String(100), nullable=False)
    surface_finish = Column(String(150), nullable=False)
    application = Column(String(255), nullable=False)
    base_price_inr = Column(Numeric(12, 2), nullable=False)
    lead_time_days = Column(Integer, nullable=False)
    min_order_qty = Column(Integer, default=1, nullable=False)
    hsn_code = Column(String(50), default="8480", nullable=False)
    description = Column(Text, nullable=False)
    status = Column(String(50), default="ACTIVE", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    category = relationship("Category", back_populates="products")
    sub_category = relationship("SubCategory", back_populates="products")
    images = relationship(
        "ProductImage", back_populates="product", cascade="all, delete-orphan"
    )
    reviews = relationship("Review", back_populates="product")


class ProductImage(Base):
    __tablename__ = "product_images"

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    image_url = Column(String(255), nullable=False)
    alt_text = Column(String(150), nullable=True)
    is_primary = Column(Boolean, default=True, nullable=False)
    image_data = deferred(Column(LargeBinary, nullable=True))
    mime_type = Column(String(100), nullable=True)
    external_url = Column(String(500), nullable=True)

    product = relationship("Product", back_populates="images")


class RFQ(Base):
    __tablename__ = "rfqs"

    id = Column(Integer, primary_key=True, index=True)
    rfq_number = Column(String(50), unique=True, nullable=False, index=True)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=True)
    order_type = Column(String(40), default="CUSTOM", nullable=False)
    title = Column(String(150), nullable=False)
    pattern_type = Column(String(100), nullable=False)
    material_preference = Column(String(100), nullable=False)
    length_mm = Column(Float, default=450.0, nullable=False)
    width_mm = Column(Float, default=350.0, nullable=False)
    height_mm = Column(Float, default=220.0, nullable=False)
    complexity = Column(String(50), default="MEDIUM", nullable=False)
    core_boxes_count = Column(Integer, default=1, nullable=False)
    quantity = Column(Integer, default=1, nullable=False)
    tolerance_spec = Column(String(100), default="±0.10 mm", nullable=False)
    casting_alloy = Column(String(100), default="Grey Cast Iron", nullable=False)
    shrinkage_allowance = Column(String(50), default="1.0%", nullable=False)
    draft_angle = Column(String(50), default="1.5°", nullable=False)
    core_box_required = Column(Boolean, default=True, nullable=False)
    application_industry = Column(String(150), nullable=True)
    notes = Column(Text, nullable=True)
    target_delivery_date = Column(String(50), nullable=True)
    external_cad_url = Column(String(500), nullable=True)
    status = Column(String(50), default="SUBMITTED", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    customer = relationship("User")
    product = relationship("Product")
    documents = relationship(
        "RFQDocument", back_populates="rfq", cascade="all, delete-orphan"
    )
    ai_estimates = relationship(
        "AIPriceEstimate", back_populates="rfq", cascade="all, delete-orphan"
    )
    quotations = relationship("Quotation", back_populates="rfq")


class RFQDocument(Base):
    __tablename__ = "rfq_documents"

    id = Column(Integer, primary_key=True, index=True)
    rfq_id = Column(Integer, ForeignKey("rfqs.id"), nullable=False)
    file_name = Column(String(150), nullable=False)
    file_path = Column(String(255), nullable=False)
    file_ext = Column(String(20), nullable=False)
    mime_type = Column(String(100), default="application/octet-stream", nullable=False)
    file_size_bytes = Column(Integer, default=0, nullable=False)
    file_data = deferred(Column(LargeBinary, nullable=True))
    external_url = Column(String(500), nullable=True)
    uploaded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    rfq = relationship("RFQ", back_populates="documents")


class AIPriceEstimate(Base):
    __tablename__ = "ai_price_estimates"

    id = Column(Integer, primary_key=True, index=True)
    rfq_id = Column(Integer, ForeignKey("rfqs.id"), nullable=False)
    estimated_price_inr = Column(Numeric(12, 2), nullable=False)
    min_price_inr = Column(Numeric(12, 2), nullable=False)
    max_price_inr = Column(Numeric(12, 2), nullable=False)
    estimated_lead_days = Column(Integer, nullable=False)
    confidence_score = Column(Float, nullable=False)
    model_version = Column(String(100), nullable=False)
    breakdown_json = Column(JSON, nullable=False)
    feature_vector_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    rfq = relationship("RFQ", back_populates="ai_estimates")


class Quotation(Base):
    __tablename__ = "quotations"

    id = Column(Integer, primary_key=True, index=True)
    quote_number = Column(String(50), unique=True, nullable=False, index=True)
    rfq_id = Column(Integer, ForeignKey("rfqs.id"), nullable=False)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    subtotal_inr = Column(Numeric(12, 2), nullable=False)
    cgst_inr = Column(Numeric(12, 2), nullable=False)
    sgst_inr = Column(Numeric(12, 2), nullable=False)
    igst_inr = Column(Numeric(12, 2), default=0, nullable=False)
    total_inr = Column(Numeric(12, 2), nullable=False)
    tax_type = Column(String(40), default="INTRA_STATE_CGST_SGST", nullable=False)
    place_of_supply_code = Column(String(10), default="24", nullable=False)
    place_of_supply_state = Column(String(100), default="Gujarat", nullable=False)
    buyer_gstin = Column(String(50), nullable=True)
    lead_time_days = Column(Integer, nullable=False)
    validity_days = Column(Integer, default=30, nullable=False)
    payment_terms = Column(String(255), default="50% Advance, 50% Against Inspection Before Dispatch", nullable=False)
    remarks = Column(Text, nullable=True)
    customer_feedback = Column(Text, nullable=True)
    target_price_inr = Column(Numeric(12, 2), nullable=True)
    revision_number = Column(Integer, default=1, nullable=False)
    status = Column(String(50), default="SENT", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    rfq = relationship("RFQ", back_populates="quotations")
    customer = relationship("User", foreign_keys=[customer_id])
    items = relationship(
        "QuotationItem",
        back_populates="quotation",
        cascade="all, delete-orphan",
        order_by="QuotationItem.id.asc()",
    )


class QuotationItem(Base):
    __tablename__ = "quotation_items"

    id = Column(Integer, primary_key=True, index=True)
    quotation_id = Column(Integer, ForeignKey("quotations.id"), nullable=False)
    description = Column(String(255), nullable=False)
    hsn_code = Column(String(50), default="8480", nullable=False)
    quantity = Column(Integer, nullable=False)
    unit = Column(String(30), default="Set", nullable=False)
    unit_price_inr = Column(Numeric(12, 2), nullable=False)
    line_total_inr = Column(Numeric(12, 2), nullable=False)

    quotation = relationship("Quotation", back_populates="items")


class CustomerOrder(Base):
    __tablename__ = "customer_orders"

    id = Column(Integer, primary_key=True, index=True)
    order_number = Column(String(50), unique=True, nullable=False, index=True)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    quotation_id = Column(Integer, ForeignKey("quotations.id"), nullable=True)
    status = Column(String(50), default="ORDER_CREATED", nullable=False)
    subtotal_inr = Column(Numeric(12, 2), nullable=False)
    gst_inr = Column(Numeric(12, 2), nullable=False)
    cgst_inr = Column(Numeric(12, 2), default=0, nullable=False)
    sgst_inr = Column(Numeric(12, 2), default=0, nullable=False)
    igst_inr = Column(Numeric(12, 2), default=0, nullable=False)
    total_amount_inr = Column(Numeric(12, 2), nullable=False)
    tax_type = Column(String(40), default="INTRA_STATE_CGST_SGST", nullable=False)
    place_of_supply_code = Column(String(10), default="24", nullable=False)
    place_of_supply_state = Column(String(100), default="Gujarat", nullable=False)
    buyer_gstin = Column(String(50), nullable=True)
    payment_status = Column(String(50), default="PENDING", nullable=False)
    expected_delivery_date = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    customer = relationship("User")
    quotation = relationship("Quotation")
    items = relationship(
        "OrderItem",
        back_populates="order",
        cascade="all, delete-orphan",
        order_by="OrderItem.id.asc()",
    )
    production_jobs = relationship("ProductionJob", back_populates="order", cascade="all, delete-orphan")
    invoices = relationship("CustomerInvoice", back_populates="order")
    payments = relationship("Payment", back_populates="order")
    deliveries = relationship("Delivery", back_populates="order")


class OrderItem(Base):
    __tablename__ = "order_items"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("customer_orders.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=True)
    item_name = Column(String(255), nullable=False)
    material = Column(String(100), nullable=True)
    quantity = Column(Integer, nullable=False)
    unit_price_inr = Column(Numeric(12, 2), nullable=False)
    line_total_inr = Column(Numeric(12, 2), nullable=False)

    order = relationship("CustomerOrder", back_populates="items")


class ProductionJob(Base):
    __tablename__ = "production_jobs"

    id = Column(Integer, primary_key=True, index=True)
    job_code = Column(String(50), unique=True, nullable=False, index=True)
    order_id = Column(Integer, ForeignKey("customer_orders.id"), nullable=False)
    assigned_employee_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    title = Column(String(150), nullable=False)
    current_stage = Column(String(50), default="ORDER_CREATED", nullable=False)
    progress_percent = Column(Integer, default=0, nullable=False)
    priority = Column(String(50), default="NORMAL", nullable=False)
    workstation = Column(String(100), default="CNC-VMC Bay 1", nullable=False)
    instructions = Column(Text, nullable=True)
    status = Column(String(50), default="ACTIVE", nullable=False)
    start_date = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    started_at = Column(DateTime(timezone=True), nullable=True)
    target_end_date = Column(String(50), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    order = relationship("CustomerOrder", back_populates="production_jobs")
    assigned_employee = relationship("User")
    updates = relationship(
        "ProductionUpdate", back_populates="job", cascade="all, delete-orphan"
    )
    issues = relationship(
        "ProductionIssue", back_populates="job", cascade="all, delete-orphan"
    )


class ProductionUpdate(Base):
    __tablename__ = "production_updates"

    id = Column(Integer, primary_key=True, index=True)
    job_id = Column(Integer, ForeignKey("production_jobs.id"), nullable=False)
    updated_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    stage = Column(String(50), nullable=False)
    progress_percent = Column(Integer, nullable=False)
    remarks = Column(Text, nullable=False)
    photo_path = Column(String(255), nullable=True)
    photo_mime = Column(String(100), nullable=True)
    photo_data = deferred(Column(LargeBinary, nullable=True))
    external_url = Column(String(500), nullable=True)
    consumed_material_id = Column(Integer, nullable=True)
    consumed_material_name = Column(String(150), nullable=True)
    consumed_qty = Column(Float, nullable=True)
    consumed_unit = Column(String(30), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    job = relationship("ProductionJob", back_populates="updates")
    updated_by = relationship("User")


class ProductionIssue(Base):
    __tablename__ = "production_issues"

    id = Column(Integer, primary_key=True, index=True)
    job_id = Column(Integer, ForeignKey("production_jobs.id"), nullable=False)
    reported_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String(150), nullable=False)
    severity = Column(String(50), default="MEDIUM", nullable=False)
    description = Column(Text, nullable=False)
    delay_days = Column(Integer, default=0, nullable=False)
    status = Column(String(50), default="OPEN", nullable=False)
    resolution_notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    job = relationship("ProductionJob", back_populates="issues")
    reported_by = relationship("User")


class Supplier(Base):
    __tablename__ = "suppliers"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    gstin = Column(String(50), nullable=True)
    contact_person = Column(String(150), nullable=True)
    phone = Column(String(50), nullable=False)
    email = Column(String(150), nullable=True)
    address = Column(Text, nullable=True)
    city = Column(String(100), default="Ahmedabad", nullable=False)
    status = Column(String(50), default="ACTIVE", nullable=False)


class RawMaterial(Base):
    __tablename__ = "raw_materials"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(50), unique=True, nullable=False)
    name = Column(String(150), nullable=False)
    category = Column(String(100), nullable=False)
    unit = Column(String(30), nullable=False)
    unit_cost_inr = Column(Numeric(12, 2), nullable=False)
    reorder_level = Column(Float, default=10.0, nullable=False)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), nullable=True)

    supplier = relationship("Supplier")
    stock = relationship("InventoryStock", back_populates="raw_material", uselist=False, cascade="all, delete-orphan")


class InventoryStock(Base):
    __tablename__ = "inventory_stock"

    id = Column(Integer, primary_key=True, index=True)
    raw_material_id = Column(Integer, ForeignKey("raw_materials.id"), unique=True, nullable=False)
    quantity_on_hand = Column(Float, default=0.0, nullable=False)
    reserved_quantity = Column(Float, default=0.0, nullable=False)
    warehouse_location = Column(String(150), default="Odhav Unit-1 Rack A", nullable=False)
    last_restocked_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    raw_material = relationship("RawMaterial", back_populates="stock")


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    id = Column(Integer, primary_key=True, index=True)
    po_number = Column(String(50), unique=True, nullable=False)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), nullable=False)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    status = Column(String(50), default="ORDERED", nullable=False)
    total_amount_inr = Column(Numeric(12, 2), nullable=False)
    expected_date = Column(String(50), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    supplier = relationship("Supplier")
    items = relationship("POItem", back_populates="purchase_order", cascade="all, delete-orphan")
    supplier_invoices = relationship("SupplierInvoice", back_populates="purchase_order")


class POItem(Base):
    __tablename__ = "po_items"

    id = Column(Integer, primary_key=True, index=True)
    po_id = Column(Integer, ForeignKey("purchase_orders.id"), nullable=False)
    raw_material_id = Column(Integer, ForeignKey("raw_materials.id"), nullable=False)
    quantity = Column(Float, nullable=False)
    unit_price_inr = Column(Numeric(12, 2), nullable=False)
    line_total_inr = Column(Numeric(12, 2), nullable=False)

    purchase_order = relationship("PurchaseOrder", back_populates="items")
    raw_material = relationship("RawMaterial")


class SupplierInvoice(Base):
    __tablename__ = "supplier_invoices"

    id = Column(Integer, primary_key=True, index=True)
    invoice_number = Column(String(50), unique=True, nullable=False)
    po_id = Column(Integer, ForeignKey("purchase_orders.id"), nullable=False)
    amount_inr = Column(Numeric(12, 2), nullable=False)
    status = Column(String(50), default="UNPAID", nullable=False)
    invoice_date = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    purchase_order = relationship("PurchaseOrder", back_populates="supplier_invoices")


class CustomerInvoice(Base):
    __tablename__ = "customer_invoices"

    id = Column(Integer, primary_key=True, index=True)
    invoice_number = Column(String(50), unique=True, nullable=False, index=True)
    order_id = Column(Integer, ForeignKey("customer_orders.id"), nullable=False)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    subtotal_inr = Column(Numeric(12, 2), nullable=False)
    cgst_inr = Column(Numeric(12, 2), nullable=False)
    sgst_inr = Column(Numeric(12, 2), nullable=False)
    igst_inr = Column(Numeric(12, 2), default=0, nullable=False)
    total_amount_inr = Column(Numeric(12, 2), nullable=False)
    hsn_sac_code = Column(String(50), default="8480", nullable=False)
    tax_type = Column(String(40), default="INTRA_STATE_CGST_SGST", nullable=False)
    place_of_supply_code = Column(String(10), default="24", nullable=False)
    place_of_supply_state = Column(String(100), default="Gujarat", nullable=False)
    buyer_gstin = Column(String(50), nullable=True)
    status = Column(String(50), default="ISSUED", nullable=False)
    issued_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    order = relationship("CustomerOrder", back_populates="invoices")
    customer = relationship("User")


class Payment(Base):
    __tablename__ = "payments"

    id = Column(Integer, primary_key=True, index=True)
    payment_ref = Column(String(100), unique=True, nullable=False)
    order_id = Column(Integer, ForeignKey("customer_orders.id"), nullable=False)
    invoice_id = Column(Integer, ForeignKey("customer_invoices.id"), nullable=True)
    amount_inr = Column(Numeric(12, 2), nullable=False)
    method = Column(String(50), default="NEFT_RTGS", nullable=False)
    status = Column(String(50), default="SUCCESS", nullable=False)
    notes = Column(String(255), nullable=True)
    paid_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    order = relationship("CustomerOrder", back_populates="payments")


class Inquiry(Base):
    __tablename__ = "inquiries"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    name = Column(String(150), nullable=False)
    email = Column(String(150), nullable=False)
    phone = Column(String(50), nullable=True)
    subject = Column(String(150), nullable=False)
    message = Column(Text, nullable=False)
    status = Column(String(50), default="OPEN", nullable=False)
    admin_reply = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Complaint(Base):
    __tablename__ = "complaints"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("customer_orders.id"), nullable=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    subject = Column(String(150), nullable=False)
    description = Column(Text, nullable=False)
    priority = Column(String(50), default="MEDIUM", nullable=False)
    status = Column(String(50), default="OPEN", nullable=False)
    resolution = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User")


class Review(Base):
    __tablename__ = "reviews"

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    order_id = Column(Integer, ForeignKey("customer_orders.id"), nullable=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    rating = Column(Integer, nullable=False)
    title = Column(String(150), nullable=False)
    comment = Column(Text, nullable=False)
    is_verified = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    product = relationship("Product", back_populates="reviews")
    user = relationship("User")


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    role_target = Column(String(50), nullable=True)
    title = Column(String(150), nullable=False)
    message = Column(Text, nullable=False)
    event_type = Column(String(50), default="INFO", nullable=False)
    link_tab = Column(String(100), nullable=True)
    entity_type = Column(String(50), nullable=True)
    entity_id = Column(String(50), nullable=True)
    channel_status = Column(String(80), default="IN_APP_DELIVERED", nullable=False)
    recipient_email = Column(String(150), nullable=True)
    is_read = Column(Boolean, default=False, nullable=False)
    is_dismissed = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class WhatsAppOutboundLog(Base):
    __tablename__ = "whatsapp_outbound_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    customer_name = Column(String(150), nullable=False)
    customer_phone = Column(String(40), nullable=True)
    event_type = Column(String(60), nullable=False)
    entity_type = Column(String(50), nullable=True)
    entity_id = Column(String(50), nullable=True)
    message_text = Column(Text, nullable=False)
    wa_url = Column(Text, nullable=False)
    status = Column(String(40), default="READY_1_CLICK_FREE", nullable=False)
    error_detail = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AIInteraction(Base):
    __tablename__ = "ai_interactions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    session_id = Column(String(100), nullable=False)
    prompt = Column(Text, nullable=False)
    response = Column(Text, nullable=False)
    provider = Column(String(50), default="kpc-deterministic-advisor", nullable=False)
    latency_ms = Column(Integer, default=12, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Delivery(Base):
    __tablename__ = "deliveries"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("customer_orders.id"), nullable=False)
    challan_number = Column(String(50), nullable=True)
    transporter_name = Column(String(150), nullable=False)
    lr_number = Column(String(100), nullable=True)
    vehicle_number = Column(String(50), nullable=True)
    driver_phone = Column(String(50), nullable=True)
    dispatch_notes = Column(Text, nullable=True)
    dispatch_date = Column(String(50), nullable=True)
    delivered_date = Column(String(50), nullable=True)
    receiver_name = Column(String(150), nullable=True)
    status = Column(String(50), default="SCHEDULED", nullable=False)

    order = relationship("CustomerOrder", back_populates="deliveries")


class SystemSetting(Base):
    __tablename__ = "system_settings"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(100), unique=True, nullable=False)
    value = Column(String(255), nullable=False)
    description = Column(String(255), nullable=True)


class SiteMediaAsset(Base):
    __tablename__ = "site_media_assets"

    id = Column(Integer, primary_key=True, index=True)
    section_key = Column(String(50), nullable=False, index=True)
    title = Column(String(150), nullable=False)
    subtitle_or_spec = Column(Text, nullable=True)
    category_tag = Column(String(100), nullable=True)
    display_order = Column(Integer, default=1, nullable=False)
    image_data = deferred(Column(LargeBinary, nullable=True))
    mime_type = Column(String(100), nullable=True)
    image_url = Column(String(255), nullable=True)
    external_url = Column(String(500), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class BackupLog(Base):
    __tablename__ = "backup_logs"

    id = Column(Integer, primary_key=True, index=True)
    backup_name = Column(String(150), nullable=False)
    file_path = Column(String(255), nullable=False)
    size_bytes = Column(Integer, default=0, nullable=False)
    status = Column(String(50), default="COMPLETED", nullable=False)
    created_by = Column(String(150), nullable=False)
    snapshot_json = deferred(Column(JSON, nullable=True))
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    actor_email = Column(String(150), nullable=False)
    actor_role = Column(String(50), nullable=False)
    action = Column(String(100), nullable=False)
    entity_type = Column(String(100), nullable=False)
    entity_id = Column(String(50), nullable=True)
    details_json = Column(JSON, nullable=True)
    ip_address = Column(String(50), default="127.0.0.1", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
