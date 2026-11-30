# Branch Changes: `feat/uat-improvements`

**Base branch:** `uat`  
**Total files changed:** 12 (**11 modified**, **1 created**)

---

## 1. Attendance — Historic Records

- `backend/app/routers/attendance.py` — Added `start_date` and `end_date` query filters to `GET /attendance/records`, increased default `limit` to `100` (max `500`), and sorted results by `("-date", "user_name")`.
- `frontend/src/services/attendanceService.ts` & `frontend/src/hooks/useAttendance.ts` — Added `startDate` and `endDate` filter parameters to `attendanceService.listRecords()` and `useAttendanceRecords()`.
- `frontend/src/pages/attendance/AttendancePage.tsx` — Added the **Attendance History** tab for managers/admins with `From`/`To` `NepaliAwareDatePicker` date range filters, employee dropdown, status filter, reset, Excel export, and `Regularize / Edit Punch` action; also added a `Filter Month` (`YYYY-MM`) input to **My Timesheet** for staff to browse past months.

---

## 2. Inventory / Batches — Adjustment Quantity Display

- `backend/app/services/stock.py` — Set `received_quantity=quantity` when creating batches in `receive_stock()`.
- `backend/app/schemas/inventory.py` — Added `adjusted_quantity: int = 0` to `BatchResponse`.
- `backend/app/routers/inventory.py` — Aggregated `StockAdjustment` quantities per `batch_id` (for `adjustment`, `damaged`, `correction`, and `internal_use` movements) in `GET /inventory/items/{product_id}` and included `adjusted_quantity` in `_batch_response()` / `_item_response()`.
- `frontend/src/types/index.ts` & `frontend/src/pages/inventory/InventoryDetailPage.tsx` — Added `adjustedQuantity` to `InventoryBatch` and rendered an **Adjusted Qty** column in the Batches table (showing signed `+qty` / `-qty` in green/red, or `—` when zero).

---

## 3. Purchase Orders — Bill Number Suggestion & Date Range Filter

- `backend/app/routers/purchase_orders.py` — Added `start_date` and `end_date` (`YYYY-MM-DD` NPT bounds via `npt_day_start_utc` / `npt_day_end_utc`, returning `400` on invalid dates) to `GET /purchase-orders`, and included `bill_number` in `search` matching.
- `frontend/src/pages/purchase-orders/PurchaseOrdersPage.tsx` — Added `startDate` and `endDate` URL-persisted filters to `useListState` and rendered `From` / `To` `NepaliAwareDatePicker` controls in the PO filter bar.
- `frontend/src/pages/purchase-orders/PurchaseOrderFormPage.tsx` — Queried recent POs (filtered by selected supplier when chosen) while creating a new PO to surface the last used `billNumber` in the placeholder and as clickable **Last bill no** / **Next** suggestion chips below the **Bill number** field.

---

## 4. POS Receipt — Thermal Printer Product Font

- `frontend/src/utils/receiptPrint.ts` — Switched thermal print CSS and jsPDF `THERMAL_FONT` from `Courier New` / `courier` to `Arial` / `Helvetica Neue` / `helvetica`, bumped table cell font size to `11.5px` (HTML) and `8.5pt` (PDF), made product names bold/semibold (`.name { font-weight: 600; }` in HTML, `bold` in PDF), and changed conversion subtitles from `#555` to `#000` so monochrome thermal printers do not dither product text.
- `frontend/src/components/pos/ReceiptView.tsx` — Updated the on-screen receipt preview font family to `Arial, "Helvetica Neue", Helvetica, sans-serif` and product name weight to `600` to match thermal print output.
