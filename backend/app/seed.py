from pathlib import Path
from typing import Optional, Tuple
from sqlalchemy.orm import Session
from app.auth import get_password_hash
from app.models import (
    AuditLog,
    Category,
    Company,
    InventoryStock,
    Product,
    ProductImage,
    RawMaterial,
    Role,
    SubCategory,
    Supplier,
    SystemSetting,
    User,
)

# Retained as fallback vector diagrams if any legacy SKU references /api/catalogue/images/<svg>
PRODUCT_SVG_SPECS = {
    "crankcase.svg": ("CNC Metallic Pattern", "AL-6061 | ±0.05 mm CNC", "#0284C7", "crankcase"),
    "volute.svg": ("Burma Teak Foundry Pattern", "TEAK | SPLIT PATTERN", "#D97706", "volute"),
    "corebox.svg": ("Core Box Tooling Assembly", "COLD BOX | ±0.05 mm", "#0284C7", "corebox"),
}


def render_product_svg_markup(title: str, subtitle: str, accent: str, shape: str) -> str:
    if shape == "volute":
        diagram = f"""
        <circle cx="220" cy="138" r="62" fill="rgba(217,119,6,0.10)" stroke="#0B132B" stroke-width="3.5"/>
        <circle cx="220" cy="138" r="34" fill="rgba(2,132,199,0.10)" stroke="{accent}" stroke-width="3.5"/>
        <circle cx="220" cy="138" r="12" fill="#0B132B"/>
        """
    elif shape == "corebox":
        diagram = f"""
        <rect x="115" y="75" width="210" height="60" rx="4" fill="rgba(11,19,43,0.10)" stroke="#0B132B" stroke-width="3.5"/>
        <rect x="115" y="145" width="210" height="60" rx="4" fill="rgba(2,132,199,0.12)" stroke="{accent}" stroke-width="3.5"/>
        """
    else:
        diagram = f"""
        <rect x="110" y="75" width="220" height="125" rx="8" fill="rgba(2,132,199,0.06)" stroke="#0B132B" stroke-width="3.5"/>
        <circle cx="170" cy="138" r="34" fill="rgba(2,132,199,0.12)" stroke="{accent}" stroke-width="3.5"/>
        <circle cx="270" cy="138" r="34" fill="rgba(2,132,199,0.12)" stroke="{accent}" stroke-width="3.5"/>
        """

    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="440" height="260" viewBox="0 0 440 260">
  <rect width="440" height="260" fill="#F1F5F9"/>
  <rect x="14" y="14" width="412" height="232" rx="10" fill="none" stroke="#cbd5e1" stroke-width="1.5"/>
  <rect x="24" y="24" width="84" height="22" rx="4" fill="#0B132B"/>
  <text x="66" y="39" font-family="monospace" font-size="10.5" font-weight="bold" fill="#ffffff" text-anchor="middle">KPC CAD-3D</text>
  <text x="404" y="39" font-family="monospace" font-size="10" font-weight="bold" fill="{accent}" text-anchor="end">{subtitle}</text>
  {diagram}
  <text x="220" y="232" font-family="sans-serif" font-size="12" font-weight="bold" fill="#0B132B" text-anchor="middle">{title}</text>
</svg>"""


def _load_static_image_bytes(filename: str) -> Tuple[Optional[bytes], str]:
    """Read verified JPEG asset bytes from frontend/public/images/ for clean DB & serverless storage."""
    repo_root = Path(__file__).resolve().parents[2]
    candidates = [
        repo_root / "frontend" / "public" / "images" / filename,
        repo_root / "frontend" / "dist" / "images" / filename,
    ]
    for path in candidates:
        if path.is_file() and path.stat().st_size > 1000:
            return path.read_bytes(), "image/jpeg"
    return None, "image/jpeg"


def seed_database(db: Session) -> None:
    """Bootstrap strictly clean system configuration, Master Admin, and 3 showcase images (zero fake transactional data)."""
    if db.query(Role).count() > 0:
        return

    # 1. System Roles
    role_admin = Role(name="ADMIN", description="KPC Plant Owner / ERP Administrator")
    role_emp = Role(name="EMPLOYEE", description="CNC / Pattern Shop Engineer")
    role_cust = Role(name="CUSTOMER", description="Foundry / OEM B2B Buyer")
    db.add_all([role_admin, role_emp, role_cust])
    db.flush()

    # 2. Khodel Pattern Craft Identity + Workshop Banner
    banner_bytes, banner_mime = _load_static_image_bytes("workshop-hero.jpg")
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
        banner_data=banner_bytes,
        banner_mime=banner_mime if banner_bytes else None,
    )
    db.add(company)

    # 3. ONLY ONE Initial Master Admin Account (no fake customers or fake staff)
    admin_user = User(
        role_id=role_admin.id,
        full_name="Pravinbhai Patel (Director)",
        email="admin@khodelpattern.com",
        phone="+91 9979231737",
        password_hash=get_password_hash("Admin@123"),
        department="Management & QA",
        status="ACTIVE",
    )
    db.add(admin_user)
    db.flush()

    # 4. Clean Master Categories & Sub-Categories
    cat_wood = Category(
        name="Wooden Patterns",
        slug="wooden-patterns",
        description="Precision seasoned Burma Teak & Pine wood patterns for pump, valve, and custom sand casting.",
    )
    cat_metal = Category(
        name="Metallic CNC Patterns",
        slug="metallic-cnc-patterns",
        description="High-volume CNC machined Aluminium 6061, Cast Iron, and SG Iron foundry tooling.",
    )
    cat_core = Category(
        name="Core Boxes & Match Plates",
        slug="core-boxes-match-plates",
        description="Multi-cavity cold-box, shell core boxes, and high-pressure moulding match plates.",
    )
    db.add_all([cat_wood, cat_metal, cat_core])
    db.flush()

    sub_teak = SubCategory(category_id=cat_wood.id, name="Burma Teak Patterns", slug="burma-teak")
    sub_pine = SubCategory(category_id=cat_wood.id, name="Pine Wood Patterns", slug="pine-wood")
    sub_cnc = SubCategory(category_id=cat_metal.id, name="CNC Aluminium Patterns", slug="cnc-aluminium")
    sub_ci = SubCategory(category_id=cat_metal.id, name="Cast Iron Patterns", slug="cast-iron")
    sub_corebox = SubCategory(category_id=cat_core.id, name="Core Box Assemblies", slug="core-box")
    sub_match = SubCategory(category_id=cat_core.id, name="Match Plate Tooling", slug="match-plate")
    db.add_all([sub_teak, sub_pine, sub_cnc, sub_ci, sub_corebox, sub_match])
    db.flush()

    # 5. ONLY 3 Real Showcase Pattern Products with DB-Stored Verified Photographs
    showcase_specs = [
        {
            "category_id": cat_wood.id,
            "sub_category_id": sub_teak.id,
            "sku": "KPC-WD-101",
            "name": "Burma Teak Split Foundry Pattern",
            "pattern_type": "Split Wooden Pattern",
            "material": "Seasoned Burma Teak",
            "dimensions_mm": "540 x 380 x 260 mm",
            "tolerance_grade": "IS 1513 Grade-A (±0.25 mm)",
            "surface_finish": "Multi-Coat Pattern Enamel & Wax Polish",
            "application": "Heavy Industrial Pump Volutes & Valve Housings",
            "base_price_inr": 32500.00,
            "lead_time_days": 12,
            "description": "Hand-crafted and CNC-assisted seasoned Burma Teak split pattern built for dimensional stability and smooth sand release across medium-batch foundries.",
            "image_file": "wooden-pattern.jpg",
        },
        {
            "category_id": cat_metal.id,
            "sub_category_id": sub_cnc.id,
            "sku": "KPC-AL-201",
            "name": "5-Axis CNC Aluminium Crankcase Tooling",
            "pattern_type": "CNC Metallic Pattern",
            "material": "Aluminium 6061-T6",
            "dimensions_mm": "620 x 440 x 280 mm",
            "tolerance_grade": "ISO 2768-f (±0.05 mm CMM Verified)",
            "surface_finish": "Hard Anodized Ra 0.8 um",
            "application": "Automotive, Tractor & High-Pressure Line Castings",
            "base_price_inr": 86000.00,
            "lead_time_days": 18,
            "description": "5-axis VMC milled Aluminium 6061-T6 metallic pattern fitted with hardened steel locating pins, wear plates, and full CMM inspection certification.",
            "image_file": "metallic-cnc-pattern.jpg",
        },
        {
            "category_id": cat_core.id,
            "sub_category_id": sub_corebox.id,
            "sku": "KPC-CB-301",
            "name": "Precision Core Box & Green Sand Tooling",
            "pattern_type": "Core Box Assembly",
            "material": "SG Iron / Hardened Steel",
            "dimensions_mm": "460 x 360 x 210 mm",
            "tolerance_grade": "ISO 2768-f (±0.05 mm)",
            "surface_finish": "Nitrided Core Cavity + Brass Vents",
            "application": "Multi-Cavity Sand Moulding & Internal Water Jackets",
            "base_price_inr": 58000.00,
            "lead_time_days": 15,
            "description": "Multi-cavity shell and cold-box core tooling engineered with brass venting plugs, ejector pins, and balanced runner-riser geometry.",
            "image_file": "corebox-pattern.jpg",
        },
    ]

    for spec in showcase_specs:
        img_file = spec.pop("image_file")
        prod = Product(**spec)
        db.add(prod)
        db.flush()

        img_bytes, img_mime = _load_static_image_bytes(img_file)
        img_row = ProductImage(
            product_id=prod.id,
            image_url=f"/images/{img_file}",
            alt_text=prod.name,
            is_primary=True,
            image_data=img_bytes,
            mime_type=img_mime if img_bytes else None,
        )
        db.add(img_row)
        db.flush()
        if img_bytes:
            img_row.image_url = f"/api/catalogue/images/db/{img_row.id}"

    # 6. Clean Master Raw Material Catalog (Zero POs, Zero Supplier Invoices)
    sup_timber = Supplier(
        name="Gujarat Timber & Teak Impex",
        gstin="24AABCG1122K1Z9",
        contact_person="Maheshbhai Patel",
        phone="+91 9824055112",
        email="sales@gujarattimber.in",
        address="B-14 Timber Market, Naroda Road, Ahmedabad",
        city="Ahmedabad",
    )
    sup_metal = Supplier(
        name="Aarav Alloys & Metal Corporation",
        gstin="24AABCA9988L1Z2",
        contact_person="Ketan Desai",
        phone="+91 9825122334",
        email="orders@aaravalloys.com",
        address="Plot 88, G.I.D.C. Kathwada, Ahmedabad",
        city="Ahmedabad",
    )
    db.add_all([sup_timber, sup_metal])
    db.flush()

    master_materials = [
        ("RM-TEAK-01", "Seasoned Burma Teak", "Timber", "CFT", 4200.0, 20.0, 48.0, "Odhav Unit-1 Timber Bay", sup_timber.id),
        ("RM-AL6061-02", "Aluminium 6061-T6 Block", "Non-Ferrous Metal", "Kg", 415.0, 100.0, 320.0, "Odhav Unit-1 Metal Rack", sup_metal.id),
        ("RM-CI260-03", "Cast Iron Billet FG-260", "Ferrous Metal", "Kg", 168.0, 150.0, 420.0, "Odhav Unit-1 Metal Rack", sup_metal.id),
    ]
    for code, name, cat_name, unit, cost, reorder, on_hand, loc, sup_id in master_materials:
        mat = RawMaterial(
            code=code,
            name=name,
            category=cat_name,
            unit=unit,
            unit_cost_inr=cost,
            reorder_level=reorder,
            supplier_id=sup_id,
        )
        db.add(mat)
        db.flush()
        db.add(InventoryStock(raw_material_id=mat.id, quantity_on_hand=on_hand, warehouse_location=loc))

    # 7. Essential System Configuration & Initial Boot Log
    db.add_all([
        SystemSetting(key="gst_rate_percent", value="18", description="Default IGST/CGST+SGST rate for HSN 8480 Foundry Patterns"),
        SystemSetting(key="ai_model_version", value="KPC-Sklearn-GBR-v2.4", description="Active Scikit-Learn pricing & lead-time estimator"),
        SystemSetting(key="odhav_shift_hours", value="08:30 - 19:30 IST", description="Odhav GIDC Workshop Operating Hours"),
    ])

    db.add(
        AuditLog(
            user_id=admin_user.id,
            actor_email=admin_user.email,
            actor_role="ADMIN",
            action="SYSTEM_BOOTSTRAP",
            entity_type="DATABASE",
            entity_id="INIT",
            details_json={"company": "Khodel Pattern Craft", "gstin": "24AAEFK7650C1ZM"},
        )
    )
    db.commit()
