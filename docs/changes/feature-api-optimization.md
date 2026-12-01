# API Usage Analysis, Optimization & Performance Improvement

- **Branch**: `feature/api-optimization` (branched from `origin/uat`)
- **Commit**: `cf3e1f2` — `perf(api): eliminate N+1 fetches, add batch/lookup endpoints, and optimize DB queries`
- **Date**: 2026-12-01

---

## Summary

Conducted an end-to-end API consumption audit across the KoMart frontend and backend, eliminated N+1 `useEffect` fetch loops and redundant catalog pagination, introduced batch/projection endpoints and a selective consolidated lookup endpoint, added backend response caching for static reference tables, and parallelized independent MongoDB queries — while preserving all existing API contracts, RBAC checks, and business behavior.

---

## Backend Changes

### 1. New Consolidated Lookup Endpoint
- **`backend/app/routers/lookups.py`** (mounted in `backend/app/main.py` under `/api/v1/lookups`):
  - `GET /api/v1/lookups?include=categories,suppliers,uoms,expense_categories,assignable_users`
  - Uses minimal MongoDB field projections per requested dataset and `asyncio.gather` across fetchers.
  - Backed by `response_cache` (`120s` TTL), invalidated on mutations to categories, UOMs, expense categories, suppliers, and users.
  - Enforces RBAC: `assignable_users` requires `admin` or `manager` role (`403 Forbidden` otherwise); unsupported keys return `400 Bad Request`.

### 2. Product Batch & Projection Endpoints + Barcode Index
- **`backend/app/routers/products.py`**:
  - `GET /api/v1/products/existing-keys`: returns projected `{ names, skus }` for active products (replaces up to 40 paginated `GET /products` calls in Bulk Add).
  - `GET /api/v1/products/labels?ids=...`: returns projected `[{ id, name, sku }]` for a batch of product IDs (replaces $N$ `GET /products/:id` calls in Discounts settings).
  - `GET /api/v1/products/last-purchase-unit-costs?ids=...`: single MongoDB aggregation on `purchase_price_history` returning latest purchase unit costs for all requested product IDs (replaces $N$ `GET /products/:id/last-purchase-unit-cost` calls on PO Detail).
  - Parallelized `query.count()` and `to_list_lean` / `to_list()` in `list_products()` with `asyncio.gather`.
- **`backend/app/models/product.py`**:
  - Added `IndexModel([("barcode", ASCENDING)])` to `Product.Settings.indexes`.

### 3. Suppliers `lean=true` Fast-Path
- **`backend/app/routers/suppliers.py`**:
  - Added `lean: bool = Query(False)` to `GET /api/v1/suppliers`.
  - When `lean=true`, `include_summary=false`, no `kpi_filter`, and sorting by an own Supplier field (`name`, `country`, `contact_person`, `phone`, `email`, `created_at`), skips the `purchase_orders` `$lookup` aggregation and runs `count_documents` + `find(...).sort(...).skip(...).limit(...)` in `asyncio.gather`.
  - Bumps `lookups:` cache on `create_supplier` and `update_supplier`.

### 4. Reference Data Caching, Projections & Parallel DB Queries
- **`backend/app/routers/categories.py`**: Added `response_cache` (`300s` TTL) + `set_public_cache(max_age=60, s_maxage=300)` for public active categories, with `bump_cache("categories:", "lookups:")` on create/update/deactivate.
- **`backend/app/routers/uoms.py`**: Added `response_cache` (`300s` TTL) with `bump_cache("uoms:", "lookups:")` on create/update/deactivate.
- **`backend/app/routers/expense_categories.py`**: Added `response_cache` (`300s` TTL) with `bump_cache("expense_categories:", "lookups:")` on create/update/deactivate.
- **`backend/app/routers/users.py`**:
  - `list_assignable_users`: uses Motor projection `{"name": 1, "role": 1}` + `response_cache` (`120s` TTL), invalidated on user create/update/deactivate/update_me.
  - `update_me` & `update_user`: removed redundant second `User.get(...)` call.
- **`backend/app/routers/inventory.py`**:
  - `inventory_stats()`: parallelized `aggregate_product_inventory_stats()` and `expiring_product_ids()` via `asyncio.gather`.
  - `list_inventory()`: reused `stock_map` in the `low`/`out` branch instead of calling `get_current_stock_batch` twice, and parallelized independent DB queries with `asyncio.gather`.
- **`backend/app/routers/catalog.py`**, **`backend/app/routers/expenses.py`**, **`backend/app/routers/customers.py`**: Parallelized independent `count()` + `to_list()` queries with `asyncio.gather`.

---

## Frontend Changes

- **`frontend/src/services/index.ts`**:
  - Added `productService.getExistingKeys()`, `productService.getLabels(ids)`, and `productService.getLastPurchaseUnitCosts(ids)`.
  - Updated `categoryService.getAll(includeInactive, usePublic)` to use `publicClient` when `usePublic && !includeInactive`.
- **`frontend/src/hooks/useProducts.ts`**: Added `useProductLabels(ids)` and `useLastPurchaseUnitCosts(ids)` React Query hooks (`STALE_TIME.standard`).
- **`frontend/src/hooks/useProductCatalog.ts`**: Added `options?: { enabled?: boolean }` support.
- **`frontend/src/hooks/useSuppliers.ts`**: Added `staleTime` support, defaulting to `STALE_TIME.static` (10 min) when `params?.lean` is `true`.
- **`frontend/src/hooks/useCategories.ts`**: Added `usePublic` parameter to `useCategories` and `useCategoryNames`.
- **`frontend/src/hooks/useExpenseCategories.ts`**: Unified `useExpenseCategoryOptions()` to share `useExpenseCategories(true)` so `ExpensesPage` issues 1 request instead of 2.
- **`frontend/src/pages/purchase-orders/PurchaseOrderDetailPage.tsx`** (& `PurchaseOrderDetailPage.test.tsx`):
  - Replaced raw `useEffect` `getLastPurchaseUnitCost` loop with `useLastPurchaseUnitCosts(poItemProductIds)`.
  - Gated `useProductCatalog({ enabled: canReceive })` so the full catalog is not paginated when a PO cannot be received.
- **`frontend/src/pages/settings/tabs/DiscountsTab.tsx`**: Replaced raw `useEffect` `productService.getById` loop with `useProductLabels(allProductIds)`.
- **`frontend/src/pages/products/BulkProductFormPage.tsx`**: Updated `loadExistingProductKeys()` to call `productService.getExistingKeys()`.
- **`frontend/src/pages/catalog/CatalogPage.tsx`**: Passed `usePublic = true` to `useCategoryNames(false, true)`.
- **Dropdown `useSuppliers` callers** (`POSPage.tsx`, `ProductsPage.tsx`, `ProductSheetView.tsx`, `ProductFormPage.tsx`, `BulkProductFormPage.tsx`, `InventoryPage.tsx`, `PurchaseOrderFormPage.tsx`, `CreatePurchaseReturnDialog.tsx`): Passed `lean: true` to skip the `purchase_orders` `$lookup`.

---

## Measured Improvements

Measured locally against FastAPI (`ASGITransport`) and MongoDB Atlas:

| Endpoint / Flow | Before | After |
|---|---|---|
| Bulk Add existing keys | `GET /products?page=1&page_size=100` (page 1 alone: **98,339 B**, **866.8 ms**) | `GET /products/existing-keys` (**15,888 B**, **256.2 ms**, 1 request) |
| Suppliers dropdown (`page_size=50`) | Full `$lookup` aggregation: **10,118 B**, **145.6 ms** | `lean=true`: **9,326 B**, **67.1 ms** (53.9% faster) |
| Consolidated `/lookups` (5 datasets) | 5 separate endpoints | 1 request (**7,091 B**): **517.9 ms** cold $\rightarrow$ **6.3 ms** warm |

---

## Verification

- **Frontend build (`npm run build`: `tsc && vite build`)**: Passed (2,398 modules, 0 errors).
- **Frontend tests (`npm test`)**: 29 of 30 test files passed (126 tests passed); 1 pre-existing failure in `ProductDetailPage.test.tsx` (3 tests, missing `QueryClientProvider` in test setup).
- **Backend new tests (`backend/tests/test_api_optimization.py`)**: 2 passed.
- **Backend targeted regression suite**: 40 passed (`test_inventory_stock_filters.py`, `test_inventory_uom_fields.py`, `test_product_status.py`, `test_purchase_price_history.py`, `test_supplier_list_and_returns.py`, `test_expense_po_filter.py`, `test_discounts.py`), plus `test_product_barcode_unique.py` (10 passed on re-run after a transient Atlas `ReplicaSetNoPrimary` timeout).
