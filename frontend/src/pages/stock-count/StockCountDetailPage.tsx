import { useState, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Box,
  Button,
  Chip,
  Grid,
  Paper,
  Tab,
  Tabs,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  InputAdornment,
  MenuItem,
  Alert,
  LinearProgress,
  Tooltip,
  IconButton,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EditIcon from '@mui/icons-material/Edit';
import SearchIcon from '@mui/icons-material/Search';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { DataTable, type Column } from '@/components/tables/DataTable';
import { inventoryService, stockCountService } from '@/services';
import { formatCurrency, formatDateTime, navigateBack } from '@/utils';
import { showApiError, showSuccess } from '@/utils/toast';
import { QUERY_KEYS } from '@/constants';
import { useAuthStore } from '@/store';
import type { InventoryMovement, StockCountItem, StockCountStatus } from '@/types';

const STATUS_LABELS: Record<StockCountStatus, string> = {
  draft: 'Draft', counting: 'Counting', submitted: 'Submitted',
  under_review: 'Under Review', recount_required: 'Recount Required',
  approved: 'Approved', completed: 'Completed', cancelled: 'Cancelled',
};
const STATUS_COLORS: Record<StockCountStatus, 'default' | 'info' | 'warning' | 'success' | 'error' | 'primary'> = {
  draft: 'default', counting: 'info', submitted: 'primary',
  under_review: 'warning', recount_required: 'warning',
  approved: 'success', completed: 'success', cancelled: 'error',
};

const SHORTAGE_REASONS = ['Counting Error', 'Damaged', 'Expired', 'Theft/Loss', 'Unrecorded Sale', 'Internal Consumption', 'Other'];
const EXCESS_REASONS = ['Counting Error', 'Purchase Not Recorded', 'Transfer Not Recorded', 'Return Not Recorded', 'Previous Adjustment Error', 'Other'];

type VarianceFilter = 'all' | 'counted' | 'matched' | 'short' | 'excess' | 'uncounted';

function applyVarianceFilter(item: StockCountItem, filter: VarianceFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'uncounted') return item.physicalQty === null;
  if (filter === 'counted') return item.physicalQty !== null;
  if (item.physicalQty === null) return false;
  const v = item.varianceQty ?? 0;
  if (filter === 'matched') return v === 0;
  if (filter === 'short') return v < 0;
  if (filter === 'excess') return v > 0;
  return true;
}

export function StockCountDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const isManager = currentUser?.role === 'admin' || currentUser?.role === 'manager';

  const [tab, setTab] = useState(0);
  const [vFilter, setVFilter] = useState<VarianceFilter>('all');
  const [search, setSearch] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [sortBy, setSortBy] = useState<
    'snapshotQty' | 'unitsSoldInWindow' | 'varianceQty' | 'varianceValue' | ''
  >('');
  const [adjustmentPage, setAdjustmentPage] = useState(0);
  const [adjustmentPageSize, setAdjustmentPageSize] = useState(25);
  const [reasonDialog, setReasonDialog] = useState<StockCountItem | null>(null);
  const [reason, setReason] = useState('');
  const [reasonNote, setReasonNote] = useState('');
  const [finalQty, setFinalQty] = useState<string>('');
  const [confirmDialog, setConfirmDialog] = useState<'submit' | 'approve' | 'cancel' | 'recount' | null>(null);
  const [confirmNote, setConfirmNote] = useState('');
  const [discontinueUncounted, setDiscontinueUncounted] = useState(false);

  const { data: sc, isLoading } = useQuery({
    queryKey: QUERY_KEYS.stockCount(id!),
    queryFn: () => stockCountService.getById(id!),
    enabled: !!id,
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === 'counting' || s === 'recount_required' ? 10000 : false;
    },
  });

  const {
    data: adjustmentMovements,
    isLoading: isLoadingAdjustments,
    isError: hasAdjustmentLoadError,
    error: adjustmentLoadError,
  } = useQuery({
    queryKey: QUERY_KEYS.inventoryMovements(JSON.stringify({
      stockCountId: id,
      adjustmentId: sc?.adjustmentId ?? '',
      page: adjustmentPage,
      pageSize: adjustmentPageSize,
    })),
    queryFn: () => inventoryService.getMovements({
      page: adjustmentPage + 1,
      pageSize: adjustmentPageSize,
      search: sc?.adjustmentId ? `Stock Count ${sc.adjustmentId}` : undefined,
      movementType: 'correction',
    }),
    enabled: isManager && !!sc?.adjustmentId,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.stockCount(id!) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.stockCounts });
  };

  const submitMutation = useMutation({
    mutationFn: () => stockCountService.submit(id!),
    onSuccess: () => { showSuccess('Count submitted for review.'); invalidate(); setConfirmDialog(null); },
    onError: (err) => showApiError(err, 'Submit failed.'),
  });
  const approveMutation = useMutation({
    mutationFn: () => stockCountService.approve(id!, confirmNote, discontinueUncounted),
    onSuccess: () => {
      showSuccess(discontinueUncounted
        ? 'Count approved. Stock adjustments created and uncounted products marked discontinued.'
        : 'Count approved. Stock adjustments created.');
      invalidate();
      setConfirmDialog(null);
    },
    onError: (err) => showApiError(err, 'Approval failed.'),
  });
  const cancelMutation = useMutation({
    mutationFn: () => stockCountService.cancel(id!, confirmNote),
    onSuccess: () => { showSuccess('Count cancelled.'); invalidate(); setConfirmDialog(null); },
    onError: (err) => showApiError(err, 'Cancel failed.'),
  });
  const recountMutation = useMutation({
    mutationFn: () => stockCountService.requestRecount(id!, confirmNote),
    onSuccess: () => { showSuccess('Recount requested.'); invalidate(); setConfirmDialog(null); },
    onError: (err) => showApiError(err, 'Failed to request recount.'),
  });
  const reasonMutation = useMutation({
    mutationFn: () =>
      stockCountService.setVarianceReason(
        id!,
        reasonDialog!.productId,
        reason,
        reasonNote,
        finalQty !== '' ? Number(finalQty) : undefined,
      ),
    onSuccess: () => { showSuccess('Reason saved.'); invalidate(); setReasonDialog(null); },
    onError: (err) => showApiError(err, 'Failed to save reason.'),
  });

  const isBlind = sc?.countMode === 'blind';
  const canCount = sc?.status === 'counting' || sc?.status === 'recount_required';
  const canSubmit = sc?.status === 'counting';
  const canApprove = isManager && (sc?.status === 'submitted' || sc?.status === 'under_review');
  const canRecount = isManager && (sc?.status === 'submitted' || sc?.status === 'under_review');
  const canCancel = sc?.status !== 'completed' && sc?.status !== 'cancelled' && !sc?.adjustmentId;

  const showSystemQty = !isBlind || isManager
    || sc?.status === 'submitted' || sc?.status === 'under_review'
    || sc?.status === 'completed' || sc?.status === 'approved';

  const showVariance = isManager || sc?.status !== 'counting';
  const uncountedZeroStockCount = sc?.items.filter(
    (item) => item.physicalQty === null && item.snapshotQty === 0,
  ).length ?? 0;

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    const items = (Array.isArray(sc?.items) ? sc.items : []).filter((item) => {
      if (!applyVarianceFilter(item, vFilter)) return false;
      return !query
        || item.productName.toLowerCase().includes(query)
        || item.sku.toLowerCase().includes(query)
        || item.barcode.toLowerCase().includes(query);
    });

    const canSort = ((sortBy === 'snapshotQty' || sortBy === 'unitsSoldInWindow') && showSystemQty)
      || ((sortBy === 'varianceQty' || sortBy === 'varianceValue') && showVariance);
    if (canSort) {
      const getSortValue = (item: StockCountItem): number | null => {
        switch (sortBy) {
          case 'snapshotQty': return item.snapshotQty;
          case 'unitsSoldInWindow': return item.unitsSoldInWindow;
          case 'varianceQty': return item.varianceQty;
          case 'varianceValue': return item.varianceValue;
          default: return null;
        }
      };
      items.sort((a, b) => {
        const aValue = getSortValue(a);
        const bValue = getSortValue(b);
        const aMissing = aValue === null || (sortBy === 'snapshotQty' && aValue === -1);
        const bMissing = bValue === null || (sortBy === 'snapshotQty' && bValue === -1);
        if (aMissing !== bMissing) return aMissing ? 1 : -1;
        if (aMissing || bMissing) return 0;
        if (aValue === null || bValue === null) return 0;
        return (aValue - bValue) * (sortOrder === 'asc' ? 1 : -1);
      });
    }

    return items;
  }, [sc, vFilter, search, showSystemQty, showVariance, sortBy, sortOrder]);

  const discontinuedProducts = (sc?.discontinuedProductIds ?? [])
    .map((productId) => sc?.items.find((item) => item.productId === productId))
    .filter((item): item is StockCountItem => item !== undefined);

  const handleSort = (sortKey: string) => {
    if (
      sortKey !== 'snapshotQty'
      && sortKey !== 'unitsSoldInWindow'
      && sortKey !== 'varianceQty'
      && sortKey !== 'varianceValue'
    ) return;
    if (sortBy === sortKey) {
      setSortOrder((order) => order === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(sortKey);
      setSortOrder('asc');
    }
  };

  const columns: Column<StockCountItem>[] = [
    { id: 'productName', label: 'Product', accessor: 'productName', minWidth: 180 },
    { id: 'sku', label: 'SKU', accessor: 'sku', minWidth: 110 },
    { id: 'category', label: 'Category', accessor: 'category' },
    { id: 'uom', label: 'Unit', accessor: 'uom' },
    ...(showSystemQty
      ? [{
        id: 'snapshotQty',
        label: 'System Qty',
        align: 'right' as const,
        sortable: true,
        sortKey: 'snapshotQty',
        render: (row: StockCountItem) =>
          row.snapshotQty === -1
            ? <Typography variant="body2" sx={{ color: 'text.disabled' }}>Hidden</Typography>
            : row.snapshotQty,
      },
      {
        id: 'unitsSoldInWindow',
        label: 'Sold During Count',
        align: 'right' as const,
        sortable: true,
        sortKey: 'unitsSoldInWindow',
        render: (row: StockCountItem) =>
          row.unitsSoldInWindow > 0 ? (
            <Typography variant="body2" sx={{ color: 'warning.main', fontWeight: 600 }}>
              -{row.unitsSoldInWindow}
            </Typography>
          ) : (
            <Typography variant="body2" color="text.secondary">0</Typography>
          ),
      },
      {
        id: 'adjustedSnapshotQty',
        label: 'Adj. Snapshot',
        align: 'right' as const,
        render: (row: StockCountItem) => {
          if (row.snapshotQty === -1) return <Typography variant="body2" sx={{ color: 'text.disabled' }}>Hidden</Typography>;
          const adj = row.adjustedSnapshotQty ?? row.snapshotQty;
          return (
            <Typography variant="body2" sx={{ fontWeight: row.unitsSoldInWindow > 0 ? 700 : 400 }}>
              {adj}
            </Typography>
          );
        },
      }]
      : []),
    {
      id: 'physicalQty',
      label: 'Physical Qty',
      align: 'right' as const,
      render: (row: StockCountItem) =>
        row.physicalQty !== null ? (
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{row.physicalQty}</Typography>
        ) : (
          <Typography variant="body2" sx={{ color: 'text.disabled' }}>—</Typography>
        ),
    },
    ...(showVariance
      ? [
        {
          id: 'varianceQty',
          label: 'Variance',
          align: 'right' as const,
          sortable: true,
          sortKey: 'varianceQty',
          render: (row: StockCountItem) => {
            if (row.varianceQty === null) return '—';
            const v = row.varianceQty;
            const color = v < 0 ? 'error.main' : v > 0 ? 'warning.main' : 'success.main';
            return (
              <Typography variant="body2" sx={{ fontWeight: 600, color }}>
                {v > 0 ? `+${v}` : v}
              </Typography>
            );
          },
        },
        {
          id: 'varianceValue',
          label: 'Variance Value',
          align: 'right' as const,
          sortable: true,
          sortKey: 'varianceValue',
          render: (row: StockCountItem) => {
            if (row.varianceValue === null) return '—';
            const v = row.varianceValue;
            const color = v < 0 ? 'error.main' : v > 0 ? 'warning.main' : 'text.secondary';
            return (
              <Typography variant="body2" sx={{ color }}>
                {v > 0 ? '+' : ''}{formatCurrency(v)}
              </Typography>
            );
          },
        },
      ]
      : []),
    {
      id: 'varianceStatus',
      label: 'Status',
      render: (row: StockCountItem) => {
        if (row.physicalQty === null) return <Chip label="Uncounted" size="small" />;
        const v = row.varianceQty ?? 0;
        if (v === 0) return <Chip label="Matched" size="small" color="success" />;
        if (v < 0) return <Chip label="Short" size="small" color="error" />;
        return <Chip label="Excess" size="small" color="warning" />;
      },
    },
    ...(isManager && (sc?.status === 'submitted' || sc?.status === 'under_review' || sc?.status === 'recount_required')
      ? [{
        id: 'reason',
        label: 'Reason',
        minWidth: 200,
        render: (row: StockCountItem) => (
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
            <Box>
              <Typography variant="body2">{row.reason || '—'}</Typography>
              {row.reason === 'Other' && row.reasonNote && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'block', whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                >
                  Remarks: {row.reasonNote}
                </Typography>
              )}
            </Box>
            {row.varianceQty !== 0 && row.varianceQty !== null && (
              <Tooltip title="Set reason">
                <IconButton
                  size="small"
                  onClick={(e) => {
                    e.stopPropagation();
                    setReasonDialog(row);
                    setReason(row.reason || '');
                    setReasonNote(row.reasonNote || '');
                    setFinalQty(row.finalQty !== null ? String(row.finalQty) : '');
                  }}
                >
                  <EditIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        ),
      }]
      : []),
  ];

  const adjustmentColumns: Column<InventoryMovement>[] = [
    {
      id: 'date',
      label: 'Date',
      minWidth: 160,
      render: (row) => formatDateTime(row.createdAt),
    },
    {
      id: 'product',
      label: 'Product',
      minWidth: 180,
      render: (row) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>{row.productName}</Typography>
          <Typography variant="caption" color="text.secondary">{row.productSku}</Typography>
        </Box>
      ),
    },
    {
      id: 'movement',
      label: 'Movement',
      render: (row) => <Chip label={row.movementLabel} size="small" variant="outlined" />,
    },
    {
      id: 'quantity',
      label: 'Qty',
      align: 'right',
      render: (row) => (
        <Typography
          variant="body2"
          sx={{ fontWeight: 700, color: row.quantity >= 0 ? 'success.main' : 'error.main' }}
        >
          {row.quantity > 0 ? `+${row.quantity}` : row.quantity}
        </Typography>
      ),
    },
    { id: 'before', label: 'Before', align: 'right', render: (row) => row.stockBefore },
    { id: 'after', label: 'After', align: 'right', render: (row) => row.stockAfter },
    { id: 'reason', label: 'Reason', minWidth: 180, render: (row) => row.reason || '—' },
    { id: 'by', label: 'Adjusted By', render: (row) => row.createdBy || '—' },
  ];

  if (isLoading || !sc) return <LinearProgress />;

  const progress = sc.totalProducts > 0 ? (sc.countedProducts / sc.totalProducts) * 100 : 0;

  return (
    <Box>
      <PageHeader
        title={sc.countNumber}
        subtitle={`${STATUS_LABELS[sc.status]} · ${sc.countType === 'full' ? 'Full Count' : sc.countType} · ${sc.countMode === 'blind' ? 'Blind' : 'Assisted'} Mode`}
        action={
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            <Button onClick={() => navigateBack(navigate, '/stock-count')} startIcon={<ArrowBackIcon />} size="small" sx={{ mr: 0.5 }}>
              Back
            </Button>
            {canCount && (
              <Button variant="contained" onClick={() => navigate(`/stock-count/${id}/count`)}>
                {sc.status === 'recount_required' ? 'Continue Recount' : 'Continue Counting'}
              </Button>
            )}
            {canSubmit && (
              <Button variant="outlined" color="primary" onClick={() => setConfirmDialog('submit')}>
                Submit
              </Button>
            )}
            {canRecount && (
              <Button variant="outlined" color="warning" onClick={() => setConfirmDialog('recount')}>
                Request Recount
              </Button>
            )}
            {canApprove && (
              <Button
                variant="contained"
                color="success"
                onClick={() => {
                  setDiscontinueUncounted(false);
                  setConfirmDialog('approve');
                }}
              >
                Approve & Adjust Stock
              </Button>
            )}
            {canCancel && (
              <Button variant="outlined" color="error" onClick={() => setConfirmDialog('cancel')}>
                Cancel
              </Button>
            )}
          </Box>
        }
      />

      <Paper sx={{ p: 2, mb: 3, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Chip label={STATUS_LABELS[sc.status]} color={STATUS_COLORS[sc.status]} />
        <Box sx={{ flex: 1, minWidth: 200 }}>
          <Typography variant="body2" color="text.secondary" gutterBottom>
            Progress: {sc.countedProducts} / {sc.totalProducts} products
          </Typography>
          <LinearProgress variant="determinate" value={progress} sx={{ height: 8, borderRadius: 4 }} />
        </Box>
        <Typography variant="body2" color="text.secondary">{progress.toFixed(0)}%</Typography>
        {sc.adjustmentId && (
          <Chip label={`Adj: ${sc.adjustmentId}`} size="small" variant="outlined" color="success" />
        )}
      </Paper>

      <Grid container spacing={2} sx={{ mb: 3 }}>
        {([
          { title: 'Total Products', value: sc.totalProducts, gradient: ['#f0f9ff', '#bae6fd'] as [string, string], color: '#0369a1', filter: 'all' as VarianceFilter },
          { title: 'Counted', value: sc.countedProducts, gradient: ['#dbeafe', '#93c5fd'] as [string, string], color: '#1d4ed8', filter: 'counted' as VarianceFilter },
          { title: 'Matched', value: sc.matchedCount, gradient: ['#d4f5e9', '#a8e6cf'] as [string, string], color: '#1b7a4e', filter: 'matched' as VarianceFilter },
          { title: 'Short', value: sc.shortCount, gradient: ['#fff1f2', '#fecdd3'] as [string, string], color: '#be123c', filter: 'short' as VarianceFilter },
          { title: 'Excess', value: sc.excessCount, gradient: ['#fff7ed', '#fed7aa'] as [string, string], color: '#c2410c', filter: 'excess' as VarianceFilter },
          { title: 'Shortage Value', value: formatCurrency(sc.shortageValue), gradient: ['#fff1f2', '#fecdd3'] as [string, string], color: '#be123c' },
          { title: 'Excess Value', value: formatCurrency(sc.excessValue), gradient: ['#fff7ed', '#fed7aa'] as [string, string], color: '#c2410c' },
          { title: 'Net Variance', value: formatCurrency(sc.netVarianceValue), gradient: (sc.netVarianceValue < 0 ? ['#fff1f2', '#fecdd3'] : ['#fff7ed', '#fed7aa']) as [string, string], color: sc.netVarianceValue < 0 ? '#be123c' : '#c2410c' },
          { title: 'Stock Accuracy', value: `${sc.stockAccuracyPct.toFixed(1)}%`, gradient: (sc.stockAccuracyPct >= 98 ? ['#d4f5e9', '#a8e6cf'] : sc.stockAccuracyPct >= 95 ? ['#fff7ed', '#fed7aa'] : ['#fff1f2', '#fecdd3']) as [string, string], color: sc.stockAccuracyPct >= 98 ? '#1b7a4e' : sc.stockAccuracyPct >= 95 ? '#c2410c' : '#be123c' },
        ] as const).map((card) => (
          <Grid key={card.title} size={{ xs: 6, sm: 4, md: 3, lg: 'auto' }} sx={{ flex: '1 1 140px' }}>
            <StatCard
              title={card.title}
              value={card.value}
              color={card.color}
              gradient={card.gradient}
              onClick={'filter' in card && card.filter ? () => { setVFilter(card.filter as VarianceFilter); setTab(0); } : undefined}
              subtitle={'filter' in card && card.filter ? 'Click to filter' : undefined}
            />
          </Grid>
        ))}
      </Grid>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile sx={{ mb: 2 }}>
        <Tab label="Items" />
        <Tab label="Audit Trail" />
        {isManager && <Tab label="Inventory Adjustments" />}
      </Tabs>

      {tab === 0 && (
        <>
          <Box sx={{ mb: 2, display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            {(['all', 'counted', 'matched', 'short', 'excess', 'uncounted'] as VarianceFilter[]).map((f) => (
              <Chip
                key={f}
                label={f.charAt(0).toUpperCase() + f.slice(1)}
                onClick={() => setVFilter(f)}
                color={vFilter === f ? 'primary' : 'default'}
                variant={vFilter === f ? 'filled' : 'outlined'}
                size="small"
              />
            ))}
          </Box>
          <TextField
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search product name, SKU, or barcode..."
            size="small"
            fullWidth
            sx={{ mb: 2 }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
          {isBlind && canCount && !isManager && (
            <Alert severity="info" sx={{ mb: 2 }}>
              Blind Count mode — system quantities are hidden until the count is submitted.
            </Alert>
          )}
          <DataTable
            columns={columns}
            rows={filteredItems}
            loading={false}
            getRowId={(r) => r.productId}
            sortBy={sortBy || undefined}
            sortOrder={sortOrder}
            onSort={handleSort}
            emptyMessage={search.trim() ? 'No products match your search.' : 'No items match this filter.'}
          />
          {discontinuedProducts.length > 0 && (
            <Paper variant="outlined" sx={{ p: 2, mt: 2 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
                Discontinued by this approval ({discontinuedProducts.length})
              </Typography>
              <Box component="ul" sx={{ m: 0, pl: 3 }}>
                {discontinuedProducts.map((item) => (
                  <Box component="li" key={item.productId} sx={{ py: 0.25 }}>
                    <Typography variant="body2">
                      {item.productName} · {item.sku}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Paper>
          )}
        </>
      )}

      {isManager && tab === 2 && (
        <Box>
          {!sc.adjustmentId ? (
            <Alert severity="info" sx={{ mb: 2 }}>
              Inventory adjustments will appear here after this count is approved.
            </Alert>
          ) : hasAdjustmentLoadError ? (
            <Alert severity="error" sx={{ mb: 2 }}>
              Failed to load inventory adjustments: {adjustmentLoadError instanceof Error ? adjustmentLoadError.message : 'Please try again.'}
            </Alert>
          ) : (
            <DataTable
              columns={adjustmentColumns}
              rows={adjustmentMovements?.data ?? []}
              loading={isLoadingAdjustments}
              getRowId={(row) => row.id}
              page={adjustmentPage}
              pageSize={adjustmentPageSize}
              total={adjustmentMovements?.total ?? 0}
              onPageChange={setAdjustmentPage}
              onPageSizeChange={setAdjustmentPageSize}
              emptyMessage={`No inventory movements found for ${sc.countNumber}.`}
            />
          )}
        </Box>
      )}

      {tab === 1 && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          {sc.auditTrail.length === 0 ? (
            <Typography color="text.secondary">No audit entries yet.</Typography>
          ) : (
            [...sc.auditTrail].reverse().map((entry, i) => (
              <Box key={i} sx={{ py: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {entry.action.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {entry.userName} · {new Date(entry.timestamp).toLocaleString()}
                  {entry.note ? ` · ${entry.note}` : ''}
                </Typography>
              </Box>
            ))
          )}
        </Paper>
      )}

      <Dialog open={!!reasonDialog} onClose={() => setReasonDialog(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Set Variance Reason — {reasonDialog?.productName}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 2 }}>
          <Typography variant="body2" color="text.secondary">
            System: {reasonDialog?.snapshotQty} · Physical: {reasonDialog?.physicalQty} · Variance: {reasonDialog?.varianceQty}
          </Typography>
          <TextField select label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth>
            {((reasonDialog?.varianceQty ?? 0) < 0 ? SHORTAGE_REASONS : EXCESS_REASONS).map((r) => (
              <MenuItem key={r} value={r}>{r}</MenuItem>
            ))}
          </TextField>
          {reason === 'Other' && (
            <TextField
              label="Note (required)"
              value={reasonNote}
              onChange={(e) => setReasonNote(e.target.value)}
              multiline rows={2} fullWidth required
            />
          )}
          <TextField
            label="Override Final Qty (optional)"
            type="number"
            value={finalQty}
            onChange={(e) => setFinalQty(e.target.value)}
            fullWidth
            helperText="Leave blank to keep the counted quantity."
            slotProps={{ htmlInput: { min: 0 } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReasonDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => reasonMutation.mutate()}
            loading={reasonMutation.isPending}
            disabled={!reason || (reason === 'Other' && !reasonNote)}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!confirmDialog} onClose={() => setConfirmDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle>
          {confirmDialog === 'submit' && 'Submit Count for Review'}
          {confirmDialog === 'approve' && 'Approve & Create Stock Adjustments'}
          {confirmDialog === 'cancel' && 'Cancel Stock Count'}
          {confirmDialog === 'recount' && 'Request Recount'}
        </DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          {confirmDialog === 'approve' && (
            <>
              <Alert severity="warning" sx={{ mb: 2 }}>
                This will create stock adjustment transactions for all counted variance items. Uncounted items will not have their stock adjusted. This action cannot be undone.
              </Alert>
              <FormControl sx={{ mb: 2 }}>
                <FormLabel>Uncounted products with zero system quantity: {uncountedZeroStockCount}</FormLabel>
                <RadioGroup
                  value={discontinueUncounted ? 'discontinue' : 'continue'}
                  onChange={(event) => setDiscontinueUncounted(event.target.value === 'discontinue')}
                >
                  <FormControlLabel
                    value="continue"
                    control={<Radio />}
                    label="Continue — leave product status unchanged"
                  />
                  <FormControlLabel
                    value="discontinue"
                    control={<Radio />}
                    label={`Discontinue ${uncountedZeroStockCount} zero-stock uncounted product${uncountedZeroStockCount === 1 ? '' : 's'}`}
                    disabled={uncountedZeroStockCount === 0}
                  />
                </RadioGroup>
              </FormControl>
            </>
          )}
          <TextField
            label="Notes (optional)"
            value={confirmNote}
            onChange={(e) => setConfirmNote(e.target.value)}
            multiline rows={2} fullWidth
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            color={confirmDialog === 'cancel' ? 'error' : confirmDialog === 'approve' ? 'success' : 'primary'}
            loading={submitMutation.isPending || approveMutation.isPending || cancelMutation.isPending || recountMutation.isPending}
            onClick={() => {
              if (confirmDialog === 'submit') submitMutation.mutate();
              else if (confirmDialog === 'approve') approveMutation.mutate();
              else if (confirmDialog === 'cancel') cancelMutation.mutate();
              else if (confirmDialog === 'recount') recountMutation.mutate();
            }}
          >
            Confirm
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
