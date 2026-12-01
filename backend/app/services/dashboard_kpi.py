"""Dashboard KPI and chart aggregation helpers."""

from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta, timezone
from typing import Any

from app.models.expense import Expense, ExpenseCategory
from app.models.purchase_order import (
    COMMITTED_PO_STATUSES,
    PurchaseOrder,
    normalized_po_status_expr,
    payable_outstanding_expr,
)
from app.models.purchase_return import PurchaseReturnStatus, ReturnSettlementType
from app.models.settings import StoreSettings
from app.models.transaction import Transaction, TransactionStatus
from app.services.expense_helpers import is_setup_investment
from app.services.fiscal_year import (
    current_fiscal_year_start,
    day_bounds,
    fiscal_year_start_datetime,
    month_start_date,
)
from app.services.payment_methods import normalize_payment_method
from app.services.reporting import (
    aggregate_sales_total,
    build_product_cache,
    collect_product_ids,
    fetch_transactions,
    line_cogs,
    line_revenue,
)
from app.services.store_settings import get_store_settings


async def _sales_in_range(start: datetime, end: datetime | None = None) -> float:
    return await aggregate_sales_total(start, end)


async def _expense_sum(
    date_gte: str,
    date_lte: str | None = None,
    *,
    category: str | None = None,
    payment_method: str | None = None,
    exclude_setup: bool = False,
    exclude_purchase_order: bool = False,
) -> float:
    match: dict[str, Any] = {"date": {"$gte": date_gte}}
    if date_lte:
        match["date"]["$lte"] = date_lte
    if category:
        match["category"] = category
    if payment_method:
        # Normalized methods may still have legacy values in DB — match common aliases.
        aliases = {payment_method}
        if payment_method == "bank":
            aliases.add("card")
        if payment_method == "esewa":
            aliases.add("khalti")
        match["payment_method"] = {"$in": list(aliases)}

    extra_filters: list[dict[str, Any]] = []
    if exclude_setup:
        extra_filters.append({"$nor": [{"is_setup_cost": True}, {"category": "setup_investment"}]})
    if exclude_purchase_order:
        extra_filters.append({"category": {"$ne": ExpenseCategory.purchase_order.value}})
    if extra_filters:
        match["$and"] = extra_filters

    col = Expense.get_motor_collection()
    pipeline = [
        {"$match": match},
        {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
    ]
    rows = await col.aggregate(pipeline).to_list(1)
    return float(rows[0]["total"]) if rows else 0.0


async def _sales_by_payment(
    start: datetime,
    end: datetime | None = None,
    *,
    payment_method: str | None = None,
) -> float:
    match: dict[str, Any] = {
        "created_at": {"$gte": start},
        "status": {"$ne": TransactionStatus.voided.value},
    }
    if end is not None:
        match["created_at"]["$lte"] = end
    if payment_method:
        aliases = {payment_method}
        if payment_method == "bank":
            aliases.add("card")
        if payment_method == "esewa":
            aliases.add("khalti")
        match["payment_method"] = {"$in": list(aliases)}

    col = Transaction.get_motor_collection()
    pipeline = [
        {"$match": match},
        {"$group": {"_id": None, "total": {"$sum": "$total"}}},
    ]
    rows = await col.aggregate(pipeline).to_list(1)
    return float(rows[0]["total"]) if rows else 0.0


async def current_cash_balance(today: date | None = None) -> float:
    from app.services.wallet_ledger import all_balances
    data = await all_balances(today=today)
    return float(data["cash"])


async def current_wallet_balance(
    settings: StoreSettings,
    fy_start: datetime,
    *,
    method: str,
) -> float:
    """Opening + ledger net for bank/esewa (settings baseline + all movements)."""
    from app.services.wallet_ledger import current_wallet_balance as ledger_balance, Wallet
    try:
        w = Wallet(method)
    except ValueError:
        return 0.0
    return await ledger_balance(w)


async def current_bank_balance(settings: StoreSettings, fy_start: datetime) -> float:
    return await current_wallet_balance(settings, fy_start, method="bank")


async def total_payables() -> float:
    """Outstanding AP for ordered, partial, and received POs.

    Drafts and cancelled orders are excluded so this matches Reports
    `total_outstanding_ap` (Active PO Bills). Status is normalized the same
    way as PO list/GET so legacy values such as ``Received`` are included.
    Aggregation avoids Beanie hydration.
    """
    col = PurchaseOrder.get_motor_collection()
    rows = await col.aggregate(
        [
            {"$addFields": {"_status_norm": normalized_po_status_expr()}},
            {"$match": {"_status_norm": {"$in": list(COMMITTED_PO_STATUSES)}}},
            {
                "$group": {
                    "_id": None,
                    "outstanding": {"$sum": payable_outstanding_expr()},
                }
            },
        ]
    ).to_list(1)
    if not rows:
        return 0.0
    return round(float(rows[0].get("outstanding") or 0), 2)


def refund_outstanding_expr() -> dict:
    """max(0, total_amount - amount_received - write_off_amount)."""
    return {
        "$max": [
            0,
            {
                "$subtract": [
                    {"$ifNull": ["$total_amount", 0]},
                    {
                        "$add": [
                            {"$ifNull": ["$amount_received", 0]},
                            {"$ifNull": ["$write_off_amount", 0]},
                        ]
                    },
                ]
            },
        ]
    }


async def total_return_receivables() -> float:
    """Outstanding supplier refunds on requested purchase returns."""
    from app.models.purchase_return import PurchaseReturn

    col = PurchaseReturn.get_motor_collection()
    rows = await col.aggregate(
        [
            {
                "$match": {
                    "status": PurchaseReturnStatus.requested.value,
                    "settlement_type": ReturnSettlementType.refund.value,
                }
            },
            {
                "$group": {
                    "_id": None,
                    "outstanding": {"$sum": refund_outstanding_expr()},
                }
            },
        ]
    ).to_list(1)
    if not rows:
        return 0.0
    return round(float(rows[0].get("outstanding") or 0), 2)


async def supplier_return_kpis(supplier_id: str) -> dict[str, float | int]:
    """Returned goods and open-refund receivable for one supplier.

    Returned totals include every non-cancelled return (all settlement modes).
    Receivable uses the same open-refund outstanding rule as total_return_receivables.
    """
    from app.models.purchase_return import PurchaseReturn

    open_refund = {
        "$and": [
            {"$eq": ["$status", PurchaseReturnStatus.requested.value]},
            {"$eq": ["$settlement_type", ReturnSettlementType.refund.value]},
        ]
    }
    col = PurchaseReturn.get_motor_collection()
    rows = await col.aggregate(
        [
            {
                "$match": {
                    "supplier_id": supplier_id,
                    "status": {"$ne": "cancelled"},
                }
            },
            {
                "$group": {
                    "_id": None,
                    "returned_count": {"$sum": 1},
                    "returned_amount": {"$sum": {"$ifNull": ["$total_amount", 0]}},
                    "receivable_count": {"$sum": {"$cond": [open_refund, 1, 0]}},
                    "receivable_amount": {
                        "$sum": {"$cond": [open_refund, refund_outstanding_expr(), 0]}
                    },
                }
            },
        ]
    ).to_list(1)
    row = rows[0] if rows else {}
    return {
        "returned_count": int(row.get("returned_count") or 0),
        "returned_amount": round(float(row.get("returned_amount") or 0), 2),
        "receivable_count": int(row.get("receivable_count") or 0),
        "receivable_amount": round(float(row.get("receivable_amount") or 0), 2),
    }


async def _purchase_return_received_sum(date_gte: str, date_lte: str | None = None) -> float:
    """Wallet purchase_return inflows in a date range (supplier refunds received)."""
    from app.models.wallet_ledger import WalletDirection, WalletEntryType, WalletLedgerEntry

    match: dict[str, Any] = {
        "entry_type": WalletEntryType.purchase_return.value,
        "direction": WalletDirection.inflow.value,
        "date": {"$gte": date_gte},
    }
    if date_lte:
        match["date"]["$lte"] = date_lte
    col = WalletLedgerEntry.get_motor_collection()
    rows = await col.aggregate(
        [
            {"$match": match},
            {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
        ]
    ).to_list(1)
    return float(rows[0]["total"]) if rows else 0.0


async def _wallet_period_net(date_gte: str, date_lte: str) -> float:
    """Sum signed ledger net across cash/bank/esewa for a date range."""
    from app.services.wallet_ledger import ledger_net, Wallet
    cash, bank, esewa = await asyncio.gather(
        ledger_net(Wallet.cash, date_gte=date_gte, date_lte=date_lte),
        ledger_net(Wallet.bank, date_gte=date_gte, date_lte=date_lte),
        ledger_net(Wallet.esewa, date_gte=date_gte, date_lte=date_lte),
    )
    return round(cash + bank + esewa, 2)


async def build_purchase_return_summary() -> dict[str, Any]:
    """KPI strip for Purchase Returns list page."""
    from app.models.purchase_return import PurchaseReturn

    from app.services.time_nepal import today_npt
    today = today_npt()
    today_str = today.isoformat()
    month_str = month_start_date(today).isoformat()
    (
        outstanding,
        refunds_today,
        refunds_month,
        open_count,
    ) = await asyncio.gather(
        total_return_receivables(),
        _purchase_return_received_sum(today_str, today_str),
        _purchase_return_received_sum(month_str, today_str),
        PurchaseReturn.find(
            {
                "status": PurchaseReturnStatus.requested.value,
                "settlement_type": ReturnSettlementType.refund.value,
            }
        ).count(),
    )
    return {
        "outstanding_receivable": outstanding,
        "refunds_received_today": round(refunds_today, 2),
        "refunds_received_month": round(refunds_month, 2),
        "open_requested_count": int(open_count or 0),
    }


async def build_kpi_summary() -> dict[str, Any]:
    from app.services.response_cache import get_cached, set_cached
    from app.services.time_nepal import npt_day_start_utc, today_npt

    cache_key = "dashboard:kpi_summary"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached

    settings = await get_store_settings()
    today = today_npt()
    fy_start_d = current_fiscal_year_start(settings, today)
    fy_start = fiscal_year_start_datetime(settings, today)
    month_start_d = month_start_date(today)
    month_start = npt_day_start_utc(month_start_d)
    day_start, day_end = day_bounds(today)
    today_str = today.isoformat()
    month_str = month_start_d.isoformat()
    fy_str = fy_start_d.isoformat()

    (
        sales_fy,
        sales_month,
        sales_day,
        purchase_fy,
        purchase_month,
        purchase_day,
        payables,
        receivables,
        cash,
        bank,
        esewa,
        month_net,
        day_net,
    ) = await asyncio.gather(
        _sales_in_range(fy_start),
        _sales_in_range(month_start),
        _sales_in_range(day_start, day_end),
        _expense_sum(fy_str, category=ExpenseCategory.purchase_order.value),
        _expense_sum(month_str, today_str, category=ExpenseCategory.purchase_order.value),
        _expense_sum(today_str, today_str, category=ExpenseCategory.purchase_order.value),
        total_payables(),
        total_return_receivables(),
        current_cash_balance(today),
        current_wallet_balance(settings, fy_start, method="bank"),
        current_wallet_balance(settings, fy_start, method="esewa"),
        _wallet_period_net(month_str, today_str),
        _wallet_period_net(today_str, today_str),
    )

    result = {
        "fiscalYearStart": fy_str,
        "sales": {
            "fiscalYear": round(sales_fy, 2),
            "month": round(sales_month, 2),
            "day": round(sales_day, 2),
        },
        "purchase": {
            "fiscalYear": round(purchase_fy, 2),
            "month": round(purchase_month, 2),
            "day": round(purchase_day, 2),
        },
        "receivables": {
            "outstanding": receivables,
        },
        "payables": {
            "outstanding": payables,
            "monthPaid": round(purchase_month, 2),
            "dayPaid": round(purchase_day, 2),
        },
        "cashBank": {
            "total": round(cash + bank + esewa, 2),
            "cash": cash,
            "bank": bank,
            "esewa": esewa,
            "monthNet": month_net,
            "dayNet": day_net,
        },
    }
    await set_cached(cache_key, result, ttl_seconds=60)
    return result


async def build_day_wise_transactions() -> dict[str, float]:
    from app.services.response_cache import get_cached, set_cached
    from app.services.time_nepal import today_npt

    cache_key = "dashboard:day_wise_transactions"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached

    today = today_npt()
    day_start, day_end = day_bounds(today)
    today_str = today.isoformat()

    txn_col = Transaction.get_motor_collection()
    exp_col = Expense.get_motor_collection()
    txn_rows, exp_rows = await asyncio.gather(
        txn_col.aggregate([
            {
                "$match": {
                    "created_at": {"$gte": day_start, "$lte": day_end},
                    "status": {"$ne": TransactionStatus.voided.value},
                }
            },
            {"$group": {"_id": "$payment_method", "total": {"$sum": "$total"}}},
        ]).to_list(None),
        exp_col.aggregate([
            {"$match": {"date": today_str}},
            {"$group": {"_id": "$payment_method", "total": {"$sum": "$amount"}}},
        ]).to_list(None),
    )

    sales_by_pm = {"cash": 0.0, "bank": 0.0, "esewa": 0.0}
    today_sale = 0.0
    for row in txn_rows:
        amt = float(row.get("total") or 0)
        today_sale += amt
        pm = normalize_payment_method(str(row.get("_id") or "cash"))
        if pm in sales_by_pm:
            sales_by_pm[pm] += amt

    exp_by_pm = {"cash": 0.0, "bank": 0.0, "esewa": 0.0}
    today_expense = 0.0
    for row in exp_rows:
        amt = float(row.get("total") or 0)
        today_expense += amt
        pm = normalize_payment_method(str(row.get("_id") or "cash"))
        if pm in exp_by_pm:
            exp_by_pm[pm] += amt

    result = {
        "today_sale": round(today_sale, 2),
        "today_cash_sale": round(sales_by_pm["cash"], 2),
        "today_bank_sale": round(sales_by_pm["bank"], 2),
        "today_esewa_sale": round(sales_by_pm["esewa"], 2),
        "today_expense": round(today_expense, 2),
        "today_cash_expense": round(exp_by_pm["cash"], 2),
        "today_bank_expense": round(exp_by_pm["bank"], 2),
        "today_esewa_expense": round(exp_by_pm["esewa"], 2),
    }
    await set_cached(cache_key, result, ttl_seconds=30)
    return result


async def build_cash_flow(days: int = 30) -> list[dict[str, Any]]:
    from app.models.wallet_ledger import WalletDirection, WalletEntryType, WalletLedgerEntry
    from app.services.response_cache import get_cached, set_cached
    from app.services.time_nepal import today_npt

    cache_key = f"dashboard:cash_flow:{days}"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached["items"]

    today = today_npt()
    start_d = today - timedelta(days=max(days - 1, 0))
    start = datetime(start_d.year, start_d.month, start_d.day, tzinfo=timezone.utc)
    end = datetime(today.year, today.month, today.day, 23, 59, 59, 999999, tzinfo=timezone.utc)
    start_str, today_str = start_d.isoformat(), today.isoformat()

    txn_rows, ret_rows, exp_rows = await asyncio.gather(
        Transaction.get_motor_collection().aggregate([
            {
                "$match": {
                    "created_at": {"$gte": start, "$lte": end},
                    "status": {"$ne": TransactionStatus.voided.value},
                }
            },
            {
                "$group": {
                    "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}},
                    "total": {"$sum": "$total"},
                }
            },
        ]).to_list(None),
        WalletLedgerEntry.get_motor_collection().aggregate([
            {
                "$match": {
                    "entry_type": WalletEntryType.purchase_return.value,
                    "direction": WalletDirection.inflow.value,
                    "date": {"$gte": start_str, "$lte": today_str},
                }
            },
            {"$group": {"_id": "$date", "total": {"$sum": "$amount"}}},
        ]).to_list(None),
        Expense.get_motor_collection().aggregate([
            {"$match": {"date": {"$gte": start_str, "$lte": today_str}}},
            {"$group": {"_id": "$date", "total": {"$sum": "$amount"}}},
        ]).to_list(None),
    )

    sales_inflows = {r["_id"]: float(r["total"] or 0) for r in txn_rows if r.get("_id")}
    return_inflows = {r["_id"]: float(r["total"] or 0) for r in ret_rows if r.get("_id")}
    outflows = {r["_id"]: float(r["total"] or 0) for r in exp_rows if r.get("_id")}

    series: list[dict[str, Any]] = []
    current = start_d
    while current <= today:
        key = current.isoformat()
        sales = round(sales_inflows.get(key, 0.0), 2)
        returns = round(return_inflows.get(key, 0.0), 2)
        series.append(
            {
                "date": key,
                "salesInflow": sales,
                "returnInflow": returns,
                "inflow": round(sales + returns, 2),
                "outflow": round(outflows.get(key, 0.0), 2),
            }
        )
        current += timedelta(days=1)
    await set_cached(cache_key, {"items": series}, ttl_seconds=60)
    return series


def _payment_method_aliases(method: str) -> list[str]:
    aliases = {method}
    if method == "bank":
        aliases.add("card")
    elif method == "esewa":
        aliases.add("khalti")
    return list(aliases)


async def build_payment_method_flow(method: str) -> list[dict[str, Any]]:
    """Daily inflow/outflow for one payment method from FY start → today."""
    method = normalize_payment_method(method)
    if method not in ("cash", "bank", "esewa"):
        raise ValueError(f"Unsupported payment method: {method}")

    from app.models.wallet_ledger import WalletDirection, WalletEntryType, WalletLedgerEntry
    from app.services.response_cache import get_cached, set_cached
    from app.services.time_nepal import today_npt

    cache_key = f"dashboard:pm_flow:{method}"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached["items"]

    settings = await get_store_settings()
    today = today_npt()
    fy_start_d = current_fiscal_year_start(settings, today)
    start = datetime(fy_start_d.year, fy_start_d.month, fy_start_d.day, tzinfo=timezone.utc)
    end = datetime(today.year, today.month, today.day, 23, 59, 59, 999999, tzinfo=timezone.utc)
    fy_str, today_str = fy_start_d.isoformat(), today.isoformat()
    aliases = _payment_method_aliases(method)

    txn_rows, ret_rows, exp_rows = await asyncio.gather(
        Transaction.get_motor_collection().aggregate([
            {
                "$match": {
                    "created_at": {"$gte": start, "$lte": end},
                    "status": {"$ne": TransactionStatus.voided.value},
                    "payment_method": {"$in": aliases},
                }
            },
            {
                "$group": {
                    "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}},
                    "total": {"$sum": "$total"},
                }
            },
        ]).to_list(None),
        WalletLedgerEntry.get_motor_collection().aggregate([
            {
                "$match": {
                    "entry_type": WalletEntryType.purchase_return.value,
                    "direction": WalletDirection.inflow.value,
                    "wallet": method,
                    "date": {"$gte": fy_str, "$lte": today_str},
                }
            },
            {"$group": {"_id": "$date", "total": {"$sum": "$amount"}}},
        ]).to_list(None),
        Expense.get_motor_collection().aggregate([
            {
                "$match": {
                    "date": {"$gte": fy_str, "$lte": today_str},
                    "payment_method": {"$in": aliases},
                }
            },
            {"$group": {"_id": "$date", "total": {"$sum": "$amount"}}},
        ]).to_list(None),
    )

    inflows: dict[str, float] = {}
    for r in txn_rows:
        if r.get("_id"):
            inflows[r["_id"]] = inflows.get(r["_id"], 0.0) + float(r["total"] or 0)
    for r in ret_rows:
        if r.get("_id"):
            inflows[r["_id"]] = inflows.get(r["_id"], 0.0) + float(r["total"] or 0)
    outflows = {r["_id"]: float(r["total"] or 0) for r in exp_rows if r.get("_id")}

    series: list[dict[str, Any]] = []
    current = fy_start_d
    while current <= today:
        key = current.isoformat()
        series.append(
            {
                "date": key,
                "inflow": round(inflows.get(key, 0.0), 2),
                "outflow": round(outflows.get(key, 0.0), 2),
            }
        )
        current += timedelta(days=1)
    await set_cached(cache_key, {"items": series}, ttl_seconds=60)
    return series


def _empty_fy_series(fy_start_d: date, today: date) -> list[dict[str, Any]]:
    series: list[dict[str, Any]] = []
    current = fy_start_d
    while current <= today:
        series.append({"date": current.isoformat(), "inflow": 0.0, "outflow": 0.0})
        current += timedelta(days=1)
    return series


async def build_kpi_flow(metric: str) -> list[dict[str, Any]]:
    """FY start → today series for any sticky KPI metric."""
    metric = (metric or "").strip().lower()
    if metric in ("cash", "bank", "esewa"):
        return await build_payment_method_flow(metric)

    from app.services.response_cache import get_cached, set_cached
    from app.services.time_nepal import today_npt

    cache_key = f"dashboard:kpi_flow:{metric}"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached["items"]

    settings = await get_store_settings()
    today = today_npt()
    fy_start_d = current_fiscal_year_start(settings, today)
    start = datetime(fy_start_d.year, fy_start_d.month, fy_start_d.day, tzinfo=timezone.utc)
    end = datetime(today.year, today.month, today.day, 23, 59, 59, 999999, tzinfo=timezone.utc)
    fy_str, today_str = fy_start_d.isoformat(), today.isoformat()

    if metric == "receivables":
        from app.models.wallet_ledger import WalletDirection, WalletEntryType, WalletLedgerEntry

        rows = await WalletLedgerEntry.get_motor_collection().aggregate([
            {
                "$match": {
                    "entry_type": WalletEntryType.purchase_return.value,
                    "direction": WalletDirection.inflow.value,
                    "date": {"$gte": fy_str, "$lte": today_str},
                }
            },
            {"$group": {"_id": "$date", "total": {"$sum": "$amount"}}},
        ]).to_list(None)
        by_day = {r["_id"]: float(r["total"] or 0) for r in rows if r.get("_id")}
        series = [
            {"date": (fy_start_d + timedelta(days=i)).isoformat(), "inflow": round(by_day.get((fy_start_d + timedelta(days=i)).isoformat(), 0.0), 2), "outflow": 0.0}
            for i in range((today - fy_start_d).days + 1)
        ]
        await set_cached(cache_key, {"items": series}, ttl_seconds=60)
        return series

    if metric == "sales":
        rows = await Transaction.get_motor_collection().aggregate([
            {
                "$match": {
                    "created_at": {"$gte": start, "$lte": end},
                    "status": {"$ne": TransactionStatus.voided.value},
                }
            },
            {
                "$group": {
                    "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}},
                    "total": {"$sum": "$total"},
                }
            },
        ]).to_list(None)
        by_day = {r["_id"]: float(r["total"] or 0) for r in rows if r.get("_id")}
        series = [
            {"date": (fy_start_d + timedelta(days=i)).isoformat(), "inflow": round(by_day.get((fy_start_d + timedelta(days=i)).isoformat(), 0.0), 2), "outflow": 0.0}
            for i in range((today - fy_start_d).days + 1)
        ]
        await set_cached(cache_key, {"items": series}, ttl_seconds=60)
        return series

    if metric in ("purchase", "payables"):
        rows = await Expense.get_motor_collection().aggregate([
            {
                "$match": {
                    "date": {"$gte": fy_str, "$lte": today_str},
                    "category": ExpenseCategory.purchase_order.value,
                }
            },
            {"$group": {"_id": "$date", "total": {"$sum": "$amount"}}},
        ]).to_list(None)
        by_day = {r["_id"]: float(r["total"] or 0) for r in rows if r.get("_id")}
        series = [
            {"date": (fy_start_d + timedelta(days=i)).isoformat(), "inflow": 0.0, "outflow": round(by_day.get((fy_start_d + timedelta(days=i)).isoformat(), 0.0), 2)}
            for i in range((today - fy_start_d).days + 1)
        ]
        await set_cached(cache_key, {"items": series}, ttl_seconds=60)
        return series

    raise ValueError(f"Unsupported KPI metric: {metric}")


async def build_operational_expenses(days: int = 30) -> list[dict[str, Any]]:
    from app.services.response_cache import get_cached, set_cached
    from app.services.time_nepal import today_npt

    cache_key = f"dashboard:opex:{days}"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached["items"]

    today = today_npt()
    start_d = today - timedelta(days=max(days - 1, 0))
    rows = await Expense.get_motor_collection().aggregate([
        {
            "$match": {
                "date": {"$gte": start_d.isoformat(), "$lte": today.isoformat()},
                "$nor": [
                    {"is_setup_cost": True},
                    {"category": ExpenseCategory.setup_investment.value},
                    {"category": ExpenseCategory.purchase_order.value},
                    {"purchase_order_id": {"$nin": [None, ""]}},
                ],
            }
        },
        {"$group": {"_id": "$category", "amount": {"$sum": "$amount"}}},
        {"$sort": {"amount": -1}},
    ]).to_list(None)

    result = [
        {"name": str(r["_id"]), "amount": round(float(r["amount"] or 0), 2)}
        for r in rows
        if r.get("_id") is not None
    ]
    await set_cached(cache_key, {"items": result}, ttl_seconds=60)
    return result


async def build_top_profit_products(days: int = 30, limit: int = 6) -> list[dict[str, Any]]:
    from app.services.response_cache import get_cached, set_cached
    from app.services.time_nepal import today_npt

    cache_key = f"dashboard:top_profit:{days}:{limit}"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached["items"]

    today = today_npt()
    start_d = today - timedelta(days=max(days - 1, 0))
    start = datetime(start_d.year, start_d.month, start_d.day, tzinfo=timezone.utc)
    end = datetime(today.year, today.month, today.day, 23, 59, 59, 999999, tzinfo=timezone.utc)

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
                "_id": {
                    "product_id": "$items.product_id",
                    "unit_cost": {"$ifNull": ["$items.unit_cost", 0.0]},
                    "unit_factor": {"$ifNull": ["$items.unit_factor", 1]},
                },
                "name": {"$first": "$items.name"},
                "qty": {"$sum": "$items.quantity"},
                "revenue": {
                    "$sum": {
                        "$subtract": [
                            {"$multiply": ["$items.price", "$items.quantity"]},
                            {"$multiply": [{"$ifNull": ["$items.discount", 0.0]}, "$items.quantity"]},
                        ]
                    }
                },
            }
        },
    ]).to_list(None)

    pids = {r["_id"]["product_id"] for r in rows if r["_id"].get("product_id")}
    product_cache = await build_product_cache(pids)

    stats: dict[str, dict[str, Any]] = {}
    for r in rows:
        pid = r["_id"]["product_id"]
        qty = int(r["qty"] or 0)
        rev = float(r["revenue"] or 0.0)
        unit_cost = float(r["_id"].get("unit_cost") or 0.0)
        factor = max(1, int(r["_id"].get("unit_factor") or 1))
        if unit_cost > 0:
            cogs = round(unit_cost * qty * factor, 2)
        else:
            prod = product_cache.get(pid)
            p_cost = float(getattr(prod, "cost_price", 0.0) or 0.0) if prod else 0.0
            cogs = round(p_cost * qty * factor, 2) if p_cost > 0 else 0.0

        if pid not in stats:
            stats[pid] = {"name": r["name"], "profit": 0.0, "revenue": 0.0, "qty": 0}
        stats[pid]["profit"] += rev - cogs
        stats[pid]["revenue"] += rev
        stats[pid]["qty"] += qty

    ranked = sorted(stats.items(), key=lambda x: x[1]["profit"], reverse=True)[:limit]
    result = [
        {
            "productId": pid,
            "name": v["name"],
            "profit": round(v["profit"], 2),
            "revenue": round(v["revenue"], 2),
            "quantitySold": v["qty"],
        }
        for pid, v in ranked
    ]
    await set_cached(cache_key, {"items": result}, ttl_seconds=60)
    return result


async def build_top_sold_products(days: int = 30, limit: int = 6) -> list[dict[str, Any]]:
    from app.services.response_cache import get_cached, set_cached
    from app.services.time_nepal import today_npt

    cache_key = f"dashboard:top_sold:{days}:{limit}"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached["items"]

    today = today_npt()
    start_d = today - timedelta(days=max(days - 1, 0))
    start = datetime(start_d.year, start_d.month, start_d.day, tzinfo=timezone.utc)
    end = datetime(today.year, today.month, today.day, 23, 59, 59, 999999, tzinfo=timezone.utc)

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
                            {"$multiply": [{"$ifNull": ["$items.discount", 0.0]}, "$items.quantity"]},
                        ]
                    }
                },
            }
        },
        {"$sort": {"qty": -1}},
        {"$limit": limit},
    ]).to_list(limit)

    result = [
        {
            "productId": r["_id"],
            "name": r["name"],
            "quantitySold": int(r["qty"] or 0),
            "revenue": round(float(r["revenue"] or 0.0), 2),
        }
        for r in rows
    ]
    await set_cached(cache_key, {"items": result}, ttl_seconds=60)
    return result


async def build_sales_collection(days: int = 30) -> list[dict[str, Any]]:
    """Sales vs collections (currently equal — all sales paid at sale time)."""
    from app.services.response_cache import get_cached, set_cached
    from app.services.time_nepal import today_npt

    cache_key = f"dashboard:sales_collection:{days}"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached["items"]

    today = today_npt()
    start_d = today - timedelta(days=max(days - 1, 0))
    start = datetime(start_d.year, start_d.month, start_d.day, tzinfo=timezone.utc)
    end = datetime(today.year, today.month, today.day, 23, 59, 59, 999999, tzinfo=timezone.utc)

    daily = await Transaction.aggregate(
        [
            {
                "$match": {
                    "created_at": {"$gte": start, "$lte": end},
                    "status": {"$ne": TransactionStatus.voided.value},
                },
            },
            {
                "$group": {
                    "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}},
                    "sales": {"$sum": "$total"},
                },
            },
        ]
    ).to_list()
    by_day = {row["_id"]: float(row["sales"]) for row in daily}

    series: list[dict[str, Any]] = []
    current = start_d
    while current <= today:
        key = current.isoformat()
        amount = round(by_day.get(key, 0.0), 2)
        series.append({"date": key, "sales": amount, "collection": amount})
        current += timedelta(days=1)
    await set_cached(cache_key, {"items": series}, ttl_seconds=60)
    return series
