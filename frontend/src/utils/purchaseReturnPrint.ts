/**
 * Purchase Return Bill printing & A4 PDF export utilities.
 */

import { jsPDF } from 'jspdf';
import { APP_NAME } from '@/constants';
import { formatCurrency } from '@/utils';
import { escapeHtml, printHtmlDocument, type PrintResult } from '@/utils/receiptPrint';
import type {
  PurchaseReturn,
  PurchaseReturnMode,
  PurchaseReturnSettlement,
  StoreSettings,
} from '@/types';

const MODE_LABELS: Record<PurchaseReturnMode, string> = {
  po_linked: 'PO-linked',
  supplier: 'Supplier',
};

const SETTLEMENT_LABELS: Record<PurchaseReturnSettlement, string> = {
  refund: 'Refund',
  reduce_payable: 'Reduce payable',
  stock_only: 'Stock only',
};

export type PurchaseReturnShopInfo = Partial<
  Pick<StoreSettings, 'storeName' | 'address' | 'phone' | 'pan' | 'receiptHeader'>
>;

function resolveBillData(detail: PurchaseReturn, shop?: PurchaseReturnShopInfo) {
  const storeName = shop?.storeName?.trim() || APP_NAME;
  const address = shop?.address?.trim() || '';
  const phone = shop?.phone?.trim() || '';
  const pan = shop?.pan?.trim() || '—';
  const headerLines =
    shop?.receiptHeader?.split('\n').map((l) => l.trim()).filter(Boolean) ?? [];

  const isRequested = detail.status === 'requested';
  const isRefund = detail.settlementType === 'refund';
  const received = detail.amountReceived ?? 0;
  const writeOff = detail.writeOffAmount ?? 0;
  const outstanding =
    detail.amountOutstanding ??
    Math.max(0, detail.totalAmount - received - writeOff);

  const totalQty = detail.items.reduce((sum, item) => sum + item.returnQty, 0);
  const itemsSubtotal = detail.items.reduce((sum, item) => sum + item.lineTotal, 0);

  return {
    storeName,
    address,
    phone,
    pan,
    headerLines,
    isRequested,
    isRefund,
    received,
    writeOff,
    outstanding,
    showReceived: isRefund,
    showWriteOff: writeOff > 0,
    showOutstanding: isRefund && (isRequested || outstanding > 0),
    reasonLabel: (detail.reason || 'other').replace(/_/g, ' '),
    modeLabel: MODE_LABELS[detail.returnMode] ?? detail.returnMode,
    settlementLabel: SETTLEMENT_LABELS[detail.settlementType] ?? detail.settlementType,
    totalQty,
    itemsSubtotal,
  };
}

/** Build standalone printable HTML containing only the Purchase Return Bill. */
export function buildPurchaseReturnBillHtml(
  detail: PurchaseReturn,
  shop?: PurchaseReturnShopInfo,
): string {
  const data = resolveBillData(detail, shop);

  const itemsRowsHtml = detail.items
    .map(
      (item, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>${escapeHtml(item.productName)}</td>
        <td class="right num">${item.returnQty}${item.baseUom ? ` ${escapeHtml(item.baseUom)}` : ''}</td>
        <td class="right num">${escapeHtml(formatCurrency(item.unitCost))}${item.baseUom ? ` / ${escapeHtml(item.baseUom)}` : ''}</td>
        <td class="right bold num">${escapeHtml(formatCurrency(item.lineTotal))}</td>
      </tr>`,
    )
    .join('');

  const paymentsHtml =
    (detail.payments?.length ?? 0) > 0
      ? `
      <div class="section">
        <div class="section-title">Payments Received</div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Wallet</th>
              <th class="right">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${detail.payments!
              .map(
                (p) => `
              <tr>
                <td>${escapeHtml(p.date)}</td>
                <td style="text-transform:capitalize">${escapeHtml(p.wallet)}</td>
                <td class="right bold num">${escapeHtml(formatCurrency(p.amount))}</td>
              </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>`
      : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>Purchase Return Bill - ${escapeHtml(detail.returnNumber)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
      color: #111;
      margin: 0;
      padding: 20px;
      font-size: 12px;
      line-height: 1.5;
    }
    .header { text-align: center; padding-bottom: 12px; border-bottom: 1px solid #ccc; }
    .store-name { font-size: 22px; font-weight: 800; letter-spacing: 0.5px; margin: 0; }
    .sub { color: #444; font-size: 12px; margin-top: 2px; }
    .pan { font-weight: 700; font-size: 12px; margin-top: 4px; }
    .banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #f5f5f5;
      padding: 8px 12px;
      border-bottom: 1px solid #ccc;
      font-weight: 700;
      letter-spacing: 0.8px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      padding: 12px 0;
      border-bottom: 1px solid #ccc;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 2px 0;
    }
    .meta-label { color: #555; }
    .meta-val { font-weight: 500; text-align: right; }
    .bold { font-weight: 700; }
    .num { font-variant-numeric: tabular-nums; }
    .section { padding-top: 14px; }
    .section-title { font-size: 13px; font-weight: 700; margin-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; }
    th, td {
      padding: 7px 8px;
      border-bottom: 1px solid #e0e0e0;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f5f5f5;
      font-weight: 700;
      border-top: 1px solid #ccc;
      border-bottom: 1px solid #ccc;
    }
    .right { text-align: right; }
    .totals-wrap {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-top: 12px;
      gap: 20px;
    }
    .totals-box { min-width: 260px; margin-left: auto; }
    .total-row {
      display: flex;
      justify-content: space-between;
      gap: 24px;
      padding: 3px 0;
    }
    .total-row.grand {
      font-size: 14px;
      font-weight: 700;
      border-top: 1px solid #999;
      padding-top: 6px;
      margin-top: 4px;
    }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="store-name">${escapeHtml(data.storeName)}</div>
    ${data.address ? `<div class="sub">${escapeHtml(data.address)}</div>` : ''}
    ${data.headerLines.map((l) => `<div class="sub">${escapeHtml(l)}</div>`).join('')}
    ${data.phone ? `<div class="sub">Phone: ${escapeHtml(data.phone)}</div>` : ''}
    <div class="pan">PAN: ${escapeHtml(data.pan)}</div>
  </div>

  <div class="banner">
    <span>PURCHASE RETURN / DEBIT NOTE</span>
    <span class="num">${escapeHtml(detail.returnNumber)}</span>
  </div>

  <div class="meta-grid">
    <div>
      <div class="meta-row"><span class="meta-label">Supplier</span><span class="meta-val bold">${escapeHtml(detail.supplierName || '—')}</span></div>
      ${detail.orderNumber ? `<div class="meta-row"><span class="meta-label">Purchase order</span><span class="meta-val">${escapeHtml(detail.orderNumber)}</span></div>` : ''}
      <div class="meta-row"><span class="meta-label">Return mode</span><span class="meta-val">${escapeHtml(data.modeLabel)}</span></div>
      <div class="meta-row"><span class="meta-label">Reason</span><span class="meta-val">${escapeHtml(data.reasonLabel)}</span></div>
    </div>
    <div>
      <div class="meta-row"><span class="meta-label">Bill / Return no.</span><span class="meta-val bold num">${escapeHtml(detail.returnNumber)}</span></div>
      <div class="meta-row"><span class="meta-label">Return date</span><span class="meta-val">${escapeHtml(detail.returnDate || '—')}</span></div>
      <div class="meta-row"><span class="meta-label">Settlement</span><span class="meta-val">${escapeHtml(data.settlementLabel)}</span></div>
      <div class="meta-row"><span class="meta-label">Created by</span><span class="meta-val">${escapeHtml(detail.createdBy || '—')}</span></div>
    </div>
  </div>

  ${
    detail.remarks || detail.writeOffReason
      ? `<div style="padding:8px 0;border-bottom:1px solid #ccc;">
          ${detail.remarks ? `<div class="meta-row"><span class="meta-label">Remarks</span><span class="meta-val">${escapeHtml(detail.remarks)}</span></div>` : ''}
          ${detail.writeOffReason ? `<div class="meta-row"><span class="meta-label">Write-off note</span><span class="meta-val">${escapeHtml(detail.writeOffReason)}</span></div>` : ''}
        </div>`
      : ''
  }

  <div class="section">
    <div class="section-title">Returned Items</div>
    <table>
      <thead>
        <tr>
          <th style="width:52px">Line #</th>
          <th>Product</th>
          <th class="right">Qty</th>
          <th class="right">Rate</th>
          <th class="right">Line Total</th>
        </tr>
      </thead>
      <tbody>
        ${itemsRowsHtml}
      </tbody>
    </table>

    <div class="totals-wrap">
      <div class="meta-label">${detail.items.length} line${detail.items.length === 1 ? '' : 's'} · Total qty: <span class="bold" style="color:#111">${data.totalQty}</span></div>
      <div class="totals-box">
        ${
          Math.abs(data.itemsSubtotal - detail.totalAmount) > 0.005
            ? `<div class="total-row"><span class="meta-label">Items Subtotal</span><span class="num">${escapeHtml(formatCurrency(data.itemsSubtotal))}</span></div>`
            : ''
        }
        <div class="total-row grand">
          <span>Total Return Amount</span>
          <span class="num">${escapeHtml(formatCurrency(detail.totalAmount))}</span>
        </div>
        ${
          data.showReceived
            ? `<div class="total-row"><span class="meta-label">Amount Received</span><span class="num">${escapeHtml(formatCurrency(data.received))}</span></div>`
            : ''
        }
        ${
          data.showWriteOff
            ? `<div class="total-row"><span class="meta-label">Written Off</span><span class="num">${escapeHtml(formatCurrency(data.writeOff))}</span></div>`
            : ''
        }
        ${
          data.showOutstanding
            ? `<div class="total-row grand"><span>Balance Due</span><span class="num">${escapeHtml(formatCurrency(data.outstanding))}</span></div>`
            : ''
        }
      </div>
    </div>
  </div>

  ${paymentsHtml}
</body>
</html>`;
}

/** Open browser print dialog for the Purchase Return Bill only. */
export function printPurchaseReturnBill(
  detail: PurchaseReturn,
  shop?: PurchaseReturnShopInfo,
): PrintResult {
  return printHtmlDocument(buildPurchaseReturnBillHtml(detail, shop), {
    width: 860,
    height: 900,
    iframeTitle: `Purchase Return Bill - ${detail.returnNumber}`,
  });
}

/** Generate and download an A4 PDF for the Purchase Return Bill. */
export function downloadPurchaseReturnPdf(
  detail: PurchaseReturn,
  shop?: PurchaseReturnShopInfo,
): void {
  const data = resolveBillData(detail, shop);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

  const pageWidth = 210;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const rightX = pageWidth - margin;
  let y = 16;

  const ensureSpace = (needed = 10) => {
    if (y + needed > 280) {
      doc.addPage();
      y = 16;
    }
  };

  // Shop Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(data.storeName, pageWidth / 2, y, { align: 'center' });
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  if (data.address) {
    doc.text(data.address, pageWidth / 2, y, { align: 'center' });
    y += 4.5;
  }
  for (const line of data.headerLines) {
    doc.text(line, pageWidth / 2, y, { align: 'center' });
    y += 4.5;
  }
  if (data.phone) {
    doc.text(`Phone: ${data.phone}`, pageWidth / 2, y, { align: 'center' });
    y += 4.5;
  }
  doc.setFont('helvetica', 'bold');
  doc.text(`PAN: ${data.pan}`, pageWidth / 2, y, { align: 'center' });
  y += 5;

  doc.setDrawColor(180);
  doc.line(margin, y, rightX, y);
  y += 6;

  // Banner
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('PURCHASE RETURN / DEBIT NOTE', margin, y);
  doc.text(detail.returnNumber, rightX, y, { align: 'right' });
  y += 4;
  doc.line(margin, y, rightX, y);
  y += 6;

  // 2-Column Metadata
  const leftColX = margin;
  const rightColX = pageWidth / 2 + 4;
  const colWidth = contentWidth / 2 - 4;
  const leftRows: Array<[string, string, boolean?]> = [
    ['Supplier', detail.supplierName || '—', true],
    ...(detail.orderNumber ? [['Purchase order', detail.orderNumber] as [string, string]] : []),
    ['Return mode', data.modeLabel],
    ['Reason', data.reasonLabel],
  ];
  const rightRows: Array<[string, string, boolean?]> = [
    ['Bill / Return no.', detail.returnNumber, true],
    ['Return date', detail.returnDate || '—'],
    ['Settlement', data.settlementLabel],
    ['Created by', detail.createdBy || '—'],
  ];

  doc.setFontSize(9.5);
  const metaRowsCount = Math.max(leftRows.length, rightRows.length);
  for (let i = 0; i < metaRowsCount; i++) {
    const l = leftRows[i];
    const r = rightRows[i];
    if (l) {
      doc.setFont('helvetica', 'normal');
      doc.text(l[0], leftColX, y);
      doc.setFont('helvetica', l[2] ? 'bold' : 'normal');
      doc.text(l[1], leftColX + colWidth, y, { align: 'right' });
    }
    if (r) {
      doc.setFont('helvetica', 'normal');
      doc.text(r[0], rightColX, y);
      doc.setFont('helvetica', r[2] ? 'bold' : 'normal');
      doc.text(r[1], rightX, y, { align: 'right' });
    }
    y += 5;
  }

  if (detail.remarks) {
    doc.setFont('helvetica', 'normal');
    doc.text(`Remarks: ${detail.remarks}`, margin, y);
    y += 5;
  }
  if (detail.writeOffReason) {
    doc.setFont('helvetica', 'normal');
    doc.text(`Write-off note: ${detail.writeOffReason}`, margin, y);
    y += 5;
  }

  y += 2;
  doc.line(margin, y, rightX, y);
  y += 6;

  // Returned Items Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Returned Items', margin, y);
  y += 5;

  const colLineX = margin;
  const colProdX = margin + 14;
  const colQtyX = margin + 114;
  const colRateX = margin + 148;
  const colTotalX = rightX;

  doc.setFontSize(9);
  doc.setFillColor(245, 245, 245);
  doc.rect(margin, y - 4, contentWidth, 6.5, 'F');
  doc.text('Line #', colLineX + 1, y);
  doc.text('Product', colProdX, y);
  doc.text('Qty', colQtyX, y, { align: 'right' });
  doc.text('Rate', colRateX, y, { align: 'right' });
  doc.text('Line Total', colTotalX - 1, y, { align: 'right' });
  y += 5.5;

  doc.setFont('helvetica', 'normal');
  detail.items.forEach((item, idx) => {
    const productLines = doc.splitTextToSize(item.productName, 72) as string[];
    ensureSpace(productLines.length * 4.5 + 4);

    doc.text(String(idx + 1), colLineX + 1, y);
    doc.text(productLines[0] ?? '', colProdX, y);
    doc.text(
      `${item.returnQty}${item.baseUom ? ` ${item.baseUom}` : ''}`,
      colQtyX,
      y,
      { align: 'right' },
    );
    doc.text(
      `${formatCurrency(item.unitCost)}${item.baseUom ? ` / ${item.baseUom}` : ''}`,
      colRateX,
      y,
      { align: 'right' },
    );
    doc.setFont('helvetica', 'bold');
    doc.text(formatCurrency(item.lineTotal), colTotalX - 1, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');

    y += 4.5;
    for (let i = 1; i < productLines.length; i++) {
      doc.text(productLines[i], colProdX, y);
      y += 4.5;
    }
    y += 1.5;
  });

  doc.line(margin, y, rightX, y);
  y += 6;

  // Totals
  ensureSpace(26);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `${detail.items.length} line${detail.items.length === 1 ? '' : 's'} · Total qty: ${data.totalQty}`,
    margin,
    y,
  );

  const totalsLabelX = margin + 105;
  if (Math.abs(data.itemsSubtotal - detail.totalAmount) > 0.005) {
    doc.text('Items Subtotal', totalsLabelX, y);
    doc.text(formatCurrency(data.itemsSubtotal), rightX, y, { align: 'right' });
    y += 5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Total Return Amount', totalsLabelX, y);
  doc.text(formatCurrency(detail.totalAmount), rightX, y, { align: 'right' });
  y += 5.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  if (data.showReceived) {
    doc.text('Amount Received', totalsLabelX, y);
    doc.text(formatCurrency(data.received), rightX, y, { align: 'right' });
    y += 5;
  }
  if (data.showWriteOff) {
    doc.text('Written Off', totalsLabelX, y);
    doc.text(formatCurrency(data.writeOff), rightX, y, { align: 'right' });
    y += 5;
  }
  if (data.showOutstanding) {
    doc.setFont('helvetica', 'bold');
    doc.text('Balance Due', totalsLabelX, y);
    doc.text(formatCurrency(data.outstanding), rightX, y, { align: 'right' });
    y += 5;
  }

  // Payments Received
  if ((detail.payments?.length ?? 0) > 0) {
    y += 4;
    ensureSpace(18);
    doc.line(margin, y, rightX, y);
    y += 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Payments Received', margin, y);
    y += 5;

    doc.setFontSize(9);
    doc.text('Date', margin, y);
    doc.text('Wallet', margin + 55, y);
    doc.text('Amount', rightX, y, { align: 'right' });
    y += 5;

    doc.setFont('helvetica', 'normal');
    for (const p of detail.payments!) {
      ensureSpace(6);
      doc.text(p.date, margin, y);
      doc.text(p.wallet, margin + 55, y);
      doc.text(formatCurrency(p.amount), rightX, y, { align: 'right' });
      y += 4.5;
    }
  }

  doc.save(`${detail.returnNumber}.pdf`);
}
