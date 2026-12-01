from pydantic import BaseModel, Field

from app.schemas.dashboard import RevenueDataPoint, TopProduct, SalesByCategory


class SoldProduct(BaseModel):
    """Product-level sales aggregate for the Items Sold report (all sold SKUs in range)."""

    product_id: str
    name: str
    quantity_sold: float
    unit_selling_price: float
    line_discount: float = 0.0
    bill_discount: float = 0.0
    discount_given: float
    line_total: float
    revenue: float


class SalesSummary(BaseModel):
    total_revenue: float
    transaction_count: int
    avg_basket: float
    total_units_sold: int
    total_discount: float
    bill_discount: float = 0.0
    tax: float = 0.0
    round_off: float = 0.0


class SalesByPaymentMethod(BaseModel):
    payment_method: str
    revenue: float
    count: int


class InventoryCategoryBreakdown(BaseModel):
    category: str
    sku_count: int
    total_stock: int
    stock_value: float


class InventoryReportSummary(BaseModel):
    total_skus: int
    low_stock: int
    out_of_stock: int
    expiring: int
    inventory_value: float
    by_category: list[InventoryCategoryBreakdown]


class ExpiringProductRow(BaseModel):
    product_id: str
    product_name: str
    sku: str
    category: str
    batch_number: str
    quantity: int
    expiry_date: str
    days_until_expiry: int


class LowStockProductRow(BaseModel):
    product_id: str
    product_name: str
    sku: str
    category: str
    stock: int
    low_stock_threshold: int
    status: str
    product_status: str = "active"


class ProfitDataPoint(BaseModel):
    date: str
    revenue: float
    cogs: float
    gross_profit: float


class ProfitSummary(BaseModel):
    total_revenue: float
    total_cogs: float
    gross_profit: float
    gross_margin_pct: float
    total_discount: float
    daily: list[ProfitDataPoint]


class MarginByCategory(BaseModel):
    category: str
    revenue: float
    cogs: float
    gross_profit: float
    gross_margin_pct: float


class PurchasingBySupplier(BaseModel):
    supplier_id: str
    supplier_name: str
    total_amount: float
    order_count: int


class PurchaseOrderStatusCount(BaseModel):
    status: str
    count: int


class PurchaseOrdersSummary(BaseModel):
    total_orders: int
    total_amount: float
    by_status: list[PurchaseOrderStatusCount]


class TopCustomer(BaseModel):
    customer_id: str
    customer_name: str
    transaction_count: int
    total_spent: float


class LoyaltySummary(BaseModel):
    points_redeemed: int
    active_members: int
    new_customers: int
    total_members: int


class SalesByHour(BaseModel):
    hour: int
    label: str
    revenue: float
    transaction_count: int


class SalesByDayOfWeek(BaseModel):
    day: int
    label: str
    revenue: float
    transaction_count: int


class SalesByCashier(BaseModel):
    cashier: str
    revenue: float
    transaction_count: int


class DeadStockProduct(BaseModel):
    product_id: str
    product_name: str
    sku: str
    category: str
    stock: int
    stock_value: float
    days_without_sale: int
    product_status: str = "active"


class ExpenseByCategory(BaseModel):
    category: str
    amount: float
    count: int


class ExpenseDataPoint(BaseModel):
    date: str
    amount: float


class ExpenseSummary(BaseModel):
    total_expenses: float
    setup_investment: float
    operating_expenses: float = 0.0
    total_po_paid: float = 0.0
    by_category: list[ExpenseByCategory]
    daily: list[ExpenseDataPoint]


class DailySalesBlock(BaseModel):
    total_revenue: float
    transaction_count: int


class DailyExpensesBlock(BaseModel):
    total: float
    setup_investment: float
    operating: float
    po_paid: float = 0.0


class DailyCashBlock(BaseModel):
    opening: float
    cash_sales: float
    cash_expenses: float
    transfers_in: float = 0.0
    transfers_out: float = 0.0
    adjustments_in: float = 0.0
    adjustments_out: float = 0.0
    expected: float
    closing: float
    variance: float


class WalletDayBookBlock(BaseModel):
    wallet: str
    opening: float
    sales_in: float = 0.0
    expenses_out: float = 0.0
    transfers_in: float = 0.0
    transfers_out: float = 0.0
    adjustments_in: float = 0.0
    adjustments_out: float = 0.0
    custody_in: float = 0.0
    custody_out: float = 0.0
    cutover_in: float = 0.0
    cutover_out: float = 0.0
    expected: float
    closing: float | None = None
    variance: float | None = None
    variance_posted: bool = False


class DayCloseBlock(BaseModel):
    date: str
    opening_cash: float
    closing_cash: float
    closing_bank: float | None = None
    closing_esewa: float | None = None
    notes: str = ""
    status: str = "open"
    closed_at: str | None = None
    closed_by: str = ""
    updated_by: str = ""
    updated_at: str = ""


class DailySummary(BaseModel):
    date: str
    sales: DailySalesBlock
    expenses: DailyExpensesBlock
    by_payment_method: list[SalesByPaymentMethod]
    cash: DailyCashBlock
    wallets: list[WalletDayBookBlock] = Field(default_factory=list)
    day_close: DayCloseBlock | None = None


class DayCloseUpsert(BaseModel):
    opening_cash: float = Field(ge=0)
    closing_cash: float = Field(ge=0)
    closing_bank: float | None = Field(default=None, ge=0)
    closing_esewa: float | None = Field(default=None, ge=0)
    notes: str = ""


# ---------------------------------------------------------------------------
# Phase 2 Financial & Accounting Report Schemas
# ---------------------------------------------------------------------------


class TradingPnLWaterfall(BaseModel):
    gross_sales: float
    item_markdowns: float
    bill_discounts: float
    total_discounts: float
    net_sales: float
    total_cogs: float
    gross_profit: float
    gross_margin_pct: float
    operating_expenses: float
    inventory_shrinkage: float = 0.0  # damaged / write-off stock at cost (pre-EBIT)
    operating_profit: float  # EBIT
    operating_margin_pct: float
    setup_investment: float = 0.0  # CapEx
    net_profit: float = 0.0  # Net Store Earnings after CapEx
    zero_cost_line_count: int = 0  # sale lines still costing 0 after fallbacks


class CashToProfitBridge(BaseModel):
    accrual_operating_profit: float
    non_cash_consumption: float = 0.0
    cogs_inventory_reduction: float
    supplier_po_payments: float
    supplier_refunds_collected: float = 0.0
    timing_float_difference: float = 0.0
    net_cash_flow: float


class APAgingBuckets(BaseModel):
    current_0_30: float = 0.0
    aging_31_60: float = 0.0
    aging_61_90: float = 0.0
    over_90: float = 0.0
    total_ap: float = 0.0


class WorkingCapitalSummary(BaseModel):
    inventory_value: float
    accounts_payable: float
    accounts_receivable: float  # pending supplier return refunds

    # Extended liquidity fields:
    bank_balance: float = 0.0
    esewa_balance: float = 0.0
    bank_and_digital_total: float = 0.0
    cash_till_balance: float = 0.0
    cash_till_expected: float = 0.0
    till_variance: float = 0.0  # counted/statement close − expected (0 if unknown)
    cash_with_staff: float = 0.0
    total_liquid_cash: float = 0.0
    total_working_capital: float = 0.0  # liquid cash + inventory
    net_working_capital: float = 0.0  # (total_working_capital + accounts_receivable) - accounts_payable
    cash_coverage_ratio: float = 0.0  # total_liquid_cash / accounts_payable
    as_of_date: str = ""  # YYYY-MM-DD snapshot date
    snapshot_mode: str = "live"  # live | closing


class IncomeVsExpensesSummary(BaseModel):
    gross_sales: float = 0.0
    item_markdowns: float = 0.0
    bill_discounts: float = 0.0
    total_discounts: float = 0.0
    net_sales: float = 0.0
    total_cogs: float = 0.0
    gross_profit: float = 0.0
    gross_margin_pct: float = 0.0
    operating_expenses: float = 0.0
    total_costs: float = 0.0  # cogs + operating_expenses
    operating_surplus: float = 0.0  # net_sales - total_costs
    operating_margin_pct: float = 0.0
    cost_to_income_ratio: float = 0.0


class ReceivablesVsPayablesSummary(BaseModel):
    accounts_receivable: float = 0.0
    accounts_payable: float = 0.0
    net_float: float = 0.0
    cash_coverage_ratio: float = 0.0
    ap_aging: APAgingBuckets = Field(default_factory=APAgingBuckets)


class TopCreditorItem(BaseModel):
    supplier_id: str
    supplier_name: str
    phone: str = ''
    total_orders: int = 0
    total_invoiced: float = 0.0
    amount_paid: float = 0.0
    outstanding_balance: float = 0.0
    aging_status: str = 'current'  # current | due | overdue | critical


class TaxVatSummary(BaseModel):
    taxable_sales: float
    exempt_sales: float
    output_vat_13: float
    round_off: float


class CategoryContribution(BaseModel):
    category: str
    units_sold: int
    gross_sales: float
    discounts: float
    net_revenue: float
    cogs: float
    gross_profit: float
    gross_margin_pct: float
    revenue_share_pct: float
    profit_share_pct: float


class TenderMixItem(BaseModel):
    method: str
    amount: float
    transaction_count: int
    share_pct: float


class ExecutiveFinancialSummary(BaseModel):
    period_start: str
    period_end: str
    pnl: TradingPnLWaterfall
    cash_flow_summary: dict[str, float]
    cash_bridge: CashToProfitBridge
    working_capital: WorkingCapitalSummary  # live snapshot (backward compatible)
    working_capital_closing: WorkingCapitalSummary | None = None  # balances as of period_end
    period_till_variance: float = 0.0  # sum of cash till over/short across period day closes
    tax_vat: TaxVatSummary
    income_vs_expenses: IncomeVsExpensesSummary = Field(default_factory=IncomeVsExpensesSummary)
    receivables_vs_payables: ReceivablesVsPayablesSummary = Field(default_factory=ReceivablesVsPayablesSummary)
    top_creditors: list[TopCreditorItem] = Field(default_factory=list)
    # Hub teasers — avoids extra FE queries for OpEx / sales drill-ins
    opex_by_category: list[ExpenseByCategory] = Field(default_factory=list)
    top_categories: list[CategoryContribution] = Field(default_factory=list)
    tender_mix: list[TenderMixItem] = Field(default_factory=list)


class DailySalesPerformance(BaseModel):
    date: str
    gross_sales: float
    discounts: float
    net_revenue: float
    cogs: float
    gross_profit: float
    gross_margin_pct: float
    transaction_count: int


class SalesPerformanceReport(BaseModel):
    period_start: str
    period_end: str
    total_gross_sales: float
    total_discounts: float
    total_net_revenue: float
    total_cogs: float
    total_gross_profit: float
    gross_margin_pct: float
    transaction_count: int
    total_units_sold: int
    avg_basket: float
    categories: list[CategoryContribution]
    tender_mix: list[TenderMixItem]
    daily_trend: list[DailySalesPerformance]


class SoldProductWithMargin(BaseModel):
    product_id: str
    name: str
    sku: str
    category: str
    sell_uom: str = "pcs"
    quantity_sold: int
    avg_selling_price: float
    gross_sales: float
    line_discount: float
    bill_discount: float
    total_discount: float
    net_revenue: float
    unit_cost: float
    total_cogs: float
    gross_profit: float
    gross_margin_pct: float


# APAgingBuckets defined above


class SupplierLedgerRow(BaseModel):
    supplier_id: str
    supplier_name: str
    pan_number: str = ""
    phone: str = ""
    order_count: int
    gross_purchases: float
    discounts: float
    additional_charges: float
    net_purchases: float
    amount_paid: float
    outstanding_balance: float
    aging: APAgingBuckets


class PurchaseReturnRow(BaseModel):
    return_id: str
    return_number: str
    return_mode: str = ""
    order_number: str = ""
    supplier_id: str
    supplier_name: str
    return_date: str
    items_count: int
    total_amount: float
    amount_received: float
    write_off_amount: float
    pending_receivable: float
    reason: str = ""
    status: str
    settlement_type: str


class PurchasingPayablesReport(BaseModel):
    period_start: str
    period_end: str
    gross_purchases: float
    purchase_discounts: float
    additional_charges: float
    net_purchases: float
    total_amount_paid: float
    total_outstanding_ap: float
    ap_aging: APAgingBuckets
    supplier_ledger: list[SupplierLedgerRow]
    total_purchase_returns_value: float = 0.0
    total_return_refunds_received: float = 0.0
    total_supplier_receivables: float = 0.0
    returns_by_reason: dict[str, float] = Field(default_factory=dict)
    returns_by_settlement: dict[str, float] = Field(default_factory=dict)
    returns_ledger: list[PurchaseReturnRow] = Field(default_factory=list)


class CategoryValuationRow(BaseModel):
    category: str
    sku_count: int
    total_units: int
    batch_valuation: float
    valuation_share_pct: float


class ReorderCandidateRow(BaseModel):
    product_id: str
    name: str
    sku: str
    category: str
    stock: int
    low_stock_threshold: int
    status: str
    cost_price: float
    selling_price: float
    units_needed: int
    estimated_reorder_cost: float


class ExpiryBatchRow(BaseModel):
    product_id: str
    product_name: str
    sku: str
    category: str
    batch_number: str
    quantity: int
    unit_cost: float
    stock_value_at_risk: float
    expiry_date: str
    days_until_expiry: int


class DeadStockRow(BaseModel):
    product_id: str
    product_name: str
    sku: str
    category: str
    stock: int
    cost_price: float
    stock_value: float
    days_without_sale: int
    product_status: str


class InventoryHealthReport(BaseModel):
    total_skus: int
    low_stock_count: int
    out_of_stock_count: int
    expiring_count: int
    dead_stock_count: int
    total_inventory_value: float
    inventory_turnover_rate: float = 0.0   # COGS / avg inventory value
    days_sales_of_inventory: float = 0.0   # 365 / turnover_rate
    valuation_by_category: list[CategoryValuationRow]
    reorder_candidates: list[ReorderCandidateRow]
    near_expiry_batches: list[ExpiryBatchRow]
    dead_stock_items: list[DeadStockRow]
    untracked_expiry_count: int = 0


class CashFlowInflows(BaseModel):
    sales_cash: float = 0.0
    sales_bank: float = 0.0
    sales_esewa: float = 0.0
    total_sales_collections: float = 0.0
    supplier_refunds: float = 0.0
    transfers_in: float = 0.0
    adjustments_in: float = 0.0
    other_inflows: float = 0.0
    total_inflows: float = 0.0


class CashFlowOutflows(BaseModel):
    operating_expenses: float = 0.0
    supplier_po_payments: float = 0.0
    setup_investment: float = 0.0
    transfers_out: float = 0.0
    adjustments_out: float = 0.0
    other_outflows: float = 0.0
    total_outflows: float = 0.0


class WalletMovementSummary(BaseModel):
    wallet: str
    opening_balance: float = 0.0
    total_inflows: float = 0.0
    total_outflows: float = 0.0
    net_movement: float = 0.0
    closing_balance: float = 0.0


class CashFlowDailyPoint(BaseModel):
    date: str
    inflows: float = 0.0
    outflows: float = 0.0
    net: float = 0.0


class CashFlowMovementRow(BaseModel):
    id: str = ""
    date: str
    wallet: str
    direction: str  # in | out
    entry_type: str
    amount: float
    remarks: str = ""
    reference_type: str = ""
    reference_id: str = ""
    created_by: str = ""


class CashFlowStatement(BaseModel):
    period_start: str
    period_end: str
    inflows: CashFlowInflows
    outflows: CashFlowOutflows
    net_cash_flow: float
    wallets: list[WalletMovementSummary]
    cash_to_profit_bridge: CashToProfitBridge
    daily_trend: list[CashFlowDailyPoint] = Field(default_factory=list)
    movements: list[CashFlowMovementRow] = Field(default_factory=list)
    movements_truncated: bool = False


# ---------------------------------------------------------------------------
# Loss, Anomaly & Audit Detection Report Schemas
# ---------------------------------------------------------------------------


class VoidedTransactionRow(BaseModel):
    transaction_number: str
    date: str
    cashier: str
    amount: float
    void_reason: str


class LargeDiscountRow(BaseModel):
    transaction_number: str
    date: str
    cashier: str
    gross_sales: float
    total_discount: float
    discount_pct: float
    net_total: float


class NegativeMarginProduct(BaseModel):
    product_id: str
    name: str
    sku: str
    category: str
    units_sold: int
    net_revenue: float
    total_cogs: float
    gross_profit: float
    gross_margin_pct: float


class ExpiredStockRow(BaseModel):
    product_id: str
    product_name: str
    sku: str
    category: str
    batch_number: str
    quantity: int
    unit_cost: float
    write_off_value: float
    expiry_date: str


class MissingDayCloseRow(BaseModel):
    date: str
    day_label: str   # e.g. "Mon 21 Oct"


class LossAuditReport(BaseModel):
    period_start: str
    period_end: str
    # Voids
    total_void_count: int = 0
    total_void_amount: float = 0.0
    voided_transactions: list[VoidedTransactionRow] = Field(default_factory=list)
    # Large discounts (discount % > threshold)
    large_discount_threshold_pct: float = 20.0
    large_discount_count: int = 0
    total_large_discount_amount: float = 0.0
    large_discount_transactions: list[LargeDiscountRow] = Field(default_factory=list)
    # Negative-margin products (sold below cost)
    negative_margin_product_count: int = 0
    total_loss_on_neg_margin: float = 0.0
    negative_margin_products: list[NegativeMarginProduct] = Field(default_factory=list)
    # Expired stock still in inventory
    expired_stock_count: int = 0
    expired_stock_write_off_value: float = 0.0
    expired_stock_items: list[ExpiredStockRow] = Field(default_factory=list)
    # Days where till was not closed
    missing_day_close_count: int = 0
    missing_day_closes: list[MissingDayCloseRow] = Field(default_factory=list)


# Re-export dashboard shapes used by reports endpoints
__all__ = [
    "SalesSummary",
    "SalesByPaymentMethod",
    "RevenueDataPoint",
    "TopProduct",
    "SoldProduct",
    "SalesByCategory",
    "InventoryReportSummary",
    "ExpiringProductRow",
    "LowStockProductRow",
    "ProfitSummary",
    "MarginByCategory",
    "PurchasingBySupplier",
    "PurchaseOrdersSummary",
    "TopCustomer",
    "LoyaltySummary",
    "SalesByHour",
    "SalesByDayOfWeek",
    "SalesByCashier",
    "DeadStockProduct",
    "ExpenseByCategory",
    "ExpenseDataPoint",
    "ExpenseSummary",
    "DailySummary",
    "DayCloseUpsert",
    "DayCloseBlock",
    # Phase 2 exports
    "TradingPnLWaterfall",
    "CashToProfitBridge",
    "WorkingCapitalSummary",
    "TaxVatSummary",
    "ExecutiveFinancialSummary",
    "CategoryContribution",
    "TenderMixItem",
    "DailySalesPerformance",
    "SalesPerformanceReport",
    "SoldProductWithMargin",
    "APAgingBuckets",
    "SupplierLedgerRow",
    "PurchaseReturnRow",
    "PurchasingPayablesReport",
    "CategoryValuationRow",
    "ReorderCandidateRow",
    "ExpiryBatchRow",
    "DeadStockRow",
    "InventoryHealthReport",
    "CashFlowInflows",
    "CashFlowOutflows",
    "WalletMovementSummary",
    "CashFlowStatement",
    # Loss & Audit schemas
    "VoidedTransactionRow",
    "LargeDiscountRow",
    "NegativeMarginProduct",
    "ExpiredStockRow",
    "MissingDayCloseRow",
    "LossAuditReport",
]
