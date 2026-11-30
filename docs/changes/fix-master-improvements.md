# Branch Changes: `fix/master-improvements`

**Base branch:** `main`  
**Commits:** `57b7c74`, `838fb8c` + working-tree updates  
**Total files changed:** 68 (**57 modified**, **11 deleted**)

---

## 1. Backend Core, Auth, Security, Caching & Seed (10 modified)

- `backend/app/main.py` — Restricted `/debug/cors` to `app_env == "development"` + admin auth.
- `backend/app/database.py` — Closed prior Motor client on `init_db()` re-init and ran startup migrations once per process (`_migrations_ran`).
- `backend/app/seed.py` — Updated `--full-seed` to clear all 33 registered Beanie collections.
- `backend/app/auth/refresh_tokens.py` — Fixed token-reuse family revocation order (`replaced_by_hash` check before `revoked_at`) and used `update_many` for bulk revocations.
- `backend/app/routers/auth.py` — Normalized/lowercased email lookup and skipped anonymous `AuditLog` entries on unauthenticated `/logout`.
- `backend/app/routers/users.py` — Added cache invalidation, `revoke_all_user_tokens`, and audit logging to `update_me`; revoked tokens on password change/deactivation; guarded invalid ObjectIds.
- `backend/app/routers/settings.py` — Added `ge=0` bounds on numeric settings (`tax_rate`, `default_low_stock_threshold`, `expiry_warning_days`, loyalty settings).
- `backend/app/services/audit.py` — Added `attendance_config` to `settings_snapshot()`.
- `backend/app/routers/audit_logs.py` — Added `400` handling on invalid ISO dates, `microsecond=999999` end-of-day bound, and `404` guard on invalid ObjectId.
- `backend/app/services/response_cache.py` — Replaced `find_one` + `insert` in `set_cached` with atomic `update_one(..., upsert=True)`.

---

## 2. POS, Sales, Discounts, Catalog & Customers (7 modified)

- `backend/app/routers/transactions.py` — Blocked cashiers from applying `manual_discount > 0` on `POST /transactions`.
- `backend/app/services/sales.py` — Replaced `_next_txn_number()` `count() + 1` with atomic `counters` seeded via `$max`; skipped `post_sale` for zero-total sales; clamped `round_off` to `[-5.0, +5.0]`; extracted tax-inclusive Output VAT when `vat_number` is configured; fixed loyalty earn/redeem rates with atomic `$inc`; blocked editing voided sales; fixed `update_transaction` total/version/new-item recalculation; summed `base_qty` per `product_id` in `reallocate_batches`; rolled back `void_sale` status if restock fails; removed `check_on_hand=True` race mid-sale.
- `backend/app/services/sales_backfill.py` — Escaped `$regex` with `re.escape()` and filtered `_find_product` to `is_active: True`.
- `backend/app/routers/discounts.py` — Added `log_audit` on create/update/delete and `starts_at <= ends_at` validation.
- `backend/app/services/discounts.py` — Enforced `min_line_qty` on `product_bogo` and clamped `per_unit` when `max_discount` is set.
- `backend/app/routers/catalog.py` — Replaced public `code` exposure in `CatalogOfferResponse` with `requires_coupon: bool`.
- `backend/app/routers/customers.py` — Scoped `GET /{customer_id}/transactions` by `cashier_id` for cashiers and used `_to_response`; added `log_audit` on create/update and `updated_at` on update.

---

## 3. Accounting, P&L, Cash Flow, Wallets, Reconciliation & Reports (16 modified)

- `backend/app/services/retail_finance.py` — Removed CapEx (`setup_investment`) from P&L `net_profit`; stopped double-counting `setup_investment` in Cash Flow outflows; excluded internal `custody` and `inventory`/unpaid OpEx from cash outflows; added `opening_baseline` to wallet opening balances and `inventory_shrinkage` to `CashToProfitBridge`; unified `net_sales` (`round_off` included, `tax` excluded); used `StoreSettings.tax_rate` in `calculate_tax_vat_summary`; added accrual-period proration for `Expense` service date ranges.
- `backend/app/services/reporting.py` — Expanded `aggregate_inventory_shrinkage` to include signed Stock Count `correction`s and closed `stock_only` `PurchaseReturn`s; excluded voided sales from dead stock; switched `days_until` to `today_npt()`.
- `backend/app/routers/reports.py` — Unified `profit_summary_report` revenue on `txn.total - txn.tax` and included line discounts; fixed `daily_summary_report` `None` closing variance; switched `expiring_products_report` to `today_npt()`.
- `backend/app/models/expense.py` & `backend/app/schemas/expense.py` — Added `service_start_date`, `service_end_date`, and `payment_status` (`paid` / `unpaid`).
- `backend/app/routers/expenses.py` — Skipped wallet posting for `unpaid` expenses, added `bump_commerce_caches()`, exposed new accrual fields, and switched `expense_stats` to `today_npt()`.
- `backend/app/services/wallet_ledger.py` — Standardized `post_sale`, `reverse_reference`, `till_expected_cash`, `current_wallet_balance`, and `all_balances` on NPT; used `is_purchase_order_payment` in `post_expense`.
- `backend/app/services/cash_custody.py` — Inserted `CashCustody` before `WalletLedgerEntry` with rollback on failure.
- `backend/app/routers/day_closes.py` — Enforced `_assert_editable` (closed day lock) on `post_variance`.
- `backend/app/services/cash_reconciliation.py` & `backend/app/services/reconciliation.py` — Switched day bounds to NPT and included `purchase_return` and `opening` (cutover) ledger entries.
- `backend/app/routers/reconciliation.py` — Added `require_manager_or_above` auth to `GET /reconciliation/daily`.
- `backend/app/routers/dashboard.py` — Restricted financial dashboard endpoints to `require_manager_or_above`.
- `backend/app/services/dashboard_kpi.py` — Switched `date.today()` calls to `today_npt()`, `npt_day_start_utc`, and added 60s `response_cache` on `build_kpi_summary`.
- `backend/app/services/fiscal_year.py` — Switched `today` and `day_bounds` to NPT.
- `backend/app/routers/notifications.py` — Defaulted `GET /notifications` `sync` to `False`, restricted `/sync` and read mutations to `require_manager_or_above`, used `update_many` in `mark_all_read`, and guarded invalid ObjectIds.

---

## 4. Procurement, Products, Inventory & Stock Count (9 modified)

- `backend/app/routers/purchase_orders.py` — Preserved `reduce_payable` / `refund` reduced `total_amount` in `_normalized_totals`; replaced `_next_po_number()` with atomic `$max`-seeded `counters`; preserved historical `vat_rate` on edit.
- `backend/app/services/po_receive.py` — Passed `session=session` in `_commit_writes` batch query, allocated PO `additional_charges` / `discount` into batch `unit_cost`, and used `today_npt()` for `received_date`.
- `backend/app/services/purchase_return.py` — Replaced `_next_return_number()` with atomic `$max`-seeded `counters`; fixed PO-linked `refund` to reduce both `amount_paid` and `total_amount`; used `today_npt()`.
- `backend/app/services/procurement_reports.py` — Switched `date.today()` calls to `today_npt()`.
- `backend/app/routers/products.py` — Wired `_assert_unique_barcode` and `_normalize_barcode` into `create_product`, `_apply_product_update` (update + bulk-update), and `bulk_create_products`, using `_insert_product`.
- `backend/app/services/stock.py` — Made batch adjustments atomic (`$inc` + `$gte`) and switched `expiring_product_ids` to `today_npt()`.
- `backend/app/services/stock_count.py` & `backend/app/routers/stock_count.py` — Replaced `_units_sold_in_window` with signed `_net_movements_in_window`; added atomic approval claim & partial-failure rollback; masked variance fields in blind-count mode; restricted `record_count` to `counting` status; switched `count_number` to atomic `$max`-seeded `counters`; used `today_npt()`.
- `backend/tests/test_product_barcode_unique.py` — Removed dead `BARCODE_UNIQUE_INDEX` / `ensure_unique_barcode_index` import and obsolete startup-index test.

---

## 5. Workforce (Attendance, Leaves, Shifts, Checklists) (5 modified)

- `backend/app/services/attendance_engine.py` — Removed duplicated `calculate_durations_and_status` block that broke `overtime_minutes` and added CIDR/subnet support to `verify_store_network`.
- `backend/app/routers/attendance.py` — Re-evaluated `late_minutes`, closed open breaks, and guarded ObjectIds in `regularize_attendance_record`.
- `backend/app/routers/leaves.py` — Added overlapping leave check and server-side `days_count` calculation.
- `backend/app/routers/shifts.py` — Added overlapping `ShiftAssignment` and `effective_from <= effective_to` checks.
- `backend/app/routers/checklists.py` — Fixed `ensure_daily_checklists_for_date` to check per-template existence and added role/assignee authorization on `toggle_checklist_item`.

---

## 6. Frontend Alignment, UX & Types (10 modified)

- `frontend/src/pages/attendance/AttendancePage.tsx` — Switched `useUsers()` to `useAssignableUsers({ enabled: isManagerOrAdmin })`, gated `useShiftAssignments`, and fixed cashier default `activeTab` to `0`.
- `frontend/src/pages/dashboard/DashboardPage.tsx` & `frontend/src/hooks/useDashboard.ts` — Gated manager-only financial queries on `isAdminOrManager`.
- `frontend/src/pages/checklists/ChecklistsPage.tsx`, `frontend/src/hooks/useChecklists.ts`, & `frontend/src/hooks/useAttendance.ts` — Added `enabled` guards for manager-only queries.
- `frontend/src/pages/pos/POSPage.tsx` — Fixed hardcoded light-mode card background and accumulated dual-UOM quantities in `cartQuantities`.
- `frontend/src/pages/purchase-returns/PurchaseReturnsPage.tsx` — Fixed S.N. pagination (`page * pageSize`).
- `frontend/src/types/checklist.ts` & `frontend/src/constants/index.ts` — Added `'overdue'` to `ChecklistStatus` and `attendance`/`checklists` to `AUDIT_MODULE_LABELS`.

---

## 7. Deleted Dead / Stale Files (11 deleted)

- **Backend (3):** `backend/app/services/bank_reconciliation.py`, `backend/scripts/update_products_from_excel.py`, `backend/tests/test_excel_update.py`
- **Frontend (8):** `frontend/types_backup.txt`, `frontend/src/pages/products/productSheetColumns.ts`, `frontend/src/components/charts/ChartCard.tsx`, `frontend/src/components/pos/ReceiptModal.tsx`, `frontend/src/hooks/useToast.ts`, `frontend/src/assets/hero.png`, `frontend/src/assets/typescript.svg`, `frontend/src/assets/vite.svg`
