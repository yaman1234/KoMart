# Purchase Return Flow & Movement Ledger Improvements

- **Date**: 2026-12-01

---

## Summary

Reviewed and improved the **Purchase Return** flow across the **Inventory Movement Ledger**, **Wallet / Cash Flow Movement Ledger**, **P&L Shrinkage**, and **Purchasing & Payables Reports** — fixing partial-failure rollback atomicity, adding reference-number search and NPT date alignment, guarding `reduce_payable` against over-reduction, surfacing write-offs and cross-period refunds accurately in reports, and adding UI cross-navigation.

---

## Backend Changes

### 1. Inventory Movement Ledger Reliability & Traceability
- **`backend/app/services/stock.py`**:
  - Added optional `created_at: datetime | None = None` to `_insert_adjustment`, `record_inventory_change`, and `log_signed_batch_moves` so movements can be timestamped to the return's business date.
- **`backend/app/services/po_stock_reverse.py`**:
  - Updated `reverse_po_batches` and `reverse_supplier_batches` to accept optional `created_at` and `adjustment_ids_out: list | None = None` so callers can track the `StockAdjustment` document IDs created for each deduction.
- **`backend/app/services/purchase_return.py`**:
  - Added `_movement_reason()` to format descriptive movement reasons (`PR-XXXX (reason) — PO/Supplier: remarks`) instead of generic hardcoded strings.
  - Aligned movement `created_at` to `resolve_sale_created_at(return_date)` (Asia/Kathmandu business date).
  - Added `_rollback_failed_return()` so that if `create_purchase_return` fails mid-way (e.g., on a subsequent item or settlement), batches are restocked via `restock_from_deductions`, any already-inserted `StockAdjustment` rows in `adjustment_ids` are deleted, and the `PurchaseReturn` document is removed without leaving orphaned ledger entries.
- **`backend/app/services/inventory_movements.py`** & **`backend/app/routers/inventory.py`**:
  - Added `movement_search_filter(search)` and wired it into `_query_movements` and `movement_summary` so `GET /api/v1/inventory/movements` and `GET /api/v1/inventory/movements/summary` match `PurchaseReturn.return_number`, `PurchaseOrder.order_number`, `Transaction.transaction_number`, and `reason` in addition to product name/SKU.
  - Updated `parse_movement_date_filters` to use `npt_day_start_utc` and `npt_day_end_utc` for `YYYY-MM-DD` bounds.

### 2. Settlement Guardrails & P&L Shrinkage
- **`backend/app/services/purchase_return.py`**:
  - Guarded `reduce_payable` in `create_purchase_return` (pre-validation) and `_apply_po_linked_settlement` so `total_amount` cannot exceed the PO's unpaid balance (`total_amount - amount_paid`).
- **`backend/app/services/reporting.py`**:
  - Updated `aggregate_inventory_shrinkage` to include `write_off_amount` from `PurchaseReturn` (matching `write_off_at` / `return_date` / `created_at` in the period) and aligned `stock_only` returns to `return_date` (with `created_at` fallback).

### 3. Procurement Reports
- **`backend/app/schemas/reports.py`**:
  - Added `return_mode` and `reason` to `PurchaseReturnRow`.
  - Added `returns_by_reason` and `returns_by_settlement` to `PurchasingPayablesReport`.
- **`backend/app/services/procurement_reports.py`**:
  - Updated `generate_purchasing_payables_report` to compute `total_return_refunds_received` from `WalletLedgerEntry` (`entry_type == "purchase_return"`, `direction == "inflow"`, `date` in `[start_str, end_str]`) so cross-period refunds match Cash Flow.
  - Populated `return_mode`, `reason`, `returns_by_reason`, and `returns_by_settlement`.

---

## Frontend Changes

- **`frontend/src/types/index.ts`**:
  - Added `returnMode` / `return_mode` and `reason` to `PurchaseReturnRow`, and `returnsByReason` / `returnsBySettlement` (plus snake_case fallbacks) to `PurchasingPayablesReport`.
- **`frontend/src/pages/reports/tabs/CashFlowLiquidityTab.tsx`**:
  - Added a **Wallet Movement Ledger** table rendering individual `data.movements` with an `Entry Type` filter (including `Purchase Return Refund`) and pagination.
- **`frontend/src/pages/reports/tabs/PurchasesPayablesTab.tsx`** & **`frontend/src/pages/reports/export/reportsExcelExport.ts`**:
  - Added `Mode`, `Reason`, and `Write-Off` columns to the Purchase Returns table and Excel export.
- **`frontend/src/pages/inventory/MovementLedgerTab.tsx`**:
  - Initialized `search` and `movementType` from URL query parameters (`useSearchParams`).
- **`frontend/src/pages/purchase-returns/PurchaseReturnDetailDialog.tsx`**:
  - Added a **Stock Movements** button linking to `/inventory?tab=movements&search=<returnNumber>&movementType=purchase_return`.
- **`frontend/src/pages/purchase-orders/PurchaseOrderDetailPage.tsx`**:
  - Made return rows in the Purchase Returns section clickable to open `/purchase-returns?search=<returnNumber>`.

---

## Verification

- **Frontend TypeScript typecheck**: `npx tsc --noEmit` exited with code `0`.
- **Backend pytest**: `pytest tests/test_purchase_return.py tests/test_inventory_movements.py tests/test_purchase_return_cash_flow.py tests/test_supplier_return_catalog.py -v` — **24 passed, 1 failed**:
  - Added and passed in `backend/tests/test_purchase_return.py`:
    - `test_purchase_return_recorded_in_movement_ledger_and_searchable`
    - `test_reduce_payable_rejects_exceeding_unpaid_balance`
    - `test_write_off_included_in_inventory_shrinkage`
  - All tests in `test_inventory_movements.py`, `test_purchase_return_cash_flow.py`, and `test_supplier_return_catalog.py` passed.
  - Pre-existing failure: `test_s02_po_linked_refund_when_paid` (`assert refreshed.payment_status == PaymentStatus.partial` received `paid`).
