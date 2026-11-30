# KoMart – Full-Stack Performance Audit & Vercel CPU Optimization Plan

> **Audit Scope:** Complete inspection of the KoMart Retail Management System (`backend/` and `frontend/`).  
> **Primary Objective:** Reduce Vercel Active Fluid CPU usage comfortably below the Vercel Hobby 4-hour monthly threshold while preserving POS transaction accuracy, inventory/FEFO ledger integrity, and accounting/financial report accuracy.  
> **Measurement Note:** No live production APM/profiling traces were executed during this static codebase audit. All CPU impact assessments below are **qualitative engineering estimates** derived from direct code inspection; a concrete before-and-after benchmarking plan is included in Section 7.

---

## 1. Existing Architecture Overview

### 1.1 Tech Stack & Deployment Topology (Verified from Codebase)

| Layer | Technology | Entry Point / Config | Hosting |
| :--- | :--- | :--- | :--- |
| **Backend** | Python (`FastAPI 0.115.6`, `Beanie 1.27.0`, `Motor 3.6.0`, `Pydantic 2.10.3`) | `backend/api/index.py` → `backend/app/main.py` | Vercel Hobby (`@vercel/python`, `sin1`, `backend/vercel.json`) |
| **Database** | MongoDB Atlas | `backend/app/database.py` (`AsyncIOMotorClient` + `init_beanie` across 33 `Document` models) | MongoDB Atlas |
| **Frontend** | React 19, TypeScript, Vite 8, MUI 9, TanStack React Query 5, Zustand 5, Axios | `frontend/src/App.tsx`, `frontend/src/hooks/queryClient.ts`, `frontend/src/services/apiClient.ts` | Netlify (`netlify.toml`) |

> **Important Stack Note:** Although the audit brief referenced Node.js, code inspection confirms the backend is **Python (FastAPI + Beanie + Motor)** deployed as a single Vercel Python ASGI serverless function (`backend/api/index.py`, routed via `/(.*)` in `backend/vercel.json`).

### 1.2 Major API Request Flow Map

```text
[React Frontend (Netlify)]
  ├── Global Shell (MainLayout -> TopBar)
  │     ├── GET /api/v1/notifications?sync=false       (staleTime: 30s)
  │     ├── GET /api/v1/settings                       (staleTime: 10m)
  │     ├── GET /api/v1/attendance/today               (staleTime: 30s)
  │     └── GET /api/v1/checklists/my-today            (staleTime: 2m, refetchInterval: 5m GLOBAL)
  ├── POS (/pos -> POSPage + PosAddProductAutocomplete + PaymentModal)
  │     ├── GET /api/v1/products?sellable_only=true    (infinite 48/pg + autocomplete 25/pg)
  │     ├── POST /api/v1/discounts/evaluate            (cart + PaymentModal dual eval)
  │     └── POST /api/v1/transactions                  (FEFO stock deduct + ledger + wallet + cache bump)
  ├── Dashboard (/dashboard -> DashboardPage)
  │     ├── GET /api/v1/dashboard/stats                (8 sequential queries; unused by admin/manager!)
  │     ├── GET /api/v1/dashboard/kpi-summary          (13 concurrent queries on cache miss)
  │     ├── GET /api/v1/dashboard/day-wise-transactions (8 concurrent queries, no cache)
  │     ├── GET /api/v1/dashboard/cash-flow | operational-expenses | top-profit-products | top-sold-products | sales-collection
  │     └── GET /api/v1/purchase-returns               (eagerly fetched even when modal closed)
  ├── Reports (/reports -> ReportsPage)
  │     └── GET /api/v1/reports/*                      (mostly full Transaction/Expense hydration + Python loops)
  └── Inventory & POs (/inventory, /purchase-orders)
        ├── GET /api/v1/inventory/stats & /inventory   (batch aggregations + stock map)
        └── POST /api/v1/purchase-orders/{id}/receive  (N+1 updates & verification queries)
```

### 1.3 Existing Optimizations Already Present in Codebase
- `backend/app/config.py`: Automatically sets `skip_stock_refresh_on_start = True` and `skip_startup_migrations = True` when `VERCEL` env var is present.
- `backend/app/database.py`: Uses `maxPoolSize=10`, `minPoolSize=0`, `maxIdleTimeMS=30000` on Vercel.
- `backend/app/auth/dependencies.py`: In-memory `_user_cache` (30s TTL, max 500 entries) avoids hitting MongoDB `users` on every authenticated request within a warm instance.
- `backend/app/services/response_cache.py`: 2-tier cache (in-memory `_mem_cache` + MongoDB `CacheEntry` with TTL index `expireAfterSeconds=0`) for `dashboard:stats`, `dashboard:kpi_summary`, and `inventory:stats`.
- `backend/app/services/product_list.py`: `to_list_lean()` uses `$project` + `$slice` on `images` for product list endpoints.
- `backend/app/http_cache.py`: Sets `Cache-Control: public, max-age=..., s-maxage=...` on `/catalog/*` public endpoints.

---

## 2. Backend CPU & Endpoint-Level Analysis

### 2.1 Dashboard APIs (`backend/app/routers/dashboard.py` & `backend/app/services/dashboard_kpi.py`)

| Endpoint / Function | Root Cause & CPU / Time Impact | Recommended Solution | Risk |
| :--- | :--- | :--- | :--- |
| `GET /dashboard/stats`<br>`dashboard.py:120` (`get_stats`) | Runs 8 sequential `await`s on cache miss, including 3 separate `aggregate_sales_total` scans (`today`, `week`, `month`) and 2 `Expense` scans. | Combine 3 sales totals into 1 `$group`/`$cond` aggregation; combine 2 expense totals into 1; run independent tasks via `asyncio.gather`. | Low |
| `GET /dashboard/kpi-summary`<br>`dashboard_kpi.py:317` (`build_kpi_summary`) | Fires 13 concurrent aggregations/queries on cache miss; calls `get_store_settings()` uncached; `all_balances` re-queries `StoreSettings` 3x. | Cache `StoreSettings` (60s TTL); combine 3 sales totals into 1 `$group`; combine `all_balances` into 1 `$group` by `wallet`. | Low |
| `GET /dashboard/day-wise-transactions`<br>`dashboard_kpi.py:400` (`build_day_wise_transactions`) | Uncached; fires 8 separate aggregations (4 `Transaction`, 4 `Expense`). | Collapse into 2 `$group` by `$payment_method` aggregations + add 30s `response_cache`. | Low |
| `GET /dashboard/cash-flow`<br>`dashboard_kpi.py:437` (`build_cash_flow`) | Calls `fetch_transactions(start, end)` + `WalletLedgerEntry.find().to_list()` + `Expense.find().to_list()`, hydrating all docs in Python just to sum by date. | Use MongoDB `$group` by `$dateToString` (`Asia/Kathmandu`) on `Transaction`, `WalletLedgerEntry`, and `Expense` + 60s `response_cache`. | Low |
| `GET /dashboard/payment-method-flow` & `kpi-flow`<br>`dashboard_kpi.py:489, 559` | Loads **up to 365 days** (FY start → today) of `Transaction`, `WalletLedgerEntry`, and `Expense` docs via `.to_list()` and filters in Python. | Replace with MongoDB `$match` + `$group` by date pipelines + 60s `response_cache`. | Low |
| `GET /dashboard/top-profit-products`, `top-sold-products`, `top-products`, `sales-by-category`, `operational-expenses`<br>`dashboard_kpi.py:646-729`, `dashboard.py:174, 223` | Hydrate all `Transaction` / `Expense` docs for 30–366 days via `.to_list()` and aggregate in Python. | Use `$unwind: "$items"` + `$group` + `$sort` + `$limit` in MongoDB + `response_cache`. | Low |

### 2.2 Sales & POS Checkout APIs (`backend/app/routers/transactions.py` & `backend/app/services/sales.py`)

| Endpoint / Function | Root Cause & CPU / Time Impact | Recommended Solution | Risk |
| :--- | :--- | :--- | :--- |
| `POST /transactions`<br>`sales.py:282` (`record_sale`) | Loads `product_map` 2x; runs 3 `InventoryBatch` queries + 1 `Product.get` per cart item; runs 3 queries in `_next_txn_number()`; updates `StockAdjustment` rows 1-by-1 in a loop. | Pre-load `InventoryBatch` in 1 `$in` query; pass `product` to `deduct_stock_fefo`; batch `StockAdjustment` update with `update_many`; skip `$max` counter sync once initialized. | Medium (preserve FEFO & rollback) |
| `GET /transactions`<br>`transactions.py:97` (`list_transactions`) | Runs aggregation + `count` + paginated Beanie query sequentially; lacks `(status, created_at)` and `(items.product_id, created_at)` indexes. | Run aggregation, count, and page query with `asyncio.gather`; add compound indexes. | Low |

### 2.3 Product & Inventory APIs (`products.py`, `catalog.py`, `inventory.py`, `stock.py`)

| Endpoint / Function | Root Cause & CPU / Time Impact | Recommended Solution | Risk |
| :--- | :--- | :--- | :--- |
| `GET /inventory/stats`<br>`inventory.py:137` | Calls `aggregate_product_inventory_stats()` + `expiring_product_ids()` (which hydrates full `InventoryBatch` and `Product` docs just for IDs). | Use `distinct("product_id")` + Motor `_id` projection in `expiring_product_ids`; run in parallel with `asyncio.gather`. | Low |
| `GET /inventory`<br>`inventory.py:160` (`list_inventory`) | When `filter` is `low` or `out`, loads all matching `Product`s via `.to_list()` and filters in Python. Also runs both `get_batches_for_products` and `get_current_stock_batch` (redundant). | Compute `stock_map` from `batches_by_product` instead of calling `get_current_stock_batch` again; use Motor projection for `low`/`out` pre-filter. | Low |
| `GET /products`<br>`products.py:305` (`list_products`) | Runs `count()` and `to_list_lean()` sequentially; regex search on `name`/`sku`/`barcode`. | Run `count()` and `to_list_lean()` in `asyncio.gather`; add sparse `(is_active, barcode)` index. | Low |

### 2.4 Purchase Order APIs (`purchase_orders.py`, `po_receive.py`)

| Endpoint / Function | Root Cause & CPU / Time Impact | Recommended Solution | Risk |
| :--- | :--- | :--- | :--- |
| `POST /purchase-orders/{id}/receive`<br>`po_receive.py:192` | N+1 `product_col.update_one`, N+1 `batch_col.find().to_list(None)`, O(R×L) scan, `sum()` inside loop, N+1 `PurchasePriceHistory.insert()`, N+1 verification queries. | Use `bulk_write`, `$in` batch query, dict lookup, `insert_many`, and `$in` verification. | Medium |
| `GET /purchase-orders`<br>`purchase_orders.py:343` | Runs 18-accumulator summary aggregation on every call (`include_summary=True`) and `PurchaseOrder.model_validate` per row. | Only fetch summary on `page == 1` or when requested; return lean dicts. | Low |

### 2.5 Accounting & Reporting APIs (`reports.py`, `retail_finance.py`, `procurement_reports.py`)

| Endpoint / Function | Root Cause & CPU / Time Impact | Recommended Solution | Risk |
| :--- | :--- | :--- | :--- |
| `GET /reports/sales-summary`, `sales-by-payment-method`, `top-products`, `sales-by-category`, `top-customers`, `sales-by-hour`, `sales-by-day-of-week`, `sales-by-cashier`, `expense-summary` | All call `fetch_transactions(start, end)` or `ExpenseDoc.find().to_list()` and aggregate in Python. | Replace with MongoDB `$match` + `$group` / `$unwind` pipelines. | Low–Medium |
| `GET /reports/daily-summary`<br>`reports.py:158` | Calls `await ensure_backfill()` on every request; loads all `Transaction`s and `Expense`s for the day; calls `build_day_book` (10 sequential DB queries). | Remove `ensure_backfill()` from GET; aggregate sales/expenses in MongoDB; parallelize `build_day_book` across 3 wallets. | Low |
| `GET /reports/executive-summary`<br>`retail_finance.py:754` | Duplicate `build_product_cache` + `build_last_purchase_cost_cache`; sequential `working_capital` calls; loads all active POs into Python for AP aging; calls `sum_cash_till_variances` (N×10 queries). | Share caches from `calculate_trading_pnl`; parallelize WC snapshots; aggregate AP aging & till variances in MongoDB. | Medium |
| `GET /reports/inventory-summary`<br>`reports.py:371` | Scans all active products and all active `InventoryBatch`es **twice** (`aggregate_product_inventory_stats` + `aggregate_inventory_by_category`). | Compute both summary stats and category breakdown in a single pass. | Low |
| `GET /reports/low-stock`<br>`reports.py:449` | Loads all active products and computes stock before paginating in Python. | Use Motor projection + `$lookup` or paginate after lightweight ID/stock check. | Low |

### 2.6 Operational Modules (`notifications.py`, `checklists.py`, `attendance.py`, `expenses.py`, `wallet_ledger.py`)
- **`sync_notifications` (`services/notifications.py:46-106`):** Loads all active `Product`s, all pending `PurchaseOrder`s, all expiring batches, and sequentially upserts/deletes notifications one by one. Replace with `bulk_write`, `delete_many`, Motor projections, and `asyncio.gather`.
- **`ensure_daily_checklists_for_date` (`routers/checklists.py:141-211`):** Runs synchronously on read paths (`get_my_today_checklists`, `get_checklists_overview`), inserting daily checklists one-by-one. Replace with `DailyChecklist.insert_many()` and push filters (`assigned_to_user_id`, `target_role`, `status`, `category`) to MongoDB.
- **`wallet_ledger.py`:** `all_balances` (`L591-603`) queries `StoreSettings` 3x and `WalletLedgerEntry` 3x sequentially; `build_day_book` (`L638-684`) executes ~10 sequential DB calls; `sum_cash_till_variances` (`L553-567`) calls `build_day_book` in a loop per `DayClose`. Replace with single `$group` by `$wallet` / `$entry_type` aggregations.
- **`expenses.py`:** `create_product_consumption` (`L253-361`) repeats 3x `InventoryBatch` + 2x `Product.get` per item; `delete_expense` (`L503-504`) calls `get_current_stock(adj.product_id)` twice on consecutive lines.

---

## 3. MongoDB Database Optimization

### 3.1 Connection Management & Cold-Start Indexing (`backend/app/database.py`)
- **Pool Settings (on Vercel):** `maxPoolSize=10`, `minPoolSize=0`, `maxIdleTimeMS=30000`, `serverSelectionTimeoutMS=5000`, `connectTimeoutMS=10000`, `socketTimeoutMS=20000` — appropriate for serverless.
- **Cold-Start Bottleneck (`database.py:137-174`):** `init_beanie(database=db, document_models=[...33 models...])` runs `create_indexes` for all 33 collections sequentially on every Vercel cold start.
  - **Fix:** Pass `skip_index_creation=True` when `os.getenv("VERCEL")` is set and run index creation via a dedicated `backend/scripts/ensure_indexes.py` script during deployment.
- **Note on `Link` / `fetch_links`:** Codebase-wide grep confirmed **0** `Link` fields and **0** `fetch_links=True` usages.

### 3.2 Verified Index Gaps & Recommendations

| Collection | Model File | Existing Indexes (Verified) | Missing / Recommended Index | Query Pattern Served |
| :--- | :--- | :--- | :--- | :--- |
| `transactions` | `models/transaction.py` | `transaction_number` (unique), `(customer_id, created_at)`, `(created_at)`, `(payment_method, created_at)`, `(cashier_id, created_at)` | `IndexModel([("status", ASCENDING), ("created_at", DESCENDING)])` and `IndexModel([("items.product_id", ASCENDING), ("created_at", DESCENDING)])` | Dashboard/report queries (`created_at` + `status != voided`) and `transactions.py:139` (`items.product_id`). |
| `price_history` | `models/price_history.py` | **None** | `IndexModel([("product_id", ASCENDING), ("created_at", DESCENDING)])` | Product price history lookups by `product_id`. |
| `purchase_orders` | `models/purchase_order.py` | `(status, created_at)`, `(supplier_id, created_at)`, `order_number` (unique), `(payment_status, created_at)` | `IndexModel([("received_date", DESCENDING), ("status", ASCENDING)])` | `procurement_reports.py:73-86` (`purchasing-payables` with `date_basis="received"`). |
| `expenses` | `models/expense.py` | `(date)`, `(category, date)`, `(is_setup_cost)`, `(purchase_order_id)` | `IndexModel([("service_start_date", ASCENDING), ("service_end_date", ASCENDING)])` | `retail_finance.py:92-102` (`calculate_trading_pnl` accrual `$or` query). |
| `products` | `models/product.py` | `sku` (unique), `category`, `(supplier_id)`, `(is_active, name)`, `(is_active, category)`, `(is_active, status, name)`, `(tags)` | `IndexModel([("is_active", ASCENDING), ("barcode", ASCENDING)])` (sparse) | `products.py:78-94` (`_active_code_owner` / barcode uniqueness & POS exact barcode lookup). |
| `shifts` | `models/attendance.py` | `code: Indexed(str, unique=True)` **AND** `IndexModel([("code", ASCENDING)], unique=True)` | Remove duplicate `IndexModel` on `code` | Avoids redundant index definition during `init_beanie`. |
| `cache_entries` | `models/cache_entry.py` | `key` (unique), `expires_at` (`expireAfterSeconds=0` TTL) | Already optimal (TTL index verified). | `response_cache.py`. |

### 3.3 Query & Hydration Rewrites
- Replace `fetch_transactions()` Beanie hydration with Motor `.aggregate()` pipelines; where line items are required (`items_sold_report`, `calculate_trading_pnl`), use Motor `.find(..., projection=...)` without Pydantic `Document` hydration.
- Rewrite `expiring_product_ids` (`stock.py:533-560`) to use `InventoryBatch.get_motor_collection().distinct("product_id", ...)` + Motor `_id` projection.
- Merge `aggregate_product_inventory_stats` and `aggregate_inventory_by_category` (`reporting.py:304, 409`) into a single Motor projection + single `InventoryBatch` aggregation.

---

## 4. Frontend Optimization Findings

1. **Global Polling (`TopBar`):** `TopBarAttendanceWidget.tsx:44` and `TopBarChecklistWidget.tsx:32` mount `useMyTodayChecklists()` (`refetchInterval: 300_000` ms) on **every** authenticated route. Remove global polling and lazy-load checklists only when opening the Clock Out modal. Also gate `useAttendanceToday()` on `attendanceEnabled !== false`.
2. **Unused Queries on `DashboardPage.tsx`:**
   - `useDashboardStats()` (`L586`) runs for admin/manager even though `stats` is only rendered for cashiers (`!isAdminOrManager`).
   - `useTopSoldProducts(30, 6)` (`L612`) and `useAllPurchaseReturns` (`L615`) run without role/modal `enabled` guards.
3. **POS Redundant Calls:**
   - `PosAddProductAutocomplete.tsx:39` fires `GET /products` immediately on POS mount without `enabled: open || debouncedSearch.trim().length > 0`.
   - `PaymentModal.tsx:160` stays mounted while closed (`POSPage.tsx:1433`), running `useCheckoutDraft` → dual `POST /discounts/evaluate` + duplicate `useCustomer`.
4. **Eager Inactive Tabs:** `ChecklistsPage.tsx` and `AttendancePage.tsx` fire queries for inactive tabs on mount; `AccountsPage.tsx` lacks `canAdjust` guards on `useWalletBalances`, `useDailySummary`, `useAssignableUsers`, and `useWalletLedger`.
5. **N+1 `useEffect` Loops:** `DiscountsTab.tsx:169-206` and `PurchaseOrderDetailPage.tsx:210-235` fire `Promise.all` of per-ID `productService` calls instead of batching or using React Query.
6. **Notification Double-Sync:** `useSyncNotifications` invalidates `QUERY_KEYS.notifications`, causing `NotificationsPage` (`sync: true`) to re-trigger a second server-side sync immediately after `POST /notifications/sync`.
7. **Unstable `useListState` `schema` (`useListState.ts:123-327`):** Inline `schema` literals recreate `filters`/`clampPage` every render, re-triggering `useEffect` across all list pages.
8. **Overly Broad Invalidations & `GlobalLoader`:** `invalidateCommerce.ts` invalidates `['products']` (clearing multi-page `useProductCatalog` and `bulk-add-existing-keys`), and `apiClient.ts` triggers `<GlobalLoader />` on background polling and typeahead requests.

---

## 5. Vercel Hobby Serverless Assessment

1. **Why route consolidation does NOT reduce Active Fluid CPU:** KoMart already runs as a **single** Python ASGI function (`backend/api/index.py` via `backend/vercel.json`). All `/api/v1/*` routes share this single bundle.
2. **What actually reduces Active Fluid CPU on Vercel Hobby:**
   - **Fewer invocations:** Stop global `TopBar` polling, gate `DashboardPage` / `PaymentModal` / `PosAddProductAutocomplete` / inactive tabs.
   - **Lower CPU per invocation:** Replace Beanie hydration + Python loops with MongoDB `$group` aggregations and Motor projections; cache `StoreSettings` in memory; add `response_cache` to uncached dashboard endpoints.
   - **Faster cold starts:** Skip `init_beanie` index creation on Vercel (`skip_index_creation=True`) and remove `ensure_backfill()` from GET routes.
3. **Background Processing:** Vercel Hobby limits Cron Jobs (1x/day max). Keeping `sync_notifications` and `ensure_daily_checklists_for_date` fast (`bulk_write` / `insert_many`) and triggered only on explicit user action or once-daily guard avoids needing external cron infrastructure.

---

## 6. Prioritized Implementation Plan (P0 / P1 / P2)

> All CPU reduction estimates below are **qualitative** until measured via the benchmarking plan in Section 7.

| Priority | ID | Recommendation | Est. CPU Reduction | Complexity | Risk | Files Affected | Testing Requirements |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **P0 – Critical** | **P0.1** | Replace `fetch_transactions` + Python loops in Dashboard & Reports with MongoDB `$group`/`$facet` pipelines; deduplicate `retail_finance.py` & `inventory_summary_report`; add `response_cache` to uncached dashboard endpoints | **Very High** | Medium | Low–Med | `dashboard.py`, `dashboard_kpi.py`, `reports.py`, `reporting.py`, `retail_finance.py` | `test_reporting.py`, `test_reports_phase1.py`, `test_reports_phase2.py`, `test_transaction_kpis.py`, `test_sold_products_report.py` |
| **P0 – Critical** | **P0.2** | Stop global `TopBar` checklist polling; gate `DashboardPage` role/modal queries; gate/unmount `PaymentModal` & `PosAddProductAutocomplete`; gate inactive tabs (`ChecklistsPage`, `AttendancePage`, `AccountsPage`) | **High** | Low | Low | `TopBarAttendanceWidget.tsx`, `TopBarChecklistWidget.tsx`, `useChecklists.ts`, `DashboardPage.tsx`, `POSPage.tsx`, `PosAddProductAutocomplete.tsx`, `PaymentModal.tsx`, `useCheckoutDraft.ts`, `ChecklistsPage.tsx`, `AttendancePage.tsx`, `AccountsPage.tsx` | `vitest run` + manual UI flow check (POS, Dashboard, Clock Out, Tabs) |
| **P0 – Critical** | **P0.3** | Skip Beanie `create_indexes` on Vercel cold starts (`skip_index_creation=True` + `ensure_indexes.py`); remove `ensure_backfill()` from GET handlers | **High** | Low | Low | `database.py`, `reports.py`, `retail_finance.py`, new `scripts/ensure_indexes.py` | `pytest` suite + staging index script verification |
| **P0 – Critical** | **P0.4** | Cache `StoreSettings` in memory (60s TTL + invalidate on update); route `attendance_engine.py` through `get_store_settings()` | **Med–High** | Low | Low | `store_settings.py`, `routers/settings.py`, `attendance_engine.py` | `test_settings.py`, `test_wallet_cutover.py`, `test_attendance_punch.py` |
| **P1 – High** | **P1.1** | Batch `InventoryBatch` & `StockAdjustment` updates in `record_sale` and `create_product_consumption`; optimize `_next_txn_number` | **Med–High** | Medium | Medium | `sales.py`, `stock.py`, `expenses.py` | `test_stock_centralization.py`, `test_sale_cost_snapshots.py`, `test_sale_void.py`, `test_inventory_integrity.py`, `test_expense_product_consumption.py` |
| **P1 – High** | **P1.2** | Optimize `po_receive.py` (`bulk_write`, `$in`, `insert_many`, dict lookup) and `list_purchase_orders` (conditional summary, lean dicts) | **Medium** | Medium | Low–Med | `po_receive.py`, `purchase_orders.py`, `po_product_sync.py` | `test_po_receive.py`, `test_po_receive_transaction.py`, `test_po_receive_uom_conversion.py`, `test_po_totals.py`, `test_po_ux_status_kpis.py` |
| **P1 – High** | **P1.3** | Consolidate `wallet_ledger.py` (`all_balances`, `build_day_book`, `sum_cash_till_variances`, `delete_many`, `insert_many`) and `procurement_reports.py` | **Medium** | Medium | Low–Med | `wallet_ledger.py`, `procurement_reports.py` | `test_wallet_cutover.py`, `test_cash_custody.py`, `test_reports_phase2.py` |
| **P1 – High** | **P1.4** | Add missing MongoDB compound indexes (`transactions`, `price_history`, `purchase_orders`, `expenses`, `products`) & Motor projections in `expiring_product_ids` | **Med–High** | Low | Low | `models/transaction.py`, `price_history.py`, `purchase_order.py`, `expense.py`, `product.py`, `attendance.py`, `stock.py` | `ensure_indexes.py` + `explain("executionStats")` |
| **P2 – Medium** | **P2.1** | Optimize `sync_notifications`, `checklists.py` (`insert_many`, Mongo filters), and `attendance.py` (`$group` summary, `asyncio.gather`) | **Low–Med** | Low | Low | `notifications.py`, `checklists.py`, `attendance.py` | `test_notifications.py`, `test_checklists.py`, `test_attendance_punch.py` |
| **P2 – Medium** | **P2.2** | Frontend polish: stabilize `useListState` `schema`, scope `invalidateCommerce`, bump `useInfiniteProducts` `staleTime` to 2m, batch `DiscountsTab`/`PurchaseOrderDetailPage` lookups, skip `GlobalLoader` on background polls | **Low–Med** | Low | Low | `useListState.ts`, `invalidateCommerce.ts`, `useProducts.ts`, `DiscountsTab.tsx`, `PurchaseOrderDetailPage.tsx`, `apiClient.ts` | `vitest run` + React Query Devtools check |

---

## 7. Benchmarking Strategy (Before vs. After Verification)

1. **Backend Per-Request Timing & CPU (`Server-Timing` + `cProfile`):**
   - Enable lightweight ASGI timing middleware in staging/local logging `total_ms` and `cpu_ms` (`time.process_time()`) for `GET /dashboard/kpi-summary`, `GET /reports/executive-summary`, `POST /transactions`, and `GET /products`.
   - Run `cProfile` / `py-spy` on `build_kpi_summary`, `generate_executive_financial_summary`, and `record_sale` against representative data (e.g., 2,000 products, 10,000 transactions).
2. **MongoDB Query Efficiency (`explain("executionStats")`):**
   - Compare `totalDocsExamined`, `totalKeysExamined`, and `executionTimeMillis` before/after index additions and aggregation rewrites.
3. **Frontend Invocation Count (Chrome DevTools Network Tab):**
   - Measure total `/api/v1/*` requests during a 10-minute scripted workflow (Login → POS 3 checkouts → Dashboard → Reports → Products → 5m idle) before and after P0 frontend changes.
4. **Vercel Production Verification:**
   - Track **Vercel Dashboard → Observability / Usage → Active Fluid CPU**, **Function Invocations**, and **Cold Start / p95 Duration** over 24h and 7d windows after deploying P0.
