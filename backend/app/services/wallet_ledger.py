"""Wallet ledger posting and balance helpers."""

from __future__ import annotations

import re
from datetime import date, datetime, timezone
from typing import Any
from uuid import uuid4

from fastapi import HTTPException, status

from app.models.day_close import DayClose
from app.models.expense import Expense
from app.models.settings import StoreSettings
from app.models.transaction import Transaction, TransactionStatus
from app.models.wallet_ledger import (
    Wallet,
    WalletDirection,
    WalletEntryType,
    WalletLedgerEntry,
)
from app.services.payment_methods import normalize_payment_method
from app.services.store_settings import get_store_settings
from app.services.time_nepal import today_npt

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
WALLETS = (Wallet.cash, Wallet.bank, Wallet.esewa)


def _safe_amount(value: float | int | None) -> float:
    """Coerce ledger/balance amounts; null/NaN → 0."""
    if value is None:
        return 0.0
    try:
        n = float(value)
    except (TypeError, ValueError):
        return 0.0
    if n != n:  # NaN
        return 0.0
    return round(n, 2)


def _parse_wallet(value: str) -> Wallet:
    normalized = normalize_payment_method(value)
    try:
        return Wallet(normalized)
    except ValueError as exc:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid wallet; use cash, bank, or esewa",
        ) from exc


def _require_date(day: str) -> str:
    if not _ISO_DATE_RE.match(day or ""):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="date must be YYYY-MM-DD")
    return day


def signed_amount(entry: WalletLedgerEntry) -> float:
    amt = float(entry.amount or 0)
    return amt if entry.direction == WalletDirection.inflow else -amt


async def post_entry(
    *,
    wallet: Wallet | str,
    direction: WalletDirection | str,
    amount: float,
    entry_type: WalletEntryType | str,
    date: str,
    remarks: str = "",
    reference_type: str = "",
    reference_id: str = "",
    transfer_id: str = "",
    created_by: str = "",
) -> WalletLedgerEntry:
    day = _require_date(date)
    w = wallet if isinstance(wallet, Wallet) else _parse_wallet(str(wallet))
    d = direction if isinstance(direction, WalletDirection) else WalletDirection(direction)
    et = entry_type if isinstance(entry_type, WalletEntryType) else WalletEntryType(entry_type)
    amt = round(float(amount), 2)
    if amt <= 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Amount must be greater than zero")

    entry = WalletLedgerEntry(
        date=day,
        wallet=w,
        direction=d,
        amount=amt,
        entry_type=et,
        remarks=(remarks or "").strip(),
        reference_type=reference_type or "",
        reference_id=reference_id or "",
        transfer_id=transfer_id or "",
        created_by=created_by or "",
    )
    await entry.insert()
    return entry


async def find_by_reference(reference_type: str, reference_id: str) -> list[WalletLedgerEntry]:
    return await WalletLedgerEntry.find({
        "reference_type": reference_type,
        "reference_id": reference_id,
    }).to_list()


async def delete_reference(reference_type: str, reference_id: str) -> int:
    res = await WalletLedgerEntry.get_motor_collection().delete_many({
        "reference_type": reference_type,
        "reference_id": reference_id,
    })
    return int(res.deleted_count)


def _has_active_post(entries: list[WalletLedgerEntry]) -> bool:
    """True if unreverted sale/expense/po_payment lines remain."""
    primary = [
        e for e in entries
        if e.entry_type in (
            WalletEntryType.sale,
            WalletEntryType.expense,
            WalletEntryType.po_payment,
        )
    ]
    reversals = [e for e in entries if e.entry_type == WalletEntryType.void_reversal]
    return len(primary) > len(reversals)


async def reverse_reference(
    *,
    reference_type: str,
    reference_id: str,
    reason: str,
    created_by: str = "",
    date: str | None = None,
) -> list[WalletLedgerEntry]:
    """Post reversing entries for active ledger lines of a reference."""
    existing = await find_by_reference(reference_type, reference_id)
    if not existing or not _has_active_post(existing):
        return []
    from app.services.time_nepal import today_npt

    day = date or today_npt().isoformat()
    created: list[WalletLedgerEntry] = []
    primary = [
        e for e in existing
        if e.entry_type in (
            WalletEntryType.sale,
            WalletEntryType.expense,
            WalletEntryType.po_payment,
        )
    ]
    # Reverse each primary that isn't already paired (len primary > reversals means some need reverse)
    already_reversed = len([e for e in existing if e.entry_type == WalletEntryType.void_reversal])
    to_reverse = primary[already_reversed:]
    for e in to_reverse:
        opposite = (
            WalletDirection.outflow
            if e.direction == WalletDirection.inflow
            else WalletDirection.inflow
        )
        created.append(
            await post_entry(
                wallet=e.wallet,
                direction=opposite,
                amount=e.amount,
                entry_type=WalletEntryType.void_reversal,
                date=day,
                remarks=reason or "Reversal",
                reference_type=reference_type,
                reference_id=reference_id,
                created_by=created_by,
            )
        )
    return created


async def post_sale(txn: Transaction, *, created_by: str = "") -> WalletLedgerEntry | None:
    method = normalize_payment_method(
        txn.payment_method.value if hasattr(txn.payment_method, "value") else str(txn.payment_method)
    )
    if method not in {w.value for w in WALLETS}:
        return None
    txn_id = str(txn.id)
    if _has_active_post(await find_by_reference("transaction", txn_id)):
        return None
    from app.services.time_nepal import to_npt

    day = to_npt(txn.created_at).date().isoformat()
    return await post_entry(
        wallet=method,
        direction=WalletDirection.inflow,
        amount=float(txn.total or 0),
        entry_type=WalletEntryType.sale,
        date=day,
        remarks=f"Sale {txn.transaction_number}",
        reference_type="transaction",
        reference_id=txn_id,
        created_by=created_by or getattr(txn, "created_by", "") or "",
    )


async def post_expense(expense: Expense, *, created_by: str = "", entry_type: WalletEntryType | None = None) -> WalletLedgerEntry | None:
    method = normalize_payment_method(expense.payment_method)
    if method not in {w.value for w in WALLETS}:
        return None
    exp_id = str(expense.id)
    if _has_active_post(await find_by_reference("expense", exp_id)):
        return None
    from app.services.expense_helpers import is_purchase_order_payment

    et = entry_type or (
        WalletEntryType.po_payment
        if is_purchase_order_payment(expense)
        else WalletEntryType.expense
    )
    return await post_entry(
        wallet=method,
        direction=WalletDirection.outflow,
        amount=float(expense.amount or 0),
        entry_type=et,
        date=expense.date,
        remarks=expense.title or "Expense",
        reference_type="expense",
        reference_id=exp_id,
        created_by=created_by,
    )


async def create_transfer(
    *,
    from_wallet: str,
    to_wallet: str,
    amount: float,
    date: str,
    remarks: str,
    created_by: str = "",
) -> tuple[WalletLedgerEntry, WalletLedgerEntry]:
    src = _parse_wallet(from_wallet)
    dst = _parse_wallet(to_wallet)
    if src == dst:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Cannot transfer to the same wallet")
    remarks = (remarks or "").strip()
    if not remarks:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Remarks are required for transfers")
    transfer_id = str(uuid4())
    out_e = await post_entry(
        wallet=src,
        direction=WalletDirection.outflow,
        amount=amount,
        entry_type=WalletEntryType.transfer,
        date=date,
        remarks=remarks,
        transfer_id=transfer_id,
        created_by=created_by,
    )
    in_e = await post_entry(
        wallet=dst,
        direction=WalletDirection.inflow,
        amount=amount,
        entry_type=WalletEntryType.transfer,
        date=date,
        remarks=remarks,
        transfer_id=transfer_id,
        created_by=created_by,
    )
    return out_e, in_e


async def create_adjustment(
    *,
    wallet: str,
    amount: float,
    direction: str,
    date: str,
    remarks: str,
    created_by: str = "",
    reference_type: str = "",
    reference_id: str = "",
) -> WalletLedgerEntry:
    remarks = (remarks or "").strip()
    if not remarks:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Remarks are required for adjustments")
    d = direction.strip().lower()
    if d not in ("in", "out"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="direction must be 'in' or 'out'")
    return await post_entry(
        wallet=wallet,
        direction=WalletDirection.inflow if d == "in" else WalletDirection.outflow,
        amount=amount,
        entry_type=WalletEntryType.adjustment,
        date=date,
        remarks=remarks,
        reference_type=reference_type,
        reference_id=reference_id,
        created_by=created_by,
    )


DAY_CLOSE_VARIANCE_REF = "day_close_variance"
BALANCE_CUTOVER_REF = "balance_cutover"


def day_close_variance_ref_id(day: str, wallet: str) -> str:
    return f"{day}:{wallet}"


async def find_day_close_variance_entry(day: str, wallet: str) -> WalletLedgerEntry | None:
    rows = await find_by_reference(DAY_CLOSE_VARIANCE_REF, day_close_variance_ref_id(day, wallet))
    return rows[0] if rows else None


async def post_day_close_variance(
    *,
    day: str,
    wallet: str,
    created_by: str = "",
) -> WalletLedgerEntry:
    """Post |variance| as an adjustment so Expected aligns with counted/statement Closing."""
    _require_date(day)
    w = _parse_wallet(wallet)
    existing = await find_day_close_variance_entry(day, w.value)
    if existing:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Variance already posted for this wallet/day. Reverse the adjustment in Accounts to re-post.",
        )
    cutover_rows = await find_by_reference(BALANCE_CUTOVER_REF, w.value)
    if any(e.date == day for e in cutover_rows):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="A balance cutover is already posted for this wallet today. Do not also post day-close variance.",
        )

    blocks = await build_day_book(day)
    block = next((b for b in blocks if b["wallet"] == w.value), None)
    if not block:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Wallet day book not found")
    if block.get("closing") is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Save closing (counted/statement) before posting variance",
        )
    variance = block.get("variance")
    if variance is None or abs(float(variance)) < 0.01:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="No variance to post")

    amount = abs(round(float(variance), 2))
    direction = "in" if float(variance) > 0 else "out"
    return await create_adjustment(
        wallet=w.value,
        amount=amount,
        direction=direction,
        date=day,
        remarks=f"Day close variance {day} ({w.value})",
        created_by=created_by,
        reference_type=DAY_CLOSE_VARIANCE_REF,
        reference_id=day_close_variance_ref_id(day, w.value),
    )


async def ledger_net(
    wallet: Wallet | str,
    *,
    date_gte: str | None = None,
    date_lte: str | None = None,
    date_lt: str | None = None,
    exclude_types: set[WalletEntryType] | None = None,
) -> float:
    w = wallet if isinstance(wallet, Wallet) else _parse_wallet(str(wallet))
    match: dict[str, Any] = {"wallet": w.value}
    if date_gte or date_lte or date_lt:
        match["date"] = {}
        if date_gte:
            match["date"]["$gte"] = date_gte
        if date_lte:
            match["date"]["$lte"] = date_lte
        if date_lt:
            match["date"]["$lt"] = date_lt
    if exclude_types:
        match["entry_type"] = {"$nin": [et.value if hasattr(et, "value") else str(et) for et in exclude_types]}

    col = WalletLedgerEntry.get_motor_collection()
    pipeline = [
        {"$match": match},
        {
            "$group": {
                "_id": None,
                "net": {
                    "$sum": {
                        "$cond": [
                            {"$eq": ["$direction", WalletDirection.inflow.value]},
                            "$amount",
                            {"$multiply": ["$amount", -1]},
                        ]
                    }
                },
            }
        },
    ]
    rows = await col.aggregate(pipeline).to_list(1)
    if not rows:
        return 0.0
    return round(float(rows[0].get("net") or 0), 2)


async def day_totals(wallet: Wallet | str, day: str) -> dict[str, float]:
    w = wallet if isinstance(wallet, Wallet) else _parse_wallet(str(wallet))
    col = WalletLedgerEntry.get_motor_collection()
    pipeline = [
        {"$match": {"wallet": w.value, "date": day}},
        {
            "$group": {
                "_id": {"entry_type": "$entry_type", "direction": "$direction"},
                "total": {"$sum": "$amount"},
            }
        },
    ]
    rows = await col.aggregate(pipeline).to_list(None)
    out = {
        "sales_in": 0.0,
        "expenses_out": 0.0,
        "transfers_in": 0.0,
        "transfers_out": 0.0,
        "adjustments_in": 0.0,
        "adjustments_out": 0.0,
        "custody_in": 0.0,
        "custody_out": 0.0,
        "cutover_in": 0.0,
        "cutover_out": 0.0,
        "other_in": 0.0,
        "other_out": 0.0,
        "net": 0.0,
    }
    for row in rows:
        key = row.get("_id") or {}
        et = key.get("entry_type") or ""
        direction = key.get("direction") or ""
        amt = float(row.get("total") or 0)
        signed = amt if direction == WalletDirection.inflow.value else -amt
        out["net"] += signed

        if et == WalletEntryType.sale.value and direction == WalletDirection.inflow.value:
            out["sales_in"] += amt
        elif et in (WalletEntryType.expense.value, WalletEntryType.po_payment.value) and direction == WalletDirection.outflow.value:
            out["expenses_out"] += amt
        elif et == WalletEntryType.transfer.value:
            if direction == WalletDirection.inflow.value:
                out["transfers_in"] += amt
            else:
                out["transfers_out"] += amt
        elif et == WalletEntryType.adjustment.value:
            if direction == WalletDirection.inflow.value:
                out["adjustments_in"] += amt
            else:
                out["adjustments_out"] += amt
        elif et == WalletEntryType.custody.value:
            if direction == WalletDirection.inflow.value:
                out["custody_in"] += amt
            else:
                out["custody_out"] += amt
        elif et == WalletEntryType.opening.value:
            if direction == WalletDirection.inflow.value:
                out["cutover_in"] += amt
            else:
                out["cutover_out"] += amt
        elif et == WalletEntryType.purchase_return.value and direction == WalletDirection.inflow.value:
            out["other_in"] += amt
        elif direction == WalletDirection.inflow.value:
            out["other_in"] += amt
        else:
            out["other_out"] += amt

    for k in out:
        out[k] = round(out[k], 2)
    return out


async def opening_baseline(wallet: Wallet, settings: StoreSettings | None = None) -> float:
    settings = settings or await get_store_settings()
    if wallet == Wallet.cash:
        return _safe_amount(getattr(settings, "opening_cash_balance", 0))
    if wallet == Wallet.bank:
        return _safe_amount(getattr(settings, "opening_bank_balance", 0))
    if wallet == Wallet.esewa:
        return _safe_amount(getattr(settings, "opening_esewa_balance", 0))
    return 0.0


async def till_expected_cash(*, today: date | None = None) -> float:
    """Today's till expected = DayClose opening (or 0) + today's cash ledger net."""
    from app.services.time_nepal import today_npt
    today = today or today_npt()
    day_str = today.isoformat()
    day_close = await DayClose.find_one(DayClose.date == day_str)
    opening = _safe_amount(getattr(day_close, "opening_cash", 0)) if day_close else 0.0
    net = await ledger_net(Wallet.cash, date_gte=day_str, date_lte=day_str)
    return round(opening + net, 2)


async def open_custody_total() -> float:
    from app.models.cash_custody import CashCustody, CashCustodyStatus

    rows = await CashCustody.find(CashCustody.status == CashCustodyStatus.held).to_list()
    return round(sum(_safe_amount(r.amount) for r in rows), 2)


async def custody_total_as_of(as_of: str) -> float:
    """Cash still with staff as of a calendar day (taken on/before, not yet resolved)."""
    from app.models.cash_custody import CashCustody

    _require_date(as_of)
    rows = await CashCustody.find({"taken_date": {"$lte": as_of}}).to_list()
    total = 0.0
    for row in rows:
        resolved = getattr(row, "resolved_date", None)
        if resolved and str(resolved).strip() and str(resolved)[:10] <= as_of:
            continue
        total += _safe_amount(row.amount)
    return round(total, 2)


async def wallet_balance_as_of(wallet: Wallet | str, as_of: str) -> float:
    """Settings opening baseline + ledger net through as_of (inclusive)."""
    _require_date(as_of)
    w = wallet if isinstance(wallet, Wallet) else _parse_wallet(str(wallet))
    settings = await get_store_settings()
    baseline = await opening_baseline(w, settings)
    net = await ledger_net(w, date_lte=as_of)
    return round(baseline + net, 2)


async def cash_till_snapshot(as_of: str) -> tuple[float, float, float]:
    """
    Returns (displayed_till_balance, expected, variance).
    Variance is counted closing − expected when a day close closing exists; else 0.
    Displayed balance prefers counted closing when present, otherwise expected.
    """
    _require_date(as_of)
    blocks = await build_day_book(as_of)
    cash = next((b for b in blocks if b.get("wallet") == Wallet.cash.value), None)
    if not cash:
        expected = await till_expected_cash(today=date.fromisoformat(as_of))
        return expected, expected, 0.0
    expected = float(cash.get("expected") or 0.0)
    closing = cash.get("closing")
    variance = float(cash.get("variance") or 0.0) if closing is not None else 0.0
    displayed = float(closing) if closing is not None else expected
    return round(displayed, 2), round(expected, 2), round(variance, 2)


async def sum_cash_till_variances(start_date: str, end_date: str) -> float:
    """Sum cash over/short for day closes in [start_date, end_date] that have a closing count."""
    from app.models.day_close import DayClose

    _require_date(start_date)
    _require_date(end_date)
    closes = await DayClose.find(
        {"date": {"$gte": start_date, "$lte": end_date}, "closing_cash": {"$ne": None}}
    ).to_list()
    total = 0.0
    for dc in closes:
        day = str(dc.date)
        _, _, variance = await cash_till_snapshot(day)
        total += variance
    return round(total, 2)


async def current_wallet_balance(wallet: Wallet | str, *, today: date | None = None) -> float:
    """
    Cash (Accounts Total Cash): settings opening_cash_balance + all-time cash ledger net
    (+ open custody is added in all_balances, not here for single-wallet callers).
    Bank/eSewa: settings opening + all ledger net.
    """
    from app.services.time_nepal import today_npt
    today = today or today_npt()
    w = wallet if isinstance(wallet, Wallet) else _parse_wallet(str(wallet))
    settings = await get_store_settings()

    if w == Wallet.cash:
        baseline = await opening_baseline(Wallet.cash, settings)
        net = await ledger_net(Wallet.cash)
        return round(baseline + net, 2)

    baseline = await opening_baseline(w, settings)
    net = await ledger_net(w)
    return round(baseline + net, 2)


async def all_balances(*, today: date | None = None) -> dict[str, float]:
    import asyncio
    from app.services.time_nepal import today_npt

    today = today or today_npt()
    cash_ledger, with_staff, cash_till, bank, esewa = await asyncio.gather(
        current_wallet_balance(Wallet.cash, today=today),
        open_custody_total(),
        till_expected_cash(today=today),
        current_wallet_balance(Wallet.bank, today=today),
        current_wallet_balance(Wallet.esewa, today=today),
    )
    return {
        "cash": round(cash_ledger + with_staff, 2),
        "cash_till_expected": cash_till,
        "cash_with_staff": with_staff,
        "bank": bank,
        "esewa": esewa,
        "as_of": today.isoformat(),
    }


async def list_ledger(
    *,
    wallet: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    entry_type: str | None = None,
    reference_id: str | None = None,
    limit: int = 200,
) -> list[WalletLedgerEntry]:
    match: dict[str, Any] = {}
    if wallet:
        match["wallet"] = _parse_wallet(wallet).value
    if entry_type:
        match["entry_type"] = entry_type.strip().lower()
    if reference_id and reference_id.strip():
        match["reference_id"] = reference_id.strip()
    if date_from or date_to:
        match["date"] = {}
        if date_from:
            _require_date(date_from)
            match["date"]["$gte"] = date_from
        if date_to:
            _require_date(date_to)
            match["date"]["$lte"] = date_to
    return (
        await WalletLedgerEntry.find(match)
        .sort([("date", -1), ("created_at", -1)])
        .limit(min(limit, 500))
        .to_list()
    )


async def build_day_book(day: str) -> list[dict[str, Any]]:
    _require_date(day)
    settings = await get_store_settings()
    day_close = await DayClose.find_one(DayClose.date == day)
    blocks: list[dict[str, Any]] = []

    for w in WALLETS:
        totals = await day_totals(w, day)
        if w == Wallet.cash:
            opening = _safe_amount(getattr(day_close, "opening_cash", 0)) if day_close else 0.0
            expected = round(opening + totals["net"], 2)
            closing_raw = getattr(day_close, "closing_cash", None) if day_close else None
            closing = _safe_amount(closing_raw) if day_close and closing_raw is not None else None
            variance = round(closing - expected, 2) if closing is not None else None
        else:
            baseline = await opening_baseline(w, settings)
            opening = round(baseline + await _ledger_net_before(w, day), 2)
            expected = round(opening + totals["net"], 2)
            statement = None
            if day_close:
                if w == Wallet.bank:
                    statement = getattr(day_close, "closing_bank", None)
                elif w == Wallet.esewa:
                    statement = getattr(day_close, "closing_esewa", None)
            closing = _safe_amount(statement) if statement is not None else None
            variance = round(closing - expected, 2) if closing is not None else None

        posted = await find_day_close_variance_entry(day, w.value)
        blocks.append({
            "wallet": w.value,
            "opening": opening,
            "sales_in": totals["sales_in"],
            "expenses_out": totals["expenses_out"],
            "transfers_in": totals["transfers_in"],
            "transfers_out": totals["transfers_out"],
            "adjustments_in": totals["adjustments_in"],
            "adjustments_out": totals["adjustments_out"],
            "custody_in": totals.get("custody_in", 0.0),
            "custody_out": totals.get("custody_out", 0.0),
            "cutover_in": totals.get("cutover_in", 0.0),
            "cutover_out": totals.get("cutover_out", 0.0),
            "expected": expected,
            "closing": closing,
            "variance": variance,
            "variance_posted": posted is not None,
        })
    return blocks


def _stamp(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.min.replace(tzinfo=timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


async def _has_activity_after(wallet: Wallet, cutover: WalletLedgerEntry) -> bool:
    moment = cutover.created_at
    if moment is None:
        return False
    rows = await WalletLedgerEntry.find({
        "wallet": wallet.value,
        "created_at": {"$gt": moment},
        "reference_type": {"$ne": BALANCE_CUTOVER_REF},
    }).limit(1).to_list()
    return bool(rows)


async def find_today_cutover(wallet: Wallet, today: str) -> list[WalletLedgerEntry]:
    """Return any balance cutover entries posted for this wallet on today's date."""
    return await WalletLedgerEntry.find({
        "wallet": wallet.value,
        "reference_type": BALANCE_CUTOVER_REF,
        "date": today,
    }).to_list()


async def create_balance_cutover(
    *,
    cash: float | None,
    bank: float | None,
    esewa: float | None,
    replace: bool,
    statement_ref: str | None = None,
    remarks: str | None = None,
    created_by: str = "",
) -> dict[str, Any]:
    """Align live wallet balances to counted/statement amounts as of today (NPT).

    Posts one opening ledger line per wallet for the gap. Cash is the till ledger
    and does not include cash held by staff.

    Replacement is scoped to today's cutovers only — historical cutovers from
    earlier dates are ignored, so periodic monthly/weekly statement alignments
    are always allowed on new dates.
    """
    today = today_npt().isoformat()
    targets = {"cash": cash, "bank": bank, "esewa": esewa}
    if all(value is None for value in targets.values()):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Enter at least one balance")

    # Build the entry remark with optional statement ref and reason
    remark_parts = [f"Balance cutover as of {today}"]
    if statement_ref:
        remark_parts.append(f"Ref: {statement_ref}")
    if remarks:
        remark_parts.append(remarks)
    entry_remark = " — ".join(remark_parts)

    planned: list[dict[str, Any]] = []
    for key, raw_target in targets.items():
        if raw_target is None:
            continue
        w = Wallet(key)
        target = round(float(raw_target), 2)
        if target < 0:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=f"{key} balance cannot be negative",
            )
        previous = await current_wallet_balance(w)
        delta = round(target - previous, 2)
        item: dict[str, Any] = {
            "wallet": w.value,
            "previous": previous,
            "target": target,
            "delta": delta,
            "skipped": abs(delta) < 0.01,
            "entry_id": None,
        }
        if item["skipped"]:
            planned.append(item)
            continue

        if await find_day_close_variance_entry(today, w.value):
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail=f"Day-close variance is already posted for {w.value} today. Use one alignment for the day.",
            )

        # Replacement is scoped to TODAY's cutovers only. Prior-date cutovers are
        # treated as historical baselines and do not block a new periodic alignment.
        today_existing = await find_today_cutover(w, today)
        if today_existing and not replace:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail=(
                    f"A balance cutover was already posted today for {w.value}. "
                    "Enable 'Replace today's entry' if you are correcting today's figure."
                ),
            )
        if today_existing and replace:
            latest = max(today_existing, key=lambda entry: _stamp(entry.created_at))
            if await _has_activity_after(w, latest):
                label = {"cash": "Cash", "bank": "Bank", "esewa": "eSewa"}.get(w.value, w.value)
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    detail=(
                        f"{label} has ledger activity after today's cutover, "
                        "so it cannot be replaced. Post a new cutover instead."
                    ),
                )
        item["direction"] = WalletDirection.inflow if delta > 0 else WalletDirection.outflow
        planned.append(item)

    for item in planned:
        if item["skipped"]:
            continue
        entry = await post_entry(
            wallet=item["wallet"],
            direction=item["direction"],
            amount=abs(item["delta"]),
            entry_type=WalletEntryType.opening,
            date=today,
            remarks=entry_remark,
            reference_type=BALANCE_CUTOVER_REF,
            reference_id=item["wallet"],
            created_by=created_by,
        )
        item["entry_id"] = str(entry.id)

    # Post-execution verification: re-read actual balance and flag any drift
    for item in planned:
        if item["skipped"] or item["entry_id"] is None:
            continue
        actual = await current_wallet_balance(Wallet(item["wallet"]))
        item["verified_balance"] = actual
        item["drift"] = round(actual - item["target"], 2)

    lines = [
        {
            "wallet": item["wallet"],
            "previous": item["previous"],
            "target": item["target"],
            "delta": item["delta"],
            "skipped": item["skipped"],
            "entry_id": item["entry_id"],
            "verified_balance": item.get("verified_balance"),
            "drift": item.get("drift", 0.0),
        }
        for item in planned
    ]
    return {
        "date": today,
        "lines": lines,
        "balances": await all_balances(),
    }


async def _ledger_net_before(wallet: Wallet, day: str) -> float:
    return await ledger_net(wallet, date_lt=day)


async def ensure_backfill(*, created_by: str = "system") -> dict[str, int]:
    """Idempotent: if ledger empty of sale/expense posts, seed from history."""
    sample = await WalletLedgerEntry.find({
        "entry_type": {"$in": [
            WalletEntryType.sale.value,
            WalletEntryType.expense.value,
            WalletEntryType.po_payment.value,
        ]},
    }).limit(1).to_list()
    if sample:
        return {"sales": 0, "expenses": 0, "skipped": 1}

    sales_n = 0
    txns = await Transaction.find({
        "status": {"$ne": TransactionStatus.voided.value},
    }).to_list()
    for txn in txns:
        if await post_sale(txn, created_by=created_by or txn.created_by or "system"):
            sales_n += 1

    exp_n = 0
    expenses = await Expense.find_all().to_list()
    for exp in expenses:
        if await post_expense(exp, created_by=created_by):
            exp_n += 1

    return {"sales": sales_n, "expenses": exp_n, "skipped": 0}
