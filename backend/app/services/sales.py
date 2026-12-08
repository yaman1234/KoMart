"""Sale recording — transactions as the sales ledger with stock audit trail."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status

from app.models.customer import Customer, MembershipTier
from app.models.transaction import Transaction, TransactionItem, BatchAllocation, TransactionStatus
from bson import ObjectId as BsonObjectId

from app.models.inventory import AdjustmentType, InventoryBatch, StockAdjustment
from app.models.product import (
    Product,
    SellMode,
    product_is_billable,
    billable_rejection_detail,
    _pack_billable_price,
)
from app.schemas.transaction import TransactionCreate, TransactionResponse
from app.services.stock import (
    BatchDeduction,
    SignedBatchMove,
    assert_stock_matches_ledger,
    check_stock_available,
    deduct_stock_fefo,
    get_current_stock,
    get_current_stock_batch,
    log_signed_batch_moves,
    restock_from_deductions,
)
from app.services.store_settings import get_store_settings
from app.services.time_nepal import ensure_utc, resolve_sale_created_at, to_npt, to_utc_iso
from beanie import PydanticObjectId
from pymongo import ReturnDocument


def _base_quantity(item: TransactionItem) -> int:
    factor = getattr(item, "unit_factor", None) or 1
    return item.quantity * max(1, factor)


def _resolve_server_line_pricing(product: Product, sell_uom: str) -> tuple[float, int, str]:
    """
    Authoritative unit price + factor from catalog (mirrors frontend uomSell).
    Returns (price, unit_factor, normalized_sell_uom).
    """
    units = int(getattr(product, "units_per_buy_uom", 1) or 1)
    mode = getattr(product, "sell_mode", SellMode.unit) or SellMode.unit
    buy_uom = (getattr(product, "buy_uom", None) or "").strip()
    base_uom = (getattr(product, "uom", None) or buy_uom or "").strip()
    requested = (sell_uom or "").strip()

    def _eq(a: str, b: str) -> bool:
        return bool(a) and bool(b) and a.casefold() == b.casefold()

    pack_price = _pack_billable_price(product)
    piece_price = float(product.selling_price or 0)

    want_pack = False
    if mode == SellMode.piece:
        want_pack = False
    elif mode == SellMode.unit and units > 1:
        want_pack = True
    elif mode == SellMode.both and units > 1:
        if requested and _eq(requested, buy_uom):
            want_pack = True
        elif requested and _eq(requested, base_uom):
            want_pack = False
        else:
            # Default to piece when ambiguous; pack if only pack is billable.
            want_pack = piece_price <= 0 and pack_price > 0

    if want_pack and units > 1 and pack_price > 0 and buy_uom:
        return round(pack_price, 2), units, buy_uom
    if piece_price <= 0:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=billable_rejection_detail(product),
        )
    return round(piece_price, 2), 1, base_uom or buy_uom or requested


async def _load_products_map(product_ids: list[str]) -> dict[str, Product]:
    ids = list(dict.fromkeys(product_ids))
    if not ids:
        return {}
    products = await Product.find(
        {"_id": {"$in": [PydanticObjectId(pid) for pid in ids]}},
    ).to_list()
    return {str(p.id): p for p in products}


def _compute_tier(total_spent: float) -> MembershipTier:
    if total_spent >= 100000:
        return MembershipTier.platinum
    if total_spent >= 50000:
        return MembershipTier.gold
    if total_spent >= 25000:
        return MembershipTier.silver
    return MembershipTier.bronze


async def _next_txn_number() -> str:
    settings = await get_store_settings()
    prefix_base = (settings.transaction_prefix or "TXN").strip().upper()
    prefix = f"{prefix_base}-"
    col = Transaction.get_motor_collection()
    counters = col.database["counters"]
    counter_id = f"txn_seq:{prefix}"
    max_seq = 0
    last_doc = await col.find_one(
        {"transaction_number": {"$regex": f"^{prefix}\\d+$"}},
        sort=[("transaction_number", -1)],
    )
    if last_doc:
        try:
            max_seq = int(str(last_doc["transaction_number"]).split("-")[-1])
        except (ValueError, IndexError):
            max_seq = 0
    if max_seq > 0:
        await counters.update_one(
            {"_id": counter_id},
            {"$max": {"seq": max_seq}},
            upsert=True,
        )
    updated = await counters.find_one_and_update(
        {"_id": counter_id},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    seq = int(updated["seq"])
    return f"{prefix}{str(seq).zfill(4)}"


from app.schemas.discount import EvaluateCartItem
from app.services.discounts import evaluate_discounts


async def prepare_sale_body(body: TransactionCreate) -> TransactionCreate:
    """Apply promotion rules server-side, normalize prices/factors, validate loyalty."""
    if getattr(body, "is_online_order", False) and not body.customer_id:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Online / delivery orders require a selected customer (not Walk-In)",
        )
    product_map = await _load_products_map([i.product_id for i in body.items])

    priced_items: list[TransactionItem] = []
    for item in body.items:
        product = product_map.get(item.product_id)
        if not product:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Product not found")
        if not product_is_billable(product):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=billable_rejection_detail(product),
            )
        price, factor, sell_uom = _resolve_server_line_pricing(
            product, getattr(item, "sell_uom", "") or "",
        )
        priced_items.append(
            item.model_copy(
                update={
                    "price": price,
                    "unit_factor": factor,
                    "sell_uom": sell_uom,
                    "name": product.name,
                    "sku": product.sku,
                }
            )
        )

    evaluate_items: list[EvaluateCartItem] = []
    for item in priced_items:
        product = product_map[item.product_id]
        evaluate_items.append(
            EvaluateCartItem(
                product_id=item.product_id,
                price=item.price,
                quantity=item.quantity,
                category=product.category if product else "",
                sell_uom=getattr(item, "sell_uom", "") or "",
            )
        )

    evaluated = await evaluate_discounts(
        evaluate_items,
        coupon_code=body.coupon_code or "",
        excluded_promotions=getattr(body, "excluded_promotions", None) or [],
    )
    items = []
    for i, item in enumerate(priced_items):
        per_unit = (
            evaluated.line_items[i].per_unit_discount
            if i < len(evaluated.line_items)
            else item.discount
        )
        items.append(item.model_copy(update={"discount": per_unit}))

    line_discount_total = sum(i.discount * i.quantity for i in items)
    subtotal = round(sum(i.price * i.quantity for i in items), 2)

    loyalty = max(0, int(body.loyalty_points_redeemed or 0))
    if loyalty > 0:
        if not body.customer_id:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Loyalty redeem requires a customer",
            )
        customer = await Customer.get(body.customer_id)
        if not customer:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Customer not found")
        if loyalty > int(customer.loyalty_points or 0):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=f"Insufficient loyalty points. Available: {customer.loyalty_points}",
            )

    settings = await get_store_settings()
    redeem_rate = max(1, int(getattr(settings, "loyalty_redeem_rate", 1) or 1))
    loyalty_value = round(loyalty * redeem_rate, 2)

    manual = max(0.0, body.manual_discount)
    if manual == 0 and body.discount > 0 and not body.applied_promotions:
        manual = max(0.0, body.discount - evaluated.cart_discount - loyalty_value)

    txn_discount = round(evaluated.cart_discount + manual + loyalty_value, 2)
    raw_round_off = round(float(getattr(body, "round_off", 0.0) or 0.0), 2)
    round_off = max(-5.0, min(5.0, raw_round_off))
    tax = max(0.0, round(float(body.tax or 0), 2))
    total = round(subtotal - line_discount_total - txn_discount + tax + round_off, 2)
    if total < 0:
        total = 0.0
    if tax == 0.0 and total > 0 and bool((getattr(settings, "vat_number", "") or "").strip()):
        rate_pct = float(getattr(settings, "tax_rate", 0.0) or 0.0)
        if rate_pct > 0:
            tax = round(total * rate_pct / (100.0 + rate_pct), 2)

    return body.model_copy(
        update={
            "items": items,
            "subtotal": subtotal,
            "promotion_discount": evaluated.promotion_discount_total,
            "manual_discount": manual,
            "loyalty_points_redeemed": loyalty,
            "discount": txn_discount,
            "applied_promotions": evaluated.applied_promotions,
            "round_off": round_off,
            "tax": tax,
            "total": total,
        }
    )


def _to_response(txn: Transaction) -> TransactionResponse:
    return TransactionResponse(
        id=str(txn.id),
        transaction_number=txn.transaction_number,
        customer_id=txn.customer_id,
        customer_name=txn.customer_name,
        items=txn.items,
        subtotal=txn.subtotal,
        discount=txn.discount,
        promotion_discount=getattr(txn, "promotion_discount", 0.0) or 0.0,
        manual_discount=getattr(txn, "manual_discount", 0.0) or 0.0,
        applied_promotions=getattr(txn, "applied_promotions", []) or [],
        coupon_code=getattr(txn, "coupon_code", "") or "",
        tax=txn.tax,
        round_off=float(getattr(txn, "round_off", 0.0) or 0.0),
        loyalty_points_redeemed=txn.loyalty_points_redeemed,
        total=txn.total,
        payment_method=txn.payment_method,
        status=getattr(txn, "status", TransactionStatus.completed),
        void_reason=getattr(txn, "void_reason", "") or "",
        notes=getattr(txn, "notes", "") or "",
        is_online_order=getattr(txn, "is_online_order", False) or False,
        order_source=getattr(txn, "order_source", None),
        created_by=txn.created_by,
        cashier_id=txn.cashier_id,
        created_at=to_utc_iso(txn.created_at),
        total_cost=round(getattr(txn, "total_cost", 0.0) or 0.0, 2),
    )


async def record_sale(
    body: TransactionCreate,
    cashier_id: str | None = None,
    *,
    apply_loyalty: bool = True,
    skip_server_pricing: bool = False,
) -> TransactionResponse:
    if not skip_server_pricing:
        body = await prepare_sale_body(body)
    else:
        # Backfill: keep Excel/catalog prices already on the body; zero promos/loyalty.
        subtotal = round(sum(i.price * i.quantity for i in body.items), 2)
        manual = max(0.0, min(float(body.manual_discount or 0), subtotal))
        body = body.model_copy(
            update={
                "subtotal": subtotal,
                "promotion_discount": 0.0,
                "manual_discount": manual,
                "loyalty_points_redeemed": 0,
                "discount": manual,
                "applied_promotions": [],
                "coupon_code": "",
                "tax": 0.0,
                "round_off": 0.0,
                "total": round(max(0.0, subtotal - manual), 2),
            }
        )
    product_map = await _load_products_map([i.product_id for i in body.items])
    stock_map = await get_current_stock_batch(list(product_map.keys()))

    needed_by_pid: dict[str, int] = {}
    for item in body.items:
        product = product_map.get(item.product_id)
        if not product:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Product not found")
        if not product_is_billable(product):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=billable_rejection_detail(product),
            )
        needed_by_pid[item.product_id] = needed_by_pid.get(item.product_id, 0) + _base_quantity(item)

    for pid, needed in needed_by_pid.items():
        if needed > 0:
            available = stock_map.get(pid, 0)
            if available < needed:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail=f"Insufficient stock. Available: {available}, requested: {needed}",
                )

    txn_number = await _next_txn_number()
    all_deductions: list[BatchDeduction] = []
    adjustment_ids: list[str] = []
    enriched_items: list[TransactionItem] = []
    txn_id: str | None = None

    try:
        for item in body.items:
            product = product_map[item.product_id]
            stock_before = stock_map.get(item.product_id, 0)
            base_qty = _base_quantity(item)

            deductions = await deduct_stock_fefo(item.product_id, base_qty, product=product)
            all_deductions.extend(deductions)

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
                adjustment_type=AdjustmentType.sale,
                reason=f"Sale {txn_number}",
                created_by=body.created_by,
                unit_selling_price=item.price,
                line_discount=item.discount,
                category=product.category,
            )
            adjustment_ids.extend(str(row.id) for row in rows)
            running_stock = stock_before - sum(d.quantity for d in deductions)
            stock_map[item.product_id] = running_stock
            await assert_stock_matches_ledger(
                item.product_id,
                stock_before,
                -base_qty,
                running_stock,
                check_on_hand=False,
            )

            total_line_cost = sum(d.quantity * d.unit_cost for d in deductions)
            weighted_cost = (
                total_line_cost / base_qty if base_qty else product.cost_price
            )
            allocations = [
                BatchAllocation(
                    batch_id=d.batch_id,
                    quantity=d.quantity,
                    unit_cost=d.unit_cost,
                )
                for d in deductions
            ]
            enriched_items.append(
                item.model_copy(
                    update={
                        "list_price": item.price,
                        "unit_cost": round(weighted_cost, 4),
                        "category": product.category,
                        "batch_allocations": allocations,
                    }
                )
            )

        # unit_cost is per base unit; multiply by base qty (sell qty × factor), not sell qty alone.
        total_cost = round(
            sum(i.unit_cost * _base_quantity(i) for i in enriched_items),
            2,
        )
        txn_payload = body.model_dump(exclude={"sale_date"})
        txn_payload["items"] = enriched_items
        txn_payload["total_cost"] = total_cost

        created_at = ensure_utc(resolve_sale_created_at(body.sale_date))

        txn = Transaction(
            transaction_number=txn_number,
            cashier_id=cashier_id,
            created_at=created_at,
            updated_at=created_at,
            **txn_payload,
        )
        await txn.insert()
        txn_id = str(txn.id)

        if float(txn.total or 0) > 0:
            from app.services.wallet_ledger import post_sale
            await post_sale(txn, created_by=txn.created_by or "")

        if adjustment_ids:
            await StockAdjustment.get_motor_collection().update_many(
                {"_id": {"$in": [BsonObjectId(aid) for aid in adjustment_ids]}},
                {
                    "$set": {
                        "transaction_id": txn_id,
                        "reference_type": "sale",
                        "reference_id": txn_id,
                    }
                },
            )

        if apply_loyalty and body.customer_id:
            settings = await get_store_settings()
            pts_per_currency = max(1, int(getattr(settings, "loyalty_points_per_currency", 100) or 100))
            points_earned = int(body.total / pts_per_currency)
            net_points_delta = points_earned - int(body.loyalty_points_redeemed or 0)
            cust_col = Customer.get_motor_collection()
            updated_cust = await cust_col.find_one_and_update(
                {"_id": PydanticObjectId(body.customer_id)},
                {"$inc": {"loyalty_points": net_points_delta, "total_spent": float(body.total)}},
                return_document=ReturnDocument.AFTER,
            )
            if updated_cust:
                new_pts = max(0, int(updated_cust.get("loyalty_points", 0) or 0))
                new_spent = max(0.0, float(updated_cust.get("total_spent", 0.0) or 0.0))
                await cust_col.update_one(
                    {"_id": updated_cust["_id"]},
                    {"$set": {
                        "loyalty_points": new_pts,
                        "total_spent": new_spent,
                        "membership_tier": _compute_tier(new_spent).value,
                    }},
                )

        from app.services.response_cache import bump_commerce_caches
        await bump_commerce_caches()
        return _to_response(txn)

    except Exception:
        if txn_id:
            from app.services.wallet_ledger import delete_reference
            await delete_reference("transaction", txn_id)
            txn = await Transaction.get(txn_id)
            if txn:
                await txn.delete()
        if adjustment_ids:
            for adj_id in adjustment_ids:
                adj = await StockAdjustment.get(adj_id)
                if adj:
                    await adj.delete()
        if all_deductions:
            await restock_from_deductions(all_deductions)
        raise


def _item_base_qty(item: TransactionItem | dict, old_item: TransactionItem | None = None) -> int:
    if isinstance(item, dict):
        sell_qty = int(item.get("quantity", 0) or 0)
        factor = max(1, int(item.get("unit_factor") or 0) or 0)
        if factor <= 1 and old_item is not None:
            factor = max(1, getattr(old_item, "unit_factor", None) or 1)
        return sell_qty * max(1, factor)
    return _base_quantity(item)


def _allocations_to_restock(
    product_id: str,
    allocs: list[BatchAllocation],
    qty: int,
) -> tuple[list[BatchDeduction], list[BatchAllocation]]:
    """Take `qty` units back from stored allocations. Returns (restocks, leftover allocs)."""
    remaining = qty
    restocks: list[BatchDeduction] = []
    leftover: list[BatchAllocation] = []
    for alloc in allocs:
        if remaining <= 0:
            leftover.append(alloc)
            continue
        take = min(alloc.quantity, remaining)
        restocks.append(BatchDeduction(
            product_id=product_id,
            batch_id=alloc.batch_id,
            quantity=take,
            unit_cost=alloc.unit_cost,
        ))
        kept = alloc.quantity - take
        if kept > 0:
            leftover.append(BatchAllocation(
                batch_id=alloc.batch_id,
                quantity=kept,
                unit_cost=alloc.unit_cost,
            ))
        remaining -= take
    if remaining > 0:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Cannot restock sale edit: stored allocations are smaller than the quantity reduction",
        )
    return restocks, leftover


async def reallocate_batches(txn: Transaction, new_items: list[dict]) -> dict[str, list[BatchAllocation]]:
    """Apply sale-edit stock deltas and ledger lines. Returns new allocations by product."""
    old_map: dict[str, TransactionItem] = {}
    old_base_map: dict[str, int] = {}
    for item in txn.items:
        old_map.setdefault(item.product_id, item)
        old_base_map[item.product_id] = old_base_map.get(item.product_id, 0) + _base_quantity(item)
    new_map: dict[str, int] = {}
    for raw in new_items:
        pid = raw.get("product_id")
        if not pid:
            continue
        new_map[pid] = new_map.get(pid, 0) + _item_base_qty(raw, old_map.get(pid))

    deltas: list[tuple[str, int]] = []
    for pid, new_base in new_map.items():
        old_base = old_base_map.get(pid, 0)
        delta = new_base - old_base
        if delta != 0:
            deltas.append((pid, delta))
    for pid, old_base in old_base_map.items():
        if pid not in new_map and old_base > 0:
            deltas.append((pid, -old_base))

    for pid, delta in deltas:
        if delta > 0:
            await check_stock_available(pid, delta)

    product_ids = list({pid for pid, _ in deltas})
    products = await _load_products_map(product_ids)
    created_by = txn.created_by or ""
    reason = f"Sale edit {txn.transaction_number}"
    txn_id = str(txn.id)

    applied_deducts: list[BatchDeduction] = []
    applied_restocks: list[BatchDeduction] = []
    ledger_ids: list[str] = []
    new_allocs: dict[str, list[BatchAllocation]] = {
        pid: list(item.batch_allocations) for pid, item in old_map.items()
    }

    try:
        for pid, delta in deltas:
            product = products.get(pid)
            if not product:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Product not found")
            old_item = old_map.get(pid)
            stock_before = await get_current_stock(pid)

            if delta > 0:
                deductions = await deduct_stock_fefo(pid, delta)
                applied_deducts.extend(deductions)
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
                    adjustment_type=AdjustmentType.sale,
                    reason=reason,
                    created_by=created_by,
                    transaction_id=txn_id,
                    reference_type="sale",
                    reference_id=txn_id,
                    category=product.category,
                )
                ledger_ids.extend(str(row.id) for row in rows)
                extra = [
                    BatchAllocation(
                        batch_id=d.batch_id,
                        quantity=d.quantity,
                        unit_cost=d.unit_cost,
                    )
                    for d in deductions
                ]
                new_allocs[pid] = list(old_item.batch_allocations if old_item else []) + extra
            else:
                restock_qty = abs(delta)
                source_allocs = list(old_item.batch_allocations) if old_item else []
                restocks, leftover = _allocations_to_restock(pid, source_allocs, restock_qty)
                await restock_from_deductions(restocks)
                applied_restocks.extend(restocks)
                rows = await log_signed_batch_moves(
                    product=product,
                    moves=[
                        SignedBatchMove(
                            batch_id=d.batch_id,
                            quantity=d.quantity,
                            unit_cost=d.unit_cost,
                        )
                        for d in restocks
                    ],
                    stock_before=stock_before,
                    adjustment_type=AdjustmentType.sale,
                    reason=reason,
                    created_by=created_by,
                    transaction_id=txn_id,
                    reference_type="sale",
                    reference_id=txn_id,
                    category=product.category,
                )
                ledger_ids.extend(str(row.id) for row in rows)
                if pid in new_map:
                    new_allocs[pid] = leftover
                else:
                    new_allocs.pop(pid, None)

            on_hand = await get_current_stock(pid)
            await assert_stock_matches_ledger(pid, stock_before, -delta, on_hand)
    except Exception:
        if ledger_ids:
            for adj_id in ledger_ids:
                adj = await StockAdjustment.get(adj_id)
                if adj:
                    await adj.delete()
        if applied_deducts:
            await restock_from_deductions(applied_deducts)
        if applied_restocks:
            col = InventoryBatch.get_motor_collection()
            for d in applied_restocks:
                await col.update_one(
                    {"_id": BsonObjectId(d.batch_id), "quantity": {"$gte": d.quantity}},
                    {"$inc": {"quantity": -d.quantity}},
                )
        raise

    for pid, item in old_map.items():
        if pid not in new_allocs and pid in new_map:
            new_allocs[pid] = list(item.batch_allocations)
    return new_allocs


async def update_transaction(txn_id: str, body: "TransactionUpdate") -> TransactionResponse:
    """Update sale metadata (customer, payment, discount, line items, notes)."""
    from app.schemas.transaction import TransactionUpdate as TxnUpdate
    from app.services.wallet_ledger import delete_reference, post_sale

    txn = await Transaction.get(txn_id)
    if not txn:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Transaction not found")
    if txn.status == TransactionStatus.voided:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Cannot edit a voided transaction")

    updates: dict = {}
    data = body.model_dump(exclude_unset=True) if isinstance(body, TxnUpdate) else body
    prev_method = (
        txn.payment_method.value
        if hasattr(txn.payment_method, "value")
        else str(txn.payment_method)
    )
    prev_total = float(txn.total or 0)

    if "customer_id" in data:
        cid = data["customer_id"]
        if cid:
            customer = await Customer.get(cid)
            if not customer:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Customer not found")
            updates["customer_id"] = cid
            updates["customer_name"] = data.get("customer_name") or customer.name
        else:
            updates["customer_id"] = None
            updates["customer_name"] = data.get("customer_name") or "Walk-In Customer"

    if "customer_name" in data and "customer_id" not in data:
        updates["customer_name"] = data["customer_name"]

    if "payment_method" in data and data["payment_method"] is not None:
        updates["payment_method"] = data["payment_method"]

    if "notes" in data and data["notes"] is not None:
        updates["notes"] = data["notes"][:500]

    if "tax" in data and data["tax"] is not None:
        updates["tax"] = max(0.0, float(data["tax"]))

    if "loyalty_points_redeemed" in data and data["loyalty_points_redeemed"] is not None:
        new_loyalty = max(0, int(data["loyalty_points_redeemed"]))
        cid = updates.get("customer_id", txn.customer_id)
        if new_loyalty > 0:
            if not cid:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Loyalty redeem requires a customer",
                )
            customer = await Customer.get(cid)
            if not customer:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Customer not found")
            available = int(customer.loyalty_points or 0) + int(txn.loyalty_points_redeemed or 0)
            if new_loyalty > available:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail=f"Insufficient loyalty points. Available: {available}",
                )
        updates["loyalty_points_redeemed"] = new_loyalty

    if "round_off" in data and data["round_off"] is not None:
        raw_ro = round(float(data["round_off"]), 2)
        updates["round_off"] = max(-5.0, min(5.0, raw_ro))

    effective_items = txn.items
    if "items" in data and data["items"] is not None:
        new_items_raw = data["items"]
        if not isinstance(new_items_raw, list) or len(new_items_raw) == 0:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Items list cannot be empty")

        old_by_pid = {i.product_id: i for i in txn.items}
        missing_pids = [
            raw.get("product_id")
            for raw in new_items_raw
            if raw.get("product_id") and raw.get("product_id") not in old_by_pid
        ]
        added_products = await _load_products_map(missing_pids) if missing_pids else {}
        validated: list[TransactionItem] = []
        for raw in new_items_raw:
            pid = raw.get("product_id")
            qty = int(raw.get("quantity", 0))
            if not pid or qty < 1:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid item in update")
            old = old_by_pid.get(pid)
            if old is not None:
                price = float(raw.get("unit_price", old.price) or old.price)
                line_disc = float(raw.get("line_discount", 0) or 0)
                factor = max(1, getattr(old, "unit_factor", None) or 1)
                item_name = old.name
                item_sku = old.sku
                item_sell_uom = getattr(old, "sell_uom", "")
                item_cat = getattr(old, "category", "")
            else:
                prod = added_products.get(pid)
                if not prod:
                    raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Product not found")
                srv_price, factor, item_sell_uom = _resolve_server_line_pricing(
                    prod, raw.get("sell_uom", "") or ""
                )
                raw_price = float(raw.get("unit_price", 0) or 0)
                price = raw_price if raw_price > 0 else srv_price
                line_disc = float(raw.get("line_discount", 0) or 0)
                item_name = prod.name
                item_sku = prod.sku
                item_cat = prod.category
            validated.append(TransactionItem(
                product_id=pid,
                name=item_name,
                sku=item_sku,
                price=max(0.0, price),
                quantity=max(1, qty),
                discount=max(0.0, line_disc),
                unit_factor=factor,
                sell_uom=item_sell_uom,
                category=item_cat,
            ))

        realloc_payload = [
            {
                "product_id": item.product_id,
                "quantity": item.quantity,
                "unit_factor": item.unit_factor,
            }
            for item in validated
        ]
        new_allocs = await reallocate_batches(txn, realloc_payload)
        for item in validated:
            allocs = new_allocs.get(item.product_id, [])
            item.batch_allocations = allocs
            base = _base_quantity(item)
            total_cost = sum(a.quantity * a.unit_cost for a in allocs)
            item.unit_cost = round(total_cost / base, 4) if base else item.unit_cost

        effective_items = validated
        updates["items"] = [i.model_dump() for i in validated]
        updates["subtotal"] = round(sum(i.price * i.quantity for i in validated), 2)
        updates["total_cost"] = round(
            sum(i.unit_cost * _base_quantity(i) for i in validated),
            2,
        )

    recalc_keys = {"items", "discount", "manual_discount", "tax", "round_off", "loyalty_points_redeemed"}
    if any(k in data for k in recalc_keys):
        line_discount = sum(i.discount * i.quantity for i in effective_items)
        current_subtotal = updates.get("subtotal", txn.subtotal)
        max_discount = max(0.0, current_subtotal - line_discount)

        settings = await get_store_settings()
        redeem_rate = max(1, int(getattr(settings, "loyalty_redeem_rate", 1) or 1))
        current_loyalty = updates.get("loyalty_points_redeemed", txn.loyalty_points_redeemed or 0)
        loyalty_value = round(float(current_loyalty) * float(redeem_rate), 2)

        if "discount" in data and data["discount"] is not None:
            discount = float(data["discount"])
            if discount > max_discount:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Discount cannot exceed subtotal",
                )
            if "manual_discount" in data and data["manual_discount"] is not None:
                manual = max(0.0, min(float(data["manual_discount"]), max_discount))
                updates["manual_discount"] = manual
            else:
                manual = min(float(txn.manual_discount or 0.0), max_discount)
                updates["manual_discount"] = manual
            promotion = max(0.0, round(discount - manual - loyalty_value, 2))
            updates["promotion_discount"] = promotion
            updates["discount"] = discount
        else:
            manual = (
                max(0.0, float(data["manual_discount"]))
                if "manual_discount" in data and data["manual_discount"] is not None
                else float(txn.manual_discount or 0.0)
            )
            manual = min(manual, max_discount)
            updates["manual_discount"] = manual
            promotion = float(txn.promotion_discount or 0.0)
            discount = min(max_discount, round(promotion + manual + loyalty_value, 2))
            updates["discount"] = discount

        current_tax = updates.get("tax", txn.tax)
        current_round_off = updates.get("round_off", txn.round_off)
        updates["total"] = max(
            0.0,
            round(current_subtotal - line_discount - discount + float(current_tax or 0) + float(current_round_off or 0), 2),
        )

    if not updates:
        return _to_response(txn)

    updates["version"] = int(getattr(txn, "version", 1) or 1) + 1
    updates["updated_at"] = datetime.now(timezone.utc)
    await txn.set(updates)
    refreshed = await Transaction.get(txn_id)
    if not refreshed:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Transaction not found")

    new_method = (
        refreshed.payment_method.value
        if hasattr(refreshed.payment_method, "value")
        else str(refreshed.payment_method)
    )
    new_total = float(refreshed.total or 0)
    items_changed = "items" in updates
    if new_method != prev_method or abs(new_total - prev_total) > 0.001:
        # Rewrite ledger so wallet balances match the edited sale.
        await delete_reference("transaction", txn_id)
        await post_sale(refreshed, created_by=refreshed.created_by or "")
    if items_changed or new_method != prev_method or abs(new_total - prev_total) > 0.001:
        from app.services.response_cache import bump_commerce_caches
        await bump_commerce_caches()

    return _to_response(refreshed)


async def void_sale(txn_id: str, reason: str, voided_by: str) -> TransactionResponse:
    """Void a completed sale; restock from stored batch allocations and reverse loyalty."""
    txn = await Transaction.get(txn_id)
    if not txn:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Transaction not found")
    if txn.status == TransactionStatus.voided:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Cannot edit a voided transaction")

    if not reason.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Void reason is required")

    now = datetime.now(timezone.utc)
    # Atomic claim: only one concurrent void wins.
    col = Transaction.get_motor_collection()
    claim = await col.update_one(
        {
            "_id": PydanticObjectId(txn_id),
            "status": {"$ne": TransactionStatus.voided.value},
        },
        {
            "$set": {
                "status": TransactionStatus.voided.value,
                "void_reason": reason.strip(),
                "voided_at": now,
                "voided_by": voided_by,
                "updated_at": now,
            },
        },
    )
    if claim.matched_count != 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Transaction already voided")

    deductions: list[BatchDeduction] = []
    for item in txn.items:
        for alloc in item.batch_allocations:
            deductions.append(
                BatchDeduction(
                    product_id=item.product_id,
                    batch_id=alloc.batch_id,
                    quantity=alloc.quantity,
                    unit_cost=alloc.unit_cost,
                ),
            )
    if deductions:
        by_product: dict[str, list[BatchDeduction]] = {}
        for d in deductions:
            by_product.setdefault(d.product_id, []).append(d)
        stock_before_map = {
            pid: await get_current_stock(pid) for pid in by_product
        }
        products = await _load_products_map(list(by_product))
        try:
            await restock_from_deductions(deductions)
        except Exception:
            await col.update_one(
                {"_id": PydanticObjectId(txn_id)},
                {"$set": {
                    "status": txn.status.value,
                    "void_reason": txn.void_reason,
                    "voided_at": txn.voided_at,
                    "voided_by": txn.voided_by,
                    "updated_at": txn.updated_at,
                }},
            )
            raise
        for pid, product_deds in by_product.items():
            product = products.get(pid)
            if not product:
                continue
            await log_signed_batch_moves(
                product=product,
                moves=[
                    SignedBatchMove(
                        batch_id=d.batch_id,
                        quantity=d.quantity,
                        unit_cost=d.unit_cost,
                    )
                    for d in product_deds
                ],
                stock_before=stock_before_map[pid],
                adjustment_type=AdjustmentType.void,
                reason=f"Void {txn.transaction_number}",
                created_by=voided_by,
                transaction_id=txn_id,
                reference_type="sale",
                reference_id=txn_id,
                category=product.category,
            )

    if txn.customer_id:
        settings = await get_store_settings()
        pts_per_currency = max(1, int(getattr(settings, "loyalty_points_per_currency", 100) or 100))
        points_earned = int(txn.total / pts_per_currency)
        points_delta = int(txn.loyalty_points_redeemed or 0) - points_earned
        cust_col = Customer.get_motor_collection()
        updated_cust = await cust_col.find_one_and_update(
            {"_id": PydanticObjectId(txn.customer_id)},
            {"$inc": {"loyalty_points": points_delta, "total_spent": -float(txn.total)}},
            return_document=ReturnDocument.AFTER,
        )
        if updated_cust:
            new_pts = max(0, int(updated_cust.get("loyalty_points", 0) or 0))
            new_spent = max(0.0, float(updated_cust.get("total_spent", 0.0) or 0.0))
            await cust_col.update_one(
                {"_id": updated_cust["_id"]},
                {"$set": {
                    "loyalty_points": new_pts,
                    "total_spent": new_spent,
                    "membership_tier": _compute_tier(new_spent).value,
                }},
            )

    from app.services.wallet_ledger import reverse_reference
    await reverse_reference(
        reference_type="transaction",
        reference_id=txn_id,
        reason=reason.strip(),
        created_by=voided_by,
        date=to_npt(now).date().isoformat(),
    )

    refreshed = await Transaction.get(txn_id)
    from app.services.response_cache import bump_commerce_caches
    await bump_commerce_caches()
    return _to_response(refreshed)  # type: ignore[arg-type]
