import { useCallback, useEffect, useMemo, useState } from 'react';
import { useListState, stringParam, pageParam, pageSizeParam, enumParam } from '@/hooks/useListState';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  Box,
  Button,
  Grid,
  Chip,
  Tabs,
  Tab,
  TextField,
  MenuItem,
  ToggleButton,
  ToggleButtonGroup,
  IconButton,
  Tooltip,
  Typography,
  Paper,
} from '@mui/material';
import TuneIcon from '@mui/icons-material/Tune';
import DownloadIcon from '@mui/icons-material/Download';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchBar } from '@/components/common/SearchBar';
import { StatCard } from '@/components/common/StatCard';
import { DataTable, type Column } from '@/components/tables/DataTable';
import { AdjustStockDialog } from '@/components/inventory/AdjustStockDialog';
import { useInventory, useInventoryStats, useAdjustStock } from '@/hooks/useInventory';
import { useSuppliers } from '@/hooks/useSuppliers';
import { downloadCsv, formatCurrency, formatExpiryDate, isAdmin } from '@/utils';
import { formatStockQty } from '@/utils/uomDisplay';
import { useAuthStore } from '@/store';
import { DROPDOWN_PAGE_SIZE } from '@/constants';
import { useCategoryNames } from '@/hooks/useCategories';
import type { InventoryItem } from '@/types';
import { inventoryService, type InventoryQueryParams } from '@/services';
import { showApiError, showSuccess } from '@/utils/toast';
import { MovementLedgerTab } from './MovementLedgerTab';

type StockFilter = 'all' | 'low' | 'out' | 'expiring';
type PageView = 'stock' | 'ledger';

const STOCK_FILTERS: StockFilter[] = ['all', 'low', 'out', 'expiring'];

function nearestActiveBatch(item: InventoryItem) {
  return item.batches.find((b) => b.quantity > 0);
}

function expiryChipColor(date?: string): 'error' | 'warning' | 'default' {
  if (!date) return 'default';
  const days = (new Date(date).getTime() - Date.now()) / 86400000;
  if (days < 0) return 'error';
  if (days <= 30) return 'warning';
  return 'default';
}

function stockStatus(item: InventoryItem): 'out' | 'low' | 'ok' {
  if (item.stock === 0) return 'out';
  if (item.stock <= item.lowStockThreshold) return 'low';
  return 'ok';
}

export function InventoryPage() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canCorrectStock = isAdmin(currentUser?.role);
  const categoryOptions = useCategoryNames();

  const { filters, setFilter, setFilters, clampPage } = useListState({
    routePrefix: '/inventory',
    schema: {
      tab: enumParam(['stock', 'ledger'] as const, 'stock'),
      filter: enumParam(['all', 'low', 'out', 'expiring'] as const, 'all'),
      search: stringParam(''),
      supplierId: stringParam(''),
      category: stringParam(''),
      page: pageParam(0),
      pageSize: pageSizeParam(25),
    },
  });

  const { tab: pageView, filter, search, supplierId, category, page, pageSize } = filters;
  const [exporting, setExporting] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<InventoryItem | null>(null);

  const setTab = useCallback((tab: PageView) => {
    setFilters({ tab, page: 0 });
  }, [setFilters]);

  const handleStockFilter = useCallback((nextFilter: StockFilter) => {
    setFilters({ filter: nextFilter, page: 0 });
  }, [setFilters]);

  const inventoryParams: InventoryQueryParams = {
    search,
    filter,
    page: page + 1,
    pageSize,
    ...(supplierId ? { supplierId } : {}),
    ...(category ? { category } : {}),
  };

  const { data, isLoading } = useInventory(inventoryParams, pageView === 'stock');

  useEffect(() => {
    clampPage(data?.total);
  }, [clampPage, data?.total]);
  const { data: stats } = useInventoryStats();
  const { data: suppliersData } = useSuppliers({ pageSize: DROPDOWN_PAGE_SIZE, lean: true });
  const adjustMutation = useAdjustStock();

  const suppliers = suppliersData?.data ?? [];
  const items = data?.data ?? [];

  const filterLabels = useMemo(
    () => ({
      all: 'All',
      low: `Low (${stats?.lowStock ?? 0})`,
      out: `Out (${stats?.outOfStock ?? 0})`,
      expiring: `Expiring (${stats?.expiring ?? 0})`,
    }),
    [stats],
  );

  const columns: Column<InventoryItem>[] = [
    {
      id: 'sn',
      label: 'SN',
      align: 'right',
      minWidth: 48,
      render: (row) => {
        const idx = items.findIndex((i) => i.id === row.id);
        return idx >= 0 ? page * pageSize + idx + 1 : '—';
      },
    },
    { id: 'name', label: 'Product', minWidth: 180, accessor: 'name' },
    { id: 'sku', label: 'SKU', minWidth: 120, accessor: 'sku' },
    { id: 'category', label: 'Category', accessor: 'category' },
    {
      id: 'supplier',
      label: 'Supplier',
      minWidth: 140,
      render: (row) => row.supplierName || '—',
    },
    {
      id: 'stock',
      label: 'Stock',
      align: 'right',
      render: (row) => (
        <Chip
          label={row.stock === 0 ? 'Out' : formatStockQty(row.stock, row.uom ?? '')}
          color={row.stock === 0 ? 'error' : row.stock <= row.lowStockThreshold ? 'warning' : 'success'}
          size="small"
        />
      ),
    },
    {
      id: 'batches',
      label: 'Batches',
      align: 'right',
      render: (row) => row.batchCount ?? row.batches.filter((b) => b.quantity > 0).length,
    },
    {
      id: 'expiry',
      label: 'Nearest Expiry',
      render: (row) => {
        const date = row.nearestExpiry ?? nearestActiveBatch(row)?.expiryDate;
        if (!date) return '—';
        return (
          <Chip
            label={formatExpiryDate(date)}
            size="small"
            color={expiryChipColor(date)}
            variant="outlined"
          />
        );
      },
    },
    {
      id: 'value',
      label: 'Value',
      align: 'right',
      render: (row) => formatCurrency(row.stock * row.costPrice),
    },
    ...(canCorrectStock
      ? [{
          id: 'actions',
          label: '',
          align: 'right' as const,
          render: (row: InventoryItem) => (
            <Box sx={{ display: 'flex', gap: 0.25, justifyContent: 'flex-end' }}>
              <Tooltip title="Correct stock">
                <IconButton
                  size="small"
                  onClick={(e) => { e.stopPropagation(); setAdjustTarget(row); }}
                  aria-label="Correct stock"
                >
                  <TuneIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Box>
          ),
        } satisfies Column<InventoryItem>]
      : []),
  ];

  const handleExportStockLevels = async () => {
    setExporting(true);
    try {
      const pageLimit = 500;
      const baseParams: InventoryQueryParams = {
        search: search || undefined,
        filter,
        pageSize: pageLimit,
        ...(supplierId ? { supplierId } : {}),
        ...(category ? { category } : {}),
      };
      const all: InventoryItem[] = [];
      let pageNum = 1;
      let totalPages = 1;
      do {
        const res = await inventoryService.getAll({ ...baseParams, page: pageNum });
        all.push(...(res.data ?? []));
        totalPages = res.totalPages ?? 1;
        pageNum += 1;
      } while (pageNum <= totalPages);

      downloadCsv(
        `inventory-stock-levels-${dayjs().format('YYYY-MM-DD')}.csv`,
        [
          'Product',
          'SKU',
          'Category',
          'Supplier',
          'Stock',
          'Low threshold',
          'Batch count',
          'Nearest expiry',
          'Cost',
          'Selling',
          'Stock value',
          'Status',
        ],
        all.map((row) => {
          const expiry = row.nearestExpiry ?? nearestActiveBatch(row)?.expiryDate;
          const batchCount = row.batchCount ?? row.batches.filter((b) => b.quantity > 0).length;
          return [
            row.name,
            row.sku,
            row.category,
            row.supplierName || '',
            row.stock,
            row.lowStockThreshold,
            batchCount,
            expiry ? formatExpiryDate(expiry) : '',
            row.costPrice,
            row.sellingPrice,
            Math.round(row.stock * row.costPrice * 100) / 100,
            stockStatus(row),
          ];
        }),
      );
      showSuccess(`Exported ${all.length} product${all.length === 1 ? '' : 's'}.`);
    } catch (err) {
      showApiError(err, 'Failed to export stock levels.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Box>
      <PageHeader
        title="Inventory"
        subtitle="Check stock levels and movements. Pack receives go through Purchase Orders. Admins can correct counts."
      />

      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid size={{ xs: 6, sm: 3 }}>
          <StatCard
            title="Total SKUs"
            value={stats?.totalSkus ?? '—'}
            gradient={['#f0f9ff', '#bae6fd']}
            color="#0369a1"
            onClick={() => handleStockFilter('all')}
            subtitle="Show all"
          />
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <StatCard
            title="Low Stock"
            value={stats?.lowStock ?? '—'}
            gradient={['#fff7ed', '#fed7aa']}
            color="#c2410c"
            onClick={() => handleStockFilter('low')}
            subtitle="Filter low stock"
          />
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <StatCard
            title="Out of Stock"
            value={stats?.outOfStock ?? '—'}
            gradient={['#fff1f2', '#fecdd3']}
            color="#be123c"
            onClick={() => handleStockFilter('out')}
            subtitle="Filter out of stock"
          />
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <StatCard
            title="Inventory Value"
            value={stats ? formatCurrency(stats.inventoryValue) : '—'}
            gradient={['#d4f5e9', '#a8e6cf']}
            color="#1b7a4e"
            subtitle="Batch qty × unit cost (or stock × cost if no batches)"
          />
        </Grid>
      </Grid>

      <Tabs
        value={pageView}
        onChange={(_, v: PageView) => setTab(v)}
        sx={{ mb: 2 }}
      >
        <Tab value="stock" label="Stock Levels" />
        <Tab value="ledger" label="Movement Ledger" />
      </Tabs>

      {pageView === 'stock' && (
        <>
          <Box sx={{ mb: 2, display: 'flex', gap: { xs: 1.5, sm: 2 }, flexWrap: 'wrap', alignItems: 'center' }}>
            <Box sx={{ flex: { xs: '1 1 100%', md: '1 1 200px' }, minWidth: 0 }}>
              <SearchBar
                value={search}
                onChange={(v) => { setFilter('search', v); }}
                placeholder="Search products..."
              />
            </Box>
            <TextField
              select
              label="Supplier"
              value={supplierId}
              onChange={(e) => { setFilter('supplierId', e.target.value); }}
              size="small"
              sx={{ flex: { xs: '1 1 calc(50% - 6px)', sm: '0 0 auto' }, minWidth: { xs: 0, sm: 180 } }}
            >
              <MenuItem value="">All Suppliers</MenuItem>
              {suppliers.map((s) => (
                <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Category"
              value={category}
              onChange={(e) => { setFilter('category', e.target.value); }}
              size="small"
              sx={{ flex: { xs: '1 1 calc(50% - 6px)', sm: '0 0 auto' }, minWidth: { xs: 0, sm: 170 } }}
            >
              <MenuItem value="">All Categories</MenuItem>
              {categoryOptions.map((c) => (
                <MenuItem key={c} value={c}>{c}</MenuItem>
              ))}
            </TextField>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={filter}
              onChange={(_, v: StockFilter | null) => {
                if (v) handleStockFilter(v);
              }}
              sx={{ flexWrap: 'wrap', maxWidth: '100%' }}
            >
              {STOCK_FILTERS.map((f) => (
                <ToggleButton key={f} value={f}>
                  {filterLabels[f]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            <Button
              variant="outlined"
              startIcon={<DownloadIcon />}
              onClick={() => void handleExportStockLevels()}
              loading={exporting}
              disabled={exporting || (data?.total ?? 0) === 0}
            >
              Export CSV
            </Button>
          </Box>

          <DataTable
            columns={columns}
            rows={items}
            loading={isLoading}
            page={page}
            pageSize={pageSize}
            total={data?.total}
            onPageChange={(p) => setFilter('page', p)}
            onPageSizeChange={(size) => { setFilters({ pageSize: size, page: 0 }); }}
            onRowClick={(row) => navigate(`/inventory/${row.id}`)}
            getRowId={(r) => r.id}
          />

          <Paper
            variant="outlined"
            sx={{
              mt: 1.5,
              px: 2,
              py: 1.25,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 1,
            }}
          >
            <Typography variant="body2" color="text.secondary">
              Filtered total ({data?.total ?? 0} product{(data?.total ?? 0) === 1 ? '' : 's'})
            </Typography>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {formatCurrency(data?.totalStockValue ?? 0)}
            </Typography>
          </Paper>
        </>
      )}

      {pageView === 'ledger' && <MovementLedgerTab />}

      <AdjustStockDialog
        open={!!adjustTarget}
        item={adjustTarget}
        createdBy={currentUser?.name ?? 'User'}
        loading={adjustMutation.isPending}
        onClose={() => setAdjustTarget(null)}
        onSubmit={(payload) => {
          adjustMutation.mutate(payload, {
            onSuccess: () => {
              showSuccess('Stock corrected.');
              setAdjustTarget(null);
            },
            onError: (err) => showApiError(err, 'Inventory update failed.'),
          });
        }}
      />
    </Box>
  );
}
