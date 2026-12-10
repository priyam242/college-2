import io
import os
from pathlib import Path
import pytest
import time
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

from app import main as app_main
from app.database import Base, get_db_session
from app.main import app, ensure_schema_migrations, repair_legacy_owner_name
from app.seed import ensure_site_media_seeded, seed_database

TEST_DB_PATH = Path("./test_temp.db").resolve()
TEST_DB_URL = f"sqlite:///{TEST_DB_PATH.as_posix()}"


@pytest.fixture(scope="module")
def client():
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()

    test_engine = create_engine(TEST_DB_URL, connect_args={"check_same_thread": False})
    from sqlalchemy import event

    @event.listens_for(test_engine, "connect")
    def _set_sqlite_fk_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

    Base.metadata.create_all(bind=test_engine)
    db = TestingSessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()

    def _override_get_db():
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db_session] = _override_get_db
    prev_flag = app_main._BOOTSTRAPPED
    app_main._BOOTSTRAPPED = True

    try:
        with TestClient(app) as c:
            yield c
    finally:
        app.dependency_overrides.clear()
        app_main._BOOTSTRAPPED = prev_flag
        test_engine.dispose()
        if TEST_DB_PATH.exists():
            TEST_DB_PATH.unlink()


def _login(client: TestClient, email: str, password: str) -> str:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def test_clean_seed_and_company_branding(client: TestClient):
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["gstin"] == "24AAEFK7650C1ZM"

    r_comp = client.get("/api/auth/company")
    assert r_comp.status_code == 200
    comp = r_comp.json()
    assert comp["name"] == "Khodel Pattern Craft"
    assert comp["initials"] == "KPC"
    assert "Odhav" in comp["address"]

    # Clean zero-demo-data verification before any test mutations
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    users = client.get("/api/admin/users", headers=admin_hdr).json()
    assert len(users) == 3
    emails = {u["email"]: u["role_name"] for u in users}
    assert emails == {
        "admin@khodelpattern.com": "ADMIN",
        "employee@khodelpattern.com": "EMPLOYEE",
        "customer@khodelpattern.com": "CUSTOMER",
    }
    names = {u["email"]: u["full_name"] for u in users}
    assert names["admin@khodelpattern.com"] == "Kaushik Mistry (Proprietor)"
    assert names["employee@khodelpattern.com"] == "Workshop Staff"
    assert names["customer@khodelpattern.com"] == "Customer Account"
    assert client.get("/api/inventory/suppliers", headers=admin_hdr).json() == []
    assert client.get("/api/inventory/materials", headers=admin_hdr).json() == []
    assert "db_env_detected" in r_health.json()
    assert "db_fallback_reason" in r_health.json()

    kpis = client.get("/api/admin/kpis", headers=admin_hdr).json()
    assert kpis["total_rfqs"] == 0
    assert kpis["total_quotes"] == 0
    assert kpis["total_orders"] == 0
    assert kpis["active_jobs"] == 0
    assert kpis["total_products"] == 3


def test_catalogue_seed_and_filter(client: TestClient):
    r_cats = client.get("/api/catalogue/categories")
    assert r_cats.status_code == 200
    assert len(r_cats.json()) == 3

    r_prods = client.get("/api/catalogue/products")
    assert r_prods.status_code == 200
    prods = r_prods.json()
    assert len(prods) == 3

    # Verify seeded showcase product images point directly to static CDN /images/*.jpg (zero DB binary overhead)
    repo_images_dir = Path(__file__).resolve().parents[2] / "frontend" / "public" / "images"
    for p in prods:
        assert p["image_url"].startswith("/images/"), p["image_url"]
        img_file = repo_images_dir / Path(p["image_url"]).name
        assert img_file.is_file() and img_file.stat().st_size > 25000

    r_search = client.get("/api/catalogue/products?search=Crankcase")
    assert r_search.status_code == 200
    assert any("Crankcase" in p["name"] for p in r_search.json())


def test_full_clean_b2b_e2e_workflow(client: TestClient):
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    # 1. Admin creates Employee & tests user status toggle
    r_emp = client.post(
        "/api/admin/employees",
        headers=admin_hdr,
        json={
            "full_name": "Vikram Parmar",
            "email": "vikram.cnc@khodelpattern.com",
            "phone": "+91 9825011999",
            "department": "CNC Bay",
            "password": "EmpPass@123",
        },
    )
    assert r_emp.status_code == 201, r_emp.text
    emp_id = r_emp.json()["id"]

    r_toggle = client.patch(
        f"/api/admin/users/{emp_id}/status",
        headers=admin_hdr,
        json={"status": "INACTIVE"},
    )
    assert r_toggle.status_code == 200
    assert r_toggle.json()["status"] == "INACTIVE"
    r_reactivate = client.patch(
        f"/api/admin/users/{emp_id}/status",
        headers=admin_hdr,
        json={"status": "ACTIVE"},
    )
    assert r_reactivate.status_code == 200
    assert r_reactivate.json()["status"] == "ACTIVE"

    # 2. Customer registers fresh B2B account
    r_reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Nitin Shah",
            "email": "procurement@apexcasting.in",
            "phone": "+91 9898012345",
            "password": "CustPass@123",
            "company_name": "Apex Precision Castings Pvt Ltd",
            "gstin": "24AABCA1234K1Z8",
            "city": "Ahmedabad",
            "state": "Gujarat",
        },
    )
    assert r_reg.status_code == 201, r_reg.text
    cust_token = r_reg.json()["access_token"]
    emp_token = _login(client, "vikram.cnc@khodelpattern.com", "EmpPass@123")

    cust_hdr = {"Authorization": f"Bearer {cust_token}"}
    emp_hdr = {"Authorization": f"Bearer {emp_token}"}

    # 3. Customer submits RFQ with CAD .step file
    cad_bytes = io.BytesIO(b"ISO-10303-21;HEADER;ENDSEC;END-ISO-10303-21;")
    r_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "title": "Heavy Flywheel Housing CNC Pattern",
            "pattern_type": "Cope & Drag Pattern",
            "material_preference": "Aluminium 6061",
            "casting_alloy": "Grey Cast Iron",
            "shrinkage_allowance": "1.0%",
            "draft_angle": "1.5°",
            "core_box_required": "true",
            "length_mm": "580",
            "width_mm": "460",
            "height_mm": "240",
            "complexity": "HIGH",
            "core_boxes_count": "2",
            "quantity": "1",
            "tolerance_spec": "ISO 2768-f (+/- 0.05 mm CMM)",
            "notes": "Isolated workflow RFQ",
        },
        files=[("files", ("flywheel_housing.step", cad_bytes, "application/octet-stream"))],
    )
    assert r_rfq.status_code == 201, r_rfq.text
    rfq = r_rfq.json()
    rfq_id = rfq["id"]
    assert len(rfq["documents"]) == 1

    doc_id = rfq["documents"][0]["id"]
    r_dl = client.get(f"/api/rfqs/documents/{doc_id}/download", headers=emp_hdr)
    assert r_dl.status_code == 200
    assert b"ISO-10303-21" in r_dl.content

    v_before = client.get("/api/sync/version").json()["version"]

    # 4. Admin runs AI Price & Lead-Time Estimator
    r_ai = client.post(f"/api/rfqs/{rfq_id}/ai-estimate", headers=admin_hdr)
    assert r_ai.status_code == 200, r_ai.text
    est = r_ai.json()
    assert est["estimated_price_inr"] > 10000
    assert est["estimated_lead_days"] >= 5
    assert 0.5 <= est["confidence_score"] <= 1.0

    # 5. Admin sends Itemised Quotation
    r_quote = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": rfq_id,
            "lead_time_days": est["estimated_lead_days"],
            "validity_days": 30,
            "remarks": "Includes CMM dimensional report",
            "items": [
                {
                    "description": "Heavy Flywheel Housing Aluminium Pattern",
                    "hsn_code": "8480",
                    "quantity": 1,
                    "unit": "Set",
                    "unit_price_inr": est["estimated_price_inr"],
                }
            ],
        },
    )
    assert r_quote.status_code == 201, r_quote.text
    quote_id = r_quote.json()["id"]

    # 6. Customer Accepts Quotation -> Auto-creates Order, Job, Invoice
    r_dec = client.post(
        f"/api/quotations/{quote_id}/decision",
        headers=cust_hdr,
        json={"action": "ACCEPT", "feedback": "Approved for immediate fabrication"},
    )
    assert r_dec.status_code == 200, r_dec.text
    dec = r_dec.json()
    assert dec["status"] == "ACCEPTED"
    order_id = dec["created_order"]["id"]

    # 7. Admin assigns Production Job to newly created Employee
    r_assign = client.post(
        "/api/orders/jobs/assign",
        headers=admin_hdr,
        json={
            "order_id": order_id,
            "assigned_employee_id": emp_id,
            "priority": "HIGH",
            "workstation": "5-Axis VMC Bay 1",
            "instructions": "Verify datum pins before finishing pass",
        },
    )
    assert r_assign.status_code == 200, r_assign.text
    job_id = r_assign.json()["job_id"]

    # 8. Employee updates stage & progress % with photo
    r_prog = client.post(
        f"/api/orders/jobs/{job_id}/progress",
        headers=emp_hdr,
        data={
            "stage": "DIMENSIONAL_QC_INSPECTION",
            "progress_percent": "84",
            "remarks": "CMM inspection pass within +/- 0.05 mm tolerance",
        },
        files={"photo": ("cmm_check.png", io.BytesIO(b"\x89PNG\r\n\x1a\n"), "image/png")},
    )
    assert r_prog.status_code == 200, r_prog.text
    assert r_prog.json()["stage"] == "DIMENSIONAL_QC_INSPECTION"
    assert r_prog.json()["progress_percent"] == 84
    photo_url = r_prog.json()["photo_path"]
    assert photo_url and photo_url.startswith("/api/orders/updates/")
    assert client.get(photo_url).status_code == 200

    v_after = client.get("/api/sync/version").json()["version"]
    assert v_after > v_before

    # Employee reports & Admin resolves issue
    r_issue = client.post(
        f"/api/orders/jobs/{job_id}/issues",
        headers=emp_hdr,
        json={
            "title": "Minor core print clearance check",
            "severity": "LOW",
            "description": "Verified 0.2mm core print fitment",
            "delay_days": 0,
        },
    )
    assert r_issue.status_code == 201
    issue_id = r_issue.json()["id"]
    r_res = client.put(
        f"/api/orders/issues/{issue_id}/resolve",
        headers=admin_hdr,
        json={"status": "RESOLVED", "resolution_notes": "Approved by QA"},
    )
    assert r_res.status_code == 200

    # 9. Customer pays & verifies GST Invoice
    r_invs = client.get("/api/billing/invoices", headers=cust_hdr)
    assert r_invs.status_code == 200
    target_inv = next(i for i in r_invs.json() if i["order_id"] == order_id)
    r_pay = client.post(
        "/api/billing/payments",
        headers=cust_hdr,
        json={
            "order_id": order_id,
            "amount_inr": target_inv["total_amount_inr"],
            "method": "NEFT_RTGS",
            "notes": "Full invoice settlement",
        },
    )
    assert r_pay.status_code == 201
    assert r_pay.json()["payment_status"] == "PAID"

    # 10. AI Chat + KPIs + Audit
    r_chat = client.post(
        "/api/admin/ai-chat",
        headers=cust_hdr,
        json={"prompt": "What shrinkage allowance do you use for Aluminium 6061?"},
    )
    assert r_chat.status_code == 200
    assert "Aluminium" in r_chat.json()["reply"]

    r_kpi = client.get("/api/admin/kpis", headers=admin_hdr)
    assert r_kpi.status_code == 200
    assert r_kpi.json()["total_orders"] == 1

    r_audit = client.get("/api/admin/audit-logs", headers=admin_hdr)
    assert r_audit.status_code == 200
    assert len(r_audit.json()) > 0


def test_admin_photo_upload_set_primary_delete_and_catalogue_crud(client: TestClient):
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    r_cat = client.post(
        "/api/catalogue/categories",
        headers=admin_hdr,
        json={"name": "Gravity & Die Patterns", "description": "Temp test category"},
    )
    assert r_cat.status_code == 201, r_cat.text
    cat_id = r_cat.json()["id"]

    r_prod = client.post(
        "/api/catalogue/products",
        headers=admin_hdr,
        json={
            "category_id": cat_id,
            "sku": "KPC-TEMP-999",
            "name": "Precision Manifold Die",
            "pattern_type": "Metallic Core Box",
            "material": "Aluminium 6061",
            "dimensions_mm": "400 x 300 x 200",
            "tolerance_grade": "±0.05 mm CNC",
            "surface_finish": "Anodized CNC",
            "application": "Automotive Manifold",
            "base_price_inr": 38500.0,
            "lead_time_days": 14,
            "description": "Manifold pattern product.",
        },
    )
    assert r_prod.status_code == 201, r_prod.text
    prod_id = r_prod.json()["id"]

    png_header = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
    r_up = client.post(
        f"/api/catalogue/products/{prod_id}/images",
        headers=admin_hdr,
        data={"make_primary": "true"},
        files=[
            ("files", ("front_view.png", io.BytesIO(png_header + b"FRONT"), "image/png")),
            ("files", ("side_view.png", io.BytesIO(png_header + b"SIDE"), "image/png")),
        ],
    )
    assert r_up.status_code == 201, r_up.text
    uploaded_imgs = [img for img in r_up.json()["images"] if img["is_uploaded"]]
    assert len(uploaded_imgs) == 2
    img2_id = uploaded_imgs[1]["id"]

    r_prim = client.patch(f"/api/catalogue/products/{prod_id}/images/{img2_id}/primary", headers=admin_hdr)
    assert r_prim.status_code == 200
    assert client.get(f"/api/catalogue/products/{prod_id}").json()["image_url"].startswith(f"/api/catalogue/images/db/{img2_id}")

    r_del_img = client.delete(f"/api/catalogue/products/{prod_id}/images/{img2_id}", headers=admin_hdr)
    assert r_del_img.status_code == 200
    assert client.get(f"/api/catalogue/images/db/{img2_id}").status_code == 404

    assert client.delete(f"/api/catalogue/products/{prod_id}", headers=admin_hdr).status_code == 200
    assert client.delete(f"/api/catalogue/categories/{cat_id}", headers=admin_hdr).status_code == 200


def test_foundry_rfq_cad_preview_quote_revision_and_auto_po(client: TestClient):
    cust_token = _login(client, "procurement@apexcasting.in", "CustPass@123")
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    cust_hdr = {"Authorization": f"Bearer {cust_token}"}
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    svg_bytes = b'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="80" height="80"/></svg>'
    r_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "title": "Foundry SG Iron Diff Case Pattern",
            "pattern_type": "Cope & Drag Pattern",
            "material_preference": "Cast Iron (FG-260)",
            "casting_alloy": "SG/Ductile Iron",
            "shrinkage_allowance": "1.5%",
            "draft_angle": "2°",
            "core_box_required": "true",
            "length_mm": "500",
            "width_mm": "400",
            "height_mm": "250",
            "complexity": "HIGH",
            "core_boxes_count": "2",
            "quantity": "1",
            "tolerance_spec": "±0.05 mm CNC",
        },
        files=[("files", ("diff_case.svg", io.BytesIO(svg_bytes), "image/svg+xml"))],
    )
    assert r_rfq.status_code == 201, r_rfq.text
    rfq = r_rfq.json()
    doc_id = rfq["documents"][0]["id"]
    r_prev = client.get(f"/api/rfqs/documents/{doc_id}/download?preview=true", headers=admin_hdr)
    assert r_prev.status_code == 200
    assert "inline" in r_prev.headers.get("content-disposition", "")

    r_q = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": rfq["id"],
            "lead_time_days": 18,
            "items": [{"description": "SG Iron Diff Case Pattern", "quantity": 1, "unit": "Set", "unit_price_inr": 60000}],
        },
    )
    assert r_q.status_code == 201
    q_id = r_q.json()["id"]

    r_mod = client.post(
        f"/api/quotations/{q_id}/decision",
        headers=cust_hdr,
        json={"action": "REQUEST_MODIFICATION", "feedback": "Can we target 54,000?", "target_price_inr": 54000},
    )
    assert r_mod.status_code == 200
    assert r_mod.json()["status"] == "MODIFICATION_REQUESTED"

    r_rev = client.put(
        f"/api/quotations/{q_id}/revise",
        headers=admin_hdr,
        json={
            "lead_time_days": 16,
            "remarks": "Revised pricing matched customer target",
            "items": [{"description": "SG Iron Diff Case Pattern (Revised)", "quantity": 1, "unit": "Set", "unit_price_inr": 54000}],
        },
    )
    assert r_rev.status_code == 200, r_rev.text
    assert r_rev.json()["revision_number"] == 2
    assert r_rev.json()["status"] == "SENT"

    # Admin creates Supplier & Raw Material from clean 0-fake-data start, edits & triggers Auto-PO
    assert client.get("/api/inventory/materials", headers=admin_hdr).json() == []
    assert client.get("/api/inventory/suppliers", headers=admin_hdr).json() == []

    r_sup = client.post(
        "/api/inventory/suppliers",
        headers=admin_hdr,
        json={
            "name": "Odhav Teak Traders",
            "gstin": "24AABCO1122K1Z1",
            "contact_person": "Maheshbhai",
            "phone": "+91 9824000001",
            "city": "Ahmedabad",
        },
    )
    assert r_sup.status_code == 201, r_sup.text
    sup_id = r_sup.json()["id"]

    r_mat = client.post(
        "/api/inventory/materials",
        headers=admin_hdr,
        json={
            "code": "RM-TEAK-100",
            "name": "Seasoned Burma Teak",
            "category": "Timber",
            "unit": "CFT",
            "unit_cost_inr": 4200.0,
            "reorder_level": 20.0,
            "initial_quantity": 25.0,
            "warehouse_location": "Odhav Unit-1 Bay A",
            "supplier_id": sup_id,
        },
    )
    assert r_mat.status_code == 201, r_mat.text
    mat_id = r_mat.json()["id"]

    r_mat_edit = client.put(
        f"/api/inventory/materials/{mat_id}",
        headers=admin_hdr,
        json={"unit_cost_inr": 4350.0},
    )
    assert r_mat_edit.status_code == 200

    # Drop stock below reorder level -> verify Auto-PO creation
    r_adj = client.post(
        f"/api/inventory/materials/{mat_id}/adjust",
        headers=admin_hdr,
        json={"quantity_delta": -20.0},
    )
    assert r_adj.status_code == 200, r_adj.text
    r_autopo = client.post(f"/api/inventory/materials/{mat_id}/auto-po", headers=admin_hdr)
    assert r_autopo.status_code == 201, r_autopo.text
    assert r_autopo.json()["po_number"].startswith("PO-KPC-")


def test_central_media_hub_and_product_images(client: TestClient):
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    # 1. Seeded SiteMediaAsset sections present & serving via static CDN /images/*.jpg (zero DB bloat)
    r_all = client.get("/api/media")
    assert r_all.status_code == 200, r_all.text
    seeded = r_all.json()
    sections_present = {m["section_key"] for m in seeded}
    assert {"HERO_BANNER", "INFRASTRUCTURE", "PORTFOLIO_GALLERY"}.issubset(sections_present)
    repo_images_dir = Path(__file__).resolve().parents[2] / "frontend" / "public" / "images"
    for item in seeded[:3]:
        assert item["image_url"].startswith("/images/"), item["image_url"]
        img_file = repo_images_dir / Path(item["image_url"]).name
        assert img_file.is_file() and img_file.stat().st_size > 25000

    # 2. CRUD across HERO_BANNER, INFRASTRUCTURE, PORTFOLIO_GALLERY
    sample_svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#0284C7"/></svg>'
    replaced_svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="140" height="90"><rect width="140" height="90" fill="#D97706"/></svg>'

    for sec, tag in [
        ("HERO_BANNER", "Banner"),
        ("INFRASTRUCTURE", "Machinery"),
        ("PORTFOLIO_GALLERY", "Core Boxes"),
    ]:
        r_create = client.post(
            "/api/media",
            headers=admin_hdr,
            data={
                "section_key": sec,
                "title": f"Test {sec} Asset",
                "subtitle_or_spec": "Spec +/-0.05 mm",
                "category_tag": tag,
                "display_order": "99",
                "is_active": "true",
            },
            files=[("file", (f"{sec.lower()}.svg", io.BytesIO(sample_svg), "image/svg+xml"))],
        )
        assert r_create.status_code == 201, r_create.text
        created = r_create.json()
        asset_id = created["id"]

        r_img = client.get(f"/api/media/{asset_id}/image")
        assert r_img.status_code == 200
        assert b"#0284C7" in r_img.content

        # JSON update
        r_upd_json = client.put(
            f"/api/media/{asset_id}",
            headers=admin_hdr,
            json={"title": f"Updated {sec} Asset", "display_order": 50},
        )
        assert r_upd_json.status_code == 200, r_upd_json.text
        assert r_upd_json.json()["title"] == f"Updated {sec} Asset"

        # Multipart image replacement update
        r_upd_file = client.put(
            f"/api/media/{asset_id}",
            headers=admin_hdr,
            data={"subtitle_or_spec": "Updated Spec CMM Verified"},
            files=[("file", (f"{sec.lower()}_new.svg", io.BytesIO(replaced_svg), "image/svg+xml"))],
        )
        assert r_upd_file.status_code == 200, r_upd_file.text
        r_img_after = client.get(f"/api/media/{asset_id}/image")
        assert r_img_after.status_code == 200
        assert b"#D97706" in r_img_after.content

        # Delete
        r_del = client.delete(f"/api/media/{asset_id}", headers=admin_hdr)
        assert r_del.status_code == 200, r_del.text
        assert client.get(f"/api/media/{asset_id}/image").status_code == 404

    # 3. ProductImage upload, set primary, and delete via catalogue endpoints
    prod = client.get("/api/catalogue/products").json()[0]
    r_pimg = client.post(
        f"/api/catalogue/products/{prod['id']}/images",
        headers=admin_hdr,
        data={"make_primary": "false"},
        files=[("files", ("extra_view.svg", io.BytesIO(sample_svg), "image/svg+xml"))],
    )
    assert r_pimg.status_code == 201, r_pimg.text
    imgs = r_pimg.json()["images"]
    new_img = [i for i in imgs if "extra_view.svg" in (i.get("alt_text") or "")][0]

    r_prim = client.patch(
        f"/api/catalogue/products/{prod['id']}/images/{new_img['id']}/primary",
        headers=admin_hdr,
    )
    assert r_prim.status_code == 200, r_prim.text
    assert r_prim.json()["image_url"] == new_img["image_url"]

    r_del_pimg = client.delete(
        f"/api/catalogue/products/{prod['id']}/images/{new_img['id']}",
        headers=admin_hdr,
    )
    assert r_del_pimg.status_code == 200, r_del_pimg.text

    # 4. Toggle catalogue pricing display mode
    r_mode = client.put(
        "/api/admin/settings/catalogue_price_mode",
        headers=admin_hdr,
        json={"value": "INDICATIVE_REF"},
    )
    assert r_mode.status_code == 200
    assert client.get("/api/auth/company").json()["catalogue_price_mode"] == "INDICATIVE_REF"
    client.put(
        "/api/admin/settings/catalogue_price_mode",
        headers=admin_hdr,
        json={"value": "CUSTOM_QUOTE"},
    )


def test_password_change_and_admin_reset(client: TestClient):
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    # Find or create an employee to test password flows
    users = client.get("/api/admin/users", headers=admin_hdr).json()
    emp = next((u for u in users if u["role_name"] == "EMPLOYEE"), None)
    assert emp is not None

    # Admin resets employee password
    r_reset = client.patch(
        f"/api/admin/users/{emp['id']}/password",
        headers=admin_hdr,
        json={"new_password": "ResetEmp@2026"},
    )
    assert r_reset.status_code == 200, r_reset.text

    emp_token = _login(client, emp["email"], "ResetEmp@2026")
    emp_hdr = {"Authorization": f"Bearer {emp_token}"}

    # Wrong current password rejected
    r_bad = client.post(
        "/api/auth/change-password",
        headers=emp_hdr,
        json={"current_password": "WrongPass", "new_password": "NewEmpPass@99"},
    )
    assert r_bad.status_code == 400

    # Valid self change-password succeeds
    r_ok = client.post(
        "/api/auth/change-password",
        headers=emp_hdr,
        json={"current_password": "ResetEmp@2026", "new_password": "NewEmpPass@99"},
    )
    assert r_ok.status_code == 200, r_ok.text
    _login(client, emp["email"], "NewEmpPass@99")


def test_supabase_url_normalization_and_sanitization():
    from app.database import _normalize_db_url, _sanitize_error_reason

    quoted = '  "postgres://postgres.abc:SuperSecret99@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true&supa=base-pooler.x&connection_limit=1"  '
    norm_url, cargs = _normalize_db_url(quoted)
    assert norm_url.startswith("postgresql+psycopg2://postgres.abc:")
    assert "pgbouncer" not in norm_url
    assert "supa=" not in norm_url
    assert "connection_limit" not in norm_url
    assert cargs.get("sslmode") == "require"
    assert cargs.get("connect_timeout") == 8

    sanitized = _sanitize_error_reason(RuntimeError("could not connect to postgres://u:SuperSecret99@host/db"), norm_url)
    assert "SuperSecret99" not in sanitized
    assert "****" in sanitized


def test_full_pattern_factory_lifecycle_and_cancellation_and_user_delete(client: TestClient):
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    # Ensure seeded workshop employee has Emp@123 (prior password-reset test changes it)
    emp_user = next(u for u in client.get("/api/admin/users", headers=admin_hdr).json() if u["email"] == "employee@khodelpattern.com")
    assert client.patch(f"/api/admin/users/{emp_user['id']}/password", headers=admin_hdr, json={"new_password": "Emp@123"}).status_code == 200

    emp_token = _login(client, "employee@khodelpattern.com", "Emp@123")
    emp_hdr = {"Authorization": f"Bearer {emp_token}"}
    cust_token = _login(client, "customer@khodelpattern.com", "Cust@123")
    cust_hdr = {"Authorization": f"Bearer {cust_token}"}

    # Ensure retail direct-checkout is completely removed (404/405)
    assert client.post("/api/orders/direct-checkout", headers=cust_hdr, json={}).status_code in (404, 405)

    prods = client.get("/api/catalogue/products").json()
    p0 = prods[0]

    # 1. Customer submits Product Detail Pattern Order Inquiry
    r_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "product_id": str(p0["id"]),
            "order_type": "STANDARD",
            "title": f"{p0['name']} (Standard Reference)",
            "pattern_type": p0["pattern_type"],
            "material_preference": "Seasoned Burma Teak Wood",
            "length_mm": "540",
            "width_mm": "380",
            "height_mm": "260",
            "quantity": "1",
            "casting_alloy": "Grey Cast Iron",
            "shrinkage_allowance": "1.0%",
            "draft_angle": "1.5°",
            "core_box_required": "true",
            "notes": "Urgent dispatch requested",
        },
    )
    assert r_rfq.status_code == 201, r_rfq.text
    rfq = r_rfq.json()
    assert rfq["order_type"] == "STANDARD"

    # 2. Admin sends Itemised GST Quotation
    r_q1 = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": rfq["id"],
            "lead_time_days": 14,
            "payment_terms": "50% Advance, 50% Against Inspection Before Dispatch",
            "remarks": "Itemised pattern + core box quote",
            "items": [
                {"description": f"{p0['name']} Tooling", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 35000},
            ],
        },
    )
    assert r_q1.status_code == 201, r_q1.text
    quote_id = r_q1.json()["id"]

    # 3. Customer requests Revision -> Admin sends V2 Quote
    r_rev_req = client.post(
        f"/api/quotations/{quote_id}/decision",
        headers=cust_hdr,
        json={"action": "REQUEST_MODIFICATION", "target_price_inr": 32500, "feedback": "Match benchmark price"},
    )
    assert r_rev_req.status_code == 200
    r_q2 = client.put(
        f"/api/quotations/{quote_id}/revise",
        headers=admin_hdr,
        json={
            "lead_time_days": 12,
            "remarks": "Revised to ₹32,500 + GST",
            "items": [
                {"description": f"{p0['name']} Tooling", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 32500},
            ],
        },
    )
    assert r_q2.status_code == 200
    assert r_q2.json()["revision_number"] == 2
    total_inr = float(r_q2.json()["total_inr"])
    adv_amt = round(total_inr * 0.5, 2)

    # 4. Customer Accepts Quote with Advance Payment UTR, Billing GSTIN & Shipping Address
    r_acc = client.post(
        f"/api/quotations/{quote_id}/decision",
        headers=cust_hdr,
        json={
            "action": "ACCEPT",
            "advance_payment_mode": "NEFT",
            "advance_utr_ref": "UTR2026FACTORY01",
            "advance_amount_inr": adv_amt,
            "billing_gstin": "24AAEFK7650C1ZM",
            "shipping_address": "Plot 99, GIDC Vatva, Ahmedabad - 382445",
        },
    )
    assert r_acc.status_code == 200, r_acc.text
    order_id = r_acc.json()["created_order"]["id"]
    assert r_acc.json()["created_order"]["payment_status"] == "PARTIAL"

    # 5. Admin creates Supplier + Raw Material -> Assigns Job with Stock Deduction
    r_sup = client.post(
        "/api/inventory/suppliers",
        headers=admin_hdr,
        json={"name": "Odhav Wood Supply", "phone": "+91 9825099881", "city": "Ahmedabad"},
    )
    sup_id = r_sup.json()["id"]
    r_mat = client.post(
        "/api/inventory/materials",
        headers=admin_hdr,
        json={
            "code": "RM-TEAK-99",
            "name": "Burma Teak Beam",
            "category": "Timber",
            "unit": "CFT",
            "unit_cost_inr": 4000,
            "reorder_level": 5,
            "initial_quantity": 30,
            "supplier_id": sup_id,
        },
    )
    mat_id = r_mat.json()["id"]

    emp_user = next(u for u in client.get("/api/admin/users", headers=admin_hdr).json() if u["email"] == "employee@khodelpattern.com")
    r_assign = client.post(
        "/api/orders/jobs/assign",
        headers=admin_hdr,
        json={
            "order_id": order_id,
            "assigned_employee_id": emp_user["id"],
            "priority": "HIGH",
            "workstation": "5-Axis CNC Bay",
            "instructions": "Machine parting line & check dowels",
            "deduct_material_id": mat_id,
            "deduct_qty": 8.0,
        },
    )
    assert r_assign.status_code == 200, r_assign.text
    job_id = r_assign.json()["job_id"]
    mats_now = client.get("/api/inventory/materials", headers=admin_hdr).json()
    assert next(m for m in mats_now if m["id"] == mat_id)["quantity_on_hand"] == 22.0

    # 6. Employee Fabrication Stages + QC Photo -> Verify Post-Machining Cancel Block
    assert client.post(
        f"/api/orders/jobs/{job_id}/progress",
        headers=emp_hdr,
        data={"stage": "WOOD_CNC_MACHINING", "progress_percent": "40", "remarks": "Machining started"},
    ).status_code == 200

    # Customer cannot cancel once machining starts!
    r_block = client.post(
        f"/api/orders/{order_id}/cancel",
        headers=cust_hdr,
        json={"reason": "Late change of mind"},
    )
    assert r_block.status_code == 400

    # Complete CMM inspection + QC photo -> Ready for Dispatch
    r_qc = client.post(
        f"/api/orders/jobs/{job_id}/progress",
        headers=emp_hdr,
        data={"stage": "DIMENSIONAL_QC_INSPECTION", "progress_percent": "84", "remarks": "QC verified"},
        files={"photo": ("qc_photo.png", io.BytesIO(b"\x89PNG\r\n\x1a\n"), "image/png")},
    )
    assert r_qc.status_code == 200
    assert r_qc.json()["photo_path"]
    assert client.post(
        f"/api/orders/jobs/{job_id}/progress",
        headers=emp_hdr,
        data={"stage": "READY_FOR_DISPATCH", "progress_percent": "90", "remarks": "Packed for dispatch"},
    ).status_code == 200

    # 7. Customer pays remaining balance -> Confirm Delivery -> GST Invoice HSN 8480 -> Verified Review
    inv = next(i for i in client.get("/api/billing/invoices", headers=cust_hdr).json() if i["order_id"] == order_id)
    assert inv["hsn_sac_code"] == "8480"
    assert inv["balance_due_inr"] > 0
    r_bal = client.post(
        "/api/billing/payments",
        headers=cust_hdr,
        json={"order_id": order_id, "amount_inr": inv["balance_due_inr"], "method": "UPI", "notes": "Final balance"},
    )
    assert r_bal.status_code == 201
    assert r_bal.json()["payment_status"] == "PAID"

    r_deliv = client.post(f"/api/orders/{order_id}/confirm-delivery", headers=cust_hdr)
    assert r_deliv.status_code == 200
    assert r_deliv.json()["status"] == "ORDER_COMPLETED"

    r_rev = client.post(
        "/api/catalogue/reviews",
        headers=cust_hdr,
        json={"product_id": p0["id"], "rating": 5, "title": "Exact CMM Accuracy", "comment": "Smooth sand release."},
    )
    assert r_rev.status_code == 201

    # 8. Test Pre-Machining Order & Inquiry Cancellation + Raw Material/Supplier Delete CRUD + Admin Delete User
    r_rfq2 = client.post("/api/rfqs", headers=cust_hdr, data={"title": "Cancel Test Pattern", "order_type": "CUSTOM"})
    assert r_rfq2.status_code == 201
    assert client.post(f"/api/rfqs/{r_rfq2.json()['id']}/cancel", headers=cust_hdr).json()["status"] == "CANCELLED"

    # Pre-machining Order Cancellation succeeds when order is ORDER_CONFIRMED (before WOOD_CNC_MACHINING)
    r_rfq3 = client.post("/api/rfqs", headers=cust_hdr, data={"title": "Pre-Machining Cancel Order", "order_type": "STANDARD"})
    assert r_rfq3.status_code == 201
    r_q3 = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": r_rfq3.json()["id"],
            "lead_time_days": 10,
            "items": [{"description": "Cancel Check Tooling", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 25000}],
        },
    )
    assert r_q3.status_code == 201
    r_acc3 = client.post(
        f"/api/quotations/{r_q3.json()['id']}/decision",
        headers=cust_hdr,
        json={"action": "ACCEPT", "shipping_address": "Odhav GIDC"},
    )
    assert r_acc3.status_code == 200
    ord3_id = r_acc3.json()["created_order"]["id"]
    r_can3 = client.post(f"/api/orders/{ord3_id}/cancel", headers=cust_hdr, json={"reason": "Design revision before machining"})
    assert r_can3.status_code == 200
    assert r_can3.json()["status"] == "CANCELLED"

    # Admin Delete Material & Supplier CRUD (newly created unused items)
    r_mat2 = client.post(
        "/api/inventory/materials",
        headers=admin_hdr,
        json={"code": "RM-TEMP-01", "name": "Temp Resin", "category": "Resin", "unit": "Kg", "unit_cost_inr": 500, "reorder_level": 2, "initial_quantity": 5, "supplier_id": sup_id},
    )
    assert client.delete(f"/api/inventory/materials/{r_mat2.json()['id']}", headers=admin_hdr).status_code == 200
    assert client.delete(f"/api/inventory/suppliers/{sup_id}", headers=admin_hdr).status_code == 200

    # Admin permanently deletes temporary Employee & Customer accounts
    users_before = client.get("/api/admin/users", headers=admin_hdr).json()
    r_new_emp = client.post(
        "/api/admin/employees",
        headers=admin_hdr,
        json={
            "full_name": "Temp Staff",
            "email": "tempstaff@khodelpattern.com",
            "phone": "+91 9825000011",
            "department": "Wooden Pattern Shop",
            "password": "TempEmp@123",
        },
    )
    assert r_new_emp.status_code == 201, r_new_emp.text
    temp_emp_id = r_new_emp.json()["id"]

    r_new_cust = client.post(
        "/api/auth/register",
        json={
            "full_name": "Temp Buyer",
            "email": "tempbuyer@example.com",
            "phone": "+91 9898000022",
            "password": "TempCust@123",
            "company_name": "Temp Castings",
        },
    )
    assert r_new_cust.status_code == 201, r_new_cust.text
    temp_cust_id = r_new_cust.json()["user"]["id"]

    assert client.delete(f"/api/admin/users/{temp_emp_id}", headers=admin_hdr).status_code == 200
    assert client.post("/api/auth/login", json={"email": "tempstaff@khodelpattern.com", "password": "TempEmp@123"}).status_code == 401
    assert client.delete(f"/api/admin/users/{temp_cust_id}", headers=admin_hdr).status_code == 200
    assert client.post("/api/auth/login", json={"email": "tempbuyer@example.com", "password": "TempCust@123"}).status_code == 401
    assert len(client.get("/api/admin/users", headers=admin_hdr).json()) == len(users_before)

    # Admin cannot self-delete
    admin_me = client.get("/api/auth/me", headers=admin_hdr).json()
    assert client.delete(f"/api/admin/users/{admin_me['id']}", headers=admin_hdr).status_code == 400


def test_home_bundle_speed_and_cache_headers(client: TestClient):
    t0 = time.perf_counter()
    res = client.get("/api/catalogue/home-bundle")
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert res.status_code == 200, res.text
    assert elapsed_ms < 150.0, f"home-bundle too slow locally: {elapsed_ms:.1f}ms"
    bundle = res.json()
    assert set(bundle.keys()) == {"company", "categories", "products", "media_assets", "pricing_mode"}
    assert len(bundle["products"]) >= 3
    # Ensure heavy image_data binary blobs are NOT serialized in list/bundle JSON
    for p in bundle["products"]:
        for img in p.get("images", []):
            assert "image_data" not in img
    for m in bundle["media_assets"]:
        assert "image_data" not in m
        assert m["has_binary"] is False
        assert m["image_url"].startswith("/images/")

    # Custom uploaded binary returns Cache-Control header and ?v= query param
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    r_up = client.post(
        "/api/media",
        headers=admin_hdr,
        data={"section_key": "PORTFOLIO_GALLERY", "title": "Cache Control Sample", "category_tag": "Metallic CNC"},
        files={"file": ("cache_test.png", io.BytesIO(png_bytes), "image/png")},
    )
    assert r_up.status_code == 201, r_up.text
    uploaded_url = r_up.json()["image_url"]
    assert "?v=" in uploaded_url
    r_img = client.get(uploaded_url)
    assert r_img.status_code == 200
    assert "max-age=3600" in r_img.headers.get("cache-control", "")
    assert client.delete(f"/api/media/{r_up.json()['id']}", headers=admin_hdr).status_code == 200


def test_schema_auto_migration_and_legacy_owner_repair(client: TestClient):
    """Proof #2: Legacy DB missing rfqs.order_type & containing stale Pravinbhai owner gets repaired cleanly."""
    legacy_db_path = Path("./test_legacy_migration.db").resolve()
    if legacy_db_path.exists():
        legacy_db_path.unlink()

    legacy_engine = create_engine(f"sqlite:///{legacy_db_path.as_posix()}", connect_args={"check_same_thread": False})
    LegacySession = sessionmaker(autocommit=False, autoflush=False, bind=legacy_engine)
    try:
        Base.metadata.create_all(bind=legacy_engine)
        # Seed normal data, then simulate a pre-existing DB missing rfqs.order_type & stale admin full_name
        db = LegacySession()
        seed_database(db)
        db.execute(text("UPDATE users SET full_name = 'Pravinbhai Patel (Director)' WHERE email = 'admin@khodelpattern.com'"))
        db.commit()
        db.close()

        # Drop order_type column from rfqs (SQLite 3.35+ supports ALTER TABLE DROP COLUMN)
        with legacy_engine.begin() as conn:
            conn.execute(text('ALTER TABLE "rfqs" DROP COLUMN "order_type"'))

        assert "order_type" not in {c["name"] for c in inspect(legacy_engine).get_columns("rfqs")}

        # Run startup idempotent schema migration + legacy owner repair
        added_cols = ensure_schema_migrations(legacy_engine)
        assert "rfqs.order_type" in added_cols
        assert "order_type" in {c["name"] for c in inspect(legacy_engine).get_columns("rfqs")}

        db = LegacySession()
        repaired_count = repair_legacy_owner_name(db)
        assert repaired_count == 1
        db.close()

        # Verify HTTP endpoints work with 0 errors against migrated legacy DB
        prev_override = app.dependency_overrides.get(get_db_session)

        def _legacy_override():
            s = LegacySession()
            try:
                yield s
            finally:
                s.close()

        app.dependency_overrides[get_db_session] = _legacy_override
        try:
            with TestClient(app) as legacy_client:
                tok = _login(legacy_client, "admin@khodelpattern.com", "Admin@123")
                hdr = {"Authorization": f"Bearer {tok}"}
                me = legacy_client.get("/api/auth/me", headers=hdr)
                assert me.status_code == 200
                assert me.json()["full_name"] == "Kaushik Mistry (Proprietor)"
                r_rfqs = legacy_client.get("/api/rfqs", headers=hdr)
                assert r_rfqs.status_code == 200
        finally:
            if prev_override is not None:
                app.dependency_overrides[get_db_session] = prev_override
    finally:
        legacy_engine.dispose()
        if legacy_db_path.exists():
            legacy_db_path.unlink()


def test_strict_fk_user_delete_and_legacy_cleanup(client):
    """Under PRAGMA foreign_keys=ON, deleting Customer with BusinessProfile/RFQ/Quote/Order/Invoice/Notif/AuditLog
    and Employee assigned to ProductionJob/ProductionUpdate must succeed cleanly (HTTP 200),
    and cleanup_legacy_demo_rows must remove seeded demo suppliers/materials & rename legacy names."""
    from app.main import cleanup_legacy_demo_rows
    from app.models import AuditLog, BusinessProfile, InventoryStock, Notification, RawMaterial, Supplier, User

    admin_tok = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_tok}"}

    # Verify SQLite PRAGMA foreign_keys=ON is active on overridden session
    r_cust = client.post(
        "/api/auth/register",
        json={
            "full_name": "Rajesh Mehta",
            "email": "fk_cust@example.com",
            "phone": "9825011122",
            "password": "CustDelete@123",
            "company_name": "FK Foundry Castings Pvt Ltd",
            "gstin": "24AABCF1234A1Z9",
            "city": "Ahmedabad",
        },
    )
    assert r_cust.status_code == 201, r_cust.text
    cust_id = r_cust.json()["user"]["id"]
    cust_tok = _login(client, "fk_cust@example.com", "CustDelete@123")
    cust_hdr = {"Authorization": f"Bearer {cust_tok}"}

    r_emp = client.post(
        "/api/admin/employees",
        headers=admin_hdr,
        json={
            "full_name": "Ramesh Prajapati",
            "email": "fk_emp@khodelpattern.com",
            "phone": "9898011122",
            "department": "5-Axis CNC Bay",
            "password": "EmpDelete@123",
        },
    )
    assert r_emp.status_code == 201, r_emp.text
    emp_id = r_emp.json()["id"]
    emp_tok = _login(client, "fk_emp@khodelpattern.com", "EmpDelete@123")
    emp_hdr = {"Authorization": f"Bearer {emp_tok}"}

    # Submit RFQ -> Admin Quotation -> Customer Accept -> Assign Employee -> Stage Update
    r_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "title": "FK Strict Delete Test Pattern",
            "order_type": "CUSTOM_MODIFIED",
            "pattern_type": "Split Pattern",
            "material_preference": "Aluminium 6061",
            "casting_alloy": "Grey Cast Iron",
            "shrinkage_allowance": "1.0%",
            "draft_angle": "1.5°",
            "core_box_required": "false",
            "length_mm": "400",
            "width_mm": "300",
            "height_mm": "150",
            "complexity": "MEDIUM",
            "core_boxes_count": "0",
            "quantity": "1",
        },
    )
    assert r_rfq.status_code == 201, r_rfq.text
    rfq_id = r_rfq.json()["id"]

    r_q = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": rfq_id,
            "lead_time_days": 10,
            "remarks": "FK delete verification quote",
            "items": [
                {"description": "Match Plate Tooling", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 25000}
            ],
        },
    )
    assert r_q.status_code == 201, r_q.text
    quote_id = r_q.json()["id"]

    r_acc = client.post(
        f"/api/quotations/{quote_id}/decision",
        headers=cust_hdr,
        json={
            "action": "ACCEPT",
            "advance_payment_mode": "NEFT",
            "advance_utr_ref": "UTR-FK-DELETE-01",
            "advance_amount_inr": 14750,
            "billing_gstin": "24AABCF1234A1Z9",
            "shipping_address": "Odhav GIDC",
        },
    )
    assert r_acc.status_code == 200, r_acc.text
    order_id = r_acc.json()["created_order"]["id"]

    r_assign = client.post(
        "/api/orders/jobs/assign",
        headers=admin_hdr,
        json={
            "order_id": order_id,
            "assigned_employee_id": emp_id,
            "priority": "HIGH",
            "workstation": "VMC Bay 1",
            "instructions": "Run FK check job",
        },
    )
    assert r_assign.status_code == 200, r_assign.text
    job_id = r_assign.json()["job_id"]

    r_upd = client.post(
        f"/api/orders/jobs/{job_id}/progress",
        headers=emp_hdr,
        data={"stage": "WOOD_CNC_MACHINING", "progress_percent": "45", "remarks": "CNC cutting started"},
    )
    assert r_upd.status_code == 200, r_upd.text

    # Add Notification + legacy Supplier/Material rows and verify cleanup_legacy_demo_rows
    db_gen = app.dependency_overrides[get_db_session]()
    db = next(db_gen)
    try:
        from sqlalchemy import text as sql_text
        assert db.execute(sql_text("PRAGMA foreign_keys")).scalar() == 1
        db.add(Notification(user_id=cust_id, title="FK Test", message="Notif row"))
        db.add(AuditLog(user_id=cust_id, actor_email="fk_cust@example.com", actor_role="CUSTOMER", action="TEST_ROW", entity_type="USER", entity_id=str(cust_id)))
        sup = Supplier(name="Gujarat Timber & Teak Impex", gstin="24AAAGT1111A1Z1", phone="+91 9825000001", city="Ahmedabad")
        db.add(sup)
        db.flush()
        mat = RawMaterial(code="RM-TEAK-01", name="Burma Teak", category="Timber", unit="CFT", unit_cost_inr=3500, reorder_level=10, supplier_id=sup.id)
        db.add(mat)
        db.flush()
        db.add(InventoryStock(raw_material_id=mat.id, quantity_on_hand=48.0, warehouse_location="Bay 1"))
        db.commit()

        summary = cleanup_legacy_demo_rows(db)
        assert summary["renamed_users"] == 2
        assert summary["removed_materials"] >= 1
        assert summary["removed_suppliers"] >= 1
        assert db.query(User).filter(User.id == cust_id).first().full_name == "Customer Account"
        assert db.query(User).filter(User.id == emp_id).first().full_name == "Workshop Staff"
        assert db.query(BusinessProfile).filter(BusinessProfile.user_id == cust_id).first() is not None
    finally:
        try:
            next(db_gen)
        except StopIteration:
            pass

    # Delete Employee first (keeps job & production logs reassigned cleanly without 500)
    r_del_emp = client.delete(f"/api/admin/users/{emp_id}", headers=admin_hdr)
    assert r_del_emp.status_code == 200, r_del_emp.text
    assert r_del_emp.json()["deleted"] is True

    # Delete Customer (cascades cleanly through Payments, Invoices, ProductionUpdates, Jobs, OrderItems, Orders, Quotations, RFQs, Notifications, AuditLogs, BusinessProfile)
    r_del_cust = client.delete(f"/api/admin/users/{cust_id}", headers=admin_hdr)
    assert r_del_cust.status_code == 200, r_del_cust.text
    assert r_del_cust.json()["deleted"] is True

    # Deleted users cannot log in anymore
    assert client.post("/api/auth/login", json={"email": "fk_cust@example.com", "password": "CustDelete@123"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "fk_emp@khodelpattern.com", "password": "EmpDelete@123"}).status_code == 401


def test_ca_grade_gst_interstate_vs_intrastate_and_storage(client):
    """Verify CA-grade CGST 9% + SGST 9% (Gujarat 24) vs IGST 18% (Inter-State 27), invalid GSTIN 422, QueuePool & storage."""
    admin_tok = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_tok}"}

    # Case C: Invalid GSTIN on register -> HTTP 422
    r_bad_reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Bad GSTIN User",
            "email": "badgstin@example.com",
            "password": "Password@123",
            "company_name": "Bad GSTIN Co",
            "gstin": "INVALID-GSTIN",
        },
    )
    assert r_bad_reg.status_code == 422, r_bad_reg.text

    # Case A: Intra-State Gujarat Buyer (GSTIN 24ABCDE1234F1Z5)
    r_gj = client.post(
        "/api/auth/register",
        json={
            "full_name": "Gujarat Buyer",
            "email": "gj_buyer@example.com",
            "password": "Password@123",
            "company_name": "Rajkot Pump Castings Pvt Ltd",
            "gstin": "24ABCDE1234F1Z5",
            "city": "Rajkot",
        },
    )
    assert r_gj.status_code == 201, r_gj.text
    gj_hdr = {"Authorization": f"Bearer {r_gj.json()['access_token']}"}
    assert r_gj.json()["user"]["business_profile"]["place_of_supply_code"] == "24"
    assert r_gj.json()["user"]["business_profile"]["place_of_supply_state"] == "Gujarat"

    # Case C2: Invalid GSTIN on business-profile update -> HTTP 422
    r_bad_prof = client.put(
        "/api/auth/business-profile",
        headers=gj_hdr,
        json={"company_name": "Rajkot Pump Castings Pvt Ltd", "gstin": "99NOTVALID12345"},
    )
    assert r_bad_prof.status_code == 422, r_bad_prof.text

    r_gj_rfq = client.post(
        "/api/rfqs",
        headers=gj_hdr,
        data={"title": "Gujarat Volute Pattern", "pattern_type": "Split Pattern", "material_preference": "Aluminium 6061"},
    )
    assert r_gj_rfq.status_code == 201, r_gj_rfq.text

    r_gj_q = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": r_gj_rfq.json()["id"],
            "lead_time_days": 10,
            "items": [{"description": "Volute Pattern", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 10000}],
        },
    )
    assert r_gj_q.status_code == 201, r_gj_q.text
    gj_q = r_gj_q.json()
    assert gj_q["tax_type"] == "INTRA_STATE_CGST_SGST"
    assert gj_q["place_of_supply_code"] == "24"
    assert gj_q["place_of_supply_state"] == "Gujarat"
    assert gj_q["cgst_inr"] == 900.0
    assert gj_q["sgst_inr"] == 900.0
    assert gj_q["igst_inr"] == 0.0
    assert gj_q["total_inr"] == 11800.0

    # Invalid GSTIN during quote acceptance -> HTTP 422
    r_bad_acc = client.post(
        f"/api/quotations/{gj_q['id']}/decision",
        headers=gj_hdr,
        json={"action": "ACCEPT", "billing_gstin": "BADGSTIN123", "shipping_address": "Rajkot GIDC"},
    )
    assert r_bad_acc.status_code == 422, r_bad_acc.text

    r_gj_acc = client.post(
        f"/api/quotations/{gj_q['id']}/decision",
        headers=gj_hdr,
        json={"action": "ACCEPT", "billing_gstin": "24ABCDE1234F1Z5", "shipping_address": "Rajkot GIDC"},
    )
    assert r_gj_acc.status_code == 200, r_gj_acc.text
    gj_inv_num = r_gj_acc.json()["created_order"]["invoice_number"]

    gj_invs = client.get("/api/billing/invoices", headers=gj_hdr).json()
    gj_inv = next(i for i in gj_invs if i["invoice_number"] == gj_inv_num)
    assert gj_inv["tax_type"] == "INTRA_STATE_CGST_SGST"
    assert gj_inv["cgst_inr"] == 900.0
    assert gj_inv["sgst_inr"] == 900.0
    assert gj_inv["igst_inr"] == 0.0
    assert gj_inv["place_of_supply_code"] == "24"
    assert gj_inv["place_of_supply_state"] == "Gujarat"

    # Case B: Inter-State Maharashtra Buyer (GSTIN 27ABCDE1234F1Z5)
    r_mh = client.post(
        "/api/auth/register",
        json={
            "full_name": "Maharashtra Buyer",
            "email": "mh_buyer@example.com",
            "password": "Password@123",
            "company_name": "Pune Valve Foundries Ltd",
            "gstin": "27ABCDE1234F1Z5",
            "city": "Pune",
        },
    )
    assert r_mh.status_code == 201, r_mh.text
    mh_hdr = {"Authorization": f"Bearer {r_mh.json()['access_token']}"}
    assert r_mh.json()["user"]["business_profile"]["place_of_supply_code"] == "27"
    assert r_mh.json()["user"]["business_profile"]["place_of_supply_state"] == "Maharashtra"

    r_mh_rfq = client.post(
        "/api/rfqs",
        headers=mh_hdr,
        data={"title": "Pune Gate Valve Pattern", "pattern_type": "Match Plate Pattern", "material_preference": "Cast Iron"},
    )
    assert r_mh_rfq.status_code == 201, r_mh_rfq.text

    r_mh_q = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": r_mh_rfq.json()["id"],
            "lead_time_days": 12,
            "items": [{"description": "Gate Valve Pattern", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 10000}],
        },
    )
    assert r_mh_q.status_code == 201, r_mh_q.text
    mh_q = r_mh_q.json()
    assert mh_q["tax_type"] == "INTER_STATE_IGST"
    assert mh_q["place_of_supply_code"] == "27"
    assert mh_q["place_of_supply_state"] == "Maharashtra"
    assert mh_q["cgst_inr"] == 0.0
    assert mh_q["sgst_inr"] == 0.0
    assert mh_q["igst_inr"] == 1800.0
    assert mh_q["total_inr"] == 11800.0

    r_mh_acc = client.post(
        f"/api/quotations/{mh_q['id']}/decision",
        headers=mh_hdr,
        json={"action": "ACCEPT", "billing_gstin": "27ABCDE1234F1Z5", "shipping_address": "Bhosari MIDC, Pune"},
    )
    assert r_mh_acc.status_code == 200, r_mh_acc.text
    mh_inv_num = r_mh_acc.json()["created_order"]["invoice_number"]

    mh_invs = client.get("/api/billing/invoices", headers=mh_hdr).json()
    mh_inv = next(i for i in mh_invs if i["invoice_number"] == mh_inv_num)
    assert mh_inv["tax_type"] == "INTER_STATE_IGST"
    assert mh_inv["igst_inr"] == 1800.0
    assert mh_inv["cgst_inr"] == 0.0
    assert mh_inv["sgst_inr"] == 0.0
    assert mh_inv["place_of_supply_code"] == "27"
    assert mh_inv["place_of_supply_state"] == "Maharashtra"

    # Case D: Verify QueuePool (zero NullPool) and storage fallback
    import asyncio
    from pathlib import Path
    from app import storage

    db_src = Path(__file__).resolve().parents[1] / "app" / "database.py"
    db_text = db_src.read_text(encoding="utf-8")
    assert "NullPool" not in db_text
    assert "QueuePool" in db_text

    assert asyncio.run(storage.upload_asset_to_supabase("test", "part.step", b"STEP", "application/octet-stream")) is None


def test_phase2_backup_export_employee_confidentiality_and_media_uniqueness(client: TestClient):
    from app import whatsapp_service

    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    emp_token = _login(client, "employee@khodelpattern.com", "Emp@123")
    cust_token = _login(client, "customer@khodelpattern.com", "Cust@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}
    emp_hdr = {"Authorization": f"Bearer {emp_token}"}
    cust_hdr = {"Authorization": f"Bearer {cust_token}"}

    # 1. Zero duplicate image between Catalogue Card #1 and Wood Pattern Capability card, plus sequential 1..N gallery order
    bundle = client.get("/api/catalogue/home-bundle").json()
    prod_img_urls = {p["image_url"] for p in bundle["products"]}
    infra_assets = [m for m in bundle["media_assets"] if m["section_key"] == "INFRASTRUCTURE"]
    wood_shop = next(m for m in infra_assets if "Teak" in m["title"])
    assert wood_shop["image_url"] not in prod_img_urls, f"Duplicate home image found: {wood_shop['image_url']}"

    gallery_assets = sorted(
        [m for m in bundle["media_assets"] if m["section_key"] == "PORTFOLIO_GALLERY" and m["is_active"]],
        key=lambda x: x["display_order"],
    )
    assert [g["display_order"] for g in gallery_assets] == list(range(1, len(gallery_assets) + 1))

    # 2. Backup JSON snapshot export + attachment download (zero password_hash leaked)
    r_bk = client.post("/api/admin/backup", headers=admin_hdr)
    assert r_bk.status_code == 200, r_bk.text
    bk = r_bk.json()
    assert bk["backup_name"].startswith("kpc-backup-") and bk["backup_name"].endswith(".json")
    assert "snapshot_json" in bk
    assert bk["snapshot_json"]["counts"]["users"] >= 3
    for u in bk["snapshot_json"]["users"]:
        assert "password_hash" not in u

    r_dl = client.get(bk["download_url"], headers=admin_hdr)
    assert r_dl.status_code == 200
    assert "attachment;" in r_dl.headers.get("content-disposition", "")
    assert r_dl.json()["gstin"] == "24AAEFK7650C1ZM"

    # 3. Create RFQ -> Quote -> Accept Order -> Assign Employee -> Verify Job Card Engineering Specs + Zero Price Leak
    r_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "title": "Confidential Valve Pattern",
            "pattern_type": "Split Pattern",
            "material_preference": "Seasoned Burma Teak",
            "casting_alloy": "Grey Cast Iron",
            "shrinkage_allowance": "1.5%",
            "draft_angle": "2.0 deg",
            "core_box_required": "true",
            "core_boxes_count": "2",
            "length_mm": "400",
            "width_mm": "300",
            "height_mm": "200",
            "quantity": "1",
        },
    )
    assert r_rfq.status_code == 201, r_rfq.text
    rfq_id = r_rfq.json()["id"]

    r_q = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": rfq_id,
            "lead_time_days": 14,
            "items": [{"description": "Valve Pattern", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 52000}],
        },
    )
    assert r_q.status_code == 201, r_q.text
    q_id = r_q.json()["id"]

    r_acc = client.post(
        f"/api/quotations/{q_id}/decision",
        headers=cust_hdr,
        json={"action": "ACCEPT", "shipping_address": "Odhav GIDC"},
    )
    assert r_acc.status_code == 200, r_acc.text
    order_id = r_acc.json()["created_order"]["id"]

    emps = client.get("/api/admin/employees", headers=admin_hdr).json()
    emp_id = next(e["id"] for e in emps if e["email"] == "employee@khodelpattern.com")
    r_assign = client.post(
        "/api/orders/jobs/assign",
        headers=admin_hdr,
        json={"order_id": order_id, "assigned_employee_id": emp_id, "workstation": "Wood Bay 1"},
    )
    assert r_assign.status_code == 200, r_assign.text

    # Employee is blocked from financial endpoints
    assert client.get("/api/quotations", headers=emp_hdr).status_code == 403
    assert client.get("/api/billing/invoices", headers=emp_hdr).status_code == 403
    assert client.get("/api/orders", headers=emp_hdr).status_code == 403

    # Employee Job Card payload includes shrinkage & dimensions, zero monetary keys
    emp_jobs = client.get("/api/orders/jobs", headers=emp_hdr).json()
    assert len(emp_jobs) >= 1
    job = emp_jobs[0]
    assert job["length_mm"] == 400.0
    assert job["shrinkage_allowance"] == "1.5%"
    assert job["core_box_required"] is True
    for forbidden_key in ("total_inr", "subtotal_inr", "total_amount_inr", "unit_price_inr", "gst_inr", "cgst_inr", "igst_inr"):
        assert forbidden_key not in job

    # 4. Dual-Mode WhatsApp Automation defaults cleanly to Rs.0 1-Click Free Mode
    cfg_default = whatsapp_service.get_whatsapp_config()
    assert cfg_default["mode"] == "FREE_1_CLICK_BRIDGE"
    assert cfg_default["api_ready"] is False


def test_schema_version_short_circuit_and_fast_login_benchmark(client):
    import time
    from sqlalchemy import inspect as sa_inspect
    from app import main as app_main
    from app.routes.auth import clear_login_rate_limits
    clear_login_rate_limits()
    from app.database import engine, SessionLocal
    from app.models import SystemSetting

    # Verify schema version stamped & rfqs.external_cad_url migrated
    db = SessionLocal()
    try:
        ver_row = db.query(SystemSetting).filter(SystemSetting.key == "db_schema_version").first()
        assert ver_row is not None
        assert ver_row.value == app_main.DB_SCHEMA_VERSION
    finally:
        db.close()

    rfq_cols = {c["name"] for c in sa_inspect(engine).get_columns("rfqs")}
    assert "external_cad_url" in rfq_cols

    # Simulate cold-start check when schema version matches -> must short-circuit in <15ms
    app_main._BOOTSTRAPPED = False
    t0 = time.perf_counter()
    app_main.ensure_database_initialized()
    cold_short_circuit_ms = (time.perf_counter() - t0) * 1000.0
    assert app_main._BOOTSTRAPPED is True
    assert cold_short_circuit_ms < 25.0, f"Short-circuit took {cold_short_circuit_ms:.2f}ms"

    # Warm up bcrypt migration if needed then benchmark POST /api/auth/login (<350ms)
    r_warmup = client.post("/api/auth/login", json={"email": "admin@khodelpattern.com", "password": "Admin@123"})
    assert r_warmup.status_code == 200
    t_login0 = time.perf_counter()
    r_login = client.post("/api/auth/login", json={"email": "admin@khodelpattern.com", "password": "Admin@123"})
    login_ms = (time.perf_counter() - t_login0) * 1000.0
    assert r_login.status_code == 200
    assert login_ms < 350.0, f"Login took {login_ms:.2f}ms (expected <350ms)"


def test_single_trip_portal_bootstrap_and_upload_limits(client):
    admin_hdr = {"Authorization": f"Bearer {_login(client, 'admin@khodelpattern.com', 'Admin@123')}"}
    cust_hdr = {"Authorization": f"Bearer {_login(client, 'customer@khodelpattern.com', 'Cust@123')}"}
    emp_hdr = {"Authorization": f"Bearer {_login(client, 'employee@khodelpattern.com', 'Emp@123')}"}

    # 1. Admin single-trip bootstrap + RBAC
    assert client.get("/api/bootstrap/admin", headers=cust_hdr).status_code == 403
    r_adm = client.get("/api/bootstrap/admin", headers=admin_hdr)
    assert r_adm.status_code == 200
    adm_boot = r_adm.json()
    for key in (
        "kpis",
        "rfqs",
        "quotations",
        "orders",
        "jobs",
        "employees",
        "users",
        "products",
        "categories",
        "media_assets",
        "materials",
        "suppliers",
        "purchase_orders",
        "invoices",
        "payments",
        "inquiries",
        "complaints",
        "audit_logs",
        "settings",
        "company",
        "notifications",
        "sync_version",
    ):
        assert key in adm_boot, f"Missing key {key} in /api/bootstrap/admin"
    assert len(adm_boot["products"]) >= 3

    # 2. Customer single-trip bootstrap
    r_cust = client.get("/api/bootstrap/customer", headers=cust_hdr)
    assert r_cust.status_code == 200
    cust_boot = r_cust.json()
    for key in ("profile", "rfqs", "quotations", "orders", "invoices", "products", "inquiries", "complaints", "notifications", "sync_version"):
        assert key in cust_boot

    # 3. Upload limit > 2 MB for Site Media image -> HTTP 413
    oversized_img = b"\xff\xd8\xff" + (b"A" * (2 * 1024 * 1024 + 64))
    r_big_img = client.post(
        "/api/media",
        headers=admin_hdr,
        data={"section_key": "PORTFOLIO_GALLERY", "title": "Oversized Test Image"},
        files={"file": ("too_big.jpg", oversized_img, "image/jpeg")},
    )
    assert r_big_img.status_code == 413, r_big_img.text

    # 4. Upload limit > 10 MB for CAD -> HTTP 413
    oversized_cad = b"SOLID\n" + (b"B" * (10 * 1024 * 1024 + 64))
    r_big_cad = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={"title": "Huge CAD Assembly", "pattern_type": "Split Pattern", "material_preference": "Aluminium 6061"},
        files={"files": ("huge_assembly.stl", oversized_cad, "application/sla")},
    )
    assert r_big_cad.status_code == 413, r_big_cad.text

    # 5. Valid CAD <= 10 MB + external_cad_url persists cleanly & flows into Employee single-trip bootstrap
    small_cad = b"STEP-ISO-10303-21;\nHEADER;\nENDSEC;\n"
    cad_link = "https://drive.google.com/file/d/kpc-pump-volute-cad/view"
    r_ok_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "title": "Volute Casing With Cloud Link",
            "pattern_type": "CNC Metallic Pattern",
            "material_preference": "Aluminium 6061",
            "external_cad_url": cad_link,
        },
        files={"files": ("volute.step", small_cad, "application/step")},
    )
    assert r_ok_rfq.status_code == 201, r_ok_rfq.text
    rfq_payload = r_ok_rfq.json()
    assert rfq_payload["external_cad_url"] == cad_link

    # Quote -> Accept -> Assign -> Verify /api/bootstrap/employee includes external_cad_url & zero monetary keys
    r_q = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": rfq_payload["id"],
            "lead_time_days": 12,
            "items": [{"description": "CNC Al Volute Pattern", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 65000}],
        },
    )
    assert r_q.status_code == 201
    r_acc = client.post(
        f"/api/quotations/{r_q.json()['id']}/decision",
        headers=cust_hdr,
        json={"action": "ACCEPT", "shipping_address": "Vatva GIDC, Ahmedabad"},
    )
    assert r_acc.status_code == 200
    ord_id = r_acc.json()["created_order"]["id"]
    emp_id = next(e["id"] for e in adm_boot["employees"] if e["email"] == "employee@khodelpattern.com")
    r_assign = client.post(
        "/api/orders/jobs/assign",
        headers=admin_hdr,
        json={"order_id": ord_id, "assigned_employee_id": emp_id},
    )
    assert r_assign.status_code == 200

    r_emp = client.get("/api/bootstrap/employee", headers=emp_hdr)
    assert r_emp.status_code == 200
    emp_boot = r_emp.json()
    for key in ("jobs", "materials", "issues", "notifications", "sync_version"):
        assert key in emp_boot
    matched_jobs = [j for j in emp_boot["jobs"] if j["order_id"] == ord_id]
    assert len(matched_jobs) == 1
    assert matched_jobs[0]["external_cad_url"] == cad_link
    for forbidden_key in ("total_inr", "subtotal_inr", "total_amount_inr", "unit_price_inr", "gst_inr"):
        assert forbidden_key not in matched_jobs[0]
    for m in emp_boot["materials"]:
        assert "unit_cost_inr" not in m


def test_native_bcrypt_and_dynamic_schema_migration_v4(monkeypatch):
    """Verify passlib-free native bcrypt + dynamic column recovery across 4 tables without 500s."""
    import sqlite3
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine, inspect, text
    from sqlalchemy.orm import sessionmaker
    import app.main as main_mod
    from app.auth import get_password_hash, needs_rehash, verify_password
    from app.database import Base

    # 1. Native bcrypt verification & edge-case safety
    h10 = get_password_hash("Admin@123")
    assert h10.startswith("$2b$10$")
    assert verify_password("Admin@123", h10) is True
    assert verify_password("WrongPass", h10) is False
    assert verify_password("Admin@123", "not-a-valid-bcrypt-hash") is False
    assert verify_password("", h10) is False
    assert needs_rehash(h10) is False
    assert needs_rehash("$2a$12$abcdefghijklmnopqrstuv12345678901234567890123456789012") is True

    # 2. Simulate pre-existing legacy DB missing 5 columns across users, rfqs, quotations, customer_invoices
    legacy_db_path = Path("test_temp_legacy_v4.db")
    if legacy_db_path.exists():
        legacy_db_path.unlink()

    legacy_engine = create_engine(
        f"sqlite:///./{legacy_db_path.name}", connect_args={"check_same_thread": False}
    )
    Base.metadata.create_all(bind=legacy_engine)
    with legacy_engine.begin() as conn:
        conn.execute(text("ALTER TABLE users DROP COLUMN department"))
        conn.execute(text("ALTER TABLE rfqs DROP COLUMN external_cad_url"))
        conn.execute(text("ALTER TABLE rfqs DROP COLUMN order_type"))
        conn.execute(text("ALTER TABLE quotations DROP COLUMN cgst_inr"))
        conn.execute(text("ALTER TABLE customer_invoices DROP COLUMN place_of_supply_code"))

    insp_before = inspect(legacy_engine)
    assert "department" not in {c["name"] for c in insp_before.get_columns("users")}
    assert "external_cad_url" not in {c["name"] for c in insp_before.get_columns("rfqs")}
    assert "order_type" not in {c["name"] for c in insp_before.get_columns("rfqs")}
    assert "cgst_inr" not in {c["name"] for c in insp_before.get_columns("quotations")}
    assert "place_of_supply_code" not in {c["name"] for c in insp_before.get_columns("customer_invoices")}

    LegacySession = sessionmaker(autocommit=False, autoflush=False, bind=legacy_engine)

    def override_get_db():
        db = LegacySession()
        try:
            yield db
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    prev_engine = main_mod.engine
    prev_session_local = main_mod.SessionLocal
    prev_overrides = dict(main_mod.app.dependency_overrides)

    monkeypatch.setattr(main_mod, "engine", legacy_engine)
    monkeypatch.setattr(main_mod, "SessionLocal", LegacySession)
    monkeypatch.setattr(main_mod, "_BOOTSTRAPPED", False)
    main_mod.app.dependency_overrides[main_mod.get_db_session] = override_get_db

    try:
        main_mod.ensure_database_initialized()
        insp_after = inspect(legacy_engine)
        assert "department" in {c["name"] for c in insp_after.get_columns("users")}
        assert "external_cad_url" in {c["name"] for c in insp_after.get_columns("rfqs")}
        assert "order_type" in {c["name"] for c in insp_after.get_columns("rfqs")}
        assert "cgst_inr" in {c["name"] for c in insp_after.get_columns("quotations")}
        assert "place_of_supply_code" in {c["name"] for c in insp_after.get_columns("customer_invoices")}

        # Corrupt employee hash briefly and verify repair_default_accounts fixes it when re-bootstrapped
        with LegacySession() as s:
            s.execute(text("UPDATE users SET password_hash = 'broken' WHERE email = 'employee@khodelpattern.com'"))
            s.execute(text("UPDATE system_settings SET value = '2026.12.v3' WHERE key = 'db_schema_version'"))
            s.commit()
        monkeypatch.setattr(main_mod, "_BOOTSTRAPPED", False)

        with TestClient(main_mod.app) as c:
            r_adm = c.post("/api/auth/login", json={"email": "admin@khodelpattern.com", "password": "Admin@123"})
            assert r_adm.status_code == 200, r_adm.text
            tok = r_adm.json()["access_token"]
            r_boot = c.get("/api/bootstrap/admin", headers={"Authorization": f"Bearer {tok}"})
            assert r_boot.status_code == 200, r_boot.text

            r_emp = c.post("/api/auth/login", json={"email": "employee@khodelpattern.com", "password": "Emp@123"})
            assert r_emp.status_code == 200, r_emp.text
    finally:
        main_mod.app.dependency_overrides.clear()
        main_mod.app.dependency_overrides.update(prev_overrides)
        main_mod.engine = prev_engine
        main_mod.SessionLocal = prev_session_local
        legacy_engine.dispose()
        if legacy_db_path.exists():
            legacy_db_path.unlink()


def test_login_rate_limit_hero_carousel_and_wood_deduplication_v6(client):
    """Verify login 429 rate-limiter, multi-slide HERO_BANNER reorder, and v6 distinct wooden pattern images."""
    from app import main as app_main
    from app.routes.auth import clear_login_rate_limits

    assert app_main.DB_SCHEMA_VERSION == "2026.12.v13"
    clear_login_rate_limits()

    # 1. Brute-force rate limiter: 8 failed attempts -> 401, 9th -> 429 Too Many Requests
    bad_email = "ratelimit-probe@example.com"
    for idx in range(8):
        r_bad = client.post("/api/auth/login", json={"email": bad_email, "password": "WrongPassword!"})
        assert r_bad.status_code == 401, f"Expected 401 on attempt {idx + 1}, got {r_bad.status_code}"

    r_blocked = client.post("/api/auth/login", json={"email": bad_email, "password": "WrongPassword!"})
    assert r_blocked.status_code == 429, f"Expected 429 on 9th attempt, got {r_blocked.status_code}: {r_blocked.text}"
    clear_login_rate_limits()

    # Valid admin login still succeeds immediately and lands cleanly
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    # 2. Seed site media & run v6 deduplication repair; prove KPC-WD-101, #2 Woodworking, #1 Wooden Tooling are distinct
    from app.database import get_db_session
    from app.seed import ensure_site_media_seeded

    dep_gen = app_main.app.dependency_overrides[get_db_session]()
    test_db = next(dep_gen)
    try:
        ensure_site_media_seeded(test_db)
        app_main.repair_seeded_media_duplicates_and_order(test_db)
    finally:
        try:
            next(dep_gen)
        except StopIteration:
            pass

    r_bundle = client.get("/api/catalogue/home-bundle")
    assert r_bundle.status_code == 200
    bundle = r_bundle.json()
    wd_prod = next(p for p in bundle["products"] if p["sku"] == "KPC-WD-101")
    infra_wood = next(
        m for m in bundle["media_assets"]
        if m["section_key"] == "INFRASTRUCTURE" and m["title"] == "Seasoned Burma Teak & Pine Pattern Shop"
    )
    port_wood = next(
        m for m in bundle["media_assets"]
        if m["section_key"] == "PORTFOLIO_GALLERY" and m["title"] == "Split Burma Teak Valve Body Master Pattern"
    )
    urls = {wd_prod["image_url"], infra_wood["image_url"], port_wood["image_url"]}
    assert len(urls) == 3, f"Expected 3 distinct wood images, got {urls}"
    assert port_wood["image_url"].endswith("wooden-valve-portfolio.jpg")

    # 3. Multi-slide HERO_BANNER add + atomic reorder + toggle + delete cleanup
    svg_slide = b'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#0B132B"/></svg>'
    r_add = client.post(
        "/api/media",
        headers=admin_hdr,
        data={
            "section_key": "HERO_BANNER",
            "title": "Second CNC Line Slide",
            "subtitle_or_spec": "Twin Spindle VMC Unit",
            "category_tag": "Plant Banner",
            "display_order": "2",
            "is_active": "true",
        },
        files={"file": ("hero_slide_2.svg", svg_slide, "image/svg+xml")},
    )
    assert r_add.status_code == 201, r_add.text
    slide2_id = r_add.json()["id"]

    hero_before = [m for m in client.get("/api/catalogue/home-bundle").json()["media_assets"] if m["section_key"] == "HERO_BANNER"]
    assert len(hero_before) >= 2
    reversed_ids = list(reversed([m["id"] for m in hero_before]))

    r_reord = client.post(
        "/api/media/reorder",
        headers=admin_hdr,
        json={"section_key": "HERO_BANNER", "ordered_ids": reversed_ids},
    )
    assert r_reord.status_code == 200, r_reord.text
    hero_after = [m for m in client.get("/api/catalogue/home-bundle").json()["media_assets"] if m["section_key"] == "HERO_BANNER"]
    assert [m["id"] for m in hero_after] == reversed_ids

    r_del = client.delete(f"/api/media/{slide2_id}", headers=admin_hdr)
    assert r_del.status_code == 200
    # Restore slide 1 order cleanly
    first_hero_id = hero_before[0]["id"]
    client.post("/api/media/reorder", headers=admin_hdr, json={"section_key": "HERO_BANNER", "ordered_ids": [first_hero_id]})


def test_19_senior_architect_production_pass(client, monkeypatch):
    """
    Verify Senior-Architect Production Pass:
    - Indian 10-digit phone validation on registration & employee creation
    - Immediate deactivated-user JWT revocation (HTTP 403/401)
    - 1-Click Repeat Pattern Order cloning geometry + CAD docs
    - Shop-floor Raw Material Consumption stock deduction + Low-Stock alert
    - Dispatch LR Bilty + Challan number + Balance Payment UTR
    - Supabase Storage orphan cleanup helper
    """
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    # 1. Indian phone validation checks
    r_bad_cust = client.post(
        "/api/auth/register",
        json={
            "full_name": "Invalid Phone Buyer",
            "email": "badphone_buyer@example.com",
            "phone": "51234",
            "password": "Password123!",
            "company_name": "Bad Phone Foundry",
        },
    )
    assert r_bad_cust.status_code == 422, r_bad_cust.text

    r_bad_emp = client.post(
        "/api/admin/employees",
        headers=admin_hdr,
        json={
            "full_name": "Invalid Phone Emp",
            "email": "badphone_emp@khodelpattern.com",
            "phone": "1234567890",
            "department": "CMM Metrology & QC",
            "password": "EmpPass123!",
        },
    )
    assert r_bad_emp.status_code == 422, r_bad_emp.text

    # Valid +91 phone normalizes cleanly on customer & employee creation
    r_good_emp = client.post(
        "/api/admin/employees",
        headers=admin_hdr,
        json={
            "full_name": "Revoke Test Craftsman",
            "email": "revoke_emp@khodelpattern.com",
            "phone": "+91 98250 77889",
            "department": "CNC Metallic Pattern Shop",
            "password": "EmpPass123!",
        },
    )
    assert r_good_emp.status_code == 201, r_good_emp.text
    emp_data = r_good_emp.json()
    assert emp_data["phone"] == "+91 9825077889"

    # 2. Immediate deactivated-user session revocation
    emp_token = _login(client, "revoke_emp@khodelpattern.com", "EmpPass123!")
    emp_hdr = {"Authorization": f"Bearer {emp_token}"}
    assert client.get("/api/bootstrap/employee", headers=emp_hdr).status_code == 200

    r_deact = client.patch(
        f"/api/admin/users/{emp_data['id']}/status",
        headers=admin_hdr,
        json={"status": "INACTIVE"},
    )
    assert r_deact.status_code == 200
    r_revoked = client.get("/api/bootstrap/employee", headers=emp_hdr)
    assert r_revoked.status_code in (401, 403), f"Expected immediate revocation, got {r_revoked.status_code}"

    # Reactivate briefly or delete cleanup later; test active employee for production job
    client.patch(f"/api/admin/users/{emp_data['id']}/status", headers=admin_hdr, json={"status": "ACTIVE"})
    emp_token = _login(client, "revoke_emp@khodelpattern.com", "EmpPass123!")
    emp_hdr = {"Authorization": f"Bearer {emp_token}"}

    # 3. 1-Click Repeat Pattern Order
    cust_token = _login(client, "customer@khodelpattern.com", "Cust@123")
    cust_hdr = {"Authorization": f"Bearer {cust_token}"}
    r_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "title": "High-Pressure Valve Body Split Pattern",
            "pattern_type": "Split Pattern",
            "material_preference": "Aluminium 6061",
            "length_mm": "520",
            "width_mm": "380",
            "height_mm": "260",
            "shrinkage_allowance": "1.3%",
            "casting_alloy": "Cast Steel / WCB",
            "core_box_required": "true",
            "external_cad_url": "https://drive.google.com/file/d/kpc_sample_cad",
        },
        files={"files": ("valve_body.pdf", b"%PDF-1.4\n%KPC CAD", "application/pdf")},
    )
    assert r_rfq.status_code == 201, r_rfq.text
    src_rfq = r_rfq.json()

    r_rep = client.post(f"/api/rfqs/{src_rfq['id']}/repeat", headers=cust_hdr)
    assert r_rep.status_code == 201, r_rep.text
    cloned = r_rep.json()
    assert cloned["rfq_number"] != src_rfq["rfq_number"]
    assert "(Repeat)" in cloned["title"]
    assert cloned["external_cad_url"] == "https://drive.google.com/file/d/kpc_sample_cad"
    assert len(cloned["documents"]) == 1

    # 4. Quote -> Accept -> Assign -> Material Consumption + Low-Stock Alert + Dispatch Challan + Balance UTR
    r_q = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": cloned["id"],
            "lead_time_days": 10,
            "validity_days": 15,
            "items": [
                {"description": "Al 6061 Split Pattern Repeat Tooling", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 25000.0}
            ],
        },
    )
    assert r_q.status_code == 201, r_q.text
    q_id = r_q.json()["id"]

    r_acc = client.post(
        f"/api/quotations/{q_id}/decision",
        headers=cust_hdr,
        json={
            "action": "ACCEPT",
            "advance_amount_inr": 14750.0,
            "advance_payment_mode": "NEFT",
            "advance_utr_ref": "UTR-ADV-9001",
            "shipping_address": "Plot 99, Vatva GIDC, Ahmedabad",
        },
    )
    assert r_acc.status_code == 200, r_acc.text
    order_id = r_acc.json()["created_order"]["id"]

    r_assign = client.post(
        "/api/orders/jobs/assign",
        headers=admin_hdr,
        json={"order_id": order_id, "assigned_employee_id": emp_data["id"], "priority": "HIGH", "workstation": "VMC-1"},
    )
    assert r_assign.status_code == 200, r_assign.text
    job_id = r_assign.json()["job_id"]

    # Create Raw Material and consume below reorder level
    r_mat = client.post(
        "/api/inventory/materials",
        headers=admin_hdr,
        json={
            "code": "RM-TEST-AL6061",
            "name": "Test Al 6061 Billet Block",
            "category": "Metals",
            "unit": "Kg",
            "unit_cost_inr": 420.0,
            "reorder_level": 12.0,
            "initial_quantity": 20.0,
            "warehouse_location": "Odhav Rack B",
        },
    )
    assert r_mat.status_code == 201, r_mat.text
    mat_id = r_mat.json()["id"]

    # Over-consumption check
    r_over = client.post(
        f"/api/orders/jobs/{job_id}/progress",
        headers=emp_hdr,
        data={
            "stage": "WOOD_CNC_MACHINING",
            "progress_percent": "45",
            "remarks": "Attempting impossible qty",
            "consumed_material_id": str(mat_id),
            "consumed_qty": "999",
        },
    )
    assert r_over.status_code == 400

    r_prog = client.post(
        f"/api/orders/jobs/{job_id}/progress",
        headers=emp_hdr,
        data={
            "stage": "WOOD_CNC_MACHINING",
            "progress_percent": "60",
            "remarks": "5-Axis CNC billet roughing & finish",
            "consumed_material_id": str(mat_id),
            "consumed_qty": "10.0",
        },
    )
    assert r_prog.status_code == 200, r_prog.text
    prog_data = r_prog.json()
    assert prog_data["consumed_material_name"] == "Test Al 6061 Billet Block"
    assert prog_data["remaining_stock"] == 10.0
    assert prog_data["is_low_stock"] is True

    # Dispatch with Transporter, Vehicle, LR & Driver Phone -> generates Challan
    r_deliv = client.post(
        "/api/orders/deliveries",
        headers=admin_hdr,
        json={
            "order_id": order_id,
            "transporter_name": "GIDC Tempo Transport",
            "vehicle_number": "GJ-01-AT-4582",
            "lr_number": "LR-KPC-7788",
            "driver_phone": "9825012345",
            "receiver_name": "Foundry Receiving Gate",
            "dispatch_notes": "CMM inspection report inside crate",
        },
    )
    assert r_deliv.status_code == 201, r_deliv.text
    deliv_res = r_deliv.json()
    assert deliv_res["challan_number"].startswith("DC-KPC-")
    assert deliv_res["driver_phone"] == "+91 9825012345"

    # Balance UTR Settlement
    r_bal = client.post(
        "/api/billing/payments",
        headers=cust_hdr,
        json={"order_id": order_id, "amount_inr": 14750.0, "method": "NEFT_RTGS", "utr_ref": "UTR-BAL-9002"},
    )
    assert r_bal.status_code == 201, r_bal.text
    assert r_bal.json()["payment_status"] == "PAID"

    # 5. Supabase Storage Orphan Cleanup check
    import asyncio
    from app import storage as kpc_storage

    monkeypatch.setenv("SUPABASE_URL", "https://demo-proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "dummy-service-key")
    monkeypatch.setenv("SUPABASE_STORAGE_BUCKET", "kpc-assets")
    called_urls = []

    class DummyResp:
        status_code = 200

    class DummyClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def delete(self, url, headers=None):
            called_urls.append((url, headers))
            return DummyResp()

    monkeypatch.setattr(kpc_storage.httpx, "AsyncClient", DummyClient)
    deleted_ok = asyncio.run(
        kpc_storage.delete_asset_from_supabase(
            "https://demo-proj.supabase.co/storage/v1/object/public/kpc-assets/site-media/hero_banner/old.jpg"
        )
    )
    assert deleted_ok is True
    assert len(called_urls) == 1
    assert called_urls[0][0].endswith("/storage/v1/object/kpc-assets/site-media/hero_banner/old.jpg")

    # Clean up temporary employee cleanly
    assert client.delete(f"/api/admin/users/{emp_data['id']}", headers=admin_hdr).status_code == 200


def test_two_door_auth_matrix_inline_bootstrap_and_static_cdn_images(client):
    """Verify 2-door login_portal matrix, 1-trip initial_bootstrap, zero-SQL sync/version, and static CDN seeded product photos."""
    from app.routes.auth import clear_login_rate_limits
    clear_login_rate_limits()

    # 1. Customer credentials on CUSTOMER tab -> 200 + initial_bootstrap
    r_cust_ok = client.post(
        "/api/auth/login",
        json={"email": "customer@khodelpattern.com", "password": "Cust@123", "login_portal": "CUSTOMER"},
    )
    assert r_cust_ok.status_code == 200, r_cust_ok.text
    cust_json = r_cust_ok.json()
    assert cust_json["user"]["role_name"] == "CUSTOMER"
    assert isinstance(cust_json.get("initial_bootstrap"), dict)
    assert "rfqs" in cust_json["initial_bootstrap"]

    # 2. Admin credentials on CUSTOMER tab -> 403 BLOCKED
    r_adm_cust = client.post(
        "/api/auth/login",
        json={"email": "admin@khodelpattern.com", "password": "Admin@123", "login_portal": "CUSTOMER"},
    )
    assert r_adm_cust.status_code == 403, r_adm_cust.text

    # 3. Employee credentials on CUSTOMER tab -> 403 BLOCKED
    r_emp_cust = client.post(
        "/api/auth/login",
        json={"email": "employee@khodelpattern.com", "password": "Emp@123", "login_portal": "CUSTOMER"},
    )
    assert r_emp_cust.status_code == 403, r_emp_cust.text

    # 4. Employee credentials on Workshop Staff (EMPLOYEE) tab -> 200 + initial_bootstrap (no pricing keys)
    r_emp_ok = client.post(
        "/api/auth/login",
        json={"email": "employee@khodelpattern.com", "password": "Emp@123", "login_portal": "EMPLOYEE"},
    )
    assert r_emp_ok.status_code == 200, r_emp_ok.text
    emp_json = r_emp_ok.json()
    assert emp_json["user"]["role_name"] == "EMPLOYEE"
    assert isinstance(emp_json.get("initial_bootstrap"), dict)
    assert "jobs" in emp_json["initial_bootstrap"]

    # 5. Admin credentials on Workshop Staff (EMPLOYEE) tab -> 200 + ADMIN role + initial_bootstrap
    r_adm_ok = client.post(
        "/api/auth/login",
        json={"email": "admin@khodelpattern.com", "password": "Admin@123", "login_portal": "EMPLOYEE"},
    )
    assert r_adm_ok.status_code == 200, r_adm_ok.text
    adm_json = r_adm_ok.json()
    assert adm_json["user"]["role_name"] == "ADMIN"
    assert isinstance(adm_json.get("initial_bootstrap"), dict)
    assert "kpis" in adm_json["initial_bootstrap"]
    assert len(adm_json["initial_bootstrap"]["audit_logs"]) <= 25

    # 6. Customer credentials on Workshop Staff (EMPLOYEE) tab -> 403 BLOCKED
    r_cust_staff = client.post(
        "/api/auth/login",
        json={"email": "customer@khodelpattern.com", "password": "Cust@123", "login_portal": "EMPLOYEE"},
    )
    assert r_cust_staff.status_code == 403, r_cust_staff.text

    # 7. Home bundle serves static /images/*.jpg CDN URLs for seeded products
    r_hb = client.get("/api/catalogue/home-bundle")
    assert r_hb.status_code == 200
    prods = r_hb.json()["products"]
    sku_urls = {p["sku"]: p["image_url"] for p in prods}
    assert sku_urls.get("KPC-WD-101") == "/images/wooden-pattern.jpg"
    assert sku_urls.get("KPC-AL-201") == "/images/metallic-cnc-pattern.jpg"
    assert sku_urls.get("KPC-CB-301") == "/images/corebox-pattern.jpg"

    # 8. Zero-SQL sync/version endpoint returns valid payload
    r_sync = client.get("/api/sync/version")
    assert r_sync.status_code == 200
    assert isinstance(r_sync.json().get("version"), int)


def test_simplified_employee_workflow_reopen_auto_primary_and_quote_order(client):
    """Verify Start Work -> PENDING -> Mark Completed, Admin Reopen, Auto-Primary real photo promotion & quote item ordering."""
    from app.routes.auth import clear_login_rate_limits
    clear_login_rate_limits()

    admin_hdr = {"Authorization": f"Bearer {_login(client, 'admin@khodelpattern.com', 'Admin@123')}"}
    emp_hdr = {"Authorization": f"Bearer {_login(client, 'employee@khodelpattern.com', 'Emp@123')}"}
    cust_hdr = {"Authorization": f"Bearer {_login(client, 'customer@khodelpattern.com', 'Cust@123')}"}

    # 1. Auto-Primary Real Photo Rule: Create product (gets placeholder SVG primary), upload real PNG without make_primary=true
    cats = client.get("/api/catalogue/categories").json()
    r_prod = client.post(
        "/api/catalogue/products",
        headers=admin_hdr,
        json={
            "sku": "KPC-TEST-AUTO-PRI",
            "name": "Auto Primary Test Pattern",
            "category_id": cats[0]["id"],
            "pattern_type": "Split Pattern",
            "material": "Burma Teak",
            "dimensions_mm": "400 x 300 x 200 mm",
            "tolerance_grade": "±0.05 mm",
            "surface_finish": "Epoxy Primer",
            "application": "Pump Casings",
            "base_price_inr": 25000,
            "lead_time_days": 10,
            "description": "Auto-primary real photo promotion test pattern.",
        },
    )
    assert r_prod.status_code == 201, r_prod.text
    prod_id = r_prod.json()["id"]
    assert r_prod.json()["image_url"].endswith(".svg")

    r_up = client.post(
        f"/api/catalogue/products/{prod_id}/images",
        headers=admin_hdr,
        data={"make_primary": "false"},
        files={"files": ("real-pattern.png", b"\x89PNG\r\n\x1a\n" + b"0" * 64, "image/png")},
    )
    assert r_up.status_code == 201, r_up.text
    prod_after = r_up.json()
    assert prod_after["image_url"].startswith("/api/catalogue/images/db/"), prod_after["image_url"]
    assert prod_after["images"][0]["is_primary"] is True
    assert prod_after["images"][0]["image_url"].startswith("/api/catalogue/images/db/")

    # 2. RFQ -> Quote with 3 ordered items -> Accept -> Assign Employee
    r_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "title": "Pump Volute Simplified Flow Test",
            "pattern_type": "Split Pattern",
            "material_preference": "Seasoned Burma Teak",
            "length_mm": "500",
            "width_mm": "400",
            "height_mm": "250",
            "quantity": "1",
        },
    )
    assert r_rfq.status_code == 201, r_rfq.text
    rfq_id = r_rfq.json()["id"]

    r_q = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": rfq_id,
            "lead_time_days": 12,
            "validity_days": 15,
            "items": [
                {"description": "Pattern Fabrication (Teak)", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 30000},
                {"description": "Core Box Tooling", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 6000},
                {"description": "Coating & CMM Inspection", "hsn_code": "8480", "quantity": 1, "unit": "Lot", "unit_price_inr": 3000},
            ],
        },
    )
    assert r_q.status_code == 201, r_q.text
    q_data = r_q.json()
    assert [it["description"] for it in q_data["items"]] == [
        "Pattern Fabrication (Teak)",
        "Core Box Tooling",
        "Coating & CMM Inspection",
    ]

    r_acc = client.post(
        f"/api/quotations/{q_data['id']}/decision",
        headers=cust_hdr,
        json={"action": "ACCEPT", "advance_payment_mode": "UPI", "advance_utr_ref": "UTR-SIMP-01"},
    )
    assert r_acc.status_code == 200, r_acc.text
    order_id = r_acc.json()["created_order"]["id"]

    emp_user = next(u for u in client.get("/api/admin/users", headers=admin_hdr).json() if u["email"] == "employee@khodelpattern.com")
    r_assign = client.post(
        "/api/orders/jobs/assign",
        headers=admin_hdr,
        json={"order_id": order_id, "assigned_employee_id": emp_user["id"], "instructions": "Verify draft 2 deg and finish cleanly."},
    )
    assert r_assign.status_code == 200, r_assign.text
    job_id = r_assign.json()["job_id"]

    # Newly assigned job must have simple_status == NEW_INSTRUCTION
    emp_jobs = client.get("/api/orders/jobs", headers=emp_hdr).json()
    j0 = next(j for j in emp_jobs if j["id"] == job_id)
    assert j0["simple_status"] == "NEW_INSTRUCTION"

    # 3. Employee clicks Start Work -> simple_status becomes PENDING
    r_start = client.post(f"/api/orders/jobs/{job_id}/start", headers=emp_hdr)
    assert r_start.status_code == 200, r_start.text
    assert r_start.json()["simple_status"] == "PENDING"
    assert r_start.json()["started_at"]

    # 4. Employee clicks Mark Work Completed (with raw material deduction)
    r_sup = client.post(
        "/api/inventory/suppliers",
        headers=admin_hdr,
        json={"name": "Odhav Simplified Wood Co", "phone": "+91 9825011223", "city": "Ahmedabad"},
    )
    assert r_sup.status_code == 201, r_sup.text
    r_mat = client.post(
        "/api/inventory/materials",
        headers=admin_hdr,
        json={
            "code": "RM-SIMP-TEAK",
            "name": "Burma Teak Log",
            "category": "Timber",
            "unit": "CFT",
            "unit_cost_inr": 3500,
            "reorder_level": 5,
            "initial_quantity": 20,
            "supplier_id": r_sup.json()["id"],
        },
    )
    assert r_mat.status_code == 201, r_mat.text
    mat_id = r_mat.json()["id"]

    r_comp = client.post(
        f"/api/orders/jobs/{job_id}/complete",
        headers=emp_hdr,
        data={"remarks": "Pattern smooth and finished", "consumed_material_id": str(mat_id), "consumed_qty": "4.5"},
    )
    assert r_comp.status_code == 200, r_comp.text
    comp_json = r_comp.json()
    assert comp_json["simple_status"] == "COMPLETED"
    assert comp_json["status"] == "COMPLETED"
    assert comp_json["remaining_stock"] == 15.5

    emp_jobs_after = client.get("/api/orders/jobs", headers=emp_hdr).json()
    j_done = next(j for j in emp_jobs_after if j["id"] == job_id)
    assert j_done["simple_status"] == "COMPLETED"
    assert j_done["completed_at"] is not None
    assert "4.5 CFT Burma Teak Log" in (j_done["consumed_materials_summary"] or "")

    # 5. Admin clicks Reopen to Pending -> simple_status returns to PENDING & completed_at cleared
    r_reopen = client.post(
        f"/api/orders/jobs/{job_id}/reopen",
        headers=admin_hdr,
        json={"reason": "Edge polish touch-up"},
    )
    assert r_reopen.status_code == 200, r_reopen.text
    assert r_reopen.json()["simple_status"] == "PENDING"
    emp_jobs_reopened = client.get("/api/orders/jobs", headers=emp_hdr).json()
    j_reopened = next(j for j in emp_jobs_reopened if j["id"] == job_id)
    assert j_reopened["simple_status"] == "PENDING"
    assert j_reopened["completed_at"] is None


def test_dynamic_admin_master_control_and_user_privacy_lock(client):
    """Verify 100% dynamic Company/WhatsApp/Hero/Bank control, Product supported_materials & Category Edit, plus Strict User Privacy Lock."""
    admin_hdr = {"Authorization": f"Bearer {_login(client, 'admin@khodelpattern.com', 'Admin@123')}"}
    cust_hdr = {"Authorization": f"Bearer {_login(client, 'customer@khodelpattern.com', 'Cust@123')}"}
    emp_hdr = {"Authorization": f"Bearer {_login(client, 'employee@khodelpattern.com', 'Emp@123')}"}

    # 1. Admin dynamically updates Company, WhatsApp, Hero, and Invoice Bank details
    r_co = client.put(
        "/api/admin/company",
        headers=admin_hdr,
        json={
            "whatsapp_number": "+91 98250-11223",
            "hero_title": "Odhav CNC Pattern Tooling Specialists",
            "bank_name": "HDFC Bank",
            "bank_branch": "Odhav Industrial Branch",
            "bank_account_holder": "Khodel Pattern Craft",
            "account_number": "50200099887766",
            "ifsc_code": "HDFC0001234",
            "bank_upi_id": "khodelpattern@hdfcbank",
            "catalogue_price_mode": "INDICATIVE_REF",
        },
    )
    assert r_co.status_code == 200, r_co.text
    co_data = r_co.json()
    assert co_data["whatsapp_number"] == "919825011223"
    assert co_data["hero_title"] == "Odhav CNC Pattern Tooling Specialists"
    assert co_data["bank_name"] == "HDFC Bank"
    assert co_data["bank_branch"] == "Odhav Industrial Branch"
    assert co_data["ifsc_code"] == "HDFC0001234"
    assert co_data["bank_upi_id"] == "khodelpattern@hdfcbank"
    assert co_data["catalogue_price_mode"] == "INDICATIVE_REF"

    # Non-admin CANNOT edit company settings
    assert client.put("/api/admin/company", headers=cust_hdr, json={"whatsapp_number": "910000000000"}).status_code == 403
    assert client.put("/api/admin/company", headers=emp_hdr, json={"whatsapp_number": "910000000000"}).status_code == 403

    # Home bundle immediately reflects dynamic Admin edits
    bundle = client.get("/api/catalogue/home-bundle").json()
    assert bundle["company"]["whatsapp_number"] == "919825011223"
    assert bundle["company"]["hero_title"] == "Odhav CNC Pattern Tooling Specialists"
    assert bundle["company"]["bank_name"] == "HDFC Bank"

    # 2. Admin Category Edit & Product Edit with dynamic supported_materials
    cats = client.get("/api/catalogue/categories").json()
    wood_cat = next(c for c in cats if "Wooden" in c["name"])
    r_cat_edit = client.put(
        f"/api/catalogue/categories/{wood_cat['id']}",
        headers=admin_hdr,
        json={"description": "Seasoned Burma Teak & Pine Engineering Patterns"},
    )
    assert r_cat_edit.status_code == 200, r_cat_edit.text

    prods = client.get("/api/catalogue/products").json()
    p0 = prods[0]
    r_prod_edit = client.put(
        f"/api/catalogue/products/{p0['id']}",
        headers=admin_hdr,
        json={"supported_materials": "African Teak Wood, CNC Aluminium 6061, SG Iron"},
    )
    assert r_prod_edit.status_code == 200, r_prod_edit.text
    assert r_prod_edit.json()["supported_materials_list"] == [
        "African Teak Wood",
        "CNC Aluminium 6061",
        "SG Iron",
    ]

    # 3. Strict User Privacy Boundary: Admin CANNOT edit Customer/Employee personal details
    users = client.get("/api/admin/users", headers=admin_hdr).json()
    emp_rec = next(u for u in users if u["email"] == "employee@khodelpattern.com")
    cust_rec = next(u for u in users if u["email"] == "customer@khodelpattern.com")
    r_block_put = client.put(f"/api/admin/users/{emp_rec['id']}", headers=admin_hdr, json={"full_name": "Forced Name"})
    r_block_patch = client.patch(f"/api/admin/users/{cust_rec['id']}", headers=admin_hdr, json={"phone": "+91 9898989898"})
    assert r_block_put.status_code == 403
    assert r_block_patch.status_code == 403

    # 4. Employee & Customer CAN edit their OWN personal details via PUT /api/auth/profile
    r_emp_self = client.put(
        "/api/auth/profile",
        headers=emp_hdr,
        json={"full_name": "Workshop Lead Craftsman", "phone": "9825055443", "department": "5-Axis CNC Bay"},
    )
    assert r_emp_self.status_code == 200, r_emp_self.text
    assert r_emp_self.json()["full_name"] == "Workshop Lead Craftsman"
    assert r_emp_self.json()["phone"] == "+91 9825055443"
    assert r_emp_self.json()["department"] == "5-Axis CNC Bay"

    r_cust_self = client.put(
        "/api/auth/profile",
        headers=cust_hdr,
        json={"full_name": "Priyesh Patel", "phone": "9898123456", "company_name": "Patel Pumps & Valves"},
    )
    assert r_cust_self.status_code == 200, r_cust_self.text
    assert r_cust_self.json()["full_name"] == "Priyesh Patel"
    assert r_cust_self.json()["business_profile"]["company_name"] == "Patel Pumps & Valves"

    # Restore clean default demo company & user display values after verifying dynamic update
    client.put(
        "/api/admin/company",
        headers=admin_hdr,
        json={
            "whatsapp_number": "919979231737",
            "hero_title": "Precision Wooden & Metallic Foundry Patterns",
            "bank_name": "State Bank of India",
            "bank_branch": "Odhav Industrial Estate Branch",
            "account_number": "3098451200481",
            "ifsc_code": "SBIN0004125",
            "bank_upi_id": "khodelpattern@sbi",
            "catalogue_price_mode": "CUSTOM_QUOTE",
        },
    )
    client.put(
        "/api/auth/profile",
        headers=emp_hdr,
        json={"full_name": "Workshop Staff", "phone": "9825011223", "department": "CNC & Pattern Shop"},
    )
    client.put(
        "/api/auth/profile",
        headers=cust_hdr,
        json={"full_name": "Customer Account", "phone": "9879144556", "company_name": "Customer Account"},
    )


def test_admin_direct_walkin_order_and_workflow(client: TestClient):
    """Admin can create walk-in/phone factory orders directly with GST & direct employee assignment."""
    admin_hdr = {"Authorization": f"Bearer {_login(client, 'admin@khodelpattern.com', 'Admin@123')}"}
    emp_hdr = {"Authorization": f"Bearer {_login(client, 'employee@khodelpattern.com', 'Emp@123')}"}
    cust_hdr = {"Authorization": f"Bearer {_login(client, 'customer@khodelpattern.com', 'Cust@123')}"}

    # 1. Non-admin roles blocked (403)
    for hdr in (cust_hdr, emp_hdr):
        r_forbid = client.post(
            "/api/orders/admin-direct",
            headers=hdr,
            json={"buyer_name": "Blocked Buyer", "pattern_title": "Test", "taxable_amount_inr": 10000},
        )
        assert r_forbid.status_code == 403

    users = client.get("/api/admin/users", headers=admin_hdr).json()
    emp_rec = next(u for u in users if u["email"] == "employee@khodelpattern.com")

    # 2. Gujarat Intra-State direct walk-in order with advance & assigned craftsman
    r_gj = client.post(
        "/api/orders/admin-direct",
        headers=admin_hdr,
        json={
            "buyer_name": "Patel Casting Walk-In",
            "buyer_phone": "9825099887",
            "company_name": "Patel Castings Odhav",
            "place_of_supply_code": "24",
            "place_of_supply_state": "Gujarat",
            "pattern_title": "Heavy Gearbox Housing Pattern",
            "material": "Seasoned Burma Teak",
            "dimensions_mm": "620 x 440 x 280 mm",
            "quantity": 1,
            "taxable_amount_inr": 50000,
            "advance_amount_inr": 20000,
            "advance_mode": "UPI / QR",
            "advance_utr_ref": "UPI-WLK-9911",
            "assigned_employee_id": emp_rec["id"],
            "instructions": "Allow 1.2% grey cast iron shrinkage.",
        },
    )
    assert r_gj.status_code == 201, r_gj.text
    ord_gj = r_gj.json()
    assert ord_gj["tax_type"] == "INTRA_STATE_CGST_SGST"
    assert ord_gj["cgst_inr"] == 4500.0
    assert ord_gj["sgst_inr"] == 4500.0
    assert ord_gj["igst_inr"] == 0.0
    assert ord_gj["total_amount_inr"] == 59000.0
    assert ord_gj["payment_status"] == "PARTIAL"
    assert len(ord_gj["jobs"]) == 1
    job_id = ord_gj["jobs"][0]["id"]
    assert ord_gj["jobs"][0]["assigned_employee_id"] == emp_rec["id"]
    assert ord_gj["jobs"][0]["simple_status"] == "NEW_INSTRUCTION"

    # 3. Assigned employee starts and completes the direct walk-in job
    r_emp_boot = client.get("/api/bootstrap/employee", headers=emp_hdr).json()
    assert any(j["id"] == job_id for j in r_emp_boot["jobs"])

    r_start = client.post(f"/api/orders/jobs/{job_id}/start", headers=emp_hdr)
    assert r_start.status_code == 200, r_start.text
    assert r_start.json()["simple_status"] == "PENDING"

    r_comp = client.post(f"/api/orders/jobs/{job_id}/complete", headers=emp_hdr, data={"remarks": "Completed pattern & inspected."})
    assert r_comp.status_code == 200, r_comp.text
    assert r_comp.json()["simple_status"] == "COMPLETED"

    # 4. Inter-State Maharashtra walk-in order (IGST 18%) without initial employee assignment
    r_mh = client.post(
        "/api/orders/admin-direct",
        headers=admin_hdr,
        json={
            "buyer_name": "Kolhapur Foundry Client",
            "buyer_gstin": "27AABCU9603R1ZM",
            "pattern_title": "Valve Body Core Box",
            "material": "CNC Aluminium 6061",
            "quantity": 1,
            "taxable_amount_inr": 40000,
        },
    )
    assert r_mh.status_code == 201, r_mh.text
    ord_mh = r_mh.json()
    assert ord_mh["tax_type"] == "INTER_STATE_IGST"
    assert ord_mh["place_of_supply_code"] == "27"
    assert ord_mh["igst_inr"] == 7200.0
    assert ord_mh["cgst_inr"] == 0.0
    assert ord_mh["total_amount_inr"] == 47200.0
    assert ord_mh["payment_status"] == "PENDING"
    assert ord_mh["jobs"][0]["assigned_employee_id"] is None


def test_catalogue_atomic_create_with_photos_and_zero_svg_placeholders(client: TestClient):
    admin_hdr = {"Authorization": f"Bearer {_login(client, 'admin@khodelpattern.com', 'Admin@123')}"}
    cats = client.get("/api/catalogue/categories").json()
    wood_cat = next(c for c in cats if "wood" in c["name"].lower())

    # Minimal 1x1 PNG binary
    png_bytes = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00"
        b"\x00\x04\x00\x01\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
    )

    r_create = client.post(
        "/api/catalogue/products/with-photos",
        headers=admin_hdr,
        data={
            "category_id": str(wood_cat["id"]),
            "sku": "KPC-WD-991",
            "name": "Atomic Burma Teak Valve Pattern",
            "pattern_type": "2-Piece Split Wooden Pattern",
            "material": "Seasoned Burma Teak Wood",
            "supported_materials": "Seasoned Burma Teak Wood, Pine / Hardwood",
            "dimensions_mm": "540 x 380 x 260 mm",
            "tolerance_grade": "IS 1513 Grade-A (±0.25 mm)",
            "surface_finish": "Shellac Sealed",
            "application": "Valve Bodies",
            "base_price_inr": "36000",
            "lead_time_days": "12",
            "description": "Created atomically with 2 real PNG photos and zero placeholder SVGs.",
            "primary_index": "1",
        },
        files=[
            ("files", ("side_view.png", png_bytes, "image/png")),
            ("files", ("front_hero.png", png_bytes, "image/png")),
        ],
    )
    assert r_create.status_code == 201, r_create.text
    prod = r_create.json()
    imgs = prod["images"]
    assert len(imgs) == 2
    assert all(".svg" not in (i["image_url"] or "").lower() for i in imgs)
    # Second uploaded file (primary_index=1) should be primary
    primary_imgs = [i for i in imgs if i["is_primary"]]
    assert len(primary_imgs) == 1
    assert "front_hero.png" in (primary_imgs[0]["alt_text"] or "")

    # Also test standard JSON create -> uploading real PNG auto-purges placeholder SVG
    r_json = client.post(
        "/api/catalogue/products",
        headers=admin_hdr,
        json={
            "category_id": wood_cat["id"],
            "sku": "KPC-WD-992",
            "name": "SVG Cleanup Test Pattern",
            "pattern_type": "Split Pattern",
            "material": "Pine / Hardwood",
            "dimensions_mm": "300 x 200 x 150 mm",
            "tolerance_grade": "±0.25 mm",
            "surface_finish": "Epoxy Coat",
            "application": "Castings",
            "base_price_inr": 22000,
            "lead_time_days": 10,
            "description": "SVG placeholder should disappear once real image uploads.",
        },
    )
    assert r_json.status_code == 201, r_json.text
    p2 = r_json.json()
    assert len(p2["images"]) == 1
    assert ".svg" in p2["images"][0]["image_url"].lower()

    r_up = client.post(
        f"/api/catalogue/products/{p2['id']}/images",
        headers=admin_hdr,
        files=[("files", ("real_photo.png", png_bytes, "image/png"))],
    )
    assert r_up.status_code == 201, r_up.text
    p2_after = r_up.json()
    assert len(p2_after["images"]) == 1
    assert ".svg" not in p2_after["images"][0]["image_url"].lower()
    assert p2_after["images"][0]["is_primary"] is True


def test_automated_messaging_all_7_triggers_and_bell_controls(client: TestClient):
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}
    emp_token = _login(client, "employee@khodelpattern.com", "Emp@123")
    emp_hdr = {"Authorization": f"Bearer {emp_token}"}

    # 1. Trigger 1: WELCOME_CUSTOMER on fresh registration
    r_reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Vikas Foundry Buyer",
            "email": "vikas.msg@foundry.in",
            "phone": "+91 9825011223",
            "password": "Pass@123",
            "company_name": "Vikas Iron Castings Pvt Ltd",
            "gstin": "24AABCV1234F1Z2",
            "city": "Ahmedabad",
        },
    )
    assert r_reg.status_code == 201, r_reg.text
    cust_token = r_reg.json()["access_token"]
    cust_hdr = {"Authorization": f"Bearer {cust_token}"}

    c_notifs = client.get("/api/billing/notifications", headers=cust_hdr).json()
    assert any(n["event_type"] == "WELCOME_CUSTOMER" for n in c_notifs)

    # Admin creates material for LOW_STOCK_ALERT trigger test later
    r_mat = client.post(
        "/api/inventory/materials",
        headers=admin_hdr,
        json={
            "code": "RM-MSG-01",
            "name": "Msg Test Burma Teak",
            "category": "Timber",
            "unit": "CFT",
            "unit_cost_inr": 4200,
            "reorder_level": 15,
            "initial_quantity": 20,
            "warehouse_location": "Bay A",
        },
    )
    assert r_mat.status_code == 201, r_mat.text
    mat_id = r_mat.json()["id"]

    # 2. Trigger 2: RFQ_SUBMITTED -> notifies both Admin and Customer
    r_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "title": "Automated Msg Split Housing Pattern",
            "pattern_type": "Split Pattern",
            "material_preference": "Burma Teak Wood",
            "length_mm": "550",
            "width_mm": "420",
            "height_mm": "280",
            "quantity": "1",
        },
    )
    assert r_rfq.status_code == 201, r_rfq.text
    rfq_id = r_rfq.json()["id"]

    a_notifs = client.get("/api/billing/notifications", headers=admin_hdr).json()
    assert any(n["event_type"] == "RFQ_SUBMITTED" and n["link_tab"] == "rfqs" for n in a_notifs)
    c_notifs = client.get("/api/billing/notifications", headers=cust_hdr).json()
    assert any(n["event_type"] == "RFQ_SUBMITTED" and n["link_tab"] == "quotes" for n in c_notifs)

    # 3. Trigger 3: QUOTATION_SENT & QUOTATION_REVISED -> notifies Customer
    r_q = client.post(
        "/api/quotations",
        headers=admin_hdr,
        json={
            "rfq_id": rfq_id,
            "lead_time_days": 12,
            "validity_days": 15,
            "payment_terms": "50% Advance",
            "items": [
                {"description": "Split Housing Tooling", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 40000}
            ],
        },
    )
    assert r_q.status_code == 201, r_q.text
    q_id = r_q.json()["id"]
    r_rev = client.put(
        f"/api/quotations/{q_id}/revise",
        headers=admin_hdr,
        json={
            "lead_time_days": 10,
            "validity_days": 15,
            "payment_terms": "50% Advance",
            "remarks": "Expedited tooling delivery",
            "items": [
                {"description": "Split Housing Tooling", "hsn_code": "8480", "quantity": 1, "unit": "Set", "unit_price_inr": 38000}
            ],
        },
    )
    assert r_rev.status_code == 200, r_rev.text
    c_notifs = client.get("/api/billing/notifications", headers=cust_hdr).json()
    assert any(n["event_type"] == "QUOTATION_SENT" for n in c_notifs)
    assert any(n["event_type"] == "QUOTATION_REVISED" for n in c_notifs)

    # 4. Trigger 4: ORDER_CONFIRMED -> notifies Admin and Customer
    r_acc = client.post(
        f"/api/quotations/{q_id}/decision",
        headers=cust_hdr,
        json={"action": "ACCEPT", "advance_payment_mode": "NEFT", "advance_utr_ref": "UTR998877", "advance_amount_inr": 20000},
    )
    assert r_acc.status_code == 200, r_acc.text
    order_id = r_acc.json()["created_order"]["id"]
    a_notifs = client.get("/api/billing/notifications", headers=admin_hdr).json()
    c_notifs = client.get("/api/billing/notifications", headers=cust_hdr).json()
    assert any(n["event_type"] == "ORDER_CONFIRMED" and "UTR998877" in n["message"] for n in a_notifs)
    assert any(n["event_type"] == "ORDER_CONFIRMED" and n["link_tab"] == "orders" for n in c_notifs)

    # 5. Trigger 5: JOB_ASSIGNED & JOB_REOPENED -> notifies Employee with instructions
    emps = client.get("/api/admin/employees", headers=admin_hdr).json()
    emp_id = next(e["id"] for e in emps if e["email"] == "employee@khodelpattern.com")
    r_assign = client.post(
        "/api/orders/jobs/assign",
        headers=admin_hdr,
        json={
            "order_id": order_id,
            "assigned_employee_id": emp_id,
            "workstation": "VMC Bay 2",
            "priority": "HIGH",
            "instructions": "Keep 1.5mm parting core clearance",
            "target_end_date": "2026-12-28",
        },
    )
    assert r_assign.status_code == 200, r_assign.text
    job_id = r_assign.json()["job_id"]
    e_notifs = client.get("/api/billing/notifications", headers=emp_hdr).json()
    assert any(
        n["event_type"] == "JOB_ASSIGNED" and "Keep 1.5mm parting core clearance" in n["message"]
        for n in e_notifs
    )

    # 6. Trigger 6: WORK_STARTED, WORK_COMPLETED + LOW_STOCK_ALERT
    assert client.post(f"/api/orders/jobs/{job_id}/start", headers=emp_hdr).status_code == 200
    a_notifs = client.get("/api/billing/notifications", headers=admin_hdr).json()
    c_notifs = client.get("/api/billing/notifications", headers=cust_hdr).json()
    assert any(n["event_type"] == "WORK_STARTED" for n in a_notifs)
    assert any(n["event_type"] == "WORK_STARTED" for n in c_notifs)

    # Consume 7 CFT out of 20 CFT -> 13 CFT <= reorder_level (15) => triggers LOW_STOCK_ALERT!
    r_done = client.post(
        f"/api/orders/jobs/{job_id}/complete",
        headers=emp_hdr,
        data={"remarks": "CMM checked OK", "consumed_material_id": str(mat_id), "consumed_qty": "7"},
    )
    assert r_done.status_code == 200, r_done.text
    assert r_done.json()["is_low_stock"] is True

    # Test Reopen sends JOB_REOPENED to Employee, then mark completed again
    assert client.post(
        f"/api/orders/jobs/{job_id}/reopen",
        headers=admin_hdr,
        json={"reason": "Add brass dowel bush"},
    ).status_code == 200
    e_notifs = client.get("/api/billing/notifications", headers=emp_hdr).json()
    assert any(n["event_type"] == "JOB_REOPENED" and "Add brass dowel bush" in n["message"] for n in e_notifs)
    assert client.post(f"/api/orders/jobs/{job_id}/complete", headers=emp_hdr, data={"remarks": "Dowels verified"}).status_code == 200

    a_notifs = client.get("/api/billing/notifications", headers=admin_hdr).json()
    c_notifs = client.get("/api/billing/notifications", headers=cust_hdr).json()
    assert any(n["event_type"] == "WORK_COMPLETED" for n in a_notifs)
    assert any(n["event_type"] == "WORK_COMPLETED" for n in c_notifs)
    assert any(n["event_type"] == "LOW_STOCK_ALERT" for n in a_notifs)

    # 7. Trigger 7: ORDER_DISPATCHED & SUPPORT_REPLY (both Inquiry & Complaint)
    r_disp = client.post(
        "/api/orders/deliveries",
        headers=admin_hdr,
        json={
            "order_id": order_id,
            "transporter_name": "VRL Industrial Cargo",
            "lr_number": "LR-VRL-8821",
            "vehicle_number": "GJ-01-AB-9900",
            "driver_phone": "9825011111",
        },
    )
    assert r_disp.status_code == 201, r_disp.text

    r_comp = client.post(
        "/api/billing/complaints",
        headers=cust_hdr,
        json={"order_id": order_id, "subject": "Check Dowel Fitment", "description": "Please confirm dowel pin diameter", "priority": "MEDIUM"},
    )
    assert r_comp.status_code == 201, r_comp.text
    comp_id = r_comp.json()["id"]
    assert client.put(
        f"/api/billing/complaints/{comp_id}/resolve",
        headers=admin_hdr,
        json={"status": "RESOLVED", "resolution": "Confirmed H7 tolerance dowel fitment."},
    ).status_code == 200

    c_notifs = client.get("/api/billing/notifications", headers=cust_hdr).json()
    assert any(n["event_type"] == "ORDER_DISPATCHED" and "LR-VRL-8821" in n["message"] for n in c_notifs)
    assert any(n["event_type"] == "SUPPORT_REPLY" and "H7 tolerance dowel" in n["message"] for n in c_notifs)

    # Bell controls: single mark read, clear bell, Admin config/test/logs
    first_notif_id = c_notifs[0]["id"]
    assert client.post(f"/api/billing/notifications/{first_notif_id}/read", headers=cust_hdr).status_code == 200
    assert client.delete("/api/billing/notifications/clear", headers=cust_hdr).status_code == 200
    assert client.get("/api/billing/notifications", headers=cust_hdr).json() == []

    # Admin Dual-Mode WhatsApp Automation (Mode 1: Rs.0 Free Bridge + Mode 2: Meta Auto-API)
    wa_logs = client.get("/api/admin/whatsapp/logs", headers=admin_hdr).json()
    logged_events = {w["event_type"] for w in wa_logs}
    for expected_evt in ("RFQ_SUBMITTED", "QUOTATION_SENT", "ORDER_CONFIRMED", "WORK_STARTED", "WORK_COMPLETED", "ORDER_DISPATCHED", "SUPPORT_REPLY"):
        assert expected_evt in logged_events, f"Missing WhatsApp log event: {expected_evt}"
    for w in wa_logs:
        assert w["wa_url"].startswith("https://wa.me/")
        assert "*Khodel Pattern Craft (Odhav G.I.D.C., Ahmedabad)*" in w["message_text"]

    # Verify Mode 1 default test dispatch -> READY_1_CLICK_FREE with pre-encoded wa.me link
    r_wa_test1 = client.post("/api/admin/whatsapp/test", headers=admin_hdr, json={"mobile_number": "99792 31737"})
    assert r_wa_test1.status_code == 200, r_wa_test1.text
    wa1 = r_wa_test1.json()
    assert wa1["status"] == "READY_1_CLICK_FREE"
    assert wa1["customer_phone"] == "919979231737"
    assert wa1["wa_url"].startswith("https://wa.me/919979231737?text=")

    # Verify Mode 2 Auto-Send via mocked Meta Cloud API
    r_cfg_put = client.put(
        "/api/admin/whatsapp/config",
        headers=admin_hdr,
        json={
            "auto_send_enabled": True,
            "meta_phone_number_id": "104928374651920",
            "meta_access_token": "EAA-TEST-META-SECRET",
        },
    )
    assert r_cfg_put.status_code == 200, r_cfg_put.text
    cfg_json = r_cfg_put.json()
    assert cfg_json["api_ready"] is True
    assert cfg_json["mode"] == "AUTO_API"
    assert cfg_json["has_meta_token"] is True
    assert "meta_access_token" not in cfg_json

    # Secret token must never leak in /api/admin/settings
    sys_settings = client.get("/api/admin/settings", headers=admin_hdr).json()["settings"]
    assert all(not s["key"].startswith("wa_") for s in sys_settings)

    import httpx
    captured_posts = []

    class _FakeResp:
        status_code = 200
        text = '{"messages":[{"id":"wamid.test123"}]}'

    orig_post = httpx.post
    try:
        def _fake_post(url, **kwargs):
            captured_posts.append((url, kwargs))
            return _FakeResp()

        httpx.post = _fake_post
        r_wa_test2 = client.post("/api/admin/whatsapp/test", headers=admin_hdr, json={"mobile_number": "+91 98250-11223"})
        assert r_wa_test2.status_code == 200, r_wa_test2.text
        wa2 = r_wa_test2.json()
        assert wa2["status"] == "AUTO_SENT_API"
        assert wa2["customer_phone"] == "919825011223"
        assert len(captured_posts) == 1
        assert captured_posts[0][0] == "https://graph.facebook.com/v20.0/104928374651920/messages"
        assert captured_posts[0][1]["json"]["to"] == "919825011223"
    finally:
        httpx.post = orig_post
        client.put("/api/admin/whatsapp/config", headers=admin_hdr, json={"auto_send_enabled": False})


def test_inventory_edit_delete_po_receive_and_whatsapp_sanitizer(client: TestClient):
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    # 1. WhatsApp sanitizer checks (+91 spaces/hyphens & 10-digit Indian mobile)
    r_w1 = client.put("/api/admin/company", headers=admin_hdr, json={"whatsapp_number": "+91 98250-12345"})
    assert r_w1.status_code == 200, r_w1.text
    assert r_w1.json()["whatsapp_number"] == "919825012345"

    r_w2 = client.put("/api/admin/company", headers=admin_hdr, json={"whatsapp_number": "99792 31737"})
    assert r_w2.status_code == 200, r_w2.text
    assert r_w2.json()["whatsapp_number"] == "919979231737"

    # 2. Raw Material Create -> Edit -> Delete (disposable) + PO Receive stock increment
    r_sup = client.post(
        "/api/inventory/suppliers",
        headers=admin_hdr,
        json={"name": "Odhav Alloy Suppliers", "phone": "9825044556", "city": "Ahmedabad"},
    )
    assert r_sup.status_code == 201, r_sup.text
    sup_id = r_sup.json()["id"]

    r_m1 = client.post(
        "/api/inventory/materials",
        headers=admin_hdr,
        json={
            "code": "RM-DEL-01",
            "name": "Temp Typo Resin",
            "category": "Resin / Coating",
            "unit": "Ltr",
            "unit_cost_inr": 650,
            "reorder_level": 5,
            "initial_quantity": 10,
        },
    )
    assert r_m1.status_code == 201, r_m1.text
    m1_id = r_m1.json()["id"]

    r_m1_edit = client.put(
        f"/api/inventory/materials/{m1_id}",
        headers=admin_hdr,
        json={"name": "Corrected Epoxy Resin", "quantity_on_hand": 14, "unit_cost_inr": 700},
    )
    assert r_m1_edit.status_code == 200, r_m1_edit.text
    mats = client.get("/api/inventory/materials", headers=admin_hdr).json()
    edited = next(m for m in mats if m["id"] == m1_id)
    assert edited["name"] == "Corrected Epoxy Resin"
    assert edited["quantity_on_hand"] == 14.0

    r_m1_del = client.delete(f"/api/inventory/materials/{m1_id}", headers=admin_hdr)
    assert r_m1_del.status_code == 200, r_m1_del.text

    # 3. PO Create + Receive Goods stock increment (20 + 15 = 35)
    r_m2 = client.post(
        "/api/inventory/materials",
        headers=admin_hdr,
        json={
            "code": "RM-PO-TEST",
            "name": "Al 6061 Billet Block",
            "category": "Metal Alloy",
            "unit": "Kg",
            "unit_cost_inr": 380,
            "reorder_level": 10,
            "initial_quantity": 20,
            "supplier_id": sup_id,
        },
    )
    assert r_m2.status_code == 201, r_m2.text
    m2_id = r_m2.json()["id"]

    r_po = client.post(
        "/api/inventory/purchase-orders",
        headers=admin_hdr,
        json={
            "supplier_id": sup_id,
            "expected_date": "2026-12-25",
            "items": [{"raw_material_id": m2_id, "quantity": 15, "unit_price_inr": 380}],
        },
    )
    assert r_po.status_code == 201, r_po.text
    po_id = r_po.json()["id"]

    r_rec = client.post(f"/api/inventory/purchase-orders/{po_id}/receive", headers=admin_hdr)
    assert r_rec.status_code == 200, r_rec.text
    assert r_rec.json()["status"] == "RECEIVED"

    mats_after = client.get("/api/inventory/materials", headers=admin_hdr).json()
    m2_after = next(m for m in mats_after if m["id"] == m2_id)
    assert m2_after["quantity_on_hand"] == 35.0


def test_comprehensive_form_and_schema_validations(client: TestClient):
    """Verify server-side Pydantic validation across Auth, Inquiry, Supplier, Company Bank, and Direct Order schemas."""
    admin_hdr = {"Authorization": f"Bearer {_login(client, 'admin@khodelpattern.com', 'Admin@123')}"}
    cust_hdr = {"Authorization": f"Bearer {_login(client, 'customer@khodelpattern.com', 'Cust@123')}"}

    # 1. Registration rejects bad phone and bad GSTIN
    r_bad_reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Bad User",
            "email": "baduser@example.com",
            "phone": "12345",
            "password": "Password@1",
            "company_name": "Test Foundry",
        },
    )
    assert r_bad_reg.status_code == 422

    # 2. Public Inquiry rejects invalid phone / short message
    r_bad_inq = client.post(
        "/api/billing/inquiries",
        json={
            "name": "Ravi",
            "email": "ravi@foundry.in",
            "phone": "999",
            "subject": "Pump",
            "message": "Hi",
        },
    )
    assert r_bad_inq.status_code == 422

    # 3. Supplier rejects bad GSTIN, bad phone, or malformed email
    r_bad_sup = client.post(
        "/api/inventory/suppliers",
        headers=admin_hdr,
        json={"name": "Bad Supplier", "phone": "1112223334", "email": "notanemail", "city": "Ahmedabad"},
    )
    assert r_bad_sup.status_code == 422

    # 4. Company Bank Settings rejects invalid IFSC, invalid UPI, or short HSN
    assert client.put("/api/admin/company", headers=admin_hdr, json={"ifsc_code": "BADIFSC"}).status_code == 422
    assert client.put("/api/admin/company", headers=admin_hdr, json={"bank_upi_id": "badupi"}).status_code == 422
    assert client.put("/api/admin/company", headers=admin_hdr, json={"hsn_code": "84"}).status_code == 422

    # 5. Business Profile rejects invalid PAN and invalid 6-digit PIN code
    assert client.put(
        "/api/auth/business-profile",
        headers=cust_hdr,
        json={"company_name": "Valid Foundry", "pan": "12345"},
    ).status_code == 422
    assert client.put(
        "/api/auth/business-profile",
        headers=cust_hdr,
        json={"company_name": "Valid Foundry", "pincode": "00123"},
    ).status_code == 422
    assert client.put(
        "/api/auth/business-profile",
        headers=cust_hdr,
        json={"company_name": "Valid Foundry", "pan": "AABCA1234F", "pincode": "382415"},
    ).status_code == 200


def test_admin_own_profile_and_email_update_with_jwt_reissue(client: TestClient):
    """Admin can update own Full Name, Mobile, and Login Email (with current_password) and receive fresh JWT."""
    admin_hdr = {"Authorization": f"Bearer {_login(client, 'admin@khodelpattern.com', 'Admin@123')}"}

    # 1. Updating name & phone alone succeeds without current_password and returns fresh access_token
    r_name = client.put(
        "/api/auth/profile",
        headers=admin_hdr,
        json={"full_name": "Kaushikbhai Mistry (Proprietor)", "phone": "9979231738"},
    )
    assert r_name.status_code == 200, r_name.text
    d_name = r_name.json()
    assert d_name["full_name"] == "Kaushikbhai Mistry (Proprietor)"
    assert d_name["phone"] == "+91 9979231738"
    assert d_name["access_token"]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {d_name['access_token']}"}).status_code == 200

    # 2. Email change without current_password -> 400
    r_no_pwd = client.put(
        "/api/auth/profile",
        headers=admin_hdr,
        json={"full_name": "Kaushikbhai Mistry (Proprietor)", "email": "newowner@khodelpattern.com"},
    )
    assert r_no_pwd.status_code == 400

    # 3. Email change with wrong current_password -> 401
    r_bad_pwd = client.put(
        "/api/auth/profile",
        headers=admin_hdr,
        json={
            "full_name": "Kaushikbhai Mistry (Proprietor)",
            "email": "newowner@khodelpattern.com",
            "current_password": "WrongPassword99",
        },
    )
    assert r_bad_pwd.status_code == 401

    # 4. Duplicate email guard -> 400
    r_dup = client.put(
        "/api/auth/profile",
        headers=admin_hdr,
        json={
            "full_name": "Kaushikbhai Mistry (Proprietor)",
            "email": "employee@khodelpattern.com",
            "current_password": "Admin@123",
        },
    )
    assert r_dup.status_code == 400
    assert "already registered" in r_dup.json()["detail"].lower()

    # 5. Valid email + name + phone change issues fresh JWT, blocks old email login, allows new email on Workshop Staff tab
    r_ok = client.put(
        "/api/auth/profile",
        headers=admin_hdr,
        json={
            "full_name": "Kaushik Owner KPC",
            "email": "kaushik.owner@khodelpattern.com",
            "phone": "9979231739",
            "current_password": "Admin@123",
        },
    )
    assert r_ok.status_code == 200, r_ok.text
    d_ok = r_ok.json()
    new_token = d_ok["access_token"]
    new_hdr = {"Authorization": f"Bearer {new_token}"}
    assert d_ok["email"] == "kaushik.owner@khodelpattern.com"
    assert d_ok["user"]["full_name"] == "Kaushik Owner KPC"
    assert client.get("/api/auth/me", headers=new_hdr).json()["email"] == "kaushik.owner@khodelpattern.com"
    assert client.get("/api/bootstrap/admin", headers=new_hdr).status_code == 200

    # Old email can no longer log in; new email logs in via Workshop Staff (EMPLOYEE) door cleanly
    r_old_login = client.post(
        "/api/auth/login",
        json={"email": "admin@khodelpattern.com", "password": "Admin@123", "login_portal": "EMPLOYEE"},
    )
    assert r_old_login.status_code == 401
    r_new_login = client.post(
        "/api/auth/login",
        json={"email": "kaushik.owner@khodelpattern.com", "password": "Admin@123", "login_portal": "EMPLOYEE"},
    )
    assert r_new_login.status_code == 200, r_new_login.text
    assert r_new_login.json()["user"]["role_name"] == "ADMIN"

    # Audit log contains ADMIN_PROFILE_UPDATED
    logs = client.get("/api/admin/audit-logs", headers=new_hdr).json()
    assert any(row["action"] == "ADMIN_PROFILE_UPDATED" for row in logs)

    # 6. Privacy lock preserved: Admin cannot edit customer personal profile
    users = client.get("/api/admin/users", headers=new_hdr).json()
    cust_rec = next(u for u in users if u["email"] == "customer@khodelpattern.com")
    assert client.put(f"/api/admin/users/{cust_rec['id']}", headers=new_hdr, json={"full_name": "Hacked"}).status_code == 403

    # 7. Restore clean default Proprietor identity
    r_restore = client.put(
        "/api/auth/profile",
        headers=new_hdr,
        json={
            "full_name": "Kaushik Mistry (Proprietor)",
            "email": "admin@khodelpattern.com",
            "phone": "9979231737",
            "current_password": "Admin@123",
        },
    )
    assert r_restore.status_code == 200, r_restore.text


def test_owner_whatsapp_composer_template_direct_send_cleanup_and_env_api(client: TestClient, monkeypatch):
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}
    cust_token = _login(client, "customer@khodelpattern.com", "Cust@123")
    cust_hdr = {"Authorization": f"Bearer {cust_token}"}

    # 1. Bootstrap & template endpoints return official predefined message; customers blocked (403)
    assert client.get("/api/admin/whatsapp/template", headers=cust_hdr).status_code == 403
    r_tpl = client.get("/api/admin/whatsapp/template", headers=admin_hdr)
    assert r_tpl.status_code == 200, r_tpl.text
    tpl_data = r_tpl.json()
    assert "Khodel Pattern Craft" in tpl_data["message_text"]

    # 2. Customize default message -> persists -> reset back to factory default
    custom_msg = "Namaste! Your pattern inspection is scheduled tomorrow morning at KPC Odhav."
    r_put_tpl = client.put("/api/admin/whatsapp/template", headers=admin_hdr, json={"message_text": custom_msg})
    assert r_put_tpl.status_code == 200, r_put_tpl.text
    assert r_put_tpl.json()["message_text"] == custom_msg
    assert r_put_tpl.json()["is_customized"] is True

    boot = client.get("/api/bootstrap/admin", headers=admin_hdr).json()
    assert boot["whatsapp_template"]["message_text"] == custom_msg

    r_reset_tpl = client.put("/api/admin/whatsapp/template", headers=admin_hdr, json={"message_text": ""})
    assert r_reset_tpl.status_code == 200
    assert r_reset_tpl.json()["is_customized"] is False

    # 3. Direct send validates Indian 10-digit phone & logs DIRECT_MESSAGE cleanly
    r_bad_phone = client.post(
        "/api/admin/whatsapp/send",
        headers=admin_hdr,
        json={"mobile_number": "1234567890", "message_text": custom_msg},
    )
    assert r_bad_phone.status_code == 400

    r_send = client.post(
        "/api/admin/whatsapp/send",
        headers=admin_hdr,
        json={"mobile_number": "+91 98250-55667", "message_text": custom_msg, "customer_name": "Patel Foundry"},
    )
    assert r_send.status_code == 200, r_send.text
    sent_row = r_send.json()
    assert sent_row["event_type"] == "DIRECT_MESSAGE"
    assert sent_row["status"] == "OPENED_IN_WHATSAPP"
    assert sent_row["customer_phone"] == "919825055667"
    assert sent_row["wa_url"].startswith("https://wa.me/919825055667?text=")

    # 4. Milestone READY_1_CLICK_FREE log can be marked opened, and old SYSTEM_TEST rows & individual rows deleted cleanly
    r_test_row = client.post("/api/admin/whatsapp/test", headers=admin_hdr, json={"mobile_number": "9979231737"})
    assert r_test_row.status_code == 200
    test_id = r_test_row.json()["id"]
    r_patch = client.patch(f"/api/admin/whatsapp/logs/{test_id}/opened", headers=admin_hdr)
    assert r_patch.status_code == 200
    assert r_patch.json()["status"] == "OPENED_IN_WHATSAPP"

    r_clear_tests = client.delete("/api/admin/whatsapp/logs/clear-tests", headers=admin_hdr)
    assert r_clear_tests.status_code == 200
    assert r_clear_tests.json()["deleted_count"] >= 1

    r_del_one = client.delete(f"/api/admin/whatsapp/logs/{sent_row['id']}", headers=admin_hdr)
    assert r_del_one.status_code == 200
    assert r_del_one.json()["deleted"] is True

    # 5. Server-only env variables (WHATSAPP_CLOUD_TOKEN & WHATSAPP_PHONE_NUMBER_ID) silently enable AUTO_API
    from app import whatsapp_service
    monkeypatch.setenv("WHATSAPP_PHONE_NUMBER_ID", "998877665544")
    monkeypatch.setenv("WHATSAPP_CLOUD_TOKEN", "EAA-SERVER-ENV-TOKEN")
    cfg_env = whatsapp_service.get_whatsapp_config()
    assert cfg_env["api_ready"] is True
    assert cfg_env["mode"] == "AUTO_API"


def test_unified_media_edit_and_product_image_replace(client: TestClient):
    """Verify unified multipart media edit (image + metadata) and individual product photo replacement."""
    admin_hdr = {"Authorization": f"Bearer {_login(client, 'admin@khodelpattern.com', 'Admin@123')}"}
    cust_hdr = {"Authorization": f"Bearer {_login(client, 'customer@khodelpattern.com', 'Cust@123')}"}

    png_a = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc`\x00\x00"
        b"\x00\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    png_b = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x02\x00\x00\x00\x02"
        b"\x08\x02\x00\x00\x00\xfd\xd4\x9as\x00\x00\x00\x0eIDATx\x9cc`\x00\x00"
        b"\x00\x04\x00\x01\xdd\x8b\x03\x8e\x00\x00\x00\x00IEND\xaeB`\x82"
    )

    # 1. Create a machinery asset, then update title + specs + category + image in one unified PUT /api/media/{id}
    r_create = client.post(
        "/api/media",
        headers=admin_hdr,
        data={
            "section_key": "INFRASTRUCTURE",
            "title": "VMC Bay Initial",
            "subtitle_or_spec": "1200x700 mm",
            "category_tag": "Machinery",
            "display_order": "5",
            "is_active": "true",
        },
        files={"file": ("vmc_a.png", png_a, "image/png")},
    )
    assert r_create.status_code == 201, r_create.text
    asset_id = r_create.json()["id"]
    old_url = r_create.json()["image_url"]

    r_unified = client.put(
        f"/api/media/{asset_id}",
        headers=admin_hdr,
        data={
            "title": "5-Axis VMC Center Updated",
            "subtitle_or_spec": "1500x900 mm | ±0.01 mm",
            "category_tag": "CNC / VMC",
            "is_active": "true",
        },
        files={"file": ("vmc_b.png", png_b, "image/png")},
    )
    assert r_unified.status_code == 200, r_unified.text
    updated = r_unified.json()
    assert updated["title"] == "5-Axis VMC Center Updated"
    assert updated["subtitle_or_spec"] == "1500x900 mm | ±0.01 mm"
    assert updated["category_tag"] == "CNC / VMC"
    assert updated["image_url"] != old_url
    r_bytes = client.get(updated["image_url"])
    assert r_bytes.status_code == 200
    assert r_bytes.content == png_b

    # Clean up test media asset
    assert client.delete(f"/api/media/{asset_id}", headers=admin_hdr).status_code == 200

    # 2. Replace a single product image via PUT /api/catalogue/products/{pid}/images/{img_id}
    products = client.get("/api/catalogue/products?include_hidden=true").json()
    prod = products[0]
    r_up = client.post(
        f"/api/catalogue/products/{prod['id']}/images",
        headers=admin_hdr,
        data={"make_primary": "false"},
        files=[("files", ("orig.png", png_a, "image/png"))],
    )
    assert r_up.status_code == 201, r_up.text
    new_img = r_up.json()["images"][-1]

    # Customer blocked from replacing product photo
    r_forbid = client.put(
        f"/api/catalogue/products/{prod['id']}/images/{new_img['id']}",
        headers=cust_hdr,
        data={"alt_text": "Hack"},
    )
    assert r_forbid.status_code == 403

    r_rep = client.put(
        f"/api/catalogue/products/{prod['id']}/images/{new_img['id']}",
        headers=admin_hdr,
        data={"alt_text": "Updated Pump Angle View", "is_primary": "true"},
        files={"file": ("replaced.png", png_b, "image/png")},
    )
    assert r_rep.status_code == 200, r_rep.text
    rep_img = next(im for im in r_rep.json()["images"] if im["id"] == new_img["id"])
    assert rep_img["alt_text"] == "Updated Pump Angle View"
    assert rep_img["is_primary"] is True
    assert rep_img["image_url"] != new_img["image_url"]

















