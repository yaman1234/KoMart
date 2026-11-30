from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from math import ceil

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth.dependencies import get_current_user, require_manager_or_above
from app.models.customer import Customer
from app.models.expense import Expense as ExpenseDoc
from app.models.inventory import InventoryBatch
from app.models.product import Product, ProductStatus
from app.models.purchase_order import POStatus, PurchaseOrder
from app.models.day_close import DayClose
from app.models.transaction import Transaction, TransactionStatus
from app.models.user import User
from app.services.payment_methods import normalize_payment_method
from app.services.expense_helpers import is_purchase_order_payment, is_setup_investment
import re
from app.schemas.common import PaginatedResponse
from app.schemas.dashboard import RevenueDataPoint, SalesByCategory
from app.schemas.reports import (
    DeadStockProduct,
    DailySummary,
    DailySalesBlock,
    DailyExpensesBlock,
    DailyCashBlock,
    WalletDayBookBlock,
    DayCloseBlock,
    ExpenseByCategory,
    ExpenseDataPoint,
    ExpenseSummary,
    ExpiringProductRow,
    InventoryCategoryBreakdown,
    InventoryReportSummary,
    LowStockProductRow,
    LoyaltySummary,
    MarginByCategory,
    ProfitDataPoint,
    SoldProduct,
    ProfitSummary,
    PurchaseOrderStatusCount,
    PurchaseOrdersSummary,
    PurchasingBySupplier,
    SalesByCashier,
    SalesByDayOfWeek,
    SalesByHour,
    SalesByPaymentMethod,
    SalesSummary,
    TopCustomer,
    # Phase 2 schemas
    ExecutiveFinancialSummary,
    SalesPerformanceReport,
    SoldProductWithMargin,
    PurchasingPayablesReport,
    InventoryHealthReport,
    CashFlowStatement,
    LossAuditReport,
)
from app.services.reporting import (
    aggregate_inventory_by_category,
    aggregate_inventory_summary_and_categories,
    aggregate_items_sold_with_margin,
    aggregate_last_sale_before,
    aggregate_product_inventory_stats,
    aggregate_sales_by_day,
    aggregate_sold_product_ids,
    build_product_cache,
    collect_product_ids,
    days_until,
    fetch_transactions,
    fill_daily_revenue,
    line_cogs,
    line_discount,
    line_gross,
    line_revenue,
    parse_date_range,
)
from app.services.retail_finance import (
    calculate_cash_flow_statement,
    calculate_trading_pnl,
    generate_executive_financial_summary,
    generate_sales_performance_report,
)
from app.services.procurement_reports import (
    generate_inventory_health_report,
    generate_loss_audit_report,
    generate_purchasing_payables_report,
)
from app.services.stock import (
    classify_on_hand_stock,
    expiring_product_ids,
    get_current_stock,
    get_current_stock_batch,
)
from app.services.time_nepal import npt_day_end_utc, npt_day_start_utc, to_npt

router = APIRouter(prefix="/reports", tags=["Reports"])

DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


@router.get("/sales-summary", response_model=SalesSummary)
async def sales_summary(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    rows = await Transaction.get_motor_collection().aggregate([
        {
            "$match": {
                "created_at": {"$gte": start, "$lte": end},
                "status": {"$ne": TransactionStatus.voided.value},
            }
        },
        {
            "$project": {
                "total": {"$ifNull": ["$total", 0]},
                "discount": {"$ifNull": ["$discount", 0]},
                "tax": {"$ifNull": ["$tax", 0]},
                "round_off": {"$ifNull": ["$round_off", 0]},
                "units": {"$sum": "$items.quantity"},
                "line_discounts": {
                    "$sum": {
                        "$map": {
                            "input": {"$ifNull": ["$items", []]},
                            "as": "it",
                            "in": {"$multiply": [{"$ifNull": ["$$it.discount", 0]}, "$$it.quantity"]},
                        }
                    }
                },
            }
        },
        {
            "$group": {
                "_id": None,
                "total_revenue": {"$sum": "$total"},
                "count": {"$sum": 1},
                "units": {"$sum": "$units"},
                "bill_discount": {"$sum": "$discount"},
                "line_discounts": {"$sum": "$line_discounts"},
                "tax": {"$sum": "$tax"},
                "round_off": {"$sum": "$round_off"},
            }
        },
    ]).to_list(1)
    r = rows[0] if rows else {}
    total_revenue = float(r.get("total_revenue") or 0.0)
    count = int(r.get("count") or 0)
    units = int(r.get("units") or 0)
    bill_discount = float(r.get("bill_discount") or 0.0)
    line_discounts = float(r.get("line_discounts") or 0.0)
    tax = float(r.get("tax") or 0.0)
    round_off = float(r.get("round_off") or 0.0)
    return SalesSummary(
        total_revenue=round(total_revenue, 2),
        transaction_count=count,
        avg_basket=round(total_revenue / count, 2) if count else 0.0,
        total_units_sold=units,
        total_discount=round(line_discounts + bill_discount, 2),
        bill_discount=round(bill_discount, 2),
        tax=round(tax, 2),
        round_off=round(round_off, 2),
    )


@router.get("/sales-by-payment-method", response_model=list[SalesByPaymentMethod])
async def sales_by_payment_method(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    rows = await Transaction.get_motor_collection().aggregate([
        {
            "$match": {
                "created_at": {"$gte": start, "$lte": end},
                "status": {"$ne": TransactionStatus.voided.value},
            }
        },
        {
            "$group": {
                "_id": "$payment_method",
                "revenue": {"$sum": "$total"},
                "count": {"$sum": 1},
            }
        },
    ]).to_list(None)
    stats: dict[str, dict] = defaultdict(lambda: {"revenue": 0.0, "count": 0})
    for row in rows:
        method = normalize_payment_method(str(row.get("_id") or "cash"))
        stats[method]["revenue"] += float(row.get("revenue") or 0.0)
        stats[method]["count"] += int(row.get("count") or 0)
    return [
        SalesByPaymentMethod(
            payment_method=method,
            revenue=round(v["revenue"], 2),
            count=v["count"],
        )
        for method, v in sorted(stats.items(), key=lambda x: x[1]["revenue"], reverse=True)
    ]


_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


@router.get("/daily-summary", response_model=DailySummary)
async def daily_summary_report(
    date: str = Query(..., description="Calendar day YYYY-MM-DD"),
    _: User = Depends(require_manager_or_above),
):
    if not _ISO_DATE_RE.match(date):
        raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD")

    start = npt_day_start_utc(date)
    end = npt_day_end_utc(date)

    txns = await Transaction.find({
        "created_at": {"$gte": start, "$lte": end},
        "status": {"$ne": TransactionStatus.voided.value},
    }).to_list()

    total_revenue = round(sum(t.total for t in txns), 2)
    payment_stats: dict[str, dict] = defaultdict(lambda: {"revenue": 0.0, "count": 0})
    cash_sales = 0.0
    for txn in txns:
        method = normalize_payment_method(
            txn.payment_method.value if hasattr(txn.payment_method, "value") else str(txn.payment_method)
        )
        payment_stats[method]["revenue"] += txn.total
        payment_stats[method]["count"] += 1
        if method == "cash":
            cash_sales += txn.total
    cash_sales = round(cash_sales, 2)

    expenses = await ExpenseDoc.find({"date": date}).to_list()
    total_expenses = round(sum(e.amount for e in expenses), 2)
    setup_investment = round(sum(e.amount for e in expenses if is_setup_investment(e)), 2)
    po_paid = round(sum(e.amount for e in expenses if not is_setup_investment(e) and is_purchase_order_payment(e)), 2)
    operating = round(total_expenses - setup_investment - po_paid, 2)
    cash_expenses = round(
        sum(
            e.amount
            for e in expenses
            if normalize_payment_method(e.payment_method) == "cash"
        ),
        2,
    )

    day_close = await DayClose.find_one(DayClose.date == date)

    from app.services.wallet_ledger import build_day_book
    wallet_blocks = await build_day_book(date)
    cash_block_data = next((b for b in wallet_blocks if b["wallet"] == "cash"), None)
    if cash_block_data:
        opening = cash_block_data["opening"]
        cash_sales = cash_block_data["sales_in"]
        cash_expenses = cash_block_data["expenses_out"]
        expected = cash_block_data["expected"]
        raw_closing = cash_block_data["closing"]
        closing = float(raw_closing or 0)
        if raw_closing is None:
            variance = 0.0
        else:
            variance = float(cash_block_data["variance"] or 0) if cash_block_data["variance"] is not None else round(closing - expected, 2)
        transfers_in = cash_block_data["transfers_in"]
        transfers_out = cash_block_data["transfers_out"]
        adjustments_in = cash_block_data["adjustments_in"]
        adjustments_out = cash_block_data["adjustments_out"]
    else:
        opening = float(day_close.opening_cash) if day_close else 0.0
        closing = float(day_close.closing_cash) if day_close else 0.0
        expected = round(opening + cash_sales - cash_expenses, 2)
        variance = round(closing - expected, 2)
        transfers_in = transfers_out = adjustments_in = adjustments_out = 0.0

    by_payment = [
        SalesByPaymentMethod(
            payment_method=method,
            revenue=round(v["revenue"], 2),
            count=v["count"],
        )
        for method, v in sorted(payment_stats.items(), key=lambda x: x[1]["revenue"], reverse=True)
    ]

    day_close_block = None
    if day_close:
        closed_at = getattr(day_close, "closed_at", None)
        status_raw = getattr(day_close, "status", None) or "open"
        status_val = status_raw.value if hasattr(status_raw, "value") else str(status_raw)
        day_close_block = DayCloseBlock(
            date=day_close.date,
            opening_cash=day_close.opening_cash,
            closing_cash=day_close.closing_cash,
            closing_bank=getattr(day_close, "closing_bank", None),
            closing_esewa=getattr(day_close, "closing_esewa", None),
            notes=day_close.notes or "",
            status=status_val,
            closed_at=closed_at.isoformat() if closed_at else None,
            closed_by=getattr(day_close, "closed_by", "") or "",
            updated_by=day_close.updated_by or day_close.created_by or "",
            updated_at=day_close.updated_at.isoformat(),
        )

    return DailySummary(
        date=date,
        sales=DailySalesBlock(total_revenue=total_revenue, transaction_count=len(txns)),
        expenses=DailyExpensesBlock(
            total=total_expenses,
            setup_investment=setup_investment,
            operating=operating,
            po_paid=po_paid,
        ),
        by_payment_method=by_payment,
        cash=DailyCashBlock(
            opening=opening,
            cash_sales=cash_sales,
            cash_expenses=cash_expenses,
            transfers_in=transfers_in,
            transfers_out=transfers_out,
            adjustments_in=adjustments_in,
            adjustments_out=adjustments_out,
            expected=expected,
            closing=closing,
            variance=variance,
        ),
        wallets=[WalletDayBookBlock(**b) for b in wallet_blocks],
        day_close=day_close_block,
    )


@router.get("/revenue", response_model=list[RevenueDataPoint])
async def revenue_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    daily_totals = await aggregate_sales_by_day(start, end)
    return [
        RevenueDataPoint(date=day, revenue=round(revenue, 2))
        for day, revenue in fill_daily_revenue(start, end, daily_totals)
    ]


@router.get("/top-products", response_model=list[SoldProduct])
async def top_products_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    limit: int = Query(5000, ge=1, le=5000),
    _: User = Depends(require_manager_or_above),
):
    """All products sold in range (Items Sold), not top-N only."""
    start, end = parse_date_range(start_date, end_date)
    agg_rows = await Transaction.get_motor_collection().aggregate([
        {
            "$match": {
                "created_at": {"$gte": start, "$lte": end},
                "status": {"$ne": TransactionStatus.voided.value},
            }
        },
        {"$unwind": "$items"},
        {
            "$group": {
                "_id": "$items.product_id",
                "name": {"$first": "$items.name"},
                "qty": {"$sum": "$items.quantity"},
                "gross": {"$sum": {"$multiply": ["$items.price", "$items.quantity"]}},
                "discount": {"$sum": {"$multiply": [{"$ifNull": ["$items.discount", 0]}, "$items.quantity"]}},
                "revenue": {
                    "$sum": {
                        "$subtract": [
                            {"$multiply": ["$items.price", "$items.quantity"]},
                            {"$multiply": [{"$ifNull": ["$items.discount", 0]}, "$items.quantity"]},
                        ]
                    }
                },
            }
        },
        {"$sort": {"revenue": -1}},
        {"$limit": limit},
    ]).to_list(limit)

    rows = []
    for v in agg_rows:
        qty = float(v["qty"] or 0)
        gross = float(v["gross"] or 0)
        line_disc = float(v["discount"] or 0)
        unit_price = round(gross / qty, 2) if qty else 0.0
        rows.append(
            SoldProduct(
                product_id=v["_id"],
                name=v["name"],
                quantity_sold=round(qty, 2),
                unit_selling_price=unit_price,
                line_discount=round(line_disc, 2),
                bill_discount=0.0,
                discount_given=round(line_disc, 2),
                line_total=round(gross, 2),
                revenue=round(float(v["revenue"] or 0), 2),
            )
        )
    return rows


@router.get("/sales-by-category", response_model=list[SalesByCategory])
async def sales_by_category_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    rows = await Transaction.get_motor_collection().aggregate([
        {
            "$match": {
                "created_at": {"$gte": start, "$lte": end},
                "status": {"$ne": TransactionStatus.voided.value},
            }
        },
        {"$unwind": "$items"},
        {
            "$group": {
                "_id": "$items.product_id",
                "qty": {"$sum": "$items.quantity"},
                "revenue": {
                    "$sum": {
                        "$subtract": [
                            {"$multiply": ["$items.price", "$items.quantity"]},
                            {"$multiply": [{"$ifNull": ["$items.discount", 0]}, "$items.quantity"]},
                        ]
                    }
                },
            }
        },
    ]).to_list(None)
    product_cache = await build_product_cache({r["_id"] for r in rows if r.get("_id")})
    category_stats: dict[str, dict] = defaultdict(lambda: {"revenue": 0.0, "count": 0})
    for row in rows:
        product = product_cache.get(row["_id"])
        cat = product.category if product else "Other"
        category_stats[cat]["revenue"] += float(row["revenue"] or 0)
        category_stats[cat]["count"] += int(row["qty"] or 0)
    return [
        SalesByCategory(category=cat, revenue=round(v["revenue"], 2), count=v["count"])
        for cat, v in category_stats.items()
    ]


@router.get("/inventory-summary", response_model=InventoryReportSummary)
async def inventory_summary_report(_: User = Depends(require_manager_or_above)):
    (stats, category_rows), expiring_ids = await asyncio.gather(
        aggregate_inventory_summary_and_categories(),
        expiring_product_ids(),
    )

    return InventoryReportSummary(
        total_skus=int(stats["total_products"]),
        low_stock=int(stats["low_stock"]),
        out_of_stock=int(stats["out_of_stock"]),
        expiring=len(expiring_ids),
        inventory_value=round(float(stats["inventory_value"]), 2),
        by_category=[
            InventoryCategoryBreakdown(
                category=row.get("category") or row.get("_id") or "Other",
                sku_count=int(row["sku_count"]),
                total_stock=int(row["total_stock"]),
                stock_value=round(float(row["stock_value"]), 2),
            )
            for row in category_rows
        ],
    )


@router.get("/expiring-products", response_model=PaginatedResponse[ExpiringProductRow])
async def expiring_products_report(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    within_days: int = Query(30, ge=1, le=365),
    _: User = Depends(require_manager_or_above),
):
    from app.services.time_nepal import today_npt

    today_d = today_npt()
    today = today_d.isoformat()
    cutoff = (today_d + timedelta(days=within_days)).isoformat()
    batch_query = InventoryBatch.find(
        InventoryBatch.quantity > 0,
        {"expiry_date": {"$gte": today, "$lte": cutoff}},
    )
    total = await batch_query.count()
    batches = (
        await batch_query.sort("+expiry_date")
        .skip((page - 1) * page_size)
        .limit(page_size)
        .to_list()
    )

    product_cache = await build_product_cache({batch.product_id for batch in batches})
    rows: list[ExpiringProductRow] = []
    for batch in batches:
        if not batch.expiry_date:
            continue
        product = product_cache.get(batch.product_id)
        if not product:
            continue
        rows.append(
            ExpiringProductRow(
                product_id=batch.product_id,
                product_name=product.name,
                sku=product.sku,
                category=product.category,
                batch_number=batch.batch_number,
                quantity=batch.quantity,
                expiry_date=batch.expiry_date,
                days_until_expiry=days_until(batch.expiry_date),
            )
        )

    return PaginatedResponse(
        data=rows,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=ceil(total / page_size) if total else 1,
    )


@router.get("/low-stock", response_model=PaginatedResponse[LowStockProductRow])
async def low_stock_report(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=500),
    page_size_alias: int | None = Query(None, alias="pageSize", ge=1, le=500),
    stock_filter: str = Query("low", pattern="^(low|out|both)$"),
    product_status: str = Query("", pattern="^(|active|discontinued|seasonal)$"),
    _: User = Depends(require_manager_or_above),
):
    limit = page_size_alias or page_size
    query = Product.find(Product.is_active == True)  # noqa: E712
    if product_status:
        query = query.find(Product.status == ProductStatus(product_status))

    products = await query.sort("name").to_list()
    product_ids = [str(p.id) for p in products]
    stock_map = await get_current_stock_batch(product_ids)

    rows: list[LowStockProductRow] = []
    for product in products:
        pid = str(product.id)
        stock = stock_map.get(pid, 0)
        c = classify_on_hand_stock(stock, product.low_stock_threshold)
        if stock_filter == "out" and c != "out":
            continue
        elif stock_filter == "low" and c != "low":
            continue
        elif stock_filter == "both" and c not in ("out", "low"):
            continue

        prod_status = product.status.value if hasattr(product, "status") and product.status else "active"
        rows.append(
            LowStockProductRow(
                product_id=pid,
                product_name=product.name,
                sku=product.sku,
                category=product.category,
                stock=stock,
                low_stock_threshold=product.low_stock_threshold,
                status=c,
                product_status=prod_status,
            )
        )

    total = len(rows)
    start_idx = (page - 1) * limit
    end_idx = start_idx + limit
    page_data = rows[start_idx:end_idx]

    return PaginatedResponse(
        data=page_data,
        total=total,
        page=page,
        page_size=limit,
        total_pages=ceil(total / limit) if total else 1,
    )


@router.get("/profit-summary", response_model=ProfitSummary)
async def profit_summary_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    txns = await fetch_transactions(start, end)
    product_cache = await build_product_cache(collect_product_ids(txns))

    total_revenue = 0.0
    total_cogs = 0.0
    total_discount = sum(
        float(t.discount or 0) + sum(float(i.discount or 0) * int(i.quantity or 0) for i in t.items)
        for t in txns
    )
    daily: dict[str, dict] = defaultdict(lambda: {"revenue": 0.0, "cogs": 0.0})

    current = to_npt(start).date()
    end_d = to_npt(end).date()
    while current <= end_d:
        daily[current.strftime("%Y-%m-%d")] = {"revenue": 0.0, "cogs": 0.0}
        current += timedelta(days=1)

    for txn in txns:
        day = to_npt(txn.created_at).strftime("%Y-%m-%d")
        txn_cogs = float(getattr(txn, "total_cost", 0.0) or 0.0)
        if txn_cogs <= 0:
            txn_cogs = sum(
                line_cogs(item, product_cache.get(item.product_id)) for item in txn.items
            )
        rev = max(0.0, float(txn.total or 0) - float(getattr(txn, "tax", 0) or 0))
        total_revenue += rev
        total_cogs += txn_cogs
        if day in daily:
            daily[day]["revenue"] += rev
            daily[day]["cogs"] += txn_cogs

    gross_profit = total_revenue - total_cogs
    margin_pct = (gross_profit / total_revenue * 100) if total_revenue else 0.0
    daily_series = [
        ProfitDataPoint(
            date=d,
            revenue=round(v["revenue"], 2),
            cogs=round(v["cogs"], 2),
            gross_profit=round(v["revenue"] - v["cogs"], 2),
        )
        for d, v in sorted(daily.items())
    ]
    return ProfitSummary(
        total_revenue=round(total_revenue, 2),
        total_cogs=round(total_cogs, 2),
        gross_profit=round(gross_profit, 2),
        gross_margin_pct=round(margin_pct, 1),
        total_discount=round(total_discount, 2),
        daily=daily_series,
    )


@router.get("/margin-by-category", response_model=list[MarginByCategory])
async def margin_by_category_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    txns = await fetch_transactions(start, end)
    product_cache = await build_product_cache(collect_product_ids(txns))
    category_stats: dict[str, dict] = defaultdict(lambda: {"revenue": 0.0, "cogs": 0.0})

    for txn in txns:
        txn_line_total = sum(line_revenue(item) for item in txn.items)
        revenue_scale = (txn.total / txn_line_total) if txn_line_total else 1.0
        for item in txn.items:
            product = product_cache.get(item.product_id)
            cat = product.category if product else "Other"
            category_stats[cat]["revenue"] += line_revenue(item) * revenue_scale
            category_stats[cat]["cogs"] += line_cogs(item, product)

    result = []
    for cat, v in category_stats.items():
        profit = v["revenue"] - v["cogs"]
        margin = (profit / v["revenue"] * 100) if v["revenue"] else 0.0
        result.append(
            MarginByCategory(
                category=cat,
                revenue=round(v["revenue"], 2),
                cogs=round(v["cogs"], 2),
                gross_profit=round(profit, 2),
                gross_margin_pct=round(margin, 1),
            )
        )
    return sorted(result, key=lambda x: x.revenue, reverse=True)


@router.get("/purchasing-by-supplier", response_model=list[PurchasingBySupplier])
async def purchasing_by_supplier_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    pos = await PurchaseOrder.find(
        {
            "created_at": {"$gte": start, "$lte": end},
            "status": {"$nin": [POStatus.draft, POStatus.cancelled]},
        }
    ).to_list()
    stats: dict[str, dict] = defaultdict(
        lambda: {"supplier_name": "", "total": 0.0, "count": 0}
    )
    for po in pos:
        stats[po.supplier_id]["supplier_name"] = po.supplier_name
        stats[po.supplier_id]["total"] += po.total_amount
        stats[po.supplier_id]["count"] += 1
    return [
        PurchasingBySupplier(
            supplier_id=sid,
            supplier_name=v["supplier_name"],
            total_amount=round(v["total"], 2),
            order_count=v["count"],
        )
        for sid, v in sorted(stats.items(), key=lambda x: x[1]["total"], reverse=True)
    ]


@router.get("/purchase-orders-summary", response_model=PurchaseOrdersSummary)
async def purchase_orders_summary_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    pos = await PurchaseOrder.find({"created_at": {"$gte": start, "$lte": end}}).to_list()
    by_status: dict[str, int] = defaultdict(int)
    total_amount = 0.0
    for po in pos:
        by_status[po.status.value] += 1
        if po.status not in (POStatus.draft, POStatus.cancelled):
            total_amount += po.total_amount
    return PurchaseOrdersSummary(
        total_orders=len(pos),
        total_amount=round(total_amount, 2),
        by_status=[
            PurchaseOrderStatusCount(status=status, count=count)
            for status, count in sorted(by_status.items())
        ],
    )


@router.get("/top-customers", response_model=list[TopCustomer])
async def top_customers_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    limit: int = Query(10, ge=1, le=50),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    rows = await Transaction.get_motor_collection().aggregate([
        {
            "$match": {
                "created_at": {"$gte": start, "$lte": end},
                "status": {"$ne": TransactionStatus.voided.value},
                "customer_id": {"$nin": [None, ""]},
            }
        },
        {
            "$group": {
                "_id": "$customer_id",
                "name": {"$last": "$customer_name"},
                "count": {"$sum": 1},
                "spent": {"$sum": "$total"},
            }
        },
        {"$sort": {"spent": -1}},
        {"$limit": limit},
    ]).to_list(limit)
    return [
        TopCustomer(
            customer_id=r["_id"],
            customer_name=r.get("name") or "Unknown",
            transaction_count=int(r["count"]),
            total_spent=round(float(r["spent"] or 0), 2),
        )
        for r in rows
    ]


@router.get("/loyalty-summary", response_model=LoyaltySummary)
async def loyalty_summary_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    txn_agg_task = Transaction.get_motor_collection().aggregate([
        {
            "$match": {
                "created_at": {"$gte": start, "$lte": end},
                "status": {"$ne": TransactionStatus.voided.value},
            }
        },
        {
            "$group": {
                "_id": None,
                "points_redeemed": {"$sum": {"$ifNull": ["$loyalty_points_redeemed", 0]}},
                "customer_ids": {"$addToSet": "$customer_id"},
            }
        },
    ]).to_list(1)
    txn_rows, new_customers, total_members = await asyncio.gather(
        txn_agg_task,
        Customer.find({"created_at": {"$gte": start, "$lte": end}}).count(),
        Customer.count(),
    )
    row = txn_rows[0] if txn_rows else {}
    points_redeemed = int(row.get("points_redeemed") or 0)
    active_members = len([cid for cid in (row.get("customer_ids") or []) if cid])
    return LoyaltySummary(
        points_redeemed=points_redeemed,
        active_members=active_members,
        new_customers=new_customers,
        total_members=total_members,
    )


@router.get("/sales-by-hour", response_model=list[SalesByHour])
async def sales_by_hour_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    rows = await Transaction.get_motor_collection().aggregate([
        {
            "$match": {
                "created_at": {"$gte": start, "$lte": end},
                "status": {"$ne": TransactionStatus.voided.value},
            }
        },
        {
            "$group": {
                "_id": {"$hour": {"date": "$created_at", "timezone": "Asia/Kathmandu"}},
                "revenue": {"$sum": "$total"},
                "count": {"$sum": 1},
            }
        },
    ]).to_list(24)
    stats: dict[int, dict] = {h: {"revenue": 0.0, "count": 0} for h in range(24)}
    for r in rows:
        h = r.get("_id")
        if h is not None and 0 <= int(h) < 24:
            stats[int(h)] = {"revenue": float(r["revenue"] or 0), "count": int(r["count"] or 0)}
    return [
        SalesByHour(
            hour=h,
            label=f"{h:02d}:00",
            revenue=round(stats[h]["revenue"], 2),
            transaction_count=stats[h]["count"],
        )
        for h in range(24)
    ]


@router.get("/sales-by-day-of-week", response_model=list[SalesByDayOfWeek])
async def sales_by_day_of_week_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    rows = await Transaction.get_motor_collection().aggregate([
        {
            "$match": {
                "created_at": {"$gte": start, "$lte": end},
                "status": {"$ne": TransactionStatus.voided.value},
            }
        },
        {
            "$group": {
                "_id": {"$isoDayOfWeek": {"date": "$created_at", "timezone": "Asia/Kathmandu"}},
                "revenue": {"$sum": "$total"},
                "count": {"$sum": 1},
            }
        },
    ]).to_list(7)
    stats: dict[int, dict] = {d: {"revenue": 0.0, "count": 0} for d in range(7)}
    for r in rows:
        iso_dow = r.get("_id")
        if iso_dow is not None and 1 <= int(iso_dow) <= 7:
            stats[int(iso_dow) - 1] = {"revenue": float(r["revenue"] or 0), "count": int(r["count"] or 0)}
    return [
        SalesByDayOfWeek(
            day=d,
            label=DAY_LABELS[d],
            revenue=round(stats[d]["revenue"], 2),
            transaction_count=stats[d]["count"],
        )
        for d in range(7)
    ]


@router.get("/sales-by-cashier", response_model=list[SalesByCashier])
async def sales_by_cashier_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    current_user: User = Depends(require_manager_or_above),
):
    if current_user.role not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Access restricted to admin and manager")
    start, end = parse_date_range(start_date, end_date)
    rows = await Transaction.get_motor_collection().aggregate([
        {
            "$match": {
                "created_at": {"$gte": start, "$lte": end},
                "status": {"$ne": TransactionStatus.voided.value},
            }
        },
        {
            "$group": {
                "_id": {"$ifNull": ["$created_by", "Unknown"]},
                "revenue": {"$sum": "$total"},
                "count": {"$sum": 1},
            }
        },
        {"$sort": {"revenue": -1}},
    ]).to_list(None)
    return [
        SalesByCashier(
            cashier=r["_id"] or "Unknown",
            revenue=round(float(r["revenue"] or 0), 2),
            transaction_count=int(r["count"] or 0),
        )
        for r in rows
    ]


@router.get("/dead-stock", response_model=list[DeadStockProduct])
async def dead_stock_report(
    days: int = Query(30, ge=1, le=365),
    product_status: str = Query("", pattern="^(|active|discontinued|seasonal)$"),
    _: User = Depends(require_manager_or_above),
):
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)

    recently_sold = await aggregate_sold_product_ids(cutoff)

    products = await Product.find(
        Product.is_active == True,  # noqa: E712
    ).to_list()

    if product_status:
        products = [p for p in products if p.status.value == product_status]

    product_ids = [str(p.id) for p in products]
    stock_map = await get_current_stock_batch(product_ids)
    products_with_stock = [p for p in products if stock_map.get(str(p.id), 0) > 0]

    dead_pids = [str(p.id) for p in products_with_stock if str(p.id) not in recently_sold]
    if not dead_pids:
        return []

    last_sale = await aggregate_last_sale_before(dead_pids, cutoff)

    dead: list[DeadStockProduct] = []
    for product in products_with_stock:
        pid = str(product.id)
        if pid not in dead_pids:
            continue
        stock = stock_map.get(pid, 0)
        if pid in last_sale:
            actual_days = (now - last_sale[pid]).days
        else:
            actual_days = days
        dead.append(
            DeadStockProduct(
                product_id=pid,
                product_name=product.name,
                sku=product.sku,
                category=product.category,
                stock=stock,
                stock_value=round(stock * product.cost_price, 2),
                days_without_sale=actual_days,
                product_status=product.status.value if hasattr(product, "status") and product.status else "active",
            )
        )
    return sorted(dead, key=lambda x: x.stock_value, reverse=True)


@router.get("/expense-summary", response_model=ExpenseSummary)
async def expense_summary_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    start, end = parse_date_range(start_date, end_date)
    start_str = to_npt(start).strftime("%Y-%m-%d")
    end_str = to_npt(end).strftime("%Y-%m-%d")

    expenses = await ExpenseDoc.find(
        {"date": {"$gte": start_str, "$lte": end_str}}
    ).to_list()

    total_expenses = 0.0
    setup_investment = 0.0
    po_paid = 0.0
    category_stats: dict[str, dict] = defaultdict(lambda: {"amount": 0.0, "count": 0})
    daily: dict[str, float] = {}

    current = to_npt(start).date()
    end_d = to_npt(end).date()
    while current <= end_d:
        daily[current.strftime("%Y-%m-%d")] = 0.0
        current += timedelta(days=1)

    for expense in expenses:
        total_expenses += expense.amount
        if is_setup_investment(expense):
            setup_investment += expense.amount
        elif is_purchase_order_payment(expense):
            po_paid += expense.amount
        cat_key = str(getattr(expense.category, "value", expense.category))
        category_stats[cat_key]["amount"] += expense.amount
        category_stats[cat_key]["count"] += 1
        if expense.date in daily:
            daily[expense.date] += expense.amount

    operating_expenses = total_expenses - setup_investment - po_paid

    return ExpenseSummary(
        total_expenses=round(total_expenses, 2),
        setup_investment=round(setup_investment, 2),
        operating_expenses=round(operating_expenses, 2),
        total_po_paid=round(po_paid, 2),
        by_category=[
            ExpenseByCategory(
                category=cat,
                amount=round(v["amount"], 2),
                count=v["count"],
            )
            for cat, v in sorted(category_stats.items(), key=lambda x: x[1]["amount"], reverse=True)
        ],
        daily=[
            ExpenseDataPoint(date=d, amount=round(v, 2))
            for d, v in sorted(daily.items())
        ],
    )


# ---------------------------------------------------------------------------
# Phase 2 Financial & Operational Intelligence Endpoints
# ---------------------------------------------------------------------------


@router.get("/executive-summary", response_model=ExecutiveFinancialSummary)
async def executive_summary_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    """
    Landing Executive Financial Summary:
    Trading P&L Waterfall (EBIT), Cash Flow Bridge, Working Capital Indicators, and IRD VAT.
    """
    start, end = parse_date_range(start_date, end_date)
    return await generate_executive_financial_summary(start, end)


@router.get("/sales-performance", response_model=SalesPerformanceReport)
async def sales_performance_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    """
    Sales & Merchandising Intelligence:
    Gross/Net sales, discounts, category contribution with revenue/profit shares, tender mix, and daily trend.
    """
    start, end = parse_date_range(start_date, end_date)
    return await generate_sales_performance_report(start, end)


@router.get("/items-sold", response_model=PaginatedResponse[SoldProductWithMargin])
async def items_sold_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    page: int = Query(1, ge=1),
    page_size: int = Query(500, ge=1, le=5000),
    page_size_alias: int | None = Query(None, alias="pageSize", ge=1, le=5000),
    search: str = Query(""),
    category: str = Query(""),
    margin_band: str = Query(
        "",
        description="Optional margin band filter: high|healthy|low|negative",
    ),
    sort_by: str = Query("net_revenue"),
    sort_order: str = Query("desc", pattern="^(|asc|desc)$"),
    _: User = Depends(require_manager_or_above),
):
    """
    Comprehensive product performance matrix with proportional bill discount allocation
    and FEFO batch COGS. No synthetic reconciliation rows.
    """
    limit = page_size_alias or page_size
    start, end = parse_date_range(start_date, end_date)
    txns = await fetch_transactions(start, end)
    product_ids = collect_product_ids(txns)
    product_cache = await build_product_cache(product_ids)

    all_rows = aggregate_items_sold_with_margin(txns, product_cache)

    filtered = all_rows
    if search and search.strip():
        q = search.strip().lower()
        filtered = [r for r in filtered if q in r.name.lower() or q in (r.sku or "").lower()]
    if category and category.strip():
        cat_q = category.strip().lower()
        filtered = [r for r in filtered if (r.category or "").lower() == cat_q]

    band = (margin_band or "").strip().lower()
    if band == "high":
        filtered = [r for r in filtered if float(r.gross_margin_pct or 0) >= 25]
    elif band == "healthy":
        filtered = [r for r in filtered if 15 <= float(r.gross_margin_pct or 0) < 25]
    elif band == "low":
        filtered = [r for r in filtered if 0 <= float(r.gross_margin_pct or 0) < 15]
    elif band == "negative":
        filtered = [r for r in filtered if float(r.gross_margin_pct or 0) < 0]

    sort_aliases = {
        "netRevenue": "net_revenue",
        "quantitySold": "quantity_sold",
        "avgSellingPrice": "avg_selling_price",
        "unitCost": "unit_cost",
        "grossSales": "gross_sales",
        "totalDiscount": "total_discount",
        "totalCogs": "total_cogs",
        "grossProfit": "gross_profit",
        "grossMarginPct": "gross_margin_pct",
        "name": "name",
    }
    sort_key = sort_aliases.get(sort_by, sort_by)
    if not hasattr(SoldProductWithMargin, sort_key):
        sort_key = "net_revenue"
    reverse = (sort_order.lower() != "asc")
    if sort_key == "name":
        filtered.sort(key=lambda x: (x.name or "").lower(), reverse=reverse)
    else:
        filtered.sort(key=lambda x: getattr(x, sort_key, 0.0) or 0.0, reverse=reverse)

    total = len(filtered)
    start_idx = (page - 1) * limit
    end_idx = start_idx + limit
    page_rows = filtered[start_idx:end_idx]

    return PaginatedResponse(
        data=page_rows,
        total=total,
        page=page,
        page_size=limit,
        total_pages=ceil(total / limit) if total else 1,
    )


@router.get("/purchasing-payables", response_model=PurchasingPayablesReport)
async def purchasing_payables_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    date_basis: str = Query("received", pattern="^(received|ordered)$"),
    _: User = Depends(require_manager_or_above),
):
    """
    Supplier Ledger, Accounts Payable aging analysis (0-30d, 31-60d, 61-90d, 90d+),
    and Purchase Returns & open receivables.
    """
    start, end = parse_date_range(start_date, end_date)
    return await generate_purchasing_payables_report(start, end, date_basis=date_basis)


@router.get("/inventory-health", response_model=InventoryHealthReport)
async def inventory_health_report(
    stock_filter: str = Query("both", pattern="^(low|out|both)$"),
    expiry_days: int = Query(30, ge=1, le=365),
    dead_days: int = Query(30, ge=1, le=365),
    _: User = Depends(require_manager_or_above),
):
    """
    Complete Inventory Health: Category batch valuation, reorder action center,
    near-expiry batches, and dead capital analysis.
    """
    return await generate_inventory_health_report(
        stock_filter=stock_filter,
        expiry_days=expiry_days,
        dead_days=dead_days,
    )


@router.get("/cash-flow", response_model=CashFlowStatement)
async def cash_flow_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(require_manager_or_above),
):
    """
    Multi-wallet Cash Flow Statement (Cash, Bank, eSewa) and Cash-to-Profit Bridge.
    """
    start, end = parse_date_range(start_date, end_date)
    pnl, txns, expenses = await calculate_trading_pnl(start, end)
    statement, _ = await calculate_cash_flow_statement(start, end, pnl, txns, expenses)
    return statement


@router.get("/loss-audit", response_model=LossAuditReport)
async def loss_audit_report(
    start_date: str = Query(""),
    end_date: str = Query(""),
    discount_threshold: float = Query(20.0, ge=5.0, le=100.0),
    _: User = Depends(require_manager_or_above),
):
    """
    Loss & Anomaly Audit: voided transactions, large-discount bills, products sold
    below cost (negative margin), expired stock still on shelf, and days without a
    till close record.
    """
    start, end = parse_date_range(start_date, end_date)
    return await generate_loss_audit_report(start, end, large_discount_threshold_pct=discount_threshold)
