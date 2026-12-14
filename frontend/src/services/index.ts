import { apiClient, publicClient } from './apiClient';

import { mockApi } from './mock/mockApi';

import { isMockEnabled } from '@/config/mock';

import { PO_RECEIVE_CHUNK_SIZE, PO_RECEIVE_TIMEOUT_MS } from '@/constants';

import { useAuthStore } from '@/store';

import type {

  CatalogProduct,

  CatalogStoreInfo,

  CatalogOffer,

  LoginCredentials,

  ListQueryParams,

  PaginatedResponse,

  Product,

  ProductBulkUpdateItem,

  ProductBulkUpdateResponse,

  ProductStatus,

  InventoryItem,

  InventoryStats,

  Supplier,

  SupplierListResponse,

  PurchaseOrder,

  PurchaseOrderListResponse,

  PurchaseOrderStatus,

  PurchaseOrderReceiveItem,

  PurchaseOrderWritePayload,

  PurchaseOrderBillPayload,

  Customer,

  Transaction,

  TransactionListResponse,

  TransactionUpdatePayload,

  BackfillSaleLinePayload,

  BackfillSalesRequestPayload,

  BackfillSalesResponse,

  BackfillValidateResponse,

  BackfillVariancePayload,

  BackfillVarianceResponse,

  AppNotification,

  NotificationType,

  DashboardStats,

  DayWiseTransactions,

  RevenueDataPoint,

  TopProduct,

  SoldProduct,

  DashboardKpiSummary,

  CashFlowPoint,

  NamedAmountPoint,

  TopProfitProduct,

  SalesCollectionPoint,

  StoreSettings,

  User,

  DateRange,

  StockAdjustment,

  SalesSummary,

  SalesByPaymentMethod,

  SalesByCategory,

  InventoryReportSummary,

  ExpiringProductRow,

  LowStockProductRow,

  ProfitSummary,

  MarginByCategory,

  ExecutiveFinancialSummary,

  SalesPerformanceReport,

  SoldProductWithMargin,

  PurchasingPayablesReport,

  InventoryHealthReport,

  CashFlowStatement,

  PurchasingBySupplier,

  PurchaseOrdersSummary,

  TopCustomer,

  LoyaltySummary,

  SalesByHour,

  SalesByDayOfWeek,

  SalesByCashier,

  DeadStockProduct,

  Expense,

  ExpenseWritePayload,

  ExpenseSummary,

  ExpenseStats,

  Category,

  Uom,

  ExpenseCategoryItem,

  UserListItem,

  AssignableUserItem,

  UserRole,

  AuditLog,

  AuditLogQueryParams,

  InventoryMovement,

  MovementSummary,

  InventoryIntegrityResponse,

  InventoryMovementQueryParams,

  DiscountRule,

  EvaluateDiscountResult,

  StockCount,

  StockCountListResponse,

  StockCountCreatePayload,

} from '@/types';



const useMock = () => isMockEnabled();



function withRange(range?: DateRange): Record<string, string> | undefined {

  if (!range) return undefined;

  return { startDate: range.startDate, endDate: range.endDate };

}



function ensureArray<T>(data: unknown): T[] {

  if (Array.isArray(data)) return data;

  if (data == null) return [];

  return [data as T];

}



export const catalogService = {

  getAll: async (params?: ListQueryParams): Promise<PaginatedResponse<CatalogProduct>> => {

    const { data } = await publicClient.get('/catalog', { params });

    return data;

  },

  getById: async (id: string): Promise<CatalogProduct> => {

    const { data } = await publicClient.get(`/catalog/${id}`);

    return data;

  },

  getStoreInfo: async (): Promise<CatalogStoreInfo> => {

    const { data } = await publicClient.get('/catalog/store-info');

    return data;

  },

  getOffers: async (): Promise<CatalogOffer[]> => {

    const { data } = await publicClient.get('/catalog/offers');

    return data;

  },

  getTags: async (): Promise<string[]> => {

    const { data } = await publicClient.get('/catalog/tags');

    return data;

  },

};



export const authService = {

  login: async (credentials: LoginCredentials) => {

    if (useMock()) return mockApi.login(credentials);

    const { data } = await apiClient.post<{

      user: User;

      accessToken: string;

      refreshToken: string;

      expiresIn: number;

    }>('/auth/login', credentials);

    return data;

  },

  refresh: async (refreshToken: string) => {

    if (useMock()) return mockApi.refresh(refreshToken);

    const { data } = await apiClient.post<{

      accessToken: string;

      refreshToken: string;

      expiresIn: number;

      user: User;

    }>('/auth/refresh', { refreshToken });

    return data;

  },

  logout: async (options?: { refreshToken?: string | null; allDevices?: boolean }) => {

    if (useMock()) return;

    const refreshToken = options?.refreshToken ?? useAuthStore.getState().refreshToken;

    try {

      await apiClient.post('/auth/logout', {

        refreshToken: refreshToken ?? undefined,

        allDevices: options?.allDevices ?? false,

      });

    } catch {

      // Best-effort revoke; clear local session regardless

    }

  },

};



export const dashboardService = {

  getStats: async (range?: DateRange): Promise<DashboardStats> => {

    if (useMock()) return mockApi.getDashboardStats(range);

    const { data } = await apiClient.get('/dashboard/stats', { params: range });

    return data;

  },

  getKpiSummary: async (): Promise<DashboardKpiSummary> => {

    if (useMock()) return mockApi.getDashboardKpiSummary();

    const { data } = await apiClient.get('/dashboard/kpi-summary');

    return data;

  },

  getDayWiseTransactions: async (): Promise<DayWiseTransactions> => {

    if (useMock()) return mockApi.getDashboardDayWiseTransactions();

    const { data } = await apiClient.get('/dashboard/day-wise-transactions');

    return data;

  },

  getCashFlow: async (days = 30): Promise<CashFlowPoint[]> => {

    if (useMock()) return mockApi.getDashboardCashFlow(days);

    const { data } = await apiClient.get('/dashboard/cash-flow', { params: { days } });

    return data;

  },

  getPaymentMethodFlow: async (

    method: 'cash' | 'bank' | 'esewa',

  ): Promise<CashFlowPoint[]> => {

    if (useMock()) return mockApi.getDashboardPaymentMethodFlow(method);

    const { data } = await apiClient.get('/dashboard/payment-method-flow', { params: { method } });

    return data;

  },

  getKpiFlow: async (

    metric: 'sales' | 'purchase' | 'receivables' | 'payables' | 'cash' | 'bank' | 'esewa',

  ): Promise<CashFlowPoint[]> => {

    if (useMock()) return mockApi.getDashboardKpiFlow(metric);

    const { data } = await apiClient.get('/dashboard/kpi-flow', { params: { metric } });

    return data;

  },

  getOperationalExpenses: async (days = 30): Promise<NamedAmountPoint[]> => {

    if (useMock()) return mockApi.getDashboardOperationalExpenses(days);

    const { data } = await apiClient.get('/dashboard/operational-expenses', { params: { days } });

    return data;

  },

  getTopProfitProducts: async (days = 30, limit = 6): Promise<TopProfitProduct[]> => {

    if (useMock()) return mockApi.getDashboardTopProfitProducts(days, limit);

    const { data } = await apiClient.get('/dashboard/top-profit-products', { params: { days, limit } });

    return data;

  },

  getTopSoldProducts: async (days = 30, limit = 6): Promise<TopProduct[]> => {

    if (useMock()) return mockApi.getDashboardTopSoldProducts(days, limit);

    const { data } = await apiClient.get('/dashboard/top-sold-products', { params: { days, limit } });

    return data;

  },

  getSalesCollection: async (days = 30): Promise<SalesCollectionPoint[]> => {

    if (useMock()) return mockApi.getDashboardSalesCollection(days);

    const { data } = await apiClient.get('/dashboard/sales-collection', { params: { days } });

    return data;

  },

  getRevenueData: async (range?: DateRange): Promise<RevenueDataPoint[]> => {

    if (useMock()) return mockApi.getRevenueData(range);

    const { data } = await apiClient.get('/dashboard/revenue', { params: range });

    return data;

  },

  getTopProducts: async (range?: DateRange): Promise<TopProduct[]> => {

    if (useMock()) return mockApi.getTopProducts();

    const { data } = await apiClient.get('/dashboard/top-products', { params: withRange(range) });

    return data;

  },

  getRecentTransactions: async (): Promise<Transaction[]> => {

    if (useMock()) return mockApi.getRecentTransactions();

    const { data } = await apiClient.get('/dashboard/recent-transactions');

    return data;

  },

  getSalesByCategory: async (range?: DateRange) => {

    if (useMock()) return mockApi.getReportsSalesByCategory(range);

    const { data } = await apiClient.get('/dashboard/sales-by-category', { params: withRange(range) });

    return data;

  },

};



export const productService = {

  getAll: async (params?: ListQueryParams): Promise<PaginatedResponse<Product>> => {

    if (useMock()) return mockApi.getProducts(params);

    const { data } = await apiClient.get('/products', { params });

    return data;

  },

  getById: async (id: string): Promise<Product> => {

    if (useMock()) return mockApi.getProduct(id);

    const { data } = await apiClient.get(`/products/${id}`);

    return data;

  },

  getPurchasePriceHistory: async (

    id: string,

    params?: { page?: number; pageSize?: number },

  ): Promise<{

    data: import('@/types').PurchasePriceHistoryEntry[];

    total: number;

    page: number;

    pageSize: number;

    totalPages: number;

  }> => {

    const { data } = await apiClient.get(`/products/${id}/purchase-price-history`, { params });

    return data;

  },

  getLastPurchaseUnitCost: async (

    id: string,

  ): Promise<{

    productId: string;

    unitCost: number | null;

    purchasedAt: string | null;

    orderNumber?: string | null;

    unitsPerBuyUom?: number | null;

    orderUom?: string | null;

  }> => {

    if (useMock()) {

      return { productId: id, unitCost: null, purchasedAt: null, orderNumber: null };

    }

    const { data } = await apiClient.get(`/products/${id}/last-purchase-unit-cost`);

    return data;

  },

  getLastPurchaseUnitCosts: async (ids: string[]): Promise<Record<string, {
    productId: string;
    unitCost: number | null;
    purchasedAt: string | null;
    orderNumber?: string | null;
    unitsPerBuyUom?: number | null;
    orderUom?: string | null;
  }>> => {
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) return {};
    if (useMock()) {
      return Object.fromEntries(
        unique.map((id) => [id, { productId: id, unitCost: null, purchasedAt: null, orderNumber: null }]),
      );
    }
    const { data } = await apiClient.get('/products/last-purchase-unit-costs', {
      params: { ids: unique.join(',') },
    });
    return data;
  },

  getExistingKeys: async (): Promise<{ names: string[]; skus: string[] }> => {
    const { data } = await apiClient.get('/products/existing-keys');
    return data;
  },

  getLabels: async (ids: string[]): Promise<Array<{ id: string; name: string; sku: string }>> => {
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) return [];
    const { data } = await apiClient.get('/products/labels', {
      params: { ids: unique.join(',') },
    });
    return data;
  },

  create: async (payload: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>): Promise<Product> => {

    if (useMock()) return mockApi.createProduct(payload);

    const { data } = await apiClient.post('/products', payload);

    return data;

  },

  bulkCreate: async (products: import('@/types').ProductBulkCreateItem[]): Promise<import('@/types').ProductBulkCreateResponse> => {

    if (useMock()) {

      const results = await Promise.allSettled(products.map(({ row: _row, ...product }) =>

        mockApi.createProduct({ ...product, supplierName: '' }),

      ));

      return {

        created: results.filter((result) => result.status === 'fulfilled').length,

        errors: results.flatMap((result, index) => result.status === 'rejected'

          ? [{ row: products[index].row, sku: products[index].sku, detail: result.reason instanceof Error ? result.reason.message : 'Could not create product' }]

          : []),

      };

    }

    const { data } = await apiClient.post('/products/bulk-create', { products });

    return data;

  },

  suggestSkus: async (

    items: import('@/types').SkuSuggestItem[],

    exclude: string[] = [],

  ): Promise<import('@/types').SkuSuggestResponse> => {

    if (useMock()) return mockApi.suggestSkus(items, exclude);

    const { data } = await apiClient.post('/products/suggest-skus', { items, exclude });

    return data;

  },

  update: async (id: string, payload: Partial<Product>): Promise<Product> => {

    if (useMock()) return mockApi.updateProduct(id, payload);

    const { data } = await apiClient.patch(`/products/${id}`, payload);

    return data;

  },

  bulkUpdate: async (updates: ProductBulkUpdateItem[]): Promise<ProductBulkUpdateResponse> => {

    if (useMock()) return mockApi.bulkUpdateProducts(updates);

    const { data } = await apiClient.post('/products/bulk-update', { updates });

    return data;

  },

  delete: async (id: string): Promise<void> => {

    if (useMock()) return mockApi.deleteProduct(id);

    await apiClient.delete(`/products/${id}`);

  },

};



export interface InventoryQueryParams extends ListQueryParams {

  filter?: 'all' | 'low' | 'out' | 'expiring';

  supplierId?: string;

  category?: string;

}



function buildInventoryParams(params?: InventoryQueryParams): Record<string, string | number> {

  if (!params) return { page: 1, pageSize: 25, filter: 'all' };

  const out: Record<string, string | number> = {

    page: params.page ?? 1,

    pageSize: params.pageSize ?? 25,

    filter: params.filter ?? 'all',

  };

  if (params.search) out.search = params.search;

  if (params.supplierId) out.supplierId = params.supplierId;

  if (params.category) out.category = params.category;

  return out;

}



export const inventoryService = {

  getAll: async (params?: InventoryQueryParams): Promise<import('@/types').InventoryListResponse> => {

    const query = buildInventoryParams(params);

    if (useMock()) return mockApi.getInventory(query);

    const { data } = await apiClient.get('/inventory', { params: query });

    return data as import('@/types').InventoryListResponse;

  },

  getStats: async (): Promise<InventoryStats> => {

    if (useMock()) return mockApi.getInventoryStats();

    const { data } = await apiClient.get('/inventory/stats');

    return data;

  },

  adjustStock: async (adjustment: Omit<StockAdjustment, 'id' | 'createdAt'>): Promise<void> => {

    if (useMock()) return mockApi.adjustStock(adjustment);

    await apiClient.post('/inventory/adjust', adjustment);

  },

  getItem: async (productId: string): Promise<InventoryItem> => {

    if (useMock()) return mockApi.getInventoryItem(productId);

    const { data } = await apiClient.get(`/inventory/items/${productId}`);

    return data as InventoryItem;

  },

  getMovements: async (params?: InventoryMovementQueryParams): Promise<PaginatedResponse<InventoryMovement>> => {

    const { data } = await apiClient.get('/inventory/movements', { params });

    return data as PaginatedResponse<InventoryMovement>;

  },

  getMovementSummary: async (params?: Omit<InventoryMovementQueryParams, 'page' | 'pageSize'>): Promise<MovementSummary> => {

    const { data } = await apiClient.get('/inventory/movements/summary', { params });

    return data as MovementSummary;

  },

  getIntegrity: async (params?: { page?: number; pageSize?: number; onlyOutOfSync?: boolean }): Promise<InventoryIntegrityResponse> => {

    const { data } = await apiClient.get('/inventory/integrity', {

      params: {

        page: params?.page ?? 1,

        pageSize: params?.pageSize ?? 50,

        onlyOutOfSync: params?.onlyOutOfSync ?? true,

      },

    });

    return data as InventoryIntegrityResponse;

  },

  alignLedger: async (productId: string, reason: string): Promise<void> => {

    await apiClient.post('/inventory/integrity/align', { productId, reason });

  },

};



export const supplierService = {

  getAll: async (params?: ListQueryParams): Promise<SupplierListResponse> => {

    if (useMock()) return mockApi.getSuppliers(params);

    const { data } = await apiClient.get('/suppliers', { params });

    return data;

  },

  getById: async (id: string): Promise<Supplier> => {

    if (useMock()) return mockApi.getSupplier(id);

    const { data } = await apiClient.get(`/suppliers/${id}`);

    return data;

  },

  create: async (payload: Omit<Supplier, 'id' | 'createdAt'>): Promise<Supplier> => {

    if (useMock()) return mockApi.createSupplier(payload);

    const { data } = await apiClient.post('/suppliers', payload);

    return data;

  },

  update: async (id: string, payload: Partial<Supplier>): Promise<Supplier> => {

    if (useMock()) return mockApi.updateSupplier(id, payload);

    const { data } = await apiClient.patch(`/suppliers/${id}`, payload);

    return data;

  },

};



export const purchaseOrderService = {

  getAll: async (params?: ListQueryParams): Promise<PurchaseOrderListResponse> => {

    if (useMock()) return mockApi.getPurchaseOrders(params);

    const { data } = await apiClient.get('/purchase-orders', { params });

    return data;

  },

  getById: async (id: string): Promise<PurchaseOrder> => {

    if (useMock()) return mockApi.getPurchaseOrder(id);

    const { data } = await apiClient.get(`/purchase-orders/${id}`);

    return data;

  },

  create: async (payload: PurchaseOrderWritePayload): Promise<PurchaseOrder> => {

    if (useMock()) return mockApi.createPurchaseOrder(payload);

    const { data } = await apiClient.post('/purchase-orders', payload);

    return data;

  },

  update: async (id: string, payload: PurchaseOrderWritePayload): Promise<PurchaseOrder> => {

    if (useMock()) return mockApi.updatePurchaseOrder(id, payload);

    const { data } = await apiClient.patch(`/purchase-orders/${id}`, payload);

    return data;

  },

  updateBill: async (id: string, payload: PurchaseOrderBillPayload): Promise<PurchaseOrder> => {

    if (useMock()) return mockApi.updatePurchaseOrderBill(id, payload);

    const { data } = await apiClient.patch(`/purchase-orders/${id}/bill`, payload);

    return data;

  },

  updateStatus: async (id: string, status: PurchaseOrderStatus): Promise<PurchaseOrder> => {

    if (useMock()) return mockApi.updatePurchaseOrderStatus(id, status);

    const { data } = await apiClient.patch(`/purchase-orders/${id}/status`, { status });

    return data;

  },

  receiveItems: async (id: string, items: PurchaseOrderReceiveItem[]): Promise<PurchaseOrder> => {

    if (useMock()) return mockApi.receivePurchaseOrderItems(id, items);

    const { data } = await apiClient.post(

      `/purchase-orders/${id}/receive`,

      { items },

      { timeout: PO_RECEIVE_TIMEOUT_MS },

    );

    return data;

  },

  /** Receive in chunks — each chunk is one atomic server transaction. */

  receiveItemsInChunks: async (

    id: string,

    items: PurchaseOrderReceiveItem[],

  ): Promise<PurchaseOrder> => {

    if (useMock()) return mockApi.receivePurchaseOrderItems(id, items);

    if (items.length <= PO_RECEIVE_CHUNK_SIZE) {

      return purchaseOrderService.receiveItems(id, items);

    }

    let last: PurchaseOrder | null = null;

    for (let i = 0; i < items.length; i += PO_RECEIVE_CHUNK_SIZE) {

      const chunk = items.slice(i, i + PO_RECEIVE_CHUNK_SIZE);

      const { data } = await apiClient.post(

        `/purchase-orders/${id}/receive`,

        { items: chunk },

        { timeout: PO_RECEIVE_TIMEOUT_MS },

      );

      last = data;

    }

    return last!;

  },

  recordPayment: async (

    id: string,

    payload: import('@/types').PurchaseOrderPaymentPayload,

  ): Promise<PurchaseOrder> => {

    if (useMock()) return mockApi.recordPurchaseOrderPayment(id, payload);

    const { data } = await apiClient.post(`/purchase-orders/${id}/payments`, payload);

    return data;

  },

};



export const purchaseReturnService = {

  getAvailable: async (purchaseOrderId: string): Promise<import('@/types').PurchaseReturnableLine[]> => {

    if (useMock()) return mockApi.getReturnableLines(purchaseOrderId);

    const { data } = await apiClient.get('/purchase-returns/available', {

      params: { purchaseOrderId },

    });

    return data;

  },

  getAvailableBySupplier: async (
    supplierId: string,
    includeAll = false,
  ): Promise<import('@/types').PurchaseReturnableLine[]> => {

    if (useMock()) return mockApi.getReturnableLinesBySupplier(supplierId);

    const { data } = await apiClient.get('/purchase-returns/available-by-supplier', {

      params: includeAll ? { supplierId, includeAll: true } : { supplierId },

    });

    return data;

  },

  getSummary: async (): Promise<import('@/types').PurchaseReturnSummary> => {

    if (useMock()) return mockApi.getPurchaseReturnSummary();

    const { data } = await apiClient.get('/purchase-returns/summary');

    return data;

  },

  getAll: async (params: {

    purchaseOrderId?: string;

    supplierId?: string;

    page?: number;

    pageSize?: number;

    returnMode?: string;

    settlementType?: string;

    status?: string;

    search?: string;

    dateFrom?: string;

    dateTo?: string;

  }): Promise<import('@/types').PurchaseReturnListResponse> => {

    if (useMock()) return mockApi.getPurchaseReturns(params);

    const { data } = await apiClient.get('/purchase-returns', {

      params: {

        purchaseOrderId: params.purchaseOrderId || undefined,

        supplierId: params.supplierId || undefined,

        page: params.page,

        pageSize: params.pageSize,

        returnMode: params.returnMode || undefined,

        settlementType: params.settlementType || undefined,

        status: params.status || undefined,

        search: params.search || undefined,

        dateFrom: params.dateFrom || undefined,

        dateTo: params.dateTo || undefined,

      },

    });

    return data;

  },

  create: async (

    payload: import('@/types').PurchaseReturnCreatePayload,

  ): Promise<import('@/types').PurchaseReturn> => {

    if (useMock()) return mockApi.createPurchaseReturn(payload);

    const { data } = await apiClient.post('/purchase-returns', payload);

    return data;

  },

  close: async (

    id: string,

    payload?: {

      paymentMethod?: string;

      amountReceived?: number;

      remarks?: string;

      receivedDate?: string;

    },

  ): Promise<import('@/types').PurchaseReturn> => {

    if (useMock()) return mockApi.closePurchaseReturn(id, payload);

    const { data } = await apiClient.post(`/purchase-returns/${id}/close`, {

      paymentMethod: payload?.paymentMethod,

      amountReceived: payload?.amountReceived,

      remarks: payload?.remarks,

      receivedDate: payload?.receivedDate,

    });

    return data;

  },

  writeOff: async (

    id: string,

    payload: { reason: string },

  ): Promise<import('@/types').PurchaseReturn> => {

    if (useMock()) return mockApi.writeOffPurchaseReturn(id, payload);

    const { data } = await apiClient.post(`/purchase-returns/${id}/write-off`, payload);

    return data;

  },

  getById: async (id: string): Promise<import('@/types').PurchaseReturn> => {

    const { data } = await apiClient.get(`/purchase-returns/${id}`);

    return data;

  },

};



export const customerService = {

  getAll: async (params?: ListQueryParams): Promise<PaginatedResponse<Customer>> => {

    if (useMock()) return mockApi.getCustomers(params);

    const { data } = await apiClient.get('/customers', { params });

    return data;

  },

  lookup: async (q = '', limit = 15): Promise<Customer[]> => {

    if (useMock()) return mockApi.lookupCustomers(q, limit);

    const { data } = await apiClient.get('/customers/lookup', { params: { q, limit } });

    return data;

  },

  getById: async (id: string): Promise<Customer> => {

    if (useMock()) return mockApi.getCustomer(id);

    const { data } = await apiClient.get(`/customers/${id}`);

    return data;

  },

  getTransactions: async (id: string): Promise<Transaction[]> => {

    if (useMock()) return mockApi.getCustomerTransactions(id);

    const { data } = await apiClient.get(`/customers/${id}/transactions`);

    return data;

  },

  create: async (

    payload: Omit<Customer, 'id' | 'createdAt' | 'loyaltyPoints' | 'membershipTier' | 'totalSpent'>,

  ): Promise<Customer> => {

    if (useMock()) return mockApi.createCustomer(payload);

    const { data } = await apiClient.post('/customers', payload);

    return data;

  },

  update: async (id: string, payload: Partial<Customer>): Promise<Customer> => {

    if (useMock()) return mockApi.updateCustomer(id, payload);

    const { data } = await apiClient.patch(`/customers/${id}`, payload);

    return data;

  },

};



export const transactionService = {

  getAll: async (params?: ListQueryParams): Promise<TransactionListResponse> => {

    if (useMock()) return mockApi.getTransactions(params);

    const { data } = await apiClient.get('/transactions', { params });

    return data;

  },

  getById: async (id: string): Promise<Transaction> => {

    if (useMock()) return mockApi.getTransaction(id);

    const { data } = await apiClient.get(`/transactions/${id}`);

    return data;

  },

  create: async (

    payload: Omit<Transaction, 'id' | 'transactionNumber' | 'createdAt'>,

  ): Promise<Transaction> => {

    if (useMock()) return mockApi.createTransaction(payload);

    const { data } = await apiClient.post('/transactions', payload);

    return data;

  },

  update: async (

    id: string,

    payload: TransactionUpdatePayload,

  ): Promise<Transaction> => {

    if (useMock()) {

      const { customerId, ...rest } = payload;

      return mockApi.updateTransaction(id, {

        ...rest,

        ...(customerId !== undefined && { customerId: customerId ?? undefined }),

      });

    }

    const { data } = await apiClient.patch(`/transactions/${id}`, payload);

    return data as Transaction;

  },

  void: async (id: string, reason: string): Promise<Transaction> => {

    const { data } = await apiClient.post(`/transactions/${id}/void`, { reason });

    return data as Transaction;

  },

  backfill: async (payload: BackfillSalesRequestPayload): Promise<BackfillSalesResponse> => {

    const { data } = await apiClient.post('/transactions/backfill', payload);

    return data as BackfillSalesResponse;

  },

  validateBackfill: async (lines: BackfillSaleLinePayload[]): Promise<BackfillValidateResponse> => {

    const { data } = await apiClient.post('/transactions/backfill/validate', { lines });

    return data as BackfillValidateResponse;

  },

  postBackfillVariance: async (payload: BackfillVariancePayload): Promise<BackfillVarianceResponse> => {

    const { data } = await apiClient.post('/transactions/backfill/variance', payload);

    return data as BackfillVarianceResponse;

  },

};



export const notificationService = {

  getAll: async (params?: {

    unreadOnly?: boolean;

    type?: NotificationType;

    sync?: boolean;

  }): Promise<AppNotification[]> => {

    if (useMock()) return mockApi.getNotifications(params);

    const { data } = await apiClient.get('/notifications', {

      params: {

        unreadOnly: params?.unreadOnly || undefined,

        type: params?.type,

        sync: params?.sync,

      },

    });

    return data;

  },

  markRead: async (id: string): Promise<void> => {

    if (useMock()) return mockApi.markNotificationRead(id);

    await apiClient.patch(`/notifications/${id}/read`);

  },

  markAllRead: async (): Promise<void> => {

    if (useMock()) return mockApi.markAllNotificationsRead();

    await apiClient.patch('/notifications/read-all');

  },

  sync: async (): Promise<void> => {

    if (useMock()) return mockApi.syncNotifications();

    await apiClient.post('/notifications/sync');

  },

};



export const settingsService = {

  get: async (): Promise<StoreSettings> => {

    if (useMock()) return mockApi.getSettings();

    const { data } = await apiClient.get('/settings');

    return data;

  },

  update: async (payload: Partial<StoreSettings>): Promise<void> => {

    if (useMock()) return;

    await apiClient.patch('/settings', payload);

  },

};



export const reportsService = {

  getSalesSummary: async (range?: DateRange): Promise<SalesSummary> => {

    if (useMock()) return mockApi.getSalesSummary(range);

    const { data } = await apiClient.get('/reports/sales-summary', { params: withRange(range) });

    return data;

  },

  getSalesByPaymentMethod: async (range?: DateRange): Promise<SalesByPaymentMethod[]> => {

    if (useMock()) return mockApi.getSalesByPaymentMethod(range);

    const { data } = await apiClient.get('/reports/sales-by-payment-method', { params: withRange(range) });

    return ensureArray(data);

  },

  getRevenue: async (range?: DateRange): Promise<RevenueDataPoint[]> => {

    if (useMock()) return mockApi.getReportsRevenue(range);

    const { data } = await apiClient.get('/reports/revenue', { params: withRange(range) });

    return ensureArray(data);

  },

  getTopProducts: async (range?: DateRange, limit = 5000): Promise<SoldProduct[]> => {

    if (useMock()) return mockApi.getReportsTopProducts(range);

    const { data } = await apiClient.get('/reports/top-products', { params: { ...withRange(range), limit } });

    return ensureArray(data) as SoldProduct[];

  },

  getSalesByCategory: async (range?: DateRange): Promise<SalesByCategory[]> => {

    if (useMock()) return mockApi.getReportsSalesByCategory(range);

    const { data } = await apiClient.get('/reports/sales-by-category', { params: withRange(range) });

    return ensureArray(data);

  },

  getInventorySummary: async (): Promise<InventoryReportSummary> => {

    if (useMock()) return mockApi.getInventoryReportSummary();

    const { data } = await apiClient.get('/reports/inventory-summary');

    return data;

  },

  getExpiringProducts: async (

    page = 1,

    pageSize = 25,

    withinDays = 30,

  ): Promise<PaginatedResponse<ExpiringProductRow>> => {

    if (useMock()) return mockApi.getExpiringProducts();

    const { data } = await apiClient.get('/reports/expiring-products', {

      params: { page, pageSize, withinDays },

    });

    return data;

  },

  getLowStock: async (

    page = 1,

    pageSize = 25,

    stockFilter: 'low' | 'out' | 'both' = 'both',

    productStatus?: ProductStatus,

  ): Promise<PaginatedResponse<LowStockProductRow>> => {

    if (useMock()) return mockApi.getLowStockReport();

    const { data } = await apiClient.get('/reports/low-stock', {

      params: { page, pageSize, stockFilter, productStatus },

    });

    return data;

  },

  getProfitSummary: async (range?: DateRange): Promise<ProfitSummary> => {

    if (useMock()) return mockApi.getProfitSummary(range);

    const { data } = await apiClient.get('/reports/profit-summary', { params: withRange(range) });

    return data;

  },

  getMarginByCategory: async (range?: DateRange): Promise<MarginByCategory[]> => {

    if (useMock()) return mockApi.getMarginByCategory(range);

    const { data } = await apiClient.get('/reports/margin-by-category', { params: withRange(range) });

    return ensureArray(data);

  },

  getPurchasingBySupplier: async (range?: DateRange): Promise<PurchasingBySupplier[]> => {

    if (useMock()) return mockApi.getPurchasingBySupplier(range);

    const { data } = await apiClient.get('/reports/purchasing-by-supplier', { params: withRange(range) });

    return ensureArray(data);

  },

  getPurchaseOrdersSummary: async (range?: DateRange): Promise<PurchaseOrdersSummary> => {

    if (useMock()) return mockApi.getPurchaseOrdersSummary(range);

    const { data } = await apiClient.get('/reports/purchase-orders-summary', { params: withRange(range) });

    return data;

  },

  getTopCustomers: async (range?: DateRange, limit = 10): Promise<TopCustomer[]> => {

    if (useMock()) return mockApi.getTopCustomers(range);

    const { data } = await apiClient.get('/reports/top-customers', { params: { ...withRange(range), limit } });

    return ensureArray(data);

  },

  getLoyaltySummary: async (range?: DateRange): Promise<LoyaltySummary> => {

    if (useMock()) return mockApi.getLoyaltySummary(range);

    const { data } = await apiClient.get('/reports/loyalty-summary', { params: withRange(range) });

    return data;

  },

  getSalesByHour: async (range?: DateRange): Promise<SalesByHour[]> => {

    if (useMock()) return mockApi.getSalesByHour(range);

    const { data } = await apiClient.get('/reports/sales-by-hour', { params: withRange(range) });

    return ensureArray(data);

  },

  getSalesByDayOfWeek: async (range?: DateRange): Promise<SalesByDayOfWeek[]> => {

    if (useMock()) return mockApi.getSalesByDayOfWeek(range);

    const { data } = await apiClient.get('/reports/sales-by-day-of-week', { params: withRange(range) });

    return ensureArray(data);

  },

  getSalesByCashier: async (range?: DateRange): Promise<SalesByCashier[]> => {

    if (useMock()) return mockApi.getSalesByCashier(range);

    const { data } = await apiClient.get('/reports/sales-by-cashier', { params: withRange(range) });

    return ensureArray(data);

  },

  getDeadStock: async (days = 30, productStatus?: ProductStatus): Promise<DeadStockProduct[]> => {

    if (useMock()) return mockApi.getDeadStock();

    const { data } = await apiClient.get('/reports/dead-stock', {

      params: { days, productStatus },

    });

    return ensureArray(data);

  },

  getExpenseSummary: async (range?: DateRange): Promise<ExpenseSummary> => {

    if (useMock()) return mockApi.getExpenseSummary(range);

    const { data } = await apiClient.get('/reports/expense-summary', { params: withRange(range) });

    return data;

  },

  getDailySummary: async (date: string): Promise<import('@/types').DailySummary> => {

    if (useMock()) return mockApi.getDailySummary(date);

    const { data } = await apiClient.get('/reports/daily-summary', { params: { date } });

    return data;

  },

  getExecutiveSummary: async (range?: DateRange): Promise<ExecutiveFinancialSummary> => {

    const { data } = await apiClient.get('/reports/executive-summary', { params: withRange(range) });

    return data;

  },

  getSalesPerformance: async (range?: DateRange): Promise<SalesPerformanceReport> => {

    const { data } = await apiClient.get('/reports/sales-performance', { params: withRange(range) });

    return data;

  },

  getItemsSold: async (
    range?: DateRange,
    query?: {
      search?: string;
      category?: string;
      marginBand?: string;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
      page?: number;
      pageSize?: number;
    },
  ): Promise<import('@/types').PaginatedResponse<SoldProductWithMargin>> => {
    const { data } = await apiClient.get('/reports/items-sold', {
      params: {
        ...withRange(range),
        search: query?.search || undefined,
        category: query?.category && query.category !== 'ALL' ? query.category : undefined,
        margin_band: query?.marginBand && query.marginBand !== 'ALL' ? query.marginBand.toLowerCase() : undefined,
        sort_by: query?.sortBy || 'net_revenue',
        sort_order: query?.sortOrder || 'desc',
        page: query?.page ?? 1,
        page_size: query?.pageSize ?? 25,
      },
    });

    if (Array.isArray(data)) {
      return {
        data: data as SoldProductWithMargin[],
        total: data.length,
        page: 1,
        pageSize: data.length,
        totalPages: 1,
      };
    }

    const rows = data && Array.isArray((data as any).data) ? (data as any).data : ensureArray(data);
    return {
      data: rows as SoldProductWithMargin[],
      total: Number((data as any)?.total ?? rows.length),
      page: Number((data as any)?.page ?? 1),
      pageSize: Number((data as any)?.page_size ?? (data as any)?.pageSize ?? rows.length),
      totalPages: Number((data as any)?.total_pages ?? (data as any)?.totalPages ?? 1),
    };
  },

  getPurchasingPayables: async (range?: DateRange): Promise<PurchasingPayablesReport> => {

    const { data } = await apiClient.get('/reports/purchasing-payables', { params: withRange(range) });

    return data;

  },

  getInventoryHealth: async (

    stockFilter: 'both' | 'low' | 'out' = 'both',

    expiryDays = 30,

    deadDays = 30,

  ): Promise<InventoryHealthReport> => {

    const { data } = await apiClient.get('/reports/inventory-health', {

      params: { stock_filter: stockFilter, expiry_days: expiryDays, dead_days: deadDays },

    });

    return data;

  },

  getCashFlow: async (range?: DateRange): Promise<CashFlowStatement> => {

    const { data } = await apiClient.get('/reports/cash-flow', { params: withRange(range) });

    return data;

  },

  getLossAudit: async (range?: DateRange, discountThreshold = 20): Promise<import('@/types').LossAuditReport> => {

    const { data } = await apiClient.get('/reports/loss-audit', {

      params: { ...withRange(range), discount_threshold: discountThreshold },

    });

    return data;

  },

};



export const dayCloseService = {

  upsert: async (

    date: string,

    payload: import('@/types').DayCloseUpsertPayload,

  ): Promise<import('@/types').DayCloseRecord> => {

    if (useMock()) return mockApi.upsertDayClose(date, payload);

    const { data } = await apiClient.put(`/day-closes/${date}`, payload);

    return data;

  },

  getOpeningSuggestion: async (

    date: string,

  ): Promise<import('@/types').DayOpeningSuggestion> => {

    const { data } = await apiClient.get(`/day-closes/${date}/opening-suggestion`);

    return data as import('@/types').DayOpeningSuggestion;

  },

  close: async (date: string): Promise<import('@/types').DayCloseRecord> => {

    const { data } = await apiClient.post(`/day-closes/${date}/close`);

    return data as import('@/types').DayCloseRecord;

  },

  reopen: async (date: string): Promise<import('@/types').DayCloseRecord> => {

    const { data } = await apiClient.post(`/day-closes/${date}/reopen`);

    return data as import('@/types').DayCloseRecord;

  },

  postVariance: async (

    date: string,

    wallet: string,

  ): Promise<import('@/types').WalletLedgerEntry> => {

    if (useMock()) return mockApi.postDayCloseVariance(date, wallet);

    const { data } = await apiClient.post(`/day-closes/${date}/post-variance`, { wallet });

    return data as import('@/types').WalletLedgerEntry;

  },

};



export const cashCustodyService = {

  list: async (params?: {

    status?: string;

    heldByUserId?: string;

  }): Promise<import('@/types').CashCustody[]> => {

    const { data } = await apiClient.get('/cash-custodies', { params });

    return ensureArray(data) as import('@/types').CashCustody[];

  },

  summary: async (): Promise<import('@/types').CashCustodySummary> => {

    const { data } = await apiClient.get('/cash-custodies/summary');

    return data as import('@/types').CashCustodySummary;

  },

  take: async (

    payload: import('@/types').CashCustodyTakePayload,

  ): Promise<import('@/types').CashCustody> => {

    const { data } = await apiClient.post('/cash-custodies', payload);

    return data as import('@/types').CashCustody;

  },

  returnToTill: async (

    id: string,

    payload: import('@/types').CashCustodyReturnPayload,

  ): Promise<import('@/types').CashCustody> => {

    const { data } = await apiClient.post(`/cash-custodies/${id}/return`, payload);

    return data as import('@/types').CashCustody;

  },

  deposit: async (

    id: string,

    payload: import('@/types').CashCustodyDepositPayload,

  ): Promise<import('@/types').CashCustody> => {

    const { data } = await apiClient.post(`/cash-custodies/${id}/deposit`, payload);

    return data as import('@/types').CashCustody;

  },

};



export const categoryService = {

  getAll: async (includeInactive = false, usePublic = false): Promise<Category[]> => {
    const client = usePublic && !includeInactive ? publicClient : apiClient;
    const { data } = await client.get('/categories', {
      params: includeInactive ? { include_inactive: true } : undefined,
    });
    return data as Category[];
  },

  create: async (payload: { name: string; description?: string; code: string }): Promise<Category> => {

    const { data } = await apiClient.post('/categories', payload);

    return data as Category;

  },

  update: async (id: string, payload: { name?: string; description?: string; isActive?: boolean }): Promise<Category> => {

    const { data } = await apiClient.patch(`/categories/${id}`, payload);

    return data as Category;

  },

  remove: async (id: string): Promise<void> => {

    await apiClient.delete(`/categories/${id}`);

  },

};



export const uomService = {

  getAll: async (includeInactive = false): Promise<Uom[]> => {

    const { data } = await apiClient.get('/uoms', {

      params: includeInactive ? { include_inactive: true } : undefined,

    });

    return data as Uom[];

  },

  create: async (payload: { code: string; label: string; description?: string }): Promise<Uom> => {

    const { data } = await apiClient.post('/uoms', payload);

    return data as Uom;

  },

  update: async (

    id: string,

    payload: { code?: string; label?: string; description?: string; isActive?: boolean },

  ): Promise<Uom> => {

    const { data } = await apiClient.patch(`/uoms/${id}`, payload);

    return data as Uom;

  },

  remove: async (id: string): Promise<void> => {

    await apiClient.delete(`/uoms/${id}`);

  },

};



export const expenseCategoryService = {

  getAll: async (includeInactive = false): Promise<ExpenseCategoryItem[]> => {

    const { data } = await apiClient.get('/expense-categories', {

      params: includeInactive ? { include_inactive: true } : undefined,

    });

    return data as ExpenseCategoryItem[];

  },

  create: async (payload: {

    code: string;

    label: string;

    description?: string;

  }): Promise<ExpenseCategoryItem> => {

    const { data } = await apiClient.post('/expense-categories', payload);

    return data as ExpenseCategoryItem;

  },

  update: async (

    id: string,

    payload: { code?: string; label?: string; description?: string; isActive?: boolean },

  ): Promise<ExpenseCategoryItem> => {

    const { data } = await apiClient.patch(`/expense-categories/${id}`, payload);

    return data as ExpenseCategoryItem;

  },

  remove: async (id: string): Promise<void> => {

    await apiClient.delete(`/expense-categories/${id}`);

  },

};



export const usersService = {

  getAll: async (): Promise<UserListItem[]> => {

    const { data } = await apiClient.get('/users');

    return data as UserListItem[];

  },

  getAssignable: async (): Promise<AssignableUserItem[]> => {

    if (useMock()) {

      return [

        { id: 'user-1', name: 'Admin User' },

        { id: 'user-2', name: 'Manager User' },

      ];

    }

    const { data } = await apiClient.get('/users/assignable');

    return data as AssignableUserItem[];

  },

  getMe: async (): Promise<UserListItem> => {

    const { data } = await apiClient.get('/users/me');

    return data as UserListItem;

  },

  getById: async (id: string): Promise<UserListItem> => {

    const { data } = await apiClient.get(`/users/${id}`);

    return data as UserListItem;

  },

  create: async (payload: { name: string; email: string; password: string; role: UserRole }): Promise<UserListItem> => {

    const { data } = await apiClient.post('/users', payload);

    return data as UserListItem;

  },

  update: async (id: string, payload: { name?: string; email?: string; password?: string; role?: UserRole; isActive?: boolean }): Promise<UserListItem> => {

    const { data } = await apiClient.patch(`/users/${id}`, payload);

    return data as UserListItem;

  },

  deactivate: async (id: string): Promise<void> => {

    await apiClient.delete(`/users/${id}`);

  },

  updateMe: async (payload: { name?: string; password?: string }): Promise<UserListItem> => {

    const { data } = await apiClient.patch('/users/me', payload);

    return data as UserListItem;

  },

};



export const discountService = {

  getAll: async (activeOnly = true): Promise<DiscountRule[]> => {

    if (useMock()) return mockApi.getDiscounts(activeOnly);

    const { data } = await apiClient.get('/discounts', { params: { activeOnly } });

    return data as DiscountRule[];

  },

  create: async (payload: Omit<DiscountRule, 'id' | 'createdAt' | 'updatedAt' | 'isActive'> & { isActive?: boolean }): Promise<DiscountRule> => {

    if (useMock()) return mockApi.createDiscount(payload);

    const { data } = await apiClient.post('/discounts', payload);

    return data as DiscountRule;

  },

  update: async (id: string, payload: Partial<DiscountRule>): Promise<DiscountRule> => {

    if (useMock()) return mockApi.updateDiscount(id, payload);

    const { data } = await apiClient.patch(`/discounts/${id}`, payload);

    return data as DiscountRule;

  },

  delete: async (id: string): Promise<void> => {

    if (useMock()) return mockApi.deleteDiscount(id);

    await apiClient.delete(`/discounts/${id}`);

  },

  evaluate: async (payload: {

    items: Array<{ productId: string; price: number; quantity: number; category?: string; sellUom?: string }>;

    couponCode?: string;

    excludedPromotions?: Array<{ ruleId: string; productId?: string; sellUom?: string }>;

  }): Promise<EvaluateDiscountResult> => {

    if (useMock()) return mockApi.evaluateDiscount(payload);

    const { data } = await apiClient.post('/discounts/evaluate', payload);

    return data as EvaluateDiscountResult;

  },

};



export const stockCountService = {

  getAll: async (params?: {

    page?: number;

    pageSize?: number;

    status?: string;

    countType?: string;

    search?: string;

    startDate?: string;

    endDate?: string;

  }): Promise<StockCountListResponse> => {

    const { data } = await apiClient.get('/stock-counts', { params });

    return data as StockCountListResponse;

  },

  getById: async (id: string): Promise<StockCount> => {

    const { data } = await apiClient.get(`/stock-counts/${id}`);

    return data as StockCount;

  },

  create: async (payload: StockCountCreatePayload): Promise<StockCount> => {

    const { data } = await apiClient.post('/stock-counts', {

      count_type: payload.countType,

      count_mode: payload.countMode,

      category_filter: payload.categoryFilter ?? '',

      product_ids: payload.productIds ?? [],

      notes: payload.notes ?? '',

      count_date: payload.countDate ?? '',

    });

    return data as StockCount;

  },

  countItem: async (id: string, productId: string, physicalQty: number): Promise<StockCount> => {

    const { data } = await apiClient.post(`/stock-counts/${id}/count-item`, {

      product_id: productId,

      physical_qty: physicalQty,

    });

    return data as StockCount;

  },

  countItemsBulk: async (

    id: string,

    items: Array<{ productId: string; physicalQty: number }>,

  ): Promise<StockCount> => {

    const { data } = await apiClient.post(

      `/stock-counts/${id}/count-items`,

      items.map((i) => ({ product_id: i.productId, physical_qty: i.physicalQty })),

    );

    return data as StockCount;

  },

  submit: async (id: string): Promise<StockCount> => {

    const { data } = await apiClient.post(`/stock-counts/${id}/submit`);

    return data as StockCount;

  },

  requestRecount: async (id: string, notes?: string): Promise<StockCount> => {

    const { data } = await apiClient.post(`/stock-counts/${id}/request-recount`, { notes: notes ?? '' });

    return data as StockCount;

  },

  recountItem: async (id: string, productId: string, recountQty: number): Promise<StockCount> => {

    const { data } = await apiClient.post(`/stock-counts/${id}/recount-item`, {

      product_id: productId,

      recount_qty: recountQty,

    });

    return data as StockCount;

  },

  setVarianceReason: async (

    id: string,

    productId: string,

    reason: string,

    reasonNote: string,

    finalQty?: number,

  ): Promise<StockCount> => {

    const { data } = await apiClient.post(`/stock-counts/${id}/variance-reason`, {

      product_id: productId,

      reason,

      reason_note: reasonNote,

      final_qty: finalQty ?? null,

    });

    return data as StockCount;

  },

  approve: async (
    id: string,
    notes?: string,
    discontinueUncounted = false,
  ): Promise<StockCount> => {

    const { data } = await apiClient.post(`/stock-counts/${id}/approve`, {
      notes: notes ?? '',
      discontinue_uncounted: discontinueUncounted,
    });

    return data as StockCount;

  },

  cancel: async (id: string, notes?: string): Promise<StockCount> => {

    const { data } = await apiClient.post(`/stock-counts/${id}/cancel`, { notes: notes ?? '' });

    return data as StockCount;

  },

};



export const reconciliationService = {

  getAll: async (params?: {

    page?: number;

    pageSize?: number;

    startDate?: string;

    endDate?: string;

  }): Promise<import('@/types').BankReconciliationListResponse> => {

    if (useMock()) return mockApi.getReconciliations(params);

    const { data } = await apiClient.get('/reconciliations', { params });

    return data;

  },

  getByDate: async (date: string): Promise<import('@/types').BankReconciliation | null> => {

    if (useMock()) return mockApi.getReconciliationByDate(date);

    try {

      const { data } = await apiClient.get(`/reconciliations/${date}`);

      return data;

    } catch {

      return null;

    }

  },

  getDayData: async (date: string): Promise<import('@/types').BankReconciliationDayData> => {

    if (useMock()) return mockApi.getReconciliationDayData(date);

    const { data } = await apiClient.get(`/reconciliations/${date}/day-data`);

    return data;

  },

  create: async (

    payload: import('@/types').BankReconciliationCreatePayload,

  ): Promise<import('@/types').BankReconciliation> => {

    if (useMock()) return mockApi.createReconciliation(payload);

    const { data } = await apiClient.post('/reconciliations', payload);

    return data;

  },

  update: async (

    date: string,

    payload: import('@/types').BankReconciliationCreatePayload,

  ): Promise<import('@/types').BankReconciliation> => {

    if (useMock()) return mockApi.updateReconciliation(date, payload);

    const { data } = await apiClient.put(`/reconciliations/${date}`, payload);

    return data;

  },

};



export const cashReconciliationService = {

  getAll: async (params?: {

    page?: number;

    pageSize?: number;

    startDate?: string;

    endDate?: string;

  }): Promise<import('@/types').CashReconciliationListResponse> => {

    const { data } = await apiClient.get('/cash-reconciliations', { params });

    return data;

  },

  getByDate: async (date: string): Promise<import('@/types').CashReconciliation | null> => {

    try {

      const { data } = await apiClient.get(`/cash-reconciliations/${date}`);

      return data;

    } catch {

      return null;

    }

  },

  getDayData: async (date: string): Promise<import('@/types').CashReconciliationDayData> => {

    const { data } = await apiClient.get(`/cash-reconciliations/${date}/day-data`);

    return data;

  },

  create: async (

    payload: import('@/types').CashReconciliationCreatePayload,

  ): Promise<import('@/types').CashReconciliation> => {

    const { data } = await apiClient.post('/cash-reconciliations', {

      date: payload.date,

      is_initial: payload.isInitial,

      opening_cash: payload.openingCash,

      today_other_cash_in: payload.todayOtherCashIn,

      actual_closing_cash: payload.actualClosingCash,

      notes: payload.notes,

      cash_count_mode: payload.cashCountMode,

      denominations: payload.denominations,

    });

    return data;

  },

  update: async (

    date: string,

    payload: import('@/types').CashReconciliationCreatePayload,

  ): Promise<import('@/types').CashReconciliation> => {

    const { data } = await apiClient.put(`/cash-reconciliations/${date}`, {

      date: payload.date,

      is_initial: payload.isInitial,

      opening_cash: payload.openingCash,

      today_other_cash_in: payload.todayOtherCashIn,

      actual_closing_cash: payload.actualClosingCash,

      notes: payload.notes,

      cash_count_mode: payload.cashCountMode,

      denominations: payload.denominations,

    });

    return data;

  },

};



export const auditLogService = {

  getAll: async (params?: AuditLogQueryParams): Promise<PaginatedResponse<AuditLog>> => {

    if (useMock()) return mockApi.getAuditLogs(params);

    const { data } = await apiClient.get('/audit-logs', { params });

    return data as PaginatedResponse<AuditLog>;

  },

  getById: async (id: string): Promise<AuditLog> => {

    if (useMock()) return mockApi.getAuditLog(id);

    const { data } = await apiClient.get(`/audit-logs/${id}`);

    return data as AuditLog;

  },

};



export const expenseService = {

  getAll: async (params?: ListQueryParams & { purchaseOrderId?: string }): Promise<PaginatedResponse<Expense>> => {

    if (useMock()) return mockApi.getExpenses(params);

    const { data } = await apiClient.get('/expenses', { params });

    return data;

  },

  getStats: async (params?: ListQueryParams): Promise<ExpenseStats> => {

    if (useMock()) return mockApi.getExpenseStats();

    const { data } = await apiClient.get('/expenses/summary', { params });

    return data as ExpenseStats;

  },

  getById: async (id: string): Promise<Expense> => {

    if (useMock()) return mockApi.getExpense(id);

    const { data } = await apiClient.get(`/expenses/${id}`);

    return data;

  },

  create: async (payload: ExpenseWritePayload): Promise<Expense> => {

    if (useMock()) return mockApi.createExpense(payload);

    const { data } = await apiClient.post('/expenses', payload);

    return data;

  },

  recordProductConsumption: async (payload: import('@/types').ProductConsumptionPayload): Promise<Expense> => {

    const { data } = await apiClient.post('/expenses/product-consumption', payload);

    return data;

  },

  update: async (id: string, payload: Partial<ExpenseWritePayload>): Promise<Expense> => {

    if (useMock()) return mockApi.updateExpense(id, payload);

    const { data } = await apiClient.patch(`/expenses/${id}`, payload);

    return data;

  },

  delete: async (id: string): Promise<void> => {

    if (useMock()) return mockApi.deleteExpense(id);

    await apiClient.delete(`/expenses/${id}`);

  },

};



export const walletService = {

  getBalances: async (): Promise<import('@/types').WalletBalances> => {

    const { data } = await apiClient.get('/wallets/balances');

    return data as import('@/types').WalletBalances;

  },

  getLedger: async (params?: {

    wallet?: string;

    dateFrom?: string;

    dateTo?: string;

    entryType?: string;

    referenceId?: string;

    limit?: number;

  }): Promise<import('@/types').WalletLedgerEntry[]> => {

    const { data } = await apiClient.get('/wallets/ledger', { params });

    return ensureArray(data) as import('@/types').WalletLedgerEntry[];

  },

  transfer: async (

    payload: import('@/types').WalletTransferPayload,

  ): Promise<import('@/types').WalletLedgerEntry[]> => {

    const { data } = await apiClient.post('/wallets/transfers', payload);

    return ensureArray(data) as import('@/types').WalletLedgerEntry[];

  },

  adjust: async (

    payload: import('@/types').WalletAdjustmentPayload,

  ): Promise<import('@/types').WalletLedgerEntry> => {

    const { data } = await apiClient.post('/wallets/adjustments', payload);

    return data as import('@/types').WalletLedgerEntry;

  },

  cutover: async (

    payload: import('@/types').WalletCutoverPayload,

  ): Promise<import('@/types').WalletCutoverResult> => {

    const { data } = await apiClient.post('/wallets/cutover', payload);

    return data as import('@/types').WalletCutoverResult;

  },

};


export * from './attendanceService';
export * from './checklistService';
