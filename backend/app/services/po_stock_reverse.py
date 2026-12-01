"""Reverse leftover PO-tagged inventory for purchase returns."""

from __future__ import annotations

from datetime import datetime

from fastapi import HTTPException, status

from app.models.inventory import AdjustmentType, InventoryBatch
from app.models.product import Product
from app.models.purchase_order import PurchaseOrder
from app.services.stock import (
    BatchDeduction,
    SignedBatchMove,
    batch_unit_cost,
    get_current_stock,
    log_signed_batch_moves,
    restock_from_deductions,
    sort_batches_fefo,
)


async def leftover_for_po(product_id: str, po_id: str) -> int:
    batches = await InventoryBatch.find(
        InventoryBatch.product_id == product_id,
        InventoryBatch.purchase_order_id == po_id,
        InventoryBatch.quantity > 0,
    ).to_list()
    return sum(batch.quantity for batch in batches)


async def leftover_by_product_for_po(po_id: str, product_ids: list[str] | None = None) -> dict[str, int]:
    """One aggregation: leftover qty per product for a PO."""
    match: dict = {
        "purchase_order_id": po_id,
        "quantity": {"$gt": 0},
    }
    if product_ids:
        match["product_id"] = {"$in": list(product_ids)}
    col = InventoryBatch.get_motor_collection()
    rows = await col.aggregate(
        [
            {"$match": match},
            {"$group": {"_id": "$product_id", "qty": {"$sum": "$quantity"}}},
        ]
    ).to_list(None)
    return {str(r["_id"]): int(r.get("qty") or 0) for r in rows if r.get("_id")}


async def _po_ids_for_supplier(supplier_id: str) -> list[str]:
    """IDs only — no full PO document hydration."""
    col = PurchaseOrder.get_motor_collection()
    cursor = col.find(
        {"supplier_id": supplier_id},
        {"_id": 1},
    )
    return [str(doc["_id"]) for doc in await cursor.to_list(None)]


async def _returnable_po_ids_for_supplier(supplier_id: str) -> list[str]:
    """Committed POs only. Draft and cancelled are ignored, including legacy case."""
    from app.models.purchase_order import COMMITTED_PO_STATUSES, normalized_po_status_expr

    col = PurchaseOrder.get_motor_collection()
    docs = await col.aggregate(
        [
            {"$match": {"supplier_id": supplier_id}},
            {"$addFields": {"_status_norm": normalized_po_status_expr()}},
            {"$match": {"_status_norm": {"$in": list(COMMITTED_PO_STATUSES)}}},
            {"$project": {"_id": 1}},
        ]
    ).to_list(None)
    return [str(doc["_id"]) for doc in docs]


def _missing_catalog_product(product_name: str, product_id: str) -> HTTPException:
    label = (product_name or "").strip() or product_id
    return HTTPException(
        status.HTTP_400_BAD_REQUEST,
        detail=f"Product {label} is no longer in the catalog and cannot be returned",
    )


async def leftover_for_supplier(product_id: str, supplier_id: str) -> int:
    po_ids = await _po_ids_for_supplier(supplier_id)
    if not po_ids:
        return 0
    batches = await InventoryBatch.find(
        InventoryBatch.product_id == product_id,
        {"purchase_order_id": {"$in": po_ids}},
        InventoryBatch.quantity > 0,
    ).to_list()
    return sum(batch.quantity for batch in batches)


async def list_supplier_returnable_batches(supplier_id: str) -> list[InventoryBatch]:
    po_ids = await _po_ids_for_supplier(supplier_id)
    if not po_ids:
        return []
    return await InventoryBatch.find(
        {"purchase_order_id": {"$in": po_ids}, "quantity": {"$gt": 0}},
    ).to_list()


async def _aggregate_batches_by_product(match_filter: dict) -> dict[str, dict]:
    """qty / cost aggregates per product without loading full batch docs into Beanie."""
    col = InventoryBatch.get_motor_collection()
    rows = await col.aggregate(
        [
            {"$match": match_filter},
            {
                "$group": {
                    "_id": "$product_id",
                    "qty": {"$sum": "$quantity"},
                    "cost_sum": {
                        "$sum": {
                            "$cond": [
                                {"$gt": ["$unit_cost", 0]},
                                {"$multiply": ["$unit_cost", "$quantity"]},
                                0,
                            ]
                        }
                    },
                    "cost_qty": {
                        "$sum": {
                            "$cond": [
                                {"$gt": ["$unit_cost", 0]},
                                "$quantity",
                                0,
                            ]
                        }
                    },
                }
            },
        ]
    ).to_list(None)
    out: dict[str, dict] = {}
    for r in rows:
        pid = str(r.get("_id") or "")
        if not pid:
            continue
        out[pid] = {
            "qty": int(r.get("qty") or 0),
            "cost_sum": float(r.get("cost_sum") or 0),
            "cost_qty": int(r.get("cost_qty") or 0),
        }
    return out


async def aggregate_supplier_returnable_by_product(supplier_id: str) -> dict[str, dict]:
    """qty / cost aggregates per product for a supplier's committed POs."""
    po_ids = await _returnable_po_ids_for_supplier(supplier_id)
    if not po_ids:
        return {}
    return await _aggregate_batches_by_product(
        {"purchase_order_id": {"$in": po_ids}, "quantity": {"$gt": 0}}
    )


async def aggregate_all_returnable_by_product() -> dict[str, dict]:
    """qty / cost aggregates per product across all positive inventory batches."""
    return await _aggregate_batches_by_product({"quantity": {"$gt": 0}})


async def _deduct_from_batches(
    batches: list[InventoryBatch],
    quantity: int,
    *,
    product_id: str,
    product_name: str,
) -> list[BatchDeduction]:
    if quantity <= 0:
        return []

    leftover = sum(batch.quantity for batch in batches)
    if leftover < quantity:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Cannot return {quantity} unit(s) of {product_name}: "
                f"only {leftover} leftover from eligible purchase batches."
            ),
        )

    product = await Product.get(product_id)
    if not product:
        raise _missing_catalog_product(product_name, product_id)

    deductions: list[BatchDeduction] = []
    remaining = quantity
    for batch in sort_batches_fefo(batches):
        if remaining <= 0:
            break
        deduct = min(batch.quantity, remaining)
        if deduct <= 0:
            continue
        col = InventoryBatch.get_motor_collection()
        result = await col.update_one(
            {"_id": batch.id, "quantity": {"$gte": deduct}},
            {"$inc": {"quantity": -deduct}},
        )
        if result.matched_count != 1:
            continue
        deductions.append(BatchDeduction(
            product_id=product_id,
            batch_id=str(batch.id),
            quantity=deduct,
            unit_cost=batch_unit_cost(batch, product),
        ))
        remaining -= deduct

    if remaining > 0:
        if deductions:
            await restock_from_deductions(deductions)
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Cannot return {product_name}: leftover stock changed while saving. Try again."
            ),
        )
    return deductions


async def reverse_po_batches(
    *,
    product_id: str,
    product_name: str,
    po_id: str,
    base_qty: int,
    created_by: str,
    reference_id: str,
    reason: str = "Purchase return — reverse receive",
    created_at: datetime | None = None,
    adjustment_ids_out: list | None = None,
) -> list[BatchDeduction]:
    product = await Product.get(product_id)
    if not product:
        raise _missing_catalog_product(product_name, product_id)

    batches = await InventoryBatch.find(
        InventoryBatch.product_id == product_id,
        InventoryBatch.purchase_order_id == po_id,
        InventoryBatch.quantity > 0,
    ).to_list()
    stock_before = await get_current_stock(product_id)
    deductions = await _deduct_from_batches(
        batches, base_qty, product_id=product_id, product_name=product_name,
    )
    rows = await log_signed_batch_moves(
        product=product,
        moves=[
            SignedBatchMove(
                batch_id=d.batch_id,
                quantity=-d.quantity,
                unit_cost=d.unit_cost,
            )
            for d in deductions
        ],
        stock_before=stock_before,
        adjustment_type=AdjustmentType.purchase_return,
        reason=reason,
        created_by=created_by,
        reference_type="purchase_return",
        reference_id=reference_id,
        created_at=created_at,
    )
    if adjustment_ids_out is not None:
        adjustment_ids_out.extend(row.id for row in rows if row.id is not None)
    return deductions


async def reverse_supplier_batches(
    *,
    product_id: str,
    product_name: str,
    supplier_id: str,
    base_qty: int,
    created_by: str,
    reference_id: str,
    reason: str = "Supplier return — reverse stock",
    allow_unlinked: bool = False,
    created_at: datetime | None = None,
    adjustment_ids_out: list | None = None,
) -> list[BatchDeduction]:
    product = await Product.get(product_id)
    if not product:
        raise _missing_catalog_product(product_name, product_id)

    po_ids = await _returnable_po_ids_for_supplier(supplier_id)
    if not po_ids and not allow_unlinked:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"No purchase-order stock found for this supplier to return {product_name}",
        )
    batches = (
        await InventoryBatch.find(
            InventoryBatch.product_id == product_id,
            {"purchase_order_id": {"$in": po_ids}},
            InventoryBatch.quantity > 0,
        ).to_list()
        if po_ids
        else []
    )
    if allow_unlinked and sum(b.quantity for b in batches) < base_qty:
        seen_ids = {b.id for b in batches}
        extra_batches = await InventoryBatch.find(
            InventoryBatch.product_id == product_id,
            InventoryBatch.quantity > 0,
        ).to_list()
        batches.extend(b for b in extra_batches if b.id not in seen_ids)

    stock_before = await get_current_stock(product_id)
    deductions = await _deduct_from_batches(
        batches, base_qty, product_id=product_id, product_name=product_name,
    )
    rows = await log_signed_batch_moves(
        product=product,
        moves=[
            SignedBatchMove(
                batch_id=d.batch_id,
                quantity=-d.quantity,
                unit_cost=d.unit_cost,
            )
            for d in deductions
        ],
        stock_before=stock_before,
        adjustment_type=AdjustmentType.purchase_return,
        reason=reason,
        created_by=created_by,
        reference_type="purchase_return",
        reference_id=reference_id,
        created_at=created_at,
    )
    if adjustment_ids_out is not None:
        adjustment_ids_out.extend(row.id for row in rows if row.id is not None)
    return deductions
