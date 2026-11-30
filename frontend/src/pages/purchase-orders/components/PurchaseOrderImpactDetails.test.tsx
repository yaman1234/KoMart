import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PurchaseOrderImpactDetails } from './PurchaseOrderImpactDetails';
import { expenseService, inventoryService, walletService } from '@/services';
import type { InventoryItem, PurchaseOrder } from '@/types';

vi.mock('@/services', () => ({
  expenseService: { getAll: vi.fn() },
  inventoryService: { getItem: vi.fn() },
  walletService: { getLedger: vi.fn() },
}));

vi.mock('@/hooks/useFormatDate', () => ({
  useFormatDate: () => (value: string) => value,
}));

const purchaseOrder = {
  id: 'po-impact-1',
  orderNumber: 'PO-IMPACT-001',
  items: [{ productId: 'product-1', receivedQuantity: 4 }],
} as PurchaseOrder;

describe('PurchaseOrderImpactDetails', () => {
  let container: HTMLDivElement;
  let root: Root;
  let client: QueryClient;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    vi.mocked(expenseService.getAll).mockResolvedValue({
      data: [{
        id: 'expense-1',
        title: 'PO payment PO-IMPACT-001',
        date: '2026-04-10',
        amount: 500,
        paidTo: 'Seoul Foods',
        paymentMethod: 'cash',
      }],
    } as never);
    vi.mocked(inventoryService.getItem).mockResolvedValue({
      id: 'product-1',
      name: 'Shin Ramyun',
      batches: [{
        id: 'batch-1',
        productId: 'product-1',
        batchNumber: 'B-001',
        quantity: 4,
        receivedQuantity: 4,
        unitCost: 125,
        purchaseOrderId: purchaseOrder.id,
        receivedAt: '2026-04-10',
      }],
    } as InventoryItem);
    vi.mocked(walletService.getLedger).mockResolvedValue([{
      id: 'ledger-1',
      date: '2026-04-10',
      wallet: 'cash',
      direction: 'out',
      amount: 500,
      entryType: 'expense',
      remarks: 'Supplier payment',
      referenceType: 'expense',
      referenceId: 'expense-1',
    }]);
  });

  afterEach(() => {
    act(() => root.unmount());
    client.clear();
    container.remove();
    vi.clearAllMocks();
  });

  it('shows linked expense, wallet ledger, and inventory batch records', async () => {
    vi.mocked(inventoryService.getItem).mockResolvedValue({
      id: 'product-1',
      name: 'Shin Ramyun',
      batches: [
        {
          id: 'batch-10',
          productId: 'product-1',
          batchNumber: 'Batch 10',
          quantity: 1,
          receivedQuantity: 1,
          unitCost: 125,
          purchaseOrderId: purchaseOrder.id,
          receivedAt: '2026-04-10',
        },
        {
          id: 'batch-2',
          productId: 'product-1',
          batchNumber: 'Batch 2',
          quantity: 3,
          receivedQuantity: 3,
          unitCost: 125,
          purchaseOrderId: purchaseOrder.id,
          receivedAt: '2026-04-10',
        },
      ],
    } as InventoryItem);
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <PurchaseOrderImpactDetails purchaseOrder={purchaseOrder} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });

    expect(expenseService.getAll).toHaveBeenCalled();
    expect(container.textContent).not.toContain('PO payment PO-IMPACT-001');
    const expandButton = container.querySelector<HTMLButtonElement>(
      '[aria-label="Expand associated records"]',
    );
    expect(expandButton).not.toBeNull();
    await act(async () => expandButton?.click());
    expect(container.textContent).toContain('PO payment PO-IMPACT-001');
    const collapseButton = container.querySelector<HTMLButtonElement>(
      '[aria-label="Collapse associated records"]',
    );
    expect(collapseButton).not.toBeNull();
    await act(async () => collapseButton?.click());
    expect(container.textContent).toContain('Associated Records');
    const reopenButton = container.querySelector<HTMLButtonElement>(
      '[aria-label="Expand associated records"]',
    );
    expect(reopenButton).not.toBeNull();
    await act(async () => reopenButton?.click());

    await act(async () => {
      Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('Wallet Ledger'))?.click();
    });
    expect(container.textContent).toContain('Supplier payment');

    await act(async () => {
      Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('Inventory Batches'))?.click();
    });
    expect(container.textContent).toContain('Shin Ramyun');
    expect(container.textContent).toContain('Batch 2');
    expect(container.textContent).toContain('Batch 10');
    const batchButton = Array.from(container.querySelectorAll<HTMLElement>('.MuiTableSortLabel-root'))
      .find((element) => element.textContent?.trim() === 'Batch');
    expect(batchButton).not.toBeNull();
    const rowBatchLabels = () => Array.from(container.querySelectorAll('tbody tr'))
      .map((row) => row.querySelectorAll('td')[1]?.textContent);
    expect(rowBatchLabels()).toEqual(['Batch 2', 'Batch 10']);
    await act(async () => batchButton?.click());
    expect(rowBatchLabels()).toEqual(['Batch 10', 'Batch 2']);
  });
});
