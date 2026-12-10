from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload
from app.auth import require_roles
from app.database import get_db_session
from app.messaging_service import dispatch_automated_message
from app.models import (
    InventoryStock,
    POItem,
    ProductionUpdate,
    PurchaseOrder,
    RawMaterial,
    Supplier,
    SupplierInvoice,
    User,
)
from app.schemas import (
    PurchaseOrderCreate,
    RawMaterialCreate,
    RawMaterialUpdate,
    StockAdjustRequest,
    SupplierCreate,
    SupplierUpdate,
)
from app.ws_manager import record_audit_and_notification, ws_manager

router = APIRouter(prefix="/api/inventory", tags=["Inventory & Procurement"])


@router.get("/materials")
def list_raw_materials(
    current_user: User = Depends(require_roles("ADMIN", "EMPLOYEE")),
    db: Session = Depends(get_db_session),
):
    mats = (
        db.query(RawMaterial)
        .options(joinedload(RawMaterial.stock), joinedload(RawMaterial.supplier))
        .order_by(RawMaterial.id.asc())
        .all()
    )
    results = []
    for m in mats:
        qty = m.stock.quantity_on_hand if m.stock else 0.0
        reserved = m.stock.reserved_quantity if m.stock else 0.0
        results.append(
            {
                "id": m.id,
                "code": m.code,
                "name": m.name,
                "category": m.category,
                "unit": m.unit,
                "unit_cost_inr": float(m.unit_cost_inr),
                "reorder_level": m.reorder_level,
                "quantity_on_hand": qty,
                "reserved_quantity": reserved,
                "available_quantity": round(qty - reserved, 2),
                "is_low_stock": qty <= m.reorder_level,
                "warehouse_location": m.stock.warehouse_location if m.stock else "Odhav Unit-1",
                "supplier_id": m.supplier_id,
                "supplier_name": m.supplier.name if m.supplier else "Direct",
            }
        )
    return results


@router.post("/materials", status_code=status.HTTP_201_CREATED)
async def create_raw_material(
    payload: RawMaterialCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    if db.query(RawMaterial).filter(RawMaterial.code == payload.code).first():
        raise HTTPException(status_code=400, detail="Material code already exists")
    mat = RawMaterial(
        code=payload.code,
        name=payload.name,
        category=payload.category,
        unit=payload.unit,
        unit_cost_inr=payload.unit_cost_inr,
        reorder_level=payload.reorder_level,
        supplier_id=payload.supplier_id,
    )
    db.add(mat)
    db.flush()
    db.add(
        InventoryStock(
            raw_material_id=mat.id,
            quantity_on_hand=payload.initial_quantity,
            reserved_quantity=0.0,
            warehouse_location=payload.warehouse_location,
        )
    )
    db.commit()
    await ws_manager.broadcast_event("INVENTORY_UPDATED", {"material_id": mat.id})
    return {"id": mat.id, "code": mat.code, "name": mat.name}


@router.put("/materials/{material_id}")
async def update_raw_material(
    material_id: int,
    payload: RawMaterialUpdate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    mat = (
        db.query(RawMaterial)
        .options(joinedload(RawMaterial.stock))
        .filter(RawMaterial.id == material_id)
        .first()
    )
    if not mat:
        raise HTTPException(status_code=404, detail="Raw material not found")
    data = payload.model_dump(exclude_unset=True)
    new_qty = data.pop("quantity_on_hand", None)
    new_loc = data.pop("warehouse_location", None)
    if "code" in data and data["code"] != mat.code:
        if db.query(RawMaterial).filter(RawMaterial.code == data["code"], RawMaterial.id != mat.id).first():
            raise HTTPException(status_code=400, detail="Material code already exists")
    for k, v in data.items():
        setattr(mat, k, v)
    if not mat.stock:
        mat.stock = InventoryStock(
            raw_material_id=mat.id,
            quantity_on_hand=float(new_qty or 0.0),
            warehouse_location=new_loc or "Odhav Unit-1",
        )
        db.add(mat.stock)
    else:
        if new_qty is not None:
            mat.stock.quantity_on_hand = round(float(new_qty), 2)
        if new_loc is not None:
            mat.stock.warehouse_location = new_loc
    db.commit()
    await ws_manager.broadcast_event("INVENTORY_UPDATED", {"material_id": mat.id})
    return {"id": mat.id, "code": mat.code, "name": mat.name}


@router.delete("/materials/{material_id}")
async def delete_raw_material(
    material_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    mat = db.query(RawMaterial).filter(RawMaterial.id == material_id).first()
    if not mat:
        raise HTTPException(status_code=404, detail="Raw material not found")
    if db.query(POItem).filter(POItem.raw_material_id == material_id).first():
        raise HTTPException(status_code=400, detail="Cannot delete material linked to Purchase Orders")
    db.query(ProductionUpdate).filter(ProductionUpdate.consumed_material_id == material_id).update(
        {ProductionUpdate.consumed_material_id: None}, synchronize_session=False
    )
    db.delete(mat)
    db.commit()
    await ws_manager.broadcast_event("INVENTORY_UPDATED", {"deleted_material_id": material_id})
    return {"deleted": True, "id": material_id}


@router.post("/materials/{material_id}/adjust")
async def adjust_stock(
    material_id: int,
    payload: StockAdjustRequest,
    current_user: User = Depends(require_roles("ADMIN", "EMPLOYEE")),
    db: Session = Depends(get_db_session),
):
    mat = db.query(RawMaterial).filter(RawMaterial.id == material_id).first()
    stock = (
        db.query(InventoryStock)
        .filter(InventoryStock.raw_material_id == material_id)
        .first()
    )
    if not stock or not mat:
        raise HTTPException(status_code=404, detail="Inventory stock record not found")

    new_qty = max(0.0, round(stock.quantity_on_hand + payload.quantity_delta, 2))
    stock.quantity_on_hand = new_qty
    stock.last_restocked_at = datetime.now(timezone.utc)
    if payload.warehouse_location:
        stock.warehouse_location = payload.warehouse_location
    db.commit()

    is_low = new_qty <= float(mat.reorder_level or 0)
    if is_low:
        dispatch_automated_message(
            db=db,
            event_type="LOW_STOCK_ALERT",
            title=f"Low Stock Alert: {mat.name}",
            message=f"Store stock adjusted ({payload.quantity_delta:+} {mat.unit}). Remaining: {new_qty} {mat.unit} (Reorder level: {mat.reorder_level} {mat.unit}).",
            notify_role="ADMIN",
            link_tab="inventory",
            entity_type="INVENTORY",
            entity_id=str(material_id),
            commit=True,
        )

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role=current_user.role.name,
        action="STOCK_ADJUSTED",
        entity_type="INVENTORY",
        entity_id=str(material_id),
        details={"delta": payload.quantity_delta, "new_qty": new_qty},
    )
    await ws_manager.broadcast_event("INVENTORY_UPDATED", {"material_id": material_id, "quantity_on_hand": new_qty})
    return {"material_id": material_id, "quantity_on_hand": new_qty}


@router.get("/suppliers")
def list_suppliers(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    suppliers = db.query(Supplier).order_by(Supplier.id.asc()).all()
    return [
        {
            "id": s.id,
            "name": s.name,
            "gstin": s.gstin,
            "contact_person": s.contact_person,
            "phone": s.phone,
            "email": s.email,
            "address": s.address,
            "city": s.city,
            "status": s.status,
        }
        for s in suppliers
    ]


@router.post("/suppliers", status_code=status.HTTP_201_CREATED)
async def create_supplier(
    payload: SupplierCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    sup = Supplier(**payload.model_dump())
    db.add(sup)
    db.commit()
    db.refresh(sup)
    return {"id": sup.id, "name": sup.name}


@router.put("/suppliers/{supplier_id}")
async def update_supplier(
    supplier_id: int,
    payload: SupplierUpdate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    sup = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(sup, k, v)
    db.commit()
    await ws_manager.broadcast_event("INVENTORY_UPDATED", {"supplier_id": sup.id})
    return {"id": sup.id, "name": sup.name}


@router.delete("/suppliers/{supplier_id}")
async def delete_supplier(
    supplier_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    sup = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")
    if db.query(PurchaseOrder).filter(PurchaseOrder.supplier_id == supplier_id).first():
        raise HTTPException(status_code=400, detail="Cannot delete supplier with Purchase Order history")
    for mat in db.query(RawMaterial).filter(RawMaterial.supplier_id == supplier_id).all():
        mat.supplier_id = None
    db.delete(sup)
    db.commit()
    await ws_manager.broadcast_event("INVENTORY_UPDATED", {"deleted_supplier_id": supplier_id})
    return {"deleted": True, "id": supplier_id}


@router.get("/purchase-orders")
def list_purchase_orders(
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    pos = (
        db.query(PurchaseOrder)
        .options(
            joinedload(PurchaseOrder.supplier),
            joinedload(PurchaseOrder.items).joinedload(POItem.raw_material),
            joinedload(PurchaseOrder.supplier_invoices),
        )
        .order_by(PurchaseOrder.id.desc())
        .all()
    )
    return [
        {
            "id": po.id,
            "po_number": po.po_number,
            "supplier_id": po.supplier_id,
            "supplier_name": po.supplier.name if po.supplier else "",
            "status": po.status,
            "total_amount_inr": float(po.total_amount_inr),
            "expected_date": po.expected_date,
            "created_at": po.created_at.isoformat(),
            "items": [
                {
                    "id": it.id,
                    "raw_material_id": it.raw_material_id,
                    "material_name": it.raw_material.name if it.raw_material else "",
                    "quantity": it.quantity,
                    "unit_price_inr": float(it.unit_price_inr),
                    "line_total_inr": float(it.line_total_inr),
                }
                for it in po.items
            ],
            "supplier_invoices": [
                {
                    "id": si.id,
                    "invoice_number": si.invoice_number,
                    "amount_inr": float(si.amount_inr),
                    "status": si.status,
                }
                for si in po.supplier_invoices
            ],
        }
        for po in pos
    ]


@router.post("/purchase-orders", status_code=status.HTTP_201_CREATED)
async def create_purchase_order(
    payload: PurchaseOrderCreate,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    if not payload.items:
        raise HTTPException(status_code=400, detail="Purchase order must include at least one item")
    sup = db.query(Supplier).filter(Supplier.id == payload.supplier_id).first()
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")

    total = round(sum(it.quantity * it.unit_price_inr for it in payload.items), 2)
    po_num = f"PO-KPC-2026-{db.query(PurchaseOrder).count() + 1:03d}"
    po = PurchaseOrder(
        po_number=po_num,
        supplier_id=sup.id,
        created_by_id=current_user.id,
        status="ORDERED",
        total_amount_inr=total,
        expected_date=payload.expected_date,
    )
    db.add(po)
    db.flush()

    for it in payload.items:
        db.add(
            POItem(
                po_id=po.id,
                raw_material_id=it.raw_material_id,
                quantity=it.quantity,
                unit_price_inr=it.unit_price_inr,
                line_total_inr=round(it.quantity * it.unit_price_inr, 2),
            )
        )
    db.commit()
    await ws_manager.broadcast_event("INVENTORY_UPDATED", {"po_number": po_num})
    return {"id": po.id, "po_number": po_num, "total_amount_inr": total}


@router.post("/purchase-orders/{po_id}/receive")
async def receive_purchase_order(
    po_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    po = (
        db.query(PurchaseOrder)
        .options(joinedload(PurchaseOrder.items))
        .filter(PurchaseOrder.id == po_id)
        .first()
    )
    if not po:
        raise HTTPException(status_code=404, detail="Purchase Order not found")
    if po.status == "RECEIVED":
        raise HTTPException(status_code=400, detail="Purchase Order already received")

    for it in po.items:
        stock = (
            db.query(InventoryStock)
            .filter(InventoryStock.raw_material_id == it.raw_material_id)
            .first()
        )
        if stock:
            stock.quantity_on_hand = round(stock.quantity_on_hand + it.quantity, 2)
            stock.last_restocked_at = datetime.now(timezone.utc)

    po.status = "RECEIVED"
    sinv_num = f"SINV-KPC-{db.query(SupplierInvoice).count() + 101}"
    db.add(
        SupplierInvoice(
            invoice_number=sinv_num,
            po_id=po.id,
            amount_inr=po.total_amount_inr,
            status="PAID",
        )
    )
    db.commit()
    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="PO_GOODS_RECEIVED",
        entity_type="PURCHASE_ORDER",
        entity_id=str(po.id),
        details={"po_number": po.po_number, "supplier_invoice": sinv_num},
        notify_role="ADMIN",
        notify_title=f"PO {po.po_number} Goods Received",
        notify_message=f"Stock incremented from Purchase Order {po.po_number} ({sinv_num} recorded).",
        link_tab="inventory",
    )
    await ws_manager.broadcast_event("INVENTORY_UPDATED", {"po_id": po.id, "status": "RECEIVED"})
    return {"po_id": po.id, "status": "RECEIVED", "supplier_invoice": sinv_num}


@router.post("/materials/{material_id}/auto-po", status_code=status.HTTP_201_CREATED)
async def auto_create_purchase_order_for_material(
    material_id: int,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db_session),
):
    mat = (
        db.query(RawMaterial)
        .options(joinedload(RawMaterial.stock), joinedload(RawMaterial.supplier))
        .filter(RawMaterial.id == material_id)
        .first()
    )
    if not mat:
        raise HTTPException(status_code=404, detail="Raw material not found")

    sup_id = mat.supplier_id
    if not sup_id:
        fallback_sup = db.query(Supplier).first()
        if not fallback_sup:
            raise HTTPException(status_code=400, detail="No supplier configured for this material")
        sup_id = fallback_sup.id

    on_hand = mat.stock.quantity_on_hand if mat.stock else 0.0
    reorder_qty = round(max(mat.reorder_level * 2 - on_hand, 25.0), 2)
    unit_cost = float(mat.unit_cost_inr)
    total = round(reorder_qty * unit_cost, 2)
    po_num = f"PO-KPC-2026-{db.query(PurchaseOrder).count() + 1:03d}"
    expected = (datetime.now(timezone.utc) + timedelta(days=5)).strftime("%Y-%m-%d")

    po = PurchaseOrder(
        po_number=po_num,
        supplier_id=sup_id,
        created_by_id=current_user.id,
        status="ORDERED",
        total_amount_inr=total,
        expected_date=expected,
    )
    db.add(po)
    db.flush()
    db.add(
        POItem(
            po_id=po.id,
            raw_material_id=mat.id,
            quantity=reorder_qty,
            unit_price_inr=unit_cost,
            line_total_inr=total,
        )
    )
    db.commit()

    record_audit_and_notification(
        db=db,
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="ADMIN",
        action="AUTO_PO_CREATED",
        entity_type="PURCHASE_ORDER",
        entity_id=str(po.id),
        details={"po_number": po_num, "material_code": mat.code, "qty": reorder_qty, "total_inr": total},
    )
    await ws_manager.broadcast_event("INVENTORY_UPDATED", {"po_number": po_num, "material_id": mat.id})
    return {
        "id": po.id,
        "po_number": po_num,
        "material_id": mat.id,
        "material_name": mat.name,
        "ordered_qty": reorder_qty,
        "total_amount_inr": total,
        "expected_date": expected,
    }
