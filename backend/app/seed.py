from pathlib import Path
from sqlalchemy.orm import Session
from app.auth import get_password_hash
from app.config import settings
from app.ai_estimator import ai_estimator
from app.models import (
    AIPriceEstimate,
    AuditLog,
    BusinessProfile,
    Category,
    Company,
    CustomerInvoice,
    CustomerOrder,
    Delivery,
    Inquiry,
    InventoryStock,
    Notification,
    OrderItem,
    POItem,
    Payment,
    Product,
    ProductImage,
    ProductionIssue,
    ProductionJob,
    ProductionUpdate,
    PurchaseOrder,
    Quotation,
    QuotationItem,
    RawMaterial,
    Review,
    RFQ,
    RFQDocument,
    Role,
    SubCategory,
    Supplier,
    SupplierInvoice,
    SystemSetting,
    User,
)


PRODUCT_SVG_SPECS = {
    "crankcase.svg": ("Al-6061 CNC Crankcase Pattern", "AL-6061 | ±0.05 mm CNC", "#0284C7", "crankcase"),
    "volute.svg": ("Burma Teak Pump Volute Pattern", "TEAK | SPLIT PATTERN", "#D97706", "volute"),
    "gearbox.svg": ("Cast Iron Gearbox Cope & Drag", "FG-260 CI | 15K+ CYCLES", "#0284C7", "gearbox"),
    "valve.svg": ("Pine Wood Valve Body Pattern", "PINE WOOD | ±0.50 mm", "#D97706", "valve"),
    "corebox.svg": ("Cylinder Head Core Box Assembly", "COLD BOX | ±0.05 mm", "#0284C7", "corebox"),
    "impeller.svg": ("Impeller Match Plate Pattern", "MATCH PLATE | GATING", "#0284C7", "impeller"),
}


def render_product_svg_markup(title: str, subtitle: str, accent: str, shape: str) -> str:

    if shape == "crankcase":
        diagram = f"""
        <rect x="110" y="75" width="220" height="125" rx="8" fill="rgba(2,132,199,0.06)" stroke="#0B132B" stroke-width="3.5"/>
        <circle cx="170" cy="138" r="34" fill="rgba(2,132,199,0.12)" stroke="{accent}" stroke-width="3.5"/>
        <circle cx="270" cy="138" r="34" fill="rgba(2,132,199,0.12)" stroke="{accent}" stroke-width="3.5"/>
        <circle cx="170" cy="138" r="13" fill="#0B132B"/>
        <circle cx="270" cy="138" r="13" fill="#0B132B"/>
        <line x1="85" y1="138" x2="355" y2="138" stroke="#64748b" stroke-dasharray="6 4" stroke-width="1.5"/>
        <line x1="170" y1="62" x2="170" y2="212" stroke="#94a3b8" stroke-dasharray="4 3" stroke-width="1.2"/>
        <line x1="270" y1="62" x2="270" y2="212" stroke="#94a3b8" stroke-dasharray="4 3" stroke-width="1.2"/>
        """
    elif shape == "volute":
        diagram = f"""
        <circle cx="220" cy="138" r="62" fill="rgba(217,119,6,0.10)" stroke="#0B132B" stroke-width="3.5"/>
        <circle cx="220" cy="138" r="34" fill="rgba(2,132,199,0.10)" stroke="{accent}" stroke-width="3.5"/>
        <path d="M220 76 L330 76 L330 112 L274 112" fill="none" stroke="#0B132B" stroke-width="3.5"/>
        <circle cx="220" cy="138" r="12" fill="#0B132B"/>
        <line x1="130" y1="138" x2="310" y2="138" stroke="#64748b" stroke-dasharray="6 4" stroke-width="1.5"/>
        """
    elif shape == "gearbox":
        diagram = f"""
        <polygon points="105,190 135,80 305,80 335,190" fill="rgba(2,132,199,0.08)" stroke="#0B132B" stroke-width="3.5"/>
        <circle cx="180" cy="140" r="28" fill="rgba(217,119,6,0.12)" stroke="{accent}" stroke-width="3.5"/>
        <circle cx="265" cy="140" r="22" fill="none" stroke="#0B132B" stroke-width="3.5"/>
        <rect x="125" y="190" width="190" height="12" fill="#0B132B"/>
        """
    elif shape == "valve":
        diagram = f"""
        <rect x="110" y="110" width="220" height="56" rx="4" fill="rgba(2,132,199,0.08)" stroke="#0B132B" stroke-width="3.5"/>
        <rect x="188" y="65" width="64" height="145" rx="4" fill="rgba(217,119,6,0.14)" stroke="{accent}" stroke-width="3.5"/>
        <line x1="90" y1="138" x2="350" y2="138" stroke="#64748b" stroke-dasharray="5 4" stroke-width="1.5"/>
        """
    elif shape == "corebox":
        diagram = f"""
        <rect x="115" y="75" width="210" height="60" rx="4" fill="rgba(11,19,43,0.10)" stroke="#0B132B" stroke-width="3.5"/>
        <rect x="115" y="145" width="210" height="60" rx="4" fill="rgba(2,132,199,0.12)" stroke="{accent}" stroke-width="3.5"/>
        <circle cx="145" cy="105" r="8" fill="#0B132B"/>
        <circle cx="295" cy="105" r="8" fill="#0B132B"/>
        <circle cx="145" cy="175" r="8" fill="#D97706"/>
        <circle cx="295" cy="175" r="8" fill="#D97706"/>
        """
    else:
        diagram = f"""
        <rect x="95" y="128" width="250" height="20" rx="3" fill="#0B132B"/>
        <circle cx="220" cy="128" r="54" fill="rgba(2,132,199,0.12)" stroke="{accent}" stroke-width="3.5"/>
        <path d="M220 74 Q245 100 220 128 Q195 100 220 74 Z" fill="#0B132B"/>
        <path d="M174 115 Q200 128 220 128 Q195 145 174 115 Z" fill="#D97706"/>
        <path d="M266 115 Q240 128 220 128 Q245 145 266 115 Z" fill="#D97706"/>
        """

    svg_content = f"""<svg xmlns="http://www.w3.org/2000/svg" width="440" height="260" viewBox="0 0 440 260">
  <defs>
    <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
      <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e2e8f0" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="440" height="260" fill="#F1F5F9"/>
  <rect width="440" height="260" fill="url(#grid)"/>
  <rect x="14" y="14" width="412" height="232" rx="10" fill="none" stroke="#cbd5e1" stroke-width="1.5"/>
  <rect x="24" y="24" width="84" height="22" rx="4" fill="#0B132B"/>
  <text x="66" y="39" font-family="monospace" font-size="10.5" font-weight="bold" fill="#ffffff" text-anchor="middle">KPC CAD-3D</text>
  <text x="404" y="39" font-family="monospace" font-size="10" font-weight="bold" fill="{accent}" text-anchor="end">{subtitle}</text>
  {diagram}
  <text x="220" y="232" font-family="sans-serif" font-size="12" font-weight="bold" fill="#0B132B" text-anchor="middle">{title}</text>
</svg>"""
    return svg_content


def _generate_product_svg(filename: str, title: str, subtitle: str, accent: str, shape: str) -> str:
    return f"/api/catalogue/images/{filename}"


def seed_database(db: Session) -> None:
    """Seed realistic Khodel Pattern Craft data if database is empty."""
    if db.query(Role).count() > 0:
        return

    # 1. Roles
    role_admin = Role(name="ADMIN", description="KPC Plant Owner / ERP Administrator")
    role_emp = Role(name="EMPLOYEE", description="CNC / Pattern Shop Engineer")
    role_cust = Role(name="CUSTOMER", description="Foundry / OEM B2B Buyer")
    db.add_all([role_admin, role_emp, role_cust])
    db.flush()

    # 2. Company Details (Hardcoded KPC Identity)
    company = Company(
        name="Khodel Pattern Craft",
        initials="KPC",
        tagline="Manufacturer of Wooden & Metallic Patterns",
        address="L/564, G.I.D.C. Estate, Odhav, Ahmedabad - 382415, Gujarat",
        phone_landline="079-22971570",
        phone_mobile="+91 9979231737",
        email="info@khodelpattern.com",
        gstin="24AAEFK7650C1ZM",
        state_code="24",
        bank_name="State Bank of India — Odhav Industrial Estate Branch",
        account_number="3098451200481",
        ifsc_code="SBIN0004125",
    )
    db.add(company)

    # 3. Users (Demo Accounts + Additional Staff)
    admin_user = User(
        role_id=role_admin.id,
        full_name="Pravinbhai Patel (Director)",
        email="admin@khodelpattern.com",
        phone="+91 9979231737",
        password_hash=get_password_hash("Admin@123"),
        department="Management & QA",
        status="ACTIVE",
    )
    emp_ramesh = User(
        role_id=role_emp.id,
        full_name="Ramesh Panchal (Sr. CNC & VMC Engineer)",
        email="ramesh.cnc@khodelpattern.com",
        phone="+91 9825011223",
        password_hash=get_password_hash("Emp@123"),
        department="CNC Metallic Pattern Shop",
        status="ACTIVE",
    )
    emp_suresh = User(
        role_id=role_emp.id,
        full_name="Suresh Mistri (Master Pattern Maker)",
        email="suresh.wood@khodelpattern.com",
        phone="+91 9825044556",
        password_hash=get_password_hash("Emp@123"),
        department="Burma Teak & Wood Pattern Shop",
        status="ACTIVE",
    )
    cust_ambica = User(
        role_id=role_cust.id,
        full_name="Rajesh Shah (Head Procurement)",
        email="purchase@ambicafoundry.com",
        phone="+91 9898077665",
        password_hash=get_password_hash("Cust@123"),
        department="Foundry Procurement",
        status="ACTIVE",
    )
    db.add_all([admin_user, emp_ramesh, emp_suresh, cust_ambica])
    db.flush()

    db.add(
        BusinessProfile(
            user_id=cust_ambica.id,
            company_name="Ambica Foundry Pvt Ltd",
            gstin="24AABCA4812M1Z5",
            pan="AABCA4812M",
            industry_type="Grey & SG Iron Automotive Castings",
            billing_address="Plot 142, Phase II, G.I.D.C. Vatva, Ahmedabad - 382445",
            shipping_address="Gate 2, Foundry Unit, G.I.D.C. Vatva, Ahmedabad - 382445",
            city="Ahmedabad",
            state="Gujarat",
            pincode="382445",
            contact_person="Rajesh Shah",
        )
    )

    # 4. Categories & Sub-Categories
    cat_metal = Category(
        name="Metallic Industrial Patterns",
        slug="metallic-patterns",
        description="High-volume CNC machined Aluminium 6061, Cast Iron, and SG Iron foundry tooling.",
    )
    cat_wood = Category(
        name="Wooden Foundry Patterns",
        slug="wooden-patterns",
        description="Precision seasoned Burma Teak & Pine wood patterns for pump, valve, and custom sand casting.",
    )
    cat_core = Category(
        name="Core Boxes & Match Plates",
        slug="core-boxes-match-plates",
        description="Multi-cavity cold-box, shell core boxes, and high-pressure moulding match plates.",
    )
    db.add_all([cat_metal, cat_wood, cat_core])
    db.flush()

    sub_cnc = SubCategory(category_id=cat_metal.id, name="CNC Aluminium Patterns", slug="cnc-aluminium")
    sub_ci = SubCategory(category_id=cat_metal.id, name="Cast Iron Patterns", slug="cast-iron")
    sub_teak = SubCategory(category_id=cat_wood.id, name="Burma Teak Patterns", slug="burma-teak")
    sub_pine = SubCategory(category_id=cat_wood.id, name="Pine Wood Patterns", slug="pine-wood")
    sub_corebox = SubCategory(category_id=cat_core.id, name="Core Box Assemblies", slug="core-box")
    sub_match = SubCategory(category_id=cat_core.id, name="Match Plate Tooling", slug="match-plate")
    db.add_all([sub_cnc, sub_ci, sub_teak, sub_pine, sub_corebox, sub_match])
    db.flush()

    # 5. Realistic Products (6+)
    products_spec = [
        {
            "category_id": cat_metal.id,
            "sub_category_id": sub_cnc.id,
            "sku": "KPC-AL-101",
            "name": "CNC Machined Aluminium Crankcase Pattern",
            "pattern_type": "CNC Metallic Pattern",
            "material": "Aluminium 6061",
            "dimensions_mm": "620 x 440 x 280 mm",
            "tolerance_grade": "ISO 2768-f (+/- 0.08 mm CMM Verified)",
            "surface_finish": "Hard Anodized Ra 0.8 um",
            "application": "Commercial Vehicle & Tractor Engine Blocks",
            "base_price_inr": 84500.00,
            "lead_time_days": 18,
            "description": "5-axis CNC milled Aluminium 6061-T6 crankcase pattern with hardened steel dowel pins, wear plates, and CMM inspection report.",
            "svg": ("crankcase.svg", "Al-6061 CNC Crankcase Pattern", "AL-6061 | +/- 0.08mm", "#D66894", "crankcase"),
        },
        {
            "category_id": cat_wood.id,
            "sub_category_id": sub_teak.id,
            "sku": "KPC-TK-202",
            "name": "Teak Wood Pump Volute Casing Pattern",
            "pattern_type": "Split Pattern",
            "material": "Seasoned Burma Teak",
            "dimensions_mm": "540 x 480 x 260 mm",
            "tolerance_grade": "IS 1513 Grade-1 (+/- 0.25 mm)",
            "surface_finish": "2-Coat Red Epoxy Pattern Lacquer",
            "application": "Centrifugal Chemical & Submersible Pumps",
            "base_price_inr": 42000.00,
            "lead_time_days": 12,
            "description": "Hand-crafted & CNC-profiled Burma Teak split pattern with brass alignment dowels and moisture-sealed epoxy coating.",
            "svg": ("volute.svg", "Burma Teak Pump Volute Pattern", "TEAK | SPLIT PATTERN", "#D66894", "volute"),
        },
        {
            "category_id": cat_metal.id,
            "sub_category_id": sub_ci.id,
            "sku": "KPC-CI-303",
            "name": "Cast Iron Gearbox Housing Metallic Pattern",
            "pattern_type": "Cope & Drag Pattern",
            "material": "Cast Iron",
            "dimensions_mm": "780 x 520 x 340 mm",
            "tolerance_grade": "ISO 2768-m (+/- 0.12 mm)",
            "surface_finish": "Precision Ground & Anti-Rust Coated",
            "application": "Heavy Industrial Helical & Worm Gearboxes",
            "base_price_inr": 112000.00,
            "lead_time_days": 24,
            "description": "Stress-relieved FG-260 Cast Iron cope & drag pattern plates engineered for 15,000+ high-pressure jolt-squeeze moulding cycles.",
            "svg": ("gearbox.svg", "Cast Iron Gearbox Cope & Drag", "FG-260 CI | 15K+ CYCLES", "#D66894", "gearbox"),
        },
        {
            "category_id": cat_wood.id,
            "sub_category_id": sub_pine.id,
            "sku": "KPC-PW-404",
            "name": "Pine Wood Valve Body Split Pattern",
            "pattern_type": "Split Pattern",
            "material": "Pine Wood",
            "dimensions_mm": "380 x 290 x 210 mm",
            "tolerance_grade": "IS 1513 Grade-2 (+/- 0.35 mm)",
            "surface_finish": "Yellow Shellac & Polyurethane Seal",
            "application": "Gate, Globe & Butterfly Industrial Valves",
            "base_price_inr": 24500.00,
            "lead_time_days": 8,
            "description": "Economical kiln-dried Pine Wood split pattern with core prints for rapid prototyping and low-to-medium batch valve castings.",
            "svg": ("valve.svg", "Pine Wood Valve Body Pattern", "PINE WOOD | RAPID", "#D66894", "valve"),
        },
        {
            "category_id": cat_core.id,
            "sub_category_id": sub_corebox.id,
            "sku": "KPC-CB-505",
            "name": "Core Box Assembly for Cylinder Head",
            "pattern_type": "Core Box Assembly",
            "material": "Aluminium 6061",
            "dimensions_mm": "510 x 360 x 240 mm",
            "tolerance_grade": "ISO 2768-f (+/- 0.06 mm)",
            "surface_finish": "PTFE Coated Cavity & Brass Vents",
            "application": "Water-Cooled Diesel Cylinder Head Water Jackets",
            "base_price_inr": 68000.00,
            "lead_time_days": 16,
            "description": "Precision cold-box core shooter assembly with replaceable SS vents, ejector pins, and pneumatic clamping lugs.",
            "svg": ("corebox.svg", "Cylinder Head Core Box Assembly", "COLD BOX | +/- 0.06mm", "#D66894", "corebox"),
        },
        {
            "category_id": cat_core.id,
            "sub_category_id": sub_match.id,
            "sku": "KPC-MP-606",
            "name": "Match Plate Pattern for Impeller",
            "pattern_type": "Match Plate Pattern",
            "material": "Aluminium 6061",
            "dimensions_mm": "480 x 480 x 180 mm",
            "tolerance_grade": "ISO 2768-f (+/- 0.10 mm)",
            "surface_finish": "Mirror Polish Vanes + Integrated Gating",
            "application": "Closed & Semi-Open Centrifugal Pump Impellers",
            "base_price_inr": 54000.00,
            "lead_time_days": 14,
            "description": "Double-sided Aluminium match plate with integrated runner, riser, and 4-cavity gating system ready for Disamatic/ARPA lines.",
            "svg": ("impeller.svg", "Impeller Match Plate Pattern", "MATCH PLATE | GATING", "#D66894", "impeller"),
        },
    ]

    db_products = []
    for item in products_spec:
        svg_file, s_title, s_sub, s_acc, s_shape = item.pop("svg")
        img_url = _generate_product_svg(svg_file, s_title, s_sub, s_acc, s_shape)
        prod = Product(**item)
        db.add(prod)
        db.flush()
        db.add(ProductImage(product_id=prod.id, image_url=img_url, alt_text=prod.name, is_primary=True))
        db_products.append(prod)

    # 6. Suppliers & Raw Materials & Inventory Stock
    sup1 = Supplier(
        name="Gujarat Timber & Teak Impex",
        gstin="24AABCG1122K1Z9",
        contact_person="Maheshbhai Patel",
        phone="+91 9824055112",
        email="sales@gujarattimber.in",
        address="B-14 Timber Market, Naroda Road, Ahmedabad",
        city="Ahmedabad",
    )
    sup2 = Supplier(
        name="Aarav Alloys & Metal Corporation",
        gstin="24AABCA9988L1Z2",
        contact_person="Ketan Desai",
        phone="+91 9825122334",
        email="orders@aaravalloys.com",
        address="Plot 88, G.I.D.C. Kathwada, Ahmedabad",
        city="Ahmedabad",
    )
    sup3 = Supplier(
        name="Nirmaan Industrial Resins & Coatings",
        gstin="24AABCN4455P1Z7",
        contact_person="Hitesh Joshi",
        phone="+91 9909988776",
        email="dispatch@nirmaanresins.in",
        address="Phase III, Vatva Industrial Estate, Ahmedabad",
        city="Ahmedabad",
    )
    db.add_all([sup1, sup2, sup3])
    db.flush()

    mat_teak = RawMaterial(
        code="RM-TEAK-01",
        name="Seasoned Burma Teak",
        category="Timber",
        unit="CFT",
        unit_cost_inr=4200.00,
        reorder_level=25.0,
        supplier_id=sup1.id,
    )
    mat_al = RawMaterial(
        code="RM-AL6061-02",
        name="Aluminium 6061 Block",
        category="Non-Ferrous Metal",
        unit="Kg",
        unit_cost_inr=410.00,
        reorder_level=150.0,
        supplier_id=sup2.id,
    )
    mat_ci = RawMaterial(
        code="RM-CI260-03",
        name="Cast Iron Billet",
        category="Ferrous Metal",
        unit="Kg",
        unit_cost_inr=165.00,
        reorder_level=200.0,
        supplier_id=sup2.id,
    )
    mat_epoxy = RawMaterial(
        code="RM-EPOXY-04",
        name="Epoxy Pattern Coat",
        category="Surface Coating",
        unit="Litre",
        unit_cost_inr=890.00,
        reorder_level=20.0,
        supplier_id=sup3.id,
    )
    mat_pine = RawMaterial(
        code="RM-PINE-05",
        name="Kiln-Dried Pine Wood",
        category="Timber",
        unit="CFT",
        unit_cost_inr=1450.00,
        reorder_level=30.0,
        supplier_id=sup1.id,
    )
    db.add_all([mat_teak, mat_al, mat_ci, mat_epoxy, mat_pine])
    db.flush()

    db.add_all([
        InventoryStock(raw_material_id=mat_teak.id, quantity_on_hand=64.0, reserved_quantity=12.0, warehouse_location="Odhav Wood Bay A-1"),
        InventoryStock(raw_material_id=mat_al.id, quantity_on_hand=420.0, reserved_quantity=85.0, warehouse_location="Odhav CNC Rack B-2"),
        InventoryStock(raw_material_id=mat_ci.id, quantity_on_hand=160.0, reserved_quantity=40.0, warehouse_location="Odhav Heavy Yard C-1"),  # Low stock alert!
        InventoryStock(raw_material_id=mat_epoxy.id, quantity_on_hand=14.0, reserved_quantity=4.0, warehouse_location="Odhav Paint Store D-1"),  # Low stock alert!
        InventoryStock(raw_material_id=mat_pine.id, quantity_on_hand=95.0, reserved_quantity=10.0, warehouse_location="Odhav Wood Bay A-3"),
    ])

    # Purchase Order + Supplier Invoice
    po1 = PurchaseOrder(
        po_number="PO-KPC-2026-001",
        supplier_id=sup2.id,
        created_by_id=admin_user.id,
        status="RECEIVED",
        total_amount_inr=82000.00,
        expected_date="2026-12-12",
    )
    db.add(po1)
    db.flush()
    db.add(POItem(po_id=po1.id, raw_material_id=mat_al.id, quantity=200.0, unit_price_inr=410.00, line_total_inr=82000.00))
    db.add(SupplierInvoice(invoice_number="SINV-AARAV-884", po_id=po1.id, amount_inr=82000.00, status="PAID"))

    # 7. Sample RFQs (1 pending for AI demo, 1 quoted, 1 converted)
    sample_cad_bytes = (
        b"ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Ambica Foundry Impeller Housing'),'2;1');\n"
        b"ENDSEC;\nEND-ISO-10303-21;\n"
    )

    rfq1 = RFQ(
        rfq_number="RFQ-KPC-2601",
        customer_id=cust_ambica.id,
        product_id=db_products[5].id,
        title="Multi-Stage Slurry Pump Impeller Match Plate",
        pattern_type="Match Plate Pattern",
        material_preference="Aluminium 6061",
        length_mm=520,
        width_mm=520,
        height_mm=210,
        complexity="HIGH",
        core_boxes_count=2,
        quantity=1,
        tolerance_spec="±0.05 mm CNC",
        casting_alloy="Cast Steel",
        shrinkage_allowance="2.0%",
        draft_angle="1.5°",
        core_box_required=True,
        application_industry="Mining & Slurry Pumps",
        notes="Need 1.5 degree draft angle on vanes and integrated runner-riser gating.",
        target_delivery_date="2026-12-28",
        status="SUBMITTED",
    )
    rfq2 = RFQ(
        rfq_number="RFQ-KPC-2602",
        customer_id=cust_ambica.id,
        product_id=db_products[1].id,
        title="DN250 Chemical Pump Volute Burma Teak Split Pattern",
        pattern_type="Split Pattern",
        material_preference="Seasoned Burma Teak",
        length_mm=600,
        width_mm=490,
        height_mm=280,
        complexity="MEDIUM",
        core_boxes_count=2,
        quantity=1,
        tolerance_spec="±0.50 mm Wood",
        casting_alloy="SG/Ductile Iron",
        shrinkage_allowance="1.5%",
        draft_angle="2°",
        core_box_required=True,
        application_industry="Process Pumps",
        notes="Include 2 core boxes for suction & discharge nozzles.",
        target_delivery_date="2026-12-24",
        status="QUOTED",
    )
    rfq3 = RFQ(
        rfq_number="RFQ-KPC-2603",
        customer_id=cust_ambica.id,
        product_id=db_products[0].id,
        title="4-Cylinder Tractor Crankcase Aluminium Pattern",
        pattern_type="CNC Metallic Pattern",
        material_preference="Aluminium 6061",
        length_mm=640,
        width_mm=450,
        height_mm=290,
        complexity="HIGH",
        core_boxes_count=3,
        quantity=1,
        tolerance_spec="±0.05 mm CNC",
        casting_alloy="Grey Cast Iron",
        shrinkage_allowance="1.0%",
        draft_angle="1°",
        core_box_required=True,
        application_industry="Tractor Engine Foundry",
        notes="Standard Ambica Vatva line mounting holes.",
        target_delivery_date="2026-12-20",
        status="CONVERTED_TO_ORDER",
    )
    db.add_all([rfq1, rfq2, rfq3])
    db.flush()

    db.add(RFQDocument(
        rfq_id=rfq1.id,
        file_name="sample_impeller_housing.step",
        file_path="db://rfq_docs/sample_impeller_housing.step",
        file_ext=".step",
        mime_type="application/octet-stream",
        file_size_bytes=len(sample_cad_bytes),
        file_data=sample_cad_bytes,
    ))
    db.add(RFQDocument(
        rfq_id=rfq3.id,
        file_name="crankcase_rev4_drawing.step",
        file_path="db://rfq_docs/crankcase_rev4_drawing.step",
        file_ext=".step",
        mime_type="application/octet-stream",
        file_size_bytes=len(sample_cad_bytes),
        file_data=sample_cad_bytes,
    ))

    # AI Estimate on RFQ2 & RFQ3
    est2 = ai_estimator.estimate("Seasoned Burma Teak", "Split Pattern", 600, 490, 280, "MEDIUM", 2, 1, "IS 1513", True)
    db.add(AIPriceEstimate(rfq_id=rfq2.id, **est2))
    est3 = ai_estimator.estimate("Aluminium 6061", "CNC Metallic Pattern", 640, 450, 290, "HIGH", 3, 1, "ISO 2768-f (+/- 0.08 mm CMM)", True)
    db.add(AIPriceEstimate(rfq_id=rfq3.id, **est3))

    # Quotation for RFQ2 (SENT to customer to accept/reject)
    q2_sub = 48500.00
    q2_cgst = round(q2_sub * 0.09, 2)
    q2_sgst = round(q2_sub * 0.09, 2)
    q2 = Quotation(
        quote_number="QTN-KPC-2601",
        rfq_id=rfq2.id,
        customer_id=cust_ambica.id,
        created_by_id=admin_user.id,
        subtotal_inr=q2_sub,
        cgst_inr=q2_cgst,
        sgst_inr=q2_sgst,
        total_inr=q2_sub + q2_cgst + q2_sgst,
        lead_time_days=14,
        validity_days=30,
        remarks="Includes 2 Seasoned Burma Teak Core Boxes + Red Epoxy Pattern Coating.",
        status="SENT",
    )
    db.add(q2)
    db.flush()
    db.add_all([
        QuotationItem(quotation_id=q2.id, description="DN250 Pump Volute Burma Teak Split Pattern", hsn_code="8480", quantity=1, unit="Set", unit_price_inr=36500.00, line_total_inr=36500.00),
        QuotationItem(quotation_id=q2.id, description="Suction & Discharge Core Box Pair (Teak)", hsn_code="8480", quantity=2, unit="Nos", unit_price_inr=6000.00, line_total_inr=12000.00),
    ])

    # Quotation for RFQ3 (ACCEPTED -> Order 1)
    q3_sub = 89000.00
    q3_cgst = round(q3_sub * 0.09, 2)
    q3_sgst = round(q3_sub * 0.09, 2)
    q3 = Quotation(
        quote_number="QTN-KPC-2600",
        rfq_id=rfq3.id,
        customer_id=cust_ambica.id,
        created_by_id=admin_user.id,
        subtotal_inr=q3_sub,
        cgst_inr=q3_cgst,
        sgst_inr=q3_sgst,
        total_inr=q3_sub + q3_cgst + q3_sgst,
        lead_time_days=18,
        validity_days=30,
        remarks="CMM Dimensional Report included.",
        status="ACCEPTED",
    )
    db.add(q3)
    db.flush()
    db.add(QuotationItem(quotation_id=q3.id, description="4-Cylinder Tractor Crankcase Aluminium Pattern + 3 Core Boxes", hsn_code="8480", quantity=1, unit="Set", unit_price_inr=89000.00, line_total_inr=89000.00))

    # 8. Active Production Orders & Jobs
    ord1 = CustomerOrder(
        order_number="ORD-KPC-2601",
        customer_id=cust_ambica.id,
        quotation_id=q3.id,
        status="PATTERN_FABRICATION_MACHINING",
        subtotal_inr=q3_sub,
        gst_inr=q3_cgst + q3_sgst,
        total_amount_inr=q3_sub + q3_cgst + q3_sgst,
        payment_status="PARTIAL",
        expected_delivery_date="2026-12-20",
        notes="Priority Vatva Foundry Shutdown Replacement Tooling",
    )
    ord2 = CustomerOrder(
        order_number="ORD-KPC-2602",
        customer_id=cust_ambica.id,
        quotation_id=None,
        status="ORDER_COMPLETED",
        subtotal_inr=24500.00,
        gst_inr=4410.00,
        total_amount_inr=28910.00,
        payment_status="PAID",
        expected_delivery_date="2026-12-01",
        notes="Valve Body Split Pattern batch order",
    )
    db.add_all([ord1, ord2])
    db.flush()

    db.add(OrderItem(order_id=ord1.id, product_id=db_products[0].id, item_name="4-Cylinder Tractor Crankcase Aluminium Pattern", material="Aluminium 6061", quantity=1, unit_price_inr=89000.00, line_total_inr=89000.00))
    db.add(OrderItem(order_id=ord2.id, product_id=db_products[3].id, item_name="Pine Wood Valve Body Split Pattern", material="Pine Wood", quantity=1, unit_price_inr=24500.00, line_total_inr=24500.00))

    job1 = ProductionJob(
        job_code="JOB-KPC-101",
        order_id=ord1.id,
        assigned_employee_id=emp_ramesh.id,
        title="CNC Milling: Tractor Crankcase Aluminium Pattern",
        current_stage="PATTERN_FABRICATION_MACHINING",
        progress_percent=52,
        priority="HIGH",
        workstation="5-Axis VMC Bay 1",
        instructions="Maintain 1.2 deg draft on cylinder bores; verify datum dowel alignment.",
        status="ACTIVE",
        target_end_date="2026-12-18",
    )
    job2 = ProductionJob(
        job_code="JOB-KPC-100",
        order_id=ord2.id,
        assigned_employee_id=emp_suresh.id,
        title="Pine Wood Valve Body Split Pattern",
        current_stage="ORDER_COMPLETED",
        progress_percent=100,
        priority="NORMAL",
        workstation="Wood Shop Bench 2",
        instructions="Apply 2 coats yellow shellac lacquer.",
        status="COMPLETED",
        target_end_date="2026-11-30",
    )
    db.add_all([job1, job2])
    db.flush()

    db.add_all([
        ProductionUpdate(job_id=job1.id, updated_by_id=admin_user.id, stage="ORDER_CONFIRMED", progress_percent=10, remarks="Order confirmed & raw Aluminium 6061 block allocated from Odhav Bay."),
        ProductionUpdate(job_id=job1.id, updated_by_id=emp_ramesh.id, stage="CAD_CAM_PROGRAMMING", progress_percent=30, remarks="3D SolidCAM toolpaths generated with 1.3% aluminium shrinkage allowance."),
        ProductionUpdate(job_id=job1.id, updated_by_id=emp_ramesh.id, stage="PATTERN_FABRICATION_MACHINING", progress_percent=52, remarks="Roughing & semi-finishing completed on 5-Axis VMC; core prints in progress."),
        ProductionUpdate(job_id=job2.id, updated_by_id=emp_suresh.id, stage="ORDER_COMPLETED", progress_percent=100, remarks="Delivered and accepted by Ambica Foundry QC team."),
    ])

    db.add(ProductionIssue(
        job_id=job1.id,
        reported_by_id=emp_ramesh.id,
        title="Ball-nose carbide endmill tool wear on deep rib pocket",
        severity="LOW",
        description="Replaced 6mm carbide ball-nose cutter; calibration verified with zero dimensional drift.",
        delay_days=0,
        status="RESOLVED",
        resolution_notes="New Mitsubishi carbide endmill fitted; surface finish Ra 0.8 achieved.",
    ))

    # 9. Invoices, Payments, Delivery
    inv1 = CustomerInvoice(
        invoice_number="INV-KPC-26-001",
        order_id=ord1.id,
        customer_id=cust_ambica.id,
        subtotal_inr=q3_sub,
        cgst_inr=q3_cgst,
        sgst_inr=q3_sgst,
        igst_inr=0,
        total_amount_inr=q3_sub + q3_cgst + q3_sgst,
        hsn_sac_code="8480",
        status="PARTIALLY_PAID",
    )
    inv2 = CustomerInvoice(
        invoice_number="INV-KPC-26-002",
        order_id=ord2.id,
        customer_id=cust_ambica.id,
        subtotal_inr=24500.00,
        cgst_inr=2205.00,
        sgst_inr=2205.00,
        igst_inr=0,
        total_amount_inr=28910.00,
        hsn_sac_code="8480",
        status="PAID",
    )
    db.add_all([inv1, inv2])
    db.flush()

    db.add_all([
        Payment(payment_ref="NEFT-AMB-99210", order_id=ord1.id, invoice_id=inv1.id, amount_inr=52510.00, method="NEFT_RTGS", status="SUCCESS", notes="50% Advance Payment"),
        Payment(payment_ref="RTGS-AMB-88104", order_id=ord2.id, invoice_id=inv2.id, amount_inr=28910.00, method="NEFT_RTGS", status="SUCCESS", notes="Full Settlement"),
    ])

    db.add(Delivery(
        order_id=ord2.id,
        transporter_name="Shree Maruti Industrial Logistics",
        lr_number="LR-AMD-44910",
        vehicle_number="GJ-01-HT-5582",
        dispatch_date="2026-12-01",
        delivered_date="2026-12-01",
        receiver_name="Ambica Foundry Receiving Gate-2",
        status="DELIVERED",
    ))

    # 10. Reviews, Inquiries, Settings, Audit Logs, Notifications
    db.add_all([
        Review(product_id=db_products[0].id, order_id=ord1.id, user_id=cust_ambica.id, rating=5, title="Zero mismatch on Vatva moulding line", comment="CMM accuracy and dowel alignment from Khodel Pattern Craft saved 4 hours of fettling per shift."),
        Review(product_id=db_products[1].id, user_id=cust_ambica.id, rating=5, title="Clean Burma Teak finish", comment="Smooth epoxy pattern coat gives effortless sand release."),
    ])

    db.add(Inquiry(
        user_id=cust_ambica.id,
        name="Rajesh Shah",
        email="purchase@ambicafoundry.com",
        phone="+91 9898077665",
        subject="Annual Pattern Refurbishment & Maintenance Contract",
        message="Looking for quarterly inspection and epoxy recoating for 14 existing pump patterns.",
        status="OPEN",
    ))

    db.add_all([
        SystemSetting(key="gst_rate_percent", value="18", description="Default IGST/CGST+SGST rate for HSN 8480 Foundry Patterns"),
        SystemSetting(key="ai_model_version", value="KPC-Sklearn-GBR-v2.4", description="Active Scikit-Learn pricing & lead-time estimator"),
        SystemSetting(key="odhav_shift_hours", value="08:30 - 19:30 IST", description="Odhav GIDC Workshop Operating Hours"),
    ])

    db.add(Notification(
        role_target="ADMIN",
        title="New Custom RFQ Submitted",
        message="Ambica Foundry Pvt Ltd submitted RFQ-KPC-2601 for Multi-Stage Slurry Pump Impeller Match Plate.",
        event_type="RFQ_SUBMITTED",
        link_tab="rfqs",
    ))

    db.add(AuditLog(
        user_id=admin_user.id,
        actor_email=admin_user.email,
        actor_role="ADMIN",
        action="SYSTEM_SEED",
        entity_type="DATABASE",
        entity_id="INIT",
        details_json={"company": "Khodel Pattern Craft", "gstin": "24AAEFK7650C1ZM"},
    ))

    db.commit()
