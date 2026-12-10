import time
from pathlib import Path
from typing import List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.responses import RedirectResponse
from starlette.datastructures import UploadFile as StarletteUploadFile
from sqlalchemy.orm import Session, joinedload
from app.auth import get_current_user, require_roles
from app.database import get_db_session
from app.storage import delete_asset_from_supabase, upload_asset_to_supabase
from app.models import (
    Category,
    OrderItem,
    Product,
    ProductImage,
    RFQ,
    Review,
    SiteMediaAsset,
    SubCategory,
    User,
)
from app.routes.auth import get_company_info
from app.routes.media import _serialize_media
from app.schemas import (
    CategoryCreate,
    CategoryUpdate,
    ProductCreate,
    ProductUpdate,
    ReviewCreate,
    SubCategoryCreate,
)
from app.seed import PRODUCT_SVG_SPECS, render_product_svg_markup
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/catalogue", tags=["Catalogue & Reviews"])

ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".svg"}
MIME_BY_EXT = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
}


def _serialize_product(p: Product) -> dict:
    avg_rating = (
        round(sum(r.rating for r in p.reviews) / len(p.reviews), 1)
        if p.reviews
        else 5.0
    )
    sorted_imgs = sorted(p.images, key=lambda img: (not img.is_primary, img.id))
    primary_url = sorted_imgs[0].image_url if sorted_imgs else "/api/catalogue/images/crankcase.svg"
    raw_supported = getattr(p, "supported_materials", None) or ""
    materials_list = [m.strip() for m in raw_supported.split(",") if m.strip()]
    if not materials_list and p.material:
        materials_list = [p.material.strip()]
    return {
        "id": p.id,
        "sku": p.sku,
        "name": p.name,
        "category_id": p.category_id,
        "category_name": p.category.name if p.category else None,
        "sub_category_id": p.sub_category_id,
        "sub_category_name": p.sub_category.name if p.sub_category else None,
        "pattern_type": p.pattern_type,
        "material": p.material,
        "supported_materials": ", ".join(materials_list),
        "supported_materials_list": materials_list,
        "dimensions_mm": p.dimensions_mm,
        "tolerance_grade": p.tolerance_grade,
        "surface_finish": p.surface_finish,
        "application": p.application,
        "base_price_inr": float(p.base_price_inr),
        "lead_time_days": p.lead_time_days,
        "min_order_qty": p.min_order_qty,
        "hsn_code": p.hsn_code,
        "description": p.description,
        "status": p.status,
        "image_url": primary_url,
        "images": [
            {
                "id": img.id,
                "image_url": img.image_url,
                "alt_text": img.alt_text,
                "is_primary": img.is_primary,
                "is_uploaded": bool(img.image_url and img.image_url.startswith("/api/catalogue/images/db/")),
            }
            for img in sorted_imgs
        ],
        "avg_rating": avg_rating,
        "review_count": len(p.reviews),
        "reviews": [
            {
                "id": r.id,
                "rating": r.rating,
                "title": r.title,
                "comment": r.comment,
                "author": r.user.full_name if r.user else "Verified Buyer",
                "created_at": r.created_at.isoformat(),
            }
            for r in p.reviews
        ],
    }


@router.get("/images/db/{image_id}")
def get_db_product_image(image_id: int, db: Session = Depends(get_db_session)):
    """Serve DB-stored uploaded product photo (compatible locally and on Vercel)."""
    img = db.query(ProductImage).filter(ProductImage.id == image_id).first()
    if not img:
        raise HTTPException(status_code=404, detail="Product image not found")
    if getattr(img, "external_url", None):
        return RedirectResponse(
            url=img.external_url,
            status_code=302,
            headers={"Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"},
        )
    if img.image_data is None:
        raise HTTPException(status_code=404, detail="Product image not found")
    return Response(
        content=img.image_data,
        media_type=img.mime_type or "image/png",
        headers={"Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"},
    )


@router.get("/images/{filename}")
def get_product_svg_image(filename: str):
    """Serve crisp KPC CAD SVG previews directly from memory (100% serverless-safe)."""
    spec = PRODUCT_SVG_SPECS.get(filename) or PRODUCT_SVG_SPECS["crankcase.svg"]
    svg = render_product_svg_markup(*spec)
    return Response(
        content=svg,
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"},
    )


def _query_products_data(
    db: Session,
    search: Optional[str] = None,
    category_id: Optional[int] = None,
    material: Optional[str] = None,
    include_hidden: bool = False,
) -> list[dict]:
    query = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.sub_category),
        joinedload(Product.images),
        joinedload(Product.reviews).joinedload(Review.user),
    )
    if not include_hidden:
        query = query.filter(Product.status == "ACTIVE")
    if category_id:
        query = query.filter(Product.category_id == category_id)
    if material:
        query = query.filter(Product.material.ilike(f"%{material}%"))
    products = query.order_by(Product.id.asc()).all()
    if search:
        s = search.lower()
        products = [
            p
            for p in products
            if s in p.name.lower()
            or s in p.material.lower()
            or s in p.pattern_type.lower()
            or s in p.application.lower()
            or s in p.sku.lower()
        ]
    return [_serialize_product(p) for p in products]


@router.get("/home-bundle")
def get_home_bundle(db: Session = Depends(get_db_session)):
    """Single-request storefront payload combining company, categories, products, and showcase media."""
    company = get_company_info(db)
    categories = _query_categories_data(db, include_hidden=False)
    products = _query_products_data(db, include_hidden=False)
    media_rows = (
        db.query(SiteMediaAsset)
        .filter(SiteMediaAsset.is_active.is_(True))
        .order_by(SiteMediaAsset.display_order.asc(), SiteMediaAsset.id.asc())
        .all()
    )
    media_assets = [_serialize_media(a) for a in media_rows]
    return {
        "company": company,
        "categories": categories,
        "products": products,
        "media_assets": media_assets,
        "pricing_mode": company.get("catalogue_price_mode", "CUSTOM_QUOTE"),
    }


def _query_categories_data(db: Session, include_hidden: bool = False) -> list[dict]:
    query = db.query(Category).options(joinedload(Category.sub_categories))
    if not include_hidden:
        query = query.filter(Category.status == "ACTIVE")
    cats = query.order_by(Category.id.asc()).all()
    return [
        {
            "id": c.id,
            "name": c.name,
            "slug": c.slug,
            "description": c.description,
            "status": c.status,
            "sub_categories": [
                {"id": sc.id, "category_id": sc.category_id, "name": sc.name, "slug": sc.slug, "description": sc.description}
                for sc in c.sub_categories
            ],
        }
        for c in cats
    ]


@router.get("/categories")
def list_categories(
    include_hidden: bool = Query(False),
    db: Session = Depends(get_db_session),
):
    return _query_categories_data(db, include_hidden=include_hidden)


@router.post("/categories", status_code=status.HTTP_201_CREATED)
async def create_category(
    payload: CategoryCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    slug = payload.name.lower().replace("&", "and").replace(" ", "-")
    if db.query(Category).filter(Category.name == payload.name).first():
        raise HTTPException(status_code=400, detail="Category already exists")
    cat = Category(
        name=payload.name,
        slug=slug,
        description=payload.description,
        status=payload.status,
    )
    db.add(cat)
    db.commit()
    db.refresh(cat)
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"category_id": cat.id})
    return {"id": cat.id, "name": cat.name, "slug": cat.slug, "description": cat.description, "status": cat.status}


@router.put("/categories/{category_id}")
async def update_category(
    category_id: int,
    payload: CategoryUpdate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    cat = db.query(Category).filter(Category.id == category_id).first()
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data and data["name"]:
        cat.name = data["name"]
        cat.slug = data["name"].lower().replace("&", "and").replace(" ", "-")
    if "description" in data:
        cat.description = data["description"]
    if "status" in data and data["status"]:
        cat.status = data["status"]
    db.commit()
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"category_id": cat.id})
    return {"id": cat.id, "name": cat.name, "slug": cat.slug, "description": cat.description, "status": cat.status}


@router.delete("/categories/{category_id}")
async def delete_category(
    category_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    cat = db.query(Category).filter(Category.id == category_id).first()
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")
    if db.query(Product).filter(Product.category_id == category_id).count() > 0:
        raise HTTPException(
            status_code=409,
            detail="Cannot delete category that still contains products. Delete or reassign products first.",
        )
    db.delete(cat)
    db.commit()
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"deleted_category_id": category_id})
    return {"message": "Category deleted", "category_id": category_id}


@router.post("/subcategories", status_code=status.HTTP_201_CREATED)
async def create_subcategory(
    payload: SubCategoryCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    cat = db.query(Category).filter(Category.id == payload.category_id).first()
    if not cat:
        raise HTTPException(status_code=404, detail="Parent category not found")
    slug = payload.name.lower().replace("&", "and").replace(" ", "-")
    sub = SubCategory(
        category_id=payload.category_id,
        name=payload.name,
        slug=slug,
        description=payload.description,
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"sub_category_id": sub.id})
    return {"id": sub.id, "category_id": sub.category_id, "name": sub.name, "slug": sub.slug}


@router.delete("/subcategories/{sub_id}")
async def delete_subcategory(
    sub_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    sub = db.query(SubCategory).filter(SubCategory.id == sub_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Sub-category not found")
    db.query(Product).filter(Product.sub_category_id == sub_id).update({"sub_category_id": None})
    db.delete(sub)
    db.commit()
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"deleted_sub_category_id": sub_id})
    return {"message": "Sub-category deleted", "sub_category_id": sub_id}


@router.get("/products")
def list_products(
    search: Optional[str] = Query(None),
    category_id: Optional[int] = Query(None),
    material: Optional[str] = Query(None),
    include_hidden: bool = Query(False),
    db: Session = Depends(get_db_session),
):
    return _query_products_data(
        db,
        search=search,
        category_id=category_id,
        material=material,
        include_hidden=include_hidden,
    )


@router.get("/products/{product_id}")
def get_product(product_id: int, db: Session = Depends(get_db_session)):
    product = (
        db.query(Product)
        .options(
            joinedload(Product.category),
            joinedload(Product.sub_category),
            joinedload(Product.images),
            joinedload(Product.reviews).joinedload(Review.user),
        )
        .filter(Product.id == product_id)
        .first()
    )
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    return _serialize_product(product)


@router.post("/products", status_code=status.HTTP_201_CREATED)
async def create_product(
    payload: ProductCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    if db.query(Product).filter(Product.sku == payload.sku).first():
        raise HTTPException(status_code=400, detail="SKU already exists")
    data = payload.model_dump(exclude={"image_url", "skip_placeholder"})
    prod = Product(**data)
    db.add(prod)
    db.flush()
    if payload.image_url or not payload.skip_placeholder:
        db.add(
            ProductImage(
                product_id=prod.id,
                image_url=payload.image_url or "/api/catalogue/images/crankcase.svg",
                alt_text=prod.name,
                is_primary=True,
            )
        )
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="PRODUCT_CREATED",
        entity_type="PRODUCT",
        entity_id=str(prod.id),
        details={"sku": prod.sku, "name": prod.name},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"product_id": prod.id})
    return get_product(prod.id, db)


def _is_svg_placeholder(img: ProductImage) -> bool:
    url = (img.image_url or "").lower()
    return (
        (img.mime_type == "image/svg+xml")
        or (url.startswith("/api/catalogue/images/") and url.endswith(".svg"))
        or (url.startswith("/images/") and url.endswith(".svg"))
    )


async def _store_product_image_uploads(
    db: Session,
    prod: Product,
    files: List[UploadFile],
    make_primary: bool = False,
    primary_index: Optional[int] = None,
) -> list[int]:
    valid_uploads = [u for u in (files or []) if getattr(u, "filename", None)]
    if not valid_uploads:
        raise HTTPException(status_code=400, detail="At least one image file is required")

    parsed_files = []
    has_real_upload = False
    for upload in valid_uploads:
        ext = Path(upload.filename).suffix.lower()
        if ext not in ALLOWED_IMAGE_EXTS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported image format '{ext}'. Allowed: .jpg, .jpeg, .png, .webp, .svg",
            )
        content = await upload.read()
        if not content:
            raise HTTPException(status_code=400, detail="Uploaded image file is empty")
        if len(content) > 2 * 1024 * 1024:
            raise HTTPException(
                status_code=413,
                detail=f"Image '{upload.filename}' exceeds 2 MB limit. Please compress or pick an image under 2 MB.",
            )
        if ext != ".svg":
            has_real_upload = True
        parsed_files.append((upload, ext, content))

    existing_imgs = db.query(ProductImage).filter(ProductImage.product_id == prod.id).all()
    if has_real_upload:
        for old_img in list(existing_imgs):
            if _is_svg_placeholder(old_img):
                db.delete(old_img)
                existing_imgs.remove(old_img)
        db.flush()

    has_existing = len(existing_imgs) > 0
    has_real_existing = any(not _is_svg_placeholder(img) for img in existing_imgs)
    target_primary_idx = (
        primary_index
        if primary_index is not None and 0 <= primary_index < len(parsed_files)
        else 0
    )

    uploaded_ids = []
    for idx, (upload, ext, content) in enumerate(parsed_files):
        is_real = ext != ".svg"
        should_auto_primary = is_real and not has_real_existing and idx == target_primary_idx
        explicit_primary = (make_primary or primary_index is not None) and idx == target_primary_idx
        set_primary = explicit_primary or should_auto_primary or (not has_existing and idx == target_primary_idx)
        if set_primary:
            db.query(ProductImage).filter(ProductImage.product_id == prod.id).update(
                {"is_primary": False}
            )
            if is_real:
                has_real_existing = True

        mime = upload.content_type or MIME_BY_EXT.get(ext, "image/png")
        if ext == ".svg":
            mime = "image/svg+xml"

        external_url = await upload_asset_to_supabase(
            f"products/{prod.id}", upload.filename, content, mime
        )

        img = ProductImage(
            product_id=prod.id,
            image_url=external_url or "db://pending",
            alt_text=f"{prod.name} - {Path(upload.filename).name}",
            is_primary=set_primary,
            image_data=None if external_url else content,
            mime_type=mime,
            external_url=external_url,
        )
        db.add(img)
        db.flush()
        if not external_url:
            img.image_url = f"/api/catalogue/images/db/{img.id}?v={len(content)}"
        uploaded_ids.append(img.id)

    return uploaded_ids


@router.post("/products/with-photos", status_code=status.HTTP_201_CREATED)
async def create_product_with_photos(
    category_id: int = Form(...),
    sku: str = Form(...),
    name: str = Form(...),
    pattern_type: str = Form(...),
    material: str = Form(...),
    supported_materials: Optional[str] = Form(None),
    dimensions_mm: str = Form(...),
    tolerance_grade: str = Form(...),
    surface_finish: str = Form("Foundry Protective Coat"),
    application: str = Form("Industrial Casting"),
    base_price_inr: float = Form(...),
    lead_time_days: int = Form(...),
    description: str = Form(...),
    sub_category_id: Optional[int] = Form(None),
    hsn_code: str = Form("8480"),
    primary_index: int = Form(0),
    files: List[UploadFile] = File(default=[]),
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    sku_clean = sku.strip()
    if len(sku_clean) < 2:
        raise HTTPException(status_code=400, detail="SKU must be at least 2 characters")
    if base_price_inr <= 0:
        raise HTTPException(status_code=400, detail="Indicative price must be greater than 0")
    if lead_time_days < 1:
        raise HTTPException(status_code=400, detail="Lead time must be at least 1 day")
    if db.query(Product).filter(Product.sku == sku_clean).first():
        raise HTTPException(status_code=400, detail="SKU already exists")

    prod = Product(
        category_id=category_id,
        sub_category_id=sub_category_id,
        sku=sku_clean,
        name=name.strip(),
        pattern_type=pattern_type.strip(),
        material=material.strip(),
        supported_materials=(supported_materials or material).strip(),
        dimensions_mm=dimensions_mm.strip(),
        tolerance_grade=tolerance_grade.strip(),
        surface_finish=surface_finish.strip(),
        application=application.strip(),
        base_price_inr=base_price_inr,
        lead_time_days=lead_time_days,
        hsn_code=hsn_code.strip() or "8480",
        description=description.strip(),
    )
    db.add(prod)
    db.flush()

    valid_files = [f for f in (files or []) if getattr(f, "filename", None)]
    uploaded_ids = []
    if valid_files:
        uploaded_ids = await _store_product_image_uploads(
            db, prod, valid_files, make_primary=True, primary_index=primary_index
        )
    else:
        db.add(
            ProductImage(
                product_id=prod.id,
                image_url="/api/catalogue/images/crankcase.svg",
                alt_text=prod.name,
                is_primary=True,
            )
        )

    db.commit()
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="PRODUCT_CREATED",
        entity_type="PRODUCT",
        entity_id=str(prod.id),
        details={"sku": prod.sku, "name": prod.name, "image_ids": uploaded_ids},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"product_id": prod.id})
    return get_product(prod.id, db)


@router.put("/products/{product_id}")
async def update_product(
    product_id: int,
    payload: ProductUpdate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    prod = db.query(Product).filter(Product.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(prod, k, v)
    db.commit()
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="PRODUCT_UPDATED",
        entity_type="PRODUCT",
        entity_id=str(prod.id),
        details={"name": prod.name, "status": prod.status},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"product_id": prod.id})
    return get_product(prod.id, db)


@router.patch("/products/{product_id}/visibility")
async def toggle_product_visibility(
    product_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    prod = db.query(Product).filter(Product.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    prod.status = "HIDDEN" if prod.status == "ACTIVE" else "ACTIVE"
    db.commit()
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"product_id": prod.id, "status": prod.status})
    return get_product(prod.id, db)


@router.delete("/products/{product_id}")
async def delete_product(
    product_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    prod = db.query(Product).filter(Product.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    sku = prod.sku
    name = prod.name
    old_external_urls = [
        img.external_url for img in (prod.images or []) if getattr(img, "external_url", None)
    ]
    # Detach optional FK links on historical RFQs / OrderItems before removing product
    db.query(RFQ).filter(RFQ.product_id == product_id).update({"product_id": None})
    db.query(OrderItem).filter(OrderItem.product_id == product_id).update({"product_id": None})
    db.query(Review).filter(Review.product_id == product_id).delete()
    db.delete(prod)
    db.commit()
    for ext_url in old_external_urls:
        await delete_asset_from_supabase(ext_url)
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="PRODUCT_DELETED",
        entity_type="PRODUCT",
        entity_id=str(product_id),
        details={"sku": sku, "name": name},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"deleted_product_id": product_id})
    return {"message": f"Product {sku} deleted", "product_id": product_id}


@router.post("/products/{product_id}/images", status_code=status.HTTP_201_CREATED)
async def upload_product_images(
    product_id: int,
    files: List[UploadFile] = File(...),
    make_primary: bool = Form(False),
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    prod = db.query(Product).filter(Product.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")

    uploaded_ids = await _store_product_image_uploads(
        db, prod, files, make_primary=make_primary, primary_index=0 if make_primary else None
    )
    db.commit()
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="PRODUCT_IMAGES_UPLOADED",
        entity_type="PRODUCT",
        entity_id=str(product_id),
        details={"image_ids": uploaded_ids},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"product_id": product_id})
    return get_product(product_id, db)


@router.put("/products/{product_id}/images/{image_id}")
async def update_product_image(
    product_id: int,
    image_id: int,
    request: Request,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    img = (
        db.query(ProductImage)
        .filter(ProductImage.id == image_id, ProductImage.product_id == product_id)
        .first()
    )
    if not img:
        raise HTTPException(status_code=404, detail="Product image not found")

    prod = db.query(Product).filter(Product.id == product_id).first()
    content_type = (request.headers.get("content-type") or "").lower()
    old_external_url = getattr(img, "external_url", None)
    replaced_external_url = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        if "alt_text" in form and form["alt_text"] is not None:
            img.alt_text = str(form["alt_text"]).strip() or (prod.name if prod else img.alt_text)
        if "is_primary" in form and form["is_primary"] not in (None, ""):
            if str(form["is_primary"]).lower() in {"true", "1", "yes", "on"}:
                db.query(ProductImage).filter(ProductImage.product_id == product_id).update(
                    {"is_primary": False}
                )
                img.is_primary = True
        maybe_file = form.get("file")
        if isinstance(maybe_file, StarletteUploadFile) and maybe_file.filename:
            ext = Path(maybe_file.filename).suffix.lower()
            if ext not in ALLOWED_IMAGE_EXTS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Unsupported image format '{ext}'. Allowed: .jpg, .jpeg, .png, .webp, .svg",
                )
            content = await maybe_file.read()
            if not content:
                raise HTTPException(status_code=400, detail="Uploaded image file is empty")
            if len(content) > 2 * 1024 * 1024:
                raise HTTPException(
                    status_code=413,
                    detail=f"Image '{maybe_file.filename}' exceeds 2 MB limit.",
                )
            mime = "image/svg+xml" if ext == ".svg" else (maybe_file.content_type or MIME_BY_EXT.get(ext, "image/jpeg"))
            external_url = await upload_asset_to_supabase(
                f"products/{product_id}", maybe_file.filename, content, mime
            )
            img.image_data = None if external_url else content
            img.external_url = external_url
            img.mime_type = mime
            img.image_url = external_url or f"/api/catalogue/images/db/{img.id}?v={len(content)}&t={int(time.time() * 1000)}"
            if old_external_url and old_external_url != external_url:
                replaced_external_url = old_external_url
    else:
        try:
            body = await request.json()
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid request body") from exc
        if not isinstance(body, dict):
            raise HTTPException(status_code=400, detail="JSON body must be an object")
        if "alt_text" in body and body["alt_text"] is not None:
            img.alt_text = str(body["alt_text"]).strip() or (prod.name if prod else img.alt_text)
        if body.get("is_primary") is True:
            db.query(ProductImage).filter(ProductImage.product_id == product_id).update(
                {"is_primary": False}
            )
            img.is_primary = True

    db.commit()
    if replaced_external_url:
        await delete_asset_from_supabase(replaced_external_url)
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="PRODUCT_IMAGE_UPDATED",
        entity_type="PRODUCT",
        entity_id=str(product_id),
        details={"updated_image_id": image_id},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"product_id": product_id, "updated_image_id": image_id})
    return get_product(product_id, db)


@router.patch("/products/{product_id}/images/{image_id}/primary")
async def set_primary_product_image(
    product_id: int,
    image_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    img = (
        db.query(ProductImage)
        .filter(ProductImage.id == image_id, ProductImage.product_id == product_id)
        .first()
    )
    if not img:
        raise HTTPException(status_code=404, detail="Product image not found")

    db.query(ProductImage).filter(ProductImage.product_id == product_id).update(
        {"is_primary": False}
    )
    img.is_primary = True
    db.commit()
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"product_id": product_id, "primary_image_id": image_id})
    return get_product(product_id, db)


@router.delete("/products/{product_id}/images/{image_id}")
async def delete_product_image(
    product_id: int,
    image_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    img = (
        db.query(ProductImage)
        .filter(ProductImage.id == image_id, ProductImage.product_id == product_id)
        .first()
    )
    if not img:
        raise HTTPException(status_code=404, detail="Product image not found")

    was_primary = img.is_primary
    old_external_url = getattr(img, "external_url", None)
    db.delete(img)
    db.flush()

    if was_primary:
        next_img = (
            db.query(ProductImage)
            .filter(ProductImage.product_id == product_id)
            .order_by(ProductImage.id.asc())
            .first()
        )
        if next_img:
            next_img.is_primary = True

    db.commit()
    if old_external_url:
        await delete_asset_from_supabase(old_external_url)
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="PRODUCT_IMAGE_DELETED",
        entity_type="PRODUCT",
        entity_id=str(product_id),
        details={"deleted_image_id": image_id},
    )
    await ws_manager.broadcast_event("CATALOGUE_UPDATED", {"product_id": product_id})
    return get_product(product_id, db)


@router.post("/reviews", status_code=status.HTTP_201_CREATED)
async def create_review(
    payload: ReviewCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    prod = db.query(Product).filter(Product.id == payload.product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    review = Review(
        product_id=payload.product_id,
        order_id=payload.order_id,
        user_id=current_user.id,
        rating=payload.rating,
        title=payload.title,
        comment=payload.comment,
        is_verified=True,
    )
    db.add(review)
    db.commit()
    db.refresh(review)
    await ws_manager.broadcast_event("REVIEW_ADDED", {"product_id": payload.product_id})
    return {"id": review.id, "message": "Review published successfully"}
