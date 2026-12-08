import io
import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _login(client: TestClient, email: str, password: str) -> str:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def test_health_and_company_branding(client: TestClient):
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["gstin"] == "24AAEFK7650C1ZM"

    r_comp = client.get("/api/auth/company")
    assert r_comp.status_code == 200
    comp = r_comp.json()
    assert comp["name"] == "Khodel Pattern Craft"
    assert comp["initials"] == "KPC"
    assert "Odhav" in comp["address"]


def test_catalogue_seed_and_filter(client: TestClient):
    r_cats = client.get("/api/catalogue/categories")
    assert r_cats.status_code == 200
    assert len(r_cats.json()) >= 3

    r_prods = client.get("/api/catalogue/products")
    assert r_prods.status_code == 200
    prods = r_prods.json()
    assert len(prods) >= 6

    r_search = client.get("/api/catalogue/products?search=Crankcase")
    assert r_search.status_code == 200
    assert any("Crankcase" in p["name"] for p in r_search.json())


def test_full_b2b_rfq_ai_quote_order_production_invoice_workflow(client: TestClient):
    cust_token = _login(client, "purchase@ambicafoundry.com", "Cust@123")
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    emp_token = _login(client, "ramesh.cnc@khodelpattern.com", "Emp@123")

    cust_hdr = {"Authorization": f"Bearer {cust_token}"}
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}
    emp_hdr = {"Authorization": f"Bearer {emp_token}"}

    # 1. Customer submits RFQ with CAD .step file
    cad_bytes = io.BytesIO(b"ISO-10303-21;HEADER;ENDSEC;END-ISO-10303-21;")
    r_rfq = client.post(
        "/api/rfqs",
        headers=cust_hdr,
        data={
            "title": "Test Pytest Heavy Flywheel Housing Pattern",
            "pattern_type": "Cope & Drag Pattern",
            "material_preference": "Aluminium 6061",
            "length_mm": "580",
            "width_mm": "460",
            "height_mm": "240",
            "complexity": "HIGH",
            "core_boxes_count": "2",
            "quantity": "1",
            "tolerance_spec": "ISO 2768-f (+/- 0.08 mm CMM)",
            "notes": "E2E automated test RFQ",
        },
        files=[("files", ("flywheel_housing.step", cad_bytes, "application/octet-stream"))],
    )
    assert r_rfq.status_code == 201, r_rfq.text
    rfq = r_rfq.json()
    rfq_id = rfq["id"]
    assert len(rfq["documents"]) == 1

    # Download CAD document (DB-stored LargeBinary)
    doc_id = rfq["documents"][0]["id"]
    r_dl = client.get(f"/api/rfqs/documents/{doc_id}/download", headers=emp_hdr)
    assert r_dl.status_code == 200
    assert b"ISO-10303-21" in r_dl.content

    # Verify /api/sync/version increments across mutations
    v_before = client.get("/api/sync/version").json()["version"]

    # 2. Admin runs 1-Click AI Price & Lead-Time Estimator
    r_ai = client.post(f"/api/rfqs/{rfq_id}/ai-estimate", headers=admin_hdr)
    assert r_ai.status_code == 200, r_ai.text
    est = r_ai.json()
    assert est["estimated_price_inr"] > 10000
    assert est["estimated_lead_days"] >= 5
    assert 0.5 <= est["confidence_score"] <= 1.0

    # 3. Admin sends Itemised Quotation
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

    # 4. Customer Accepts Quotation -> Auto-creates Order, Job, Invoice
    r_dec = client.post(
        f"/api/quotations/{quote_id}/decision",
        headers=cust_hdr,
        json={"action": "ACCEPT", "feedback": "Approved for immediate fabrication"},
    )
    assert r_dec.status_code == 200, r_dec.text
    dec = r_dec.json()
    assert dec["status"] == "ACCEPTED"
    order_id = dec["created_order"]["id"]

    # 5. Admin assigns Production Job to Ramesh
    r_emps = client.get("/api/admin/employees", headers=admin_hdr)
    assert r_emps.status_code == 200
    emp_id = r_emps.json()[0]["id"]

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

    # 6. Employee updates stage & progress % with photo
    r_prog = client.post(
        f"/api/orders/jobs/{job_id}/progress",
        headers=emp_hdr,
        data={
            "stage": "QUALITY_INSPECTION_CMM",
            "progress_percent": "75",
            "remarks": "CMM inspection pass within +/- 0.05 mm tolerance",
        },
        files={"photo": ("cmm_check.png", io.BytesIO(b"\x89PNG\r\n\x1a\n"), "image/png")},
    )
    assert r_prog.status_code == 200, r_prog.text
    assert r_prog.json()["stage"] == "QUALITY_INSPECTION_CMM"
    assert r_prog.json()["progress_percent"] == 75
    photo_url = r_prog.json()["photo_path"]
    assert photo_url and photo_url.startswith("/api/orders/updates/")
    r_photo = client.get(photo_url)
    assert r_photo.status_code == 200

    v_after = client.get("/api/sync/version").json()["version"]
    assert v_after > v_before

    # Verify in-memory product SVG endpoint
    r_svg = client.get("/api/catalogue/images/crankcase.svg")
    assert r_svg.status_code == 200
    assert "image/svg+xml" in r_svg.headers["content-type"]

    # Employee reports & resolves issue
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

    # 7. Customer pays & verifies GST Invoice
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

    # 8. AI Assistant Chat + Admin KPIs + Inventory + Audit Logs
    r_chat = client.post(
        "/api/admin/ai-chat",
        headers=cust_hdr,
        json={"prompt": "What shrinkage allowance do you use for Aluminium 6061?"},
    )
    assert r_chat.status_code == 200
    assert "Aluminium" in r_chat.json()["reply"]

    r_kpi = client.get("/api/admin/kpis", headers=admin_hdr)
    assert r_kpi.status_code == 200
    assert r_kpi.json()["total_orders"] >= 3

    r_mat = client.get("/api/inventory/materials", headers=admin_hdr)
    assert r_mat.status_code == 200
    assert any(m["is_low_stock"] for m in r_mat.json())

    r_audit = client.get("/api/admin/audit-logs", headers=admin_hdr)
    assert r_audit.status_code == 200
    assert len(r_audit.json()) > 0


def test_admin_photo_upload_set_primary_delete_and_catalogue_crud(client: TestClient):
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    # 1. Create & update category, then create product
    r_cat = client.post(
        "/api/catalogue/categories",
        headers=admin_hdr,
        json={"name": "Pytest Die & Gravity Patterns", "description": "Temp test category"},
    )
    assert r_cat.status_code == 201, r_cat.text
    cat_id = r_cat.json()["id"]

    r_cat_upd = client.put(
        f"/api/catalogue/categories/{cat_id}",
        headers=admin_hdr,
        json={"name": "Pytest Precision Dies", "status": "ACTIVE"},
    )
    assert r_cat_upd.status_code == 200
    assert r_cat_upd.json()["name"] == "Pytest Precision Dies"

    r_prod = client.post(
        "/api/catalogue/products",
        headers=admin_hdr,
        json={
            "category_id": cat_id,
            "sku": "KPC-PYTEST-999",
            "name": "Pytest CNC Manifold Die",
            "pattern_type": "Metallic Core Box",
            "material": "Aluminium 6061",
            "dimensions_mm": "400 x 300 x 200",
            "tolerance_grade": "±0.05 mm CNC",
            "surface_finish": "Anodized CNC",
            "application": "Automotive Manifold",
            "base_price_inr": 38500.0,
            "lead_time_days": 14,
            "description": "Test manifold pattern product.",
        },
    )
    assert r_prod.status_code == 201, r_prod.text
    prod_id = r_prod.json()["id"]

    # 2. Upload two real photos -> verify DB persistence and /images/db/{id} serving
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
    prod_data = r_up.json()
    uploaded_imgs = [img for img in prod_data["images"] if img["is_uploaded"]]
    assert len(uploaded_imgs) == 2
    img1_id = uploaded_imgs[0]["id"]
    img2_id = uploaded_imgs[1]["id"]
    assert uploaded_imgs[0]["is_primary"] is True

    # Confirm DB binary image serves HTTP 200
    r_img_fetch = client.get(f"/api/catalogue/images/db/{img1_id}")
    assert r_img_fetch.status_code == 200
    assert b"FRONT" in r_img_fetch.content

    # 3. Set second uploaded image as Primary (HTTP 200)
    r_prim = client.patch(
        f"/api/catalogue/products/{prod_id}/images/{img2_id}/primary",
        headers=admin_hdr,
    )
    assert r_prim.status_code == 200, r_prim.text
    refetched = client.get(f"/api/catalogue/products/{prod_id}").json()
    assert refetched["image_url"] == f"/api/catalogue/images/db/{img2_id}"

    # 4. Delete uploaded photo (HTTP 200) and verify removal in DB
    r_del_img = client.delete(
        f"/api/catalogue/products/{prod_id}/images/{img2_id}",
        headers=admin_hdr,
    )
    assert r_del_img.status_code == 200, r_del_img.text
    after_del = client.get(f"/api/catalogue/products/{prod_id}").json()
    assert all(img["id"] != img2_id for img in after_del["images"])
    assert client.get(f"/api/catalogue/images/db/{img2_id}").status_code == 404

    # 5. Toggle visibility HIDDEN -> verify excluded from public catalogue, then delete product & category
    r_vis = client.patch(f"/api/catalogue/products/{prod_id}/visibility", headers=admin_hdr)
    assert r_vis.status_code == 200
    assert r_vis.json()["status"] == "HIDDEN"
    pub_list = client.get("/api/catalogue/products").json()
    assert all(p["id"] != prod_id for p in pub_list)

    r_del_prod = client.delete(f"/api/catalogue/products/{prod_id}", headers=admin_hdr)
    assert r_del_prod.status_code == 200
    r_del_cat = client.delete(f"/api/catalogue/categories/{cat_id}", headers=admin_hdr)
    assert r_del_cat.status_code == 200

    # 6. Company logo/banner upload + delete
    r_logo = client.post(
        "/api/auth/company/media",
        headers=admin_hdr,
        data={"media_type": "logo"},
        files={"file": ("kpc_logo.png", io.BytesIO(png_header + b"LOGO"), "image/png")},
    )
    assert r_logo.status_code == 200
    assert r_logo.json()["logo_url"] is not None
    r_logo_get = client.get("/api/auth/company/media/logo")
    assert r_logo_get.status_code == 200
    r_logo_del = client.delete("/api/auth/company/media/logo", headers=admin_hdr)
    assert r_logo_del.status_code == 200
    assert r_logo_del.json()["logo_url"] is None


def test_foundry_rfq_cad_preview_quote_revision_and_auto_po(client: TestClient):
    cust_token = _login(client, "purchase@ambicafoundry.com", "Cust@123")
    admin_token = _login(client, "admin@khodelpattern.com", "Admin@123")
    cust_hdr = {"Authorization": f"Bearer {cust_token}"}
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    # Submit engineering RFQ with SVG drawing previewable inline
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
    assert rfq["casting_alloy"] == "SG/Ductile Iron"
    assert rfq["shrinkage_allowance"] == "1.5%"
    assert rfq["draft_angle"] == "2°"
    assert rfq["core_box_required"] is True

    doc_id = rfq["documents"][0]["id"]
    r_prev = client.get(f"/api/rfqs/documents/{doc_id}/download?preview=true", headers=admin_hdr)
    assert r_prev.status_code == 200
    assert "inline" in r_prev.headers.get("content-disposition", "")

    # Admin sends initial quotation -> Customer requests modification with target_price_inr -> Admin revises & resends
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

    # Low-stock Auto-PO
    mats = client.get("/api/inventory/materials", headers=admin_hdr).json()
    low_mat = next(m for m in mats if m["is_low_stock"])
    r_autopo = client.post(f"/api/inventory/materials/{low_mat['id']}/auto-po", headers=admin_hdr)
    assert r_autopo.status_code == 201, r_autopo.text
    assert r_autopo.json()["po_number"].startswith("PO-KPC-")

