import asyncio
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from datetime import datetime, timezone, timedelta
from typing import Literal

from app.auth.dependencies import get_current_user, require_manager_or_above
from app.models.user import User
from app.models.customer import Customer
from app.models.transaction import Transaction, TransactionStatus
from app.schemas.dashboard import DashboardStats, DayWiseTransactions, RevenueDataPoint, TopProduct, SalesByCategory
from app.services.dashboard_kpi import (
    build_cash_flow,
    build_day_wise_transactions,
    build_kpi_flow,
    build_kpi_summary,
    build_operational_expenses,
    build_payment_method_flow,
    build_sales_collection,
    build_top_profit_products,
    build_top_sold_products,
)
from app.services.reporting import (
    aggregate_expense_summary_since,
    aggregate_product_inventory_stats,
    aggregate_sales_by_day,
    build_product_cache,
    fill_daily_revenue,
    parse_date_range,
)
from app.services.stock import expiring_product_ids
from app.services.response_cache import (
    DASHBOARD_STATS_KEY,
    get_cached,
    set_cached,
)

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get("/day-wise-transactions", response_model=DayWiseTransactions)
async def get_day_wise_transactions(_: User = Depends(get_current_user)):
    return await build_day_wise_transactions()


@router.get("/kpi-summary")
async def get_kpi_summary(_: User = Depends(require_manager_or_above)):
    return await build_kpi_summary()


@router.get("/cash-flow")
async def get_cash_flow(
    days: int = Query(30, ge=1, le=366),
    _: User = Depends(require_manager_or_above),
):
    return await build_cash_flow(days)


@router.get("/payment-method-flow")
async def get_payment_method_flow(
    method: Literal["cash", "bank", "esewa"] = Query(...),
    _: User = Depends(require_manager_or_above),
):
    try:
        return await build_payment_method_flow(method)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/kpi-flow")
async def get_kpi_flow(
    metric: Literal[
        "sales", "purchase", "receivables", "payables", "cash", "bank", "esewa"
    ] = Query(...),
    _: User = Depends(require_manager_or_above),
):
    try:
        return await build_kpi_flow(metric)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/operational-expenses")
async def get_operational_expenses(
    days: int = Query(30, ge=1, le=366),
    _: User = Depends(require_manager_or_above),
):
    return await build_operational_expenses(days)


@router.get("/top-profit-products")
async def get_top_profit_products(
    days: int = Query(30, ge=1, le=366),
    limit: int = Query(6, ge=1, le=50),
    _: User = Depends(require_manager_or_above),
):
    return await build_top_profit_products(days, limit)


@router.get("/top-sold-products")
async def get_top_sold_products(
    days: int = Query(30, ge=1, le=366),
    limit: int = Query(6, ge=1, le=50),
    _: User = Depends(get_current_user),
):
    return await build_top_sold_products(days, limit)


@router.get("/sales-collection")
async def get_sales_collection(
    days: int = Query(30, ge=1, le=366),
    _: User = Depends(require_manager_or_above),
):
    return await build_sales_collection(days)


@router.get("/stats", response_model=DashboardStats)
async def get_stats(response: Response, _: User = Depends(get_current_user)):
    cached = await get_cached(DASHBOARD_STATS_KEY)
    if cached is not None:
        response.headers["X-Cache"] = "HIT"
        return DashboardStats(**cached)

    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=7)
    month_start = today_start - timedelta(days=30)
    month_start_str = month_start.strftime("%Y-%m-%d")

    async def _sales_window_totals() -> tuple[float, float, float]:
        rows = await Transaction.get_motor_collection().aggregate([
            {
                "$match": {
                    "created_at": {"$gte": month_start},
                    "status": {"$ne": TransactionStatus.voided.value},
                }
            },
            {
                "$group": {
                    "_id": None,
                    "today": {"$sum": {"$cond": [{"$gte": ["$created_at", today_start]}, "$total", 0]}},
                    "week": {"$sum": {"$cond": [{"$gte": ["$created_at", week_start]}, "$total", 0]}},
                    "month": {"$sum": "$total"},
                }
            },
        ]).to_list(1)
        if not rows:
            return 0.0, 0.0, 0.0
        r = rows[0]
        return float(r.get("today") or 0), float(r.get("week") or 0), float(r.get("month") or 0)

    (
        product_stats,
        expiring_ids,
        customer_count,
        (today_sales, weekly_sales, monthly_sales),
        (monthly_expenses, monthly_operating),
    ) = await asyncio.gather(
        aggregate_product_inventory_stats(),
        expiring_product_ids(),
        Customer.count(),
        _sales_window_totals(),
        aggregate_expense_summary_since(month_start_str),
    )

    result = DashboardStats(
        today_sales=round(today_sales, 2),
        weekly_sales=round(weekly_sales, 2),
        monthly_sales=round(monthly_sales, 2),
        total_products=int(product_stats["total_products"]),
        low_stock_products=int(product_stats["low_stock"]),
        expiring_products=len(expiring_ids),
        inventory_value=round(float(product_stats["inventory_value"]), 2),
        customer_count=customer_count,
        monthly_expenses=round(monthly_expenses, 2),
        net_revenue=round(monthly_sales - monthly_operating, 2),
    )
    await set_cached(DASHBOARD_STATS_KEY, result.model_dump())
    response.headers["X-Cache"] = "MISS"
    return result


@router.get("/revenue", response_model=list[RevenueDataPoint])
async def get_revenue(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(get_current_user),
):
    start, end = parse_date_range(start_date, end_date)
    daily_totals = await aggregate_sales_by_day(start, end)
    return [
        RevenueDataPoint(date=day, revenue=round(revenue, 2))
        for day, revenue in fill_daily_revenue(start, end, daily_totals)
    ]


@router.get("/top-products", response_model=list[TopProduct])
async def get_top_products(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(get_current_user),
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
                "name": {"$first": "$items.name"},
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
        {"$sort": {"revenue": -1}},
        {"$limit": 10},
    ]).to_list(10)

    return [
        TopProduct(
            product_id=row["_id"],
            name=row["name"],
            quantity_sold=int(row["qty"]),
            revenue=round(float(row["revenue"]), 2),
        )
        for row in rows
    ]


@router.get("/recent-transactions", response_model=list)
async def get_recent_transactions(_: User = Depends(get_current_user)):
    txns = await Transaction.find().sort("-created_at").limit(10).to_list()
    return [
        {
            "id": str(t.id),
            "transactionNumber": t.transaction_number,
            "customerName": t.customer_name,
            "total": t.total,
            "paymentMethod": t.payment_method,
            "createdAt": t.created_at.isoformat(),
        }
        for t in txns
    ]


@router.get("/sales-by-category", response_model=list[SalesByCategory])
async def get_sales_by_category(
    start_date: str = Query(""),
    end_date: str = Query(""),
    _: User = Depends(get_current_user),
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
    category_stats: dict[str, dict] = {}
    for row in rows:
        product = product_cache.get(row["_id"])
        cat = product.category if product else "Other"
        if cat not in category_stats:
            category_stats[cat] = {"revenue": 0.0, "count": 0}
        category_stats[cat]["revenue"] += float(row["revenue"] or 0)
        category_stats[cat]["count"] += int(row["qty"] or 0)

    return [
        SalesByCategory(category=cat, revenue=round(v["revenue"], 2), count=v["count"])
        for cat, v in category_stats.items()
    ]
