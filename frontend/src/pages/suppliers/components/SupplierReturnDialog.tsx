import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { FormModal } from '@/components/common/FormModal';
import {
  useCreatePurchaseReturn,
  useSupplierReturnableLines,
} from '@/hooks/usePurchaseReturns';
import { formatCurrency } from '@/utils';
import { getErrorMessage } from '@/services/apiClient';
import { showSuccess } from '@/utils/toast';
import type { PurchaseReturnReason, PurchaseReturnSettlement } from '@/types';

const REASONS: { value: PurchaseReturnReason; label: string }[] = [
  { value: 'expired', label: 'Expired' },
  { value: 'other', label: 'Slow / take-back' },
  { value: 'damaged', label: 'Damaged' },
  { value: 'quality', label: 'Quality' },
  { value: 'wrong_item', label: 'Wrong item' },
];

interface SupplierReturnDialogProps {
  open: boolean;
  supplierId: string;
  onClose: () => void;
}

interface LineDraft {
  selected: boolean;
  qty: number;
}

const DEFAULT_DRAFT: LineDraft = { selected: false, qty: 1 };

const SupplierReturnRow = memo(function SupplierReturnRow({
  line,
  draft,
  onToggle,
  onQtyChange,
}: {
  line: import('@/types').PurchaseReturnableLine;
  draft: LineDraft;
  onToggle: (productId: string, checked: boolean) => void;
  onQtyChange: (productId: string, qty: number) => void;
}) {
  const selectable = Boolean(line.productId?.trim() && line.sku?.trim());
  const qty = selectable && draft.selected ? Math.min(draft.qty, line.availableQty) : 0;
  const lineTotal = Math.round(line.unitCost * qty * 100) / 100;

  return (
    <TableRow>
      <TableCell padding="checkbox">
        <Checkbox
          checked={selectable && draft.selected}
          disabled={!selectable}
          onChange={(e) => onToggle(line.productId, e.target.checked)}
        />
      </TableCell>
      <TableCell>
        <Typography variant="body2" sx={{ fontWeight: 500 }}>
          {line.productName}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          SKU: {line.sku?.trim() || 'No SKU'}
          {line.isSupplierLinked === false ? ' · Not linked to supplier' : ''}
        </Typography>
        {line.orderNumber ? (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            PO: {line.orderNumber}
          </Typography>
        ) : null}
      </TableCell>
      <TableCell align="right">{line.availableQty}</TableCell>
      <TableCell align="right" sx={{ width: 110 }}>
        <TextField
          size="small"
          type="number"
          value={draft.qty}
          disabled={!selectable || !draft.selected}
          onChange={(e) => {
            const nextQty = Math.max(
              1,
              Math.min(line.availableQty, Number(e.target.value) || 1),
            );
            onQtyChange(line.productId, nextQty);
          }}
          slotProps={{ htmlInput: { min: 1, max: line.availableQty } }}
        />
      </TableCell>
      <TableCell align="right">{formatCurrency(line.unitCost)}</TableCell>
      <TableCell align="right">{formatCurrency(lineTotal)}</TableCell>
    </TableRow>
  );
});

export function SupplierReturnDialog({ open, supplierId, onClose }: SupplierReturnDialogProps) {
  const [showAllProducts, setShowAllProducts] = useState(false);
  const { data, isLoading, isError, isSuccess, refetch } = useSupplierReturnableLines(
    supplierId,
    open,
    showAllProducts,
  );
  const lines = isSuccess ? (data ?? []) : [];
  const createMutation = useCreatePurchaseReturn();
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>({});
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [reason, setReason] = useState<PurchaseReturnReason>('expired');
  const [settlement, setSettlement] = useState<PurchaseReturnSettlement>('stock_only');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setShowAllProducts(false);
    setSearch('');
    setPage(0);
    setError('');
    setRemarks('');
    setReason('expired');
    setSettlement('stock_only');
    setDrafts({});
  }, [open, supplierId]);

  const filteredLines = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return lines;
    return lines.filter(
      (l) =>
        l.productName.toLowerCase().includes(q) ||
        (l.sku || '').toLowerCase().includes(q),
    );
  }, [lines, deferredSearch]);

  useEffect(() => {
    setPage(0);
  }, [deferredSearch, showAllProducts]);

  const pagedLines = useMemo(() => {
    const start = page * rowsPerPage;
    return filteredLines.slice(start, start + rowsPerPage);
  }, [filteredLines, page, rowsPerPage]);

  const handleToggle = useCallback((productId: string, checked: boolean) => {
    setDrafts((prev) => {
      const cur = prev[productId] ?? DEFAULT_DRAFT;
      return {
        ...prev,
        [productId]: {
          selected: checked,
          qty: checked ? (cur.qty > 0 ? cur.qty : 1) : cur.qty,
        },
      };
    });
  }, []);

  const handleQtyChange = useCallback((productId: string, qty: number) => {
    setDrafts((prev) => {
      const cur = prev[productId] ?? DEFAULT_DRAFT;
      return {
        ...prev,
        [productId]: { ...cur, qty },
      };
    });
  }, []);

  const selectedTotal = useMemo(() => {
    let total = 0;
    for (const line of lines) {
      if (!line.productId?.trim() || !line.sku?.trim()) continue;
      const d = drafts[line.productId];
      if (!d?.selected) continue;
      total += line.unitCost * Math.min(d.qty, line.availableQty);
    }
    return Math.round(total * 100) / 100;
  }, [drafts, lines]);

  const handleSubmit = async () => {
    const items = lines
      .filter((l) => l.productId?.trim() && l.sku?.trim() && drafts[l.productId]?.selected)
      .map((l) => ({
        productId: l.productId,
        returnQty: Math.min(drafts[l.productId]?.qty ?? 0, l.availableQty),
      }))
      .filter((i) => i.returnQty > 0);

    if (items.length === 0) {
      setError('Select at least one product with a return quantity.');
      return;
    }

    setError('');
    try {
      await createMutation.mutateAsync({
        returnMode: 'supplier',
        supplierId,
        includeAll: showAllProducts || undefined,
        items,
        settlementType: settlement,
        reason,
        paymentMethod: undefined,
        remarks: remarks.trim() || undefined,
      });
      showSuccess(
        settlement === 'refund'
          ? `Return requested — ${formatCurrency(selectedTotal)}. Record payment when supplier pays.`
          : `Return closed (stock only) — ${formatCurrency(selectedTotal)}.`,
      );
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const selectedCount = lines.filter(
    (line) => line.productId?.trim() && line.sku?.trim() && drafts[line.productId]?.selected && (drafts[line.productId]?.qty ?? 0) > 0,
  ).length;
  const busy = createMutation.isPending || isLoading;

  return (
    <FormModal
      open={open}
      title="Return goods to supplier"
      onClose={onClose}
      onSubmit={() => void handleSubmit()}
      submitLabel={settlement === 'refund' ? 'Request return' : 'Confirm return'}
      loading={busy}
      maxWidth="md"
    >
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        For expired or slow-moving stock. Does not change any purchase order totals.
      </Typography>

      <FormControlLabel
        sx={{ mb: 1.5 }}
        control={
          <Checkbox
            size="small"
            checked={showAllProducts}
            onChange={(e) => setShowAllProducts(e.target.checked)}
          />
        }
        label={
          <Typography variant="body2">
            Show all in-stock products (including items not linked to this supplier)
          </Typography>
        }
      />

      {isError && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={<Button type="button" color="inherit" size="small" onClick={() => void refetch()}>Retry</Button>}
        >
          Could not load returnable stock.
        </Alert>
      )}

      {isLoading && !isSuccess && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress size={28} />
        </Box>
      )}

      {isSuccess && lines.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {showAllProducts
            ? 'No in-stock products available to return.'
            : "No returnable leftover from this supplier's purchase orders. Check \"Show all in-stock products\" above to include unlinked items."}
        </Alert>
      )}

      {isSuccess && lines.length > 0 && (
        <>
          <TextField
            size="small"
            fullWidth
            label="Search products"
            placeholder="Name or SKU"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ mb: 1 }}
          />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
            Showing {filteredLines.length} of {lines.length} returnable
          </Typography>

          <Box sx={{ maxHeight: 320, overflow: 'auto', mb: 1, border: 1, borderColor: 'divider', borderRadius: 1 }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" />
                  <TableCell>Product</TableCell>
                  <TableCell align="right">Available</TableCell>
                  <TableCell align="right">Return qty</TableCell>
                  <TableCell align="right">Unit cost</TableCell>
                  <TableCell align="right">Line total</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredLines.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6}>
                      <Typography variant="body2" color="text.secondary">
                        No matching returnable products.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
                {pagedLines.map((line) => (
                  <SupplierReturnRow
                    key={line.productId}
                    line={line}
                    draft={drafts[line.productId] ?? DEFAULT_DRAFT}
                    onToggle={handleToggle}
                    onQtyChange={handleQtyChange}
                  />
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={5} align="right">
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                      Total
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                      {formatCurrency(selectedTotal)}
                    </Typography>
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </Box>
          {filteredLines.length > rowsPerPage && (
            <TablePagination
              component="div"
              count={filteredLines.length}
              page={page}
              onPageChange={(_, nextPage) => setPage(nextPage)}
              rowsPerPage={rowsPerPage}
              onRowsPerPageChange={(e) => {
                setRowsPerPage(parseInt(e.target.value, 10));
                setPage(0);
              }}
              rowsPerPageOptions={[25, 50, 100]}
              sx={{ mb: 1 }}
            />
          )}
        </>
      )}

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, mb: 2, mt: 2 }}>
        <TextField
          select
          size="small"
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value as PurchaseReturnReason)}
          sx={{ minWidth: 160 }}
        >
          {REASONS.map((r) => (
            <MenuItem key={r.value} value={r.value}>
              {r.label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Settlement"
          value={settlement}
          onChange={(e) => setSettlement(e.target.value as PurchaseReturnSettlement)}
          sx={{ minWidth: 180 }}
          helperText={
            settlement === 'refund'
              ? 'Stock leaves now. Cash is recorded when you confirm payment received.'
              : 'Stock only — return closes immediately'
          }
        >
          <MenuItem value="stock_only">Stock only</MenuItem>
          <MenuItem value="refund">Refund (collect later)</MenuItem>
        </TextField>
      </Box>

      <Typography variant="body2" sx={{ mb: 1, fontWeight: 600 }}>
        {selectedCount} selected · total {formatCurrency(selectedTotal)}
      </Typography>

      <TextField
        fullWidth
        size="small"
        label="Remarks"
        value={remarks}
        onChange={(e) => setRemarks(e.target.value)}
      />
    </FormModal>
  );
}
