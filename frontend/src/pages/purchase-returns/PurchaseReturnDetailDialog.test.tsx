import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PurchaseReturnDetailDialog } from './PurchaseReturnDetailDialog';
import {
  buildPurchaseReturnBillHtml,
  downloadPurchaseReturnPdf,
  printPurchaseReturnBill,
} from '@/utils/purchaseReturnPrint';
import type { PurchaseReturn } from '@/types';

vi.mock('@/hooks/useSettings', () => ({
  useStoreSettings: () => ({
    data: {
      storeName: 'KoMart Pokhara',
      address: 'Lakeside Road 6, Pokhara',
      phone: '061-555123',
      pan: '601234567',
      receiptHeader: 'Imported Groceries & Essentials',
    },
  }),
}));

vi.mock('@/utils/purchaseReturnPrint', async () => {
  const actual = await vi.importActual<typeof import('@/utils/purchaseReturnPrint')>(
    '@/utils/purchaseReturnPrint',
  );
  return {
    ...actual,
    printPurchaseReturnBill: vi.fn(() => ({ ok: true, method: 'popup' })),
    downloadPurchaseReturnPdf: vi.fn(),
  };
});

const sampleReturn: PurchaseReturn = {
  id: 'pr-1',
  returnNumber: 'PR-2026-0042',
  returnMode: 'po_linked',
  purchaseOrderId: 'po-1',
  orderNumber: 'PO-2026-0010',
  supplierId: 'sup-1',
  supplierName: 'Himalayan Distributors',
  items: [
    {
      productId: 'p-1',
      productName: 'Matcha Green Tea 100g',
      returnQty: 2,
      unitCost: 450,
      lineTotal: 900,
      baseUom: 'pcs',
    },
    {
      productId: 'p-2',
      productName: 'Ramen Noodles Pack',
      returnQty: 5,
      unitCost: 120,
      lineTotal: 600,
      baseUom: 'pcs',
    },
  ],
  totalAmount: 1500,
  amountReceived: 500,
  amountOutstanding: 1000,
  writeOffAmount: 0,
  remarks: 'Damaged outer carton',
  reason: 'damaged',
  settlementType: 'refund',
  status: 'requested',
  paymentMethod: 'cash',
  returnDate: '2026-12-01',
  createdBy: 'Admin User',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  payments: [
    {
      id: 'pay-1',
      date: '2026-12-01',
      amount: 500,
      wallet: 'cash',
    },
  ],
};

describe('PurchaseReturnDetailDialog', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  const cleanup = () => {
    act(() => {
      root.unmount();
    });
    container.remove();
  };

  it('renders shop header with PAN, bill metadata, line # column, and totals', () => {
    act(() => {
      root.render(
        <PurchaseReturnDetailDialog
          detail={sampleReturn}
          onClose={vi.fn()}
          onRecordPayment={vi.fn()}
          onOpenAccounts={vi.fn()}
          onOpenPo={vi.fn()}
          onOpenSupplier={vi.fn()}
        />,
      );
    });

    const dialogText = document.body.textContent ?? '';
    expect(dialogText).toContain('KoMart Pokhara');
    expect(dialogText).toContain('Imported Groceries & Essentials');
    expect(dialogText).toContain('Lakeside Road 6, Pokhara');
    expect(dialogText).toContain('Phone: 061-555123');
    expect(dialogText).toContain('PAN: 601234567');
    expect(dialogText).toContain('Purchase Return / Debit Note');
    expect(dialogText).toContain('PR-2026-0042');
    expect(dialogText).toContain('Himalayan Distributors');
    expect(dialogText).toContain('PO-2026-0010');

    const headers = Array.from(document.body.querySelectorAll('thead th')).map(
      (th) => th.textContent?.trim(),
    );
    expect(headers).toContain('Line #');
    expect(headers).toContain('Product');
    expect(headers).toContain('Qty');
    expect(headers).toContain('Rate');
    expect(headers).toContain('Line Total');

    const firstRowCells = Array.from(
      document.body.querySelectorAll('tbody tr:first-child td'),
    ).map((td) => td.textContent?.trim());
    expect(firstRowCells[0]).toBe('1');
    expect(firstRowCells[1]).toContain('Matcha Green Tea 100g');

    expect(dialogText).toContain('2 lines');
    expect(dialogText).toContain('Total qty: 7');
    expect(dialogText).toContain('Total Return Amount');
    expect(dialogText).toContain('Amount Received');
    expect(dialogText).toContain('Balance Due');

    const buttons = Array.from(document.body.querySelectorAll('button'));
    const printBtn = buttons.find((b) => b.textContent?.includes('Print Receipt'));
    const pdfBtn = buttons.find((b) => b.textContent?.includes('Save as PDF'));
    expect(printBtn).toBeTruthy();
    expect(pdfBtn).toBeTruthy();

    act(() => {
      printBtn?.click();
      pdfBtn?.click();
    });
    expect(printPurchaseReturnBill).toHaveBeenCalledWith(
      sampleReturn,
      expect.objectContaining({ storeName: 'KoMart Pokhara', address: 'Lakeside Road 6, Pokhara' }),
    );
    expect(downloadPurchaseReturnPdf).toHaveBeenCalledWith(
      sampleReturn,
      expect.objectContaining({ storeName: 'KoMart Pokhara', address: 'Lakeside Road 6, Pokhara' }),
    );

    cleanup();
  });

  it('builds standalone print HTML with only relevant bill info', () => {
    const html = buildPurchaseReturnBillHtml(sampleReturn, {
      storeName: 'KoMart Pokhara',
      address: 'Lakeside Road 6, Pokhara',
      phone: '061-555123',
      pan: '601234567',
      receiptHeader: 'Imported Groceries & Essentials',
    });

    expect(html).toContain('KoMart Pokhara');
    expect(html).toContain('Lakeside Road 6, Pokhara');
    expect(html).toContain('PAN: 601234567');
    expect(html).toContain('Line #');
    expect(html).toContain('Matcha Green Tea 100g');
    expect(html).toContain('Total Return Amount');
    expect(html).not.toContain('Record payment');
    expect(html).not.toContain('Open PO');
  });
});
