import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import PrintIcon from '@mui/icons-material/Print';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import { APP_NAME } from '@/constants';
import { useStoreSettings } from '@/hooks/useSettings';
import { formatCurrency } from '@/utils';
import {
  downloadPurchaseReturnPdf,
  printPurchaseReturnBill,
} from '@/utils/purchaseReturnPrint';
import { showApiError, showError, showSuccess } from '@/utils/toast';
import type { PurchaseReturn, PurchaseReturnMode, PurchaseReturnSettlement } from '@/types';

const MODE_LABELS: Record<PurchaseReturnMode, string> = {
  po_linked: 'PO-linked',
  supplier: 'Supplier',
};

const SETTLEMENT_LABELS: Record<PurchaseReturnSettlement, string> = {
  refund: 'Refund',
  reduce_payable: 'Reduce payable',
  stock_only: 'Stock only',
};

const STATUS_LABELS: Record<string, string> = {
  requested: 'Requested',
  closed: 'Closed',
  confirmed: 'Closed',
};

interface PurchaseReturnDetailDialogProps {
  detail: PurchaseReturn | null;
  onClose: () => void;
  onRecordPayment: (row: PurchaseReturn) => void;
  onOpenAccounts: (row: PurchaseReturn) => void;
  onOpenPo: (row: PurchaseReturn) => void;
  onOpenSupplier: (row: PurchaseReturn) => void;
}

function BillMetaRow({
  label,
  value,
  bold,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.35 }}>
      <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography
        variant="body2"
        sx={{
          fontWeight: bold ? 700 : 500,
          textAlign: 'right',
          fontVariantNumeric: bold ? 'tabular-nums' : undefined,
        }}
      >
        {value}
      </Typography>
    </Box>
  );
}

function TotalRow({
  label,
  value,
  emphasize,
  tone = 'default',
}: {
  label: string;
  value: string;
  emphasize?: boolean;
  tone?: 'default' | 'warning' | 'success' | 'muted';
}) {
  const color =
    tone === 'warning'
      ? 'warning.main'
      : tone === 'success'
        ? 'success.main'
        : tone === 'muted'
          ? 'text.secondary'
          : 'text.primary';

  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: 3,
        py: 0.4,
      }}
    >
      <Typography
        variant={emphasize ? 'subtitle2' : 'body2'}
        color={emphasize ? 'text.primary' : 'text.secondary'}
        sx={{ fontWeight: emphasize ? 700 : 500 }}
      >
        {label}
      </Typography>
      <Typography
        variant={emphasize ? 'subtitle1' : 'body2'}
        sx={{
          fontWeight: emphasize ? 700 : 600,
          color,
          fontVariantNumeric: 'tabular-nums',
          textAlign: 'right',
        }}
      >
        {value}
      </Typography>
    </Box>
  );
}

export function PurchaseReturnDetailDialog({
  detail,
  onClose,
  onRecordPayment,
  onOpenAccounts,
  onOpenPo,
  onOpenSupplier,
}: PurchaseReturnDetailDialogProps) {
  const { data: storeSettings } = useStoreSettings();

  if (!detail) return null;

  const status = detail.status;
  const isRequested = status === 'requested';
  const isRefund = detail.settlementType === 'refund';
  const received = detail.amountReceived ?? 0;
  const writeOff = detail.writeOffAmount ?? 0;
  const outstanding =
    detail.amountOutstanding ??
    Math.max(0, detail.totalAmount - received - writeOff);
  const canRecordPayment = isRequested && isRefund;
  const reasonLabel = (detail.reason || 'other').replace(/_/g, ' ');

  const showWriteOff = writeOff > 0;
  const showOutstanding = isRefund && (isRequested || outstanding > 0);
  const showReceived = isRefund;

  const storeName = storeSettings?.storeName?.trim() || APP_NAME;
  const headerLines =
    storeSettings?.receiptHeader?.split('\n').map((l) => l.trim()).filter(Boolean) ?? [];
  const address = storeSettings?.address?.trim();
  const phone = storeSettings?.phone?.trim();
  const pan = storeSettings?.pan?.trim();

  const totalQty = detail.items.reduce((sum, item) => sum + item.returnQty, 0);
  const itemsSubtotal = detail.items.reduce((sum, item) => sum + item.lineTotal, 0);

  const handlePrint = () => {
    const result = printPurchaseReturnBill(detail, storeSettings);
    if (!result.ok) {
      showError(result.message ?? 'Print blocked. Allow pop-ups or use Save as PDF.');
    }
  };

  const handleSavePdf = () => {
    try {
      downloadPurchaseReturnPdf(detail, storeSettings);
      showSuccess('PDF downloaded.');
    } catch (err) {
      showApiError(err, 'Failed to generate PDF.');
    }
  };

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1.5,
          py: 1.5,
          px: 3,
        }}
      >
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <Typography variant="subtitle1" component="span" sx={{ fontWeight: 700, mr: 0.5 }}>
            Purchase Return Bill
          </Typography>
          <Chip
            size="small"
            label={STATUS_LABELS[status] ?? status}
            color={isRequested ? 'warning' : 'success'}
            variant="outlined"
          />
          <Chip
            size="small"
            label={SETTLEMENT_LABELS[detail.settlementType] ?? detail.settlementType}
            variant="outlined"
          />
          <Chip
            size="small"
            label={MODE_LABELS[detail.returnMode] ?? detail.returnMode}
            color={detail.returnMode === 'po_linked' ? 'primary' : 'default'}
            variant="outlined"
          />
        </Stack>
        <IconButton aria-label="Close" onClick={onClose} size="small">
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <DialogContent dividers sx={{ p: 0 }}>
        {/* Shop Header + PAN */}
        <Box sx={{ px: 3, pt: 2.5, pb: 2, textAlign: 'center', bgcolor: 'background.paper' }}>
          <Typography
            variant="h5"
            sx={{ fontWeight: 800, letterSpacing: 0.5, fontSize: { xs: '1.35rem', sm: '1.55rem' } }}
          >
            {storeName}
          </Typography>
          {address ? (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
              {address}
            </Typography>
          ) : null}
          {headerLines.map((line) => (
            <Typography key={line} variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {line}
            </Typography>
          ))}
          {phone ? (
            <Typography variant="body2" color="text.secondary">
              Phone: {phone}
            </Typography>
          ) : null}
          <Typography variant="body2" sx={{ fontWeight: 600, mt: 0.25 }}>
            PAN: {pan || '—'}
          </Typography>
        </Box>

        <Divider />

        {/* Bill Title Banner */}
        <Box
          sx={{
            px: 3,
            py: 1,
            bgcolor: 'action.hover',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 1,
          }}
        >
          <Typography
            variant="overline"
            sx={{ fontWeight: 700, letterSpacing: 1.5, lineHeight: 1.4 }}
          >
            Purchase Return / Debit Note
          </Typography>
          <Typography
            variant="subtitle2"
            sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
          >
            {detail.returnNumber}
          </Typography>
        </Box>

        <Divider />

        {/* Bill Metadata (Supplier & Bill Info) */}
        <Box
          sx={{
            px: 3,
            py: 2,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
            gap: { xs: 1.5, sm: 4 },
          }}
        >
          <Box>
            <BillMetaRow label="Supplier" value={detail.supplierName || '—'} bold />
            {detail.orderNumber ? (
              <BillMetaRow label="Purchase order" value={detail.orderNumber} />
            ) : null}
            <BillMetaRow
              label="Return mode"
              value={MODE_LABELS[detail.returnMode] ?? detail.returnMode}
            />
            <BillMetaRow label="Reason" value={reasonLabel} />
          </Box>
          <Box>
            <BillMetaRow label="Bill / Return no." value={detail.returnNumber} bold />
            <BillMetaRow label="Return date" value={detail.returnDate || '—'} />
            <BillMetaRow
              label="Settlement"
              value={SETTLEMENT_LABELS[detail.settlementType] ?? detail.settlementType}
            />
            <BillMetaRow label="Created by" value={detail.createdBy || '—'} />
          </Box>
        </Box>

        {(detail.remarks || detail.writeOffReason) && (
          <Box sx={{ px: 3, pb: 1.5 }}>
            {detail.remarks ? <BillMetaRow label="Remarks" value={detail.remarks} /> : null}
            {detail.writeOffReason ? (
              <BillMetaRow label="Write-off note" value={detail.writeOffReason} />
            ) : null}
          </Box>
        )}

        <Divider />

        {/* Returned Items Table */}
        <Box sx={{ px: 3, py: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
            Returned Items
          </Typography>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ bgcolor: 'action.hover' }}>
                <TableCell sx={{ width: 44, fontWeight: 700 }}>Line #</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Product</TableCell>
                <TableCell align="right" sx={{ fontWeight: 700 }}>
                  Qty
                </TableCell>
                <TableCell align="right" sx={{ fontWeight: 700 }}>
                  Rate
                </TableCell>
                <TableCell align="right" sx={{ fontWeight: 700 }}>
                  Line Total
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {detail.items.map((item, idx) => (
                <TableRow key={`${item.productId}-${item.productName}-${idx}`}>
                  <TableCell sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                    {idx + 1}
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>
                      {item.productName}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {item.returnQty}
                    {item.baseUom ? ` ${item.baseUom}` : ''}
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatCurrency(item.unitCost)}
                    {item.baseUom ? ` / ${item.baseUom}` : ''}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatCurrency(item.lineTotal)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {/* Bill Totals Section */}
          <Box
            sx={{
              mt: 2,
              pt: 1.5,
              borderTop: 1,
              borderColor: 'divider',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              flexWrap: 'wrap',
              gap: 2,
            }}
          >
            <Typography variant="body2" color="text.secondary">
              {detail.items.length} line{detail.items.length === 1 ? '' : 's'} · Total qty:{' '}
              <Box component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>
                {totalQty}
              </Box>
            </Typography>

            <Box sx={{ minWidth: { xs: '100%', sm: 260 }, ml: 'auto' }}>
              {Math.abs(itemsSubtotal - detail.totalAmount) > 0.005 && (
                <TotalRow label="Items Subtotal" value={formatCurrency(itemsSubtotal)} />
              )}
              <TotalRow
                label="Total Return Amount"
                value={formatCurrency(detail.totalAmount)}
                emphasize
              />
              {showReceived && (
                <TotalRow
                  label="Amount Received"
                  value={formatCurrency(received)}
                  tone={received > 0 ? 'success' : 'muted'}
                />
              )}
              {showWriteOff && (
                <TotalRow
                  label="Written Off"
                  value={formatCurrency(writeOff)}
                  tone="muted"
                />
              )}
              {showOutstanding && (
                <>
                  <Divider sx={{ my: 0.75 }} />
                  <TotalRow
                    label="Balance Due"
                    value={formatCurrency(outstanding)}
                    tone={outstanding > 0 ? 'warning' : 'muted'}
                    emphasize={outstanding > 0}
                  />
                </>
              )}
            </Box>
          </Box>
        </Box>

        {(detail.payments?.length ?? 0) > 0 && (
          <>
            <Divider />
            <Box sx={{ px: 3, py: 2 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                Payments Received
              </Typography>
              <Table size="small">
                <TableHead>
                  <TableRow sx={{ bgcolor: 'action.hover' }}>
                    <TableCell sx={{ fontWeight: 700 }}>Date</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>Wallet</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>
                      Amount
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {detail.payments!.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>{p.date}</TableCell>
                      <TableCell sx={{ textTransform: 'capitalize' }}>{p.wallet}</TableCell>
                      <TableCell
                        align="right"
                        sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
                      >
                        {formatCurrency(p.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </>
        )}
      </DialogContent>

      <DialogActions
        sx={{
          px: 3,
          py: 1.5,
          gap: 1,
          flexWrap: 'wrap',
          justifyContent: 'space-between',
        }}
      >
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {isRefund && (
            <Button
              size="small"
              startIcon={<AccountBalanceWalletOutlinedIcon />}
              onClick={() => onOpenAccounts(detail)}
            >
              Accounts
            </Button>
          )}
          {detail.purchaseOrderId ? (
            <Button
              size="small"
              startIcon={<LocalShippingOutlinedIcon />}
              onClick={() => onOpenPo(detail)}
            >
              Open PO
            </Button>
          ) : detail.supplierId ? (
            <Button
              size="small"
              startIcon={<StorefrontOutlinedIcon />}
              onClick={() => onOpenSupplier(detail)}
            >
              Supplier
            </Button>
          ) : null}
          {detail.returnNumber && (
            <Button
              size="small"
              onClick={() =>
                window.open(
                  `/inventory?tab=movements&search=${encodeURIComponent(detail.returnNumber)}&movementType=purchase_return`,
                  '_blank',
                )
              }
            >
              Stock Movements
            </Button>
          )}
        </Stack>

        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="outlined"
            startIcon={<PrintIcon />}
            onClick={handlePrint}
          >
            Print Receipt
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<PictureAsPdfIcon />}
            onClick={handleSavePdf}
          >
            Save as PDF
          </Button>
          <Button onClick={onClose} color="inherit">
            Close
          </Button>
          {canRecordPayment && (
            <Button variant="contained" onClick={() => onRecordPayment(detail)}>
              Record payment
            </Button>
          )}
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
