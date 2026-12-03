import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Chip,
  Collapse,
  CircularProgress,
  IconButton,
  Link,
  Paper,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  Typography,
  Tooltip,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import LinkOutlinedIcon from '@mui/icons-material/LinkOutlined';
import { Link as RouterLink } from 'react-router-dom';
import { expenseService, inventoryService, walletService } from '@/services';
import type { Expense, InventoryBatch, PurchaseOrder, WalletLedgerEntry } from '@/types';
import { formatCurrency, formatExpiryDate } from '@/utils';
import { useFormatDate } from '@/hooks/useFormatDate';

interface PurchaseOrderBatchRecord {
  productId: string;
  productName: string;
  batch: InventoryBatch;
}

function SectionLoading() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
      <CircularProgress size={22} />
    </Box>
  );
}

function SectionError({ label }: { label: string }) {
  return <Alert severity="error">Unable to load {label} for this purchase order.</Alert>;
}

export function PurchaseOrderImpactDetails({ purchaseOrder }: { purchaseOrder: PurchaseOrder }) {
  const [activeTab, setActiveTab] = useState<'expenses' | 'wallet' | 'inventory'>('expenses');
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [batchSortDirection, setBatchSortDirection] = useState<'asc' | 'desc'>('asc');
  const formatDate = useFormatDate();
  const productIds = [...new Set(
    purchaseOrder.items
      .filter((item) => item.receivedQuantity > 0)
      .map((item) => item.productId),
  )].sort();

  const expensesQuery = useQuery({
    queryKey: ['purchaseOrderExpenses', purchaseOrder.id],
    queryFn: () => expenseService.getAll({
      purchaseOrderId: purchaseOrder.id,
      page: 1,
      pageSize: 2000,
    }),
  });
  const expenses = expensesQuery.data?.data ?? [];
  const expenseIds = expenses.map((expense) => expense.id).sort();

  const ledgerQuery = useQuery({
    queryKey: ['purchaseOrderWalletLedger', purchaseOrder.id, expenseIds],
    queryFn: async () => {
      const referenceIds = [...new Set([purchaseOrder.id, ...expenseIds])];
      const entries = await Promise.all(
        referenceIds.map((referenceId) => walletService.getLedger({ referenceId, limit: 100 })),
      );
      const uniqueEntries = new Map<string, WalletLedgerEntry>();
      entries.flat().forEach((entry) => uniqueEntries.set(entry.id, entry));
      return [...uniqueEntries.values()].sort((a, b) => b.date.localeCompare(a.date));
    },
    enabled: expensesQuery.isSuccess,
  });

  const batchesQuery = useQuery({
    queryKey: ['purchaseOrderInventoryBatches', purchaseOrder.id, productIds],
    queryFn: async (): Promise<PurchaseOrderBatchRecord[]> => {
      const items = await Promise.all(productIds.map((productId) => inventoryService.getItem(productId)));
      return items.flatMap((item) =>
        item.batches
          .filter((batch) => batch.purchaseOrderId === purchaseOrder.id)
          .map((batch) => ({ productId: item.id, productName: item.name, batch })),
      );
    },
  });

  const ledgerEntries = ledgerQuery.data ?? [];
  const batchRecords = batchesQuery.data ?? [];
  const sortedBatchRecords = [...batchRecords].sort((a, b) => {
    const comparison = a.batch.batchNumber.localeCompare(b.batch.batchNumber, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    return batchSortDirection === 'asc' ? comparison : -comparison;
  });

  return (
    <Paper variant="outlined" sx={{ mt: 3, mb: 3, overflow: 'hidden' }}>
      <Box
        onClick={() => setRecordsOpen((open) => !open)}
        sx={{
          px: 2,
          py: 1.5,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          background: 'linear-gradient(135deg, #0f766e 0%, #0d9488 60%, #14b8a6 100%)',
          borderRadius: '4px 4px 0 0',
          cursor: 'pointer',
          userSelect: 'none',
          '&:hover': { filter: 'brightness(1.08)' },
        }}
      >
        <LinkOutlinedIcon fontSize="small" sx={{ color: 'rgba(255,255,255,0.85)' }} />
        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#fff', letterSpacing: 0.3 }}>
          Associated Records
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, ml: 'auto' }}>
          <Chip
            label={`Expenses: ${expenses.length}`}
            size="small"
            sx={{ height: 20, fontSize: '0.7rem', bgcolor: 'rgba(255,255,255,0.18)', color: '#fff', border: '1px solid rgba(255,255,255,0.35)', fontWeight: 600 }}
          />
          <Chip
            label={`Wallet: ${ledgerEntries.length}`}
            size="small"
            sx={{ height: 20, fontSize: '0.7rem', bgcolor: 'rgba(255,255,255,0.18)', color: '#fff', border: '1px solid rgba(255,255,255,0.35)', fontWeight: 600 }}
          />
          <Chip
            label={`Batches: ${batchRecords.length}`}
            size="small"
            sx={{ height: 20, fontSize: '0.7rem', bgcolor: 'rgba(255,255,255,0.18)', color: '#fff', border: '1px solid rgba(255,255,255,0.35)', fontWeight: 600 }}
          />
          <Tooltip title={recordsOpen ? 'Collapse associated records' : 'Expand associated records'}>
            <IconButton
              size="small"
              aria-label={recordsOpen ? 'Collapse associated records' : 'Expand associated records'}
              aria-expanded={recordsOpen}
              aria-controls="purchase-order-associated-records"
              onClick={(event) => { event.stopPropagation(); setRecordsOpen((open) => !open); }}
              sx={{ color: '#fff' }}
            >
              <ExpandMoreIcon
                sx={{
                  fontSize: 20,
                  transition: 'transform 0.2s',
                  transform: recordsOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                }}
              />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      <Collapse
        id="purchase-order-associated-records"
        in={recordsOpen}
        timeout="auto"
        unmountOnExit
      >
        <Box sx={{ p: 2 }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Expenses, wallet movements, and inventory batches created or affected by this order.
          </Typography>
          <Tabs
            value={activeTab}
            onChange={(_, value: 'expenses' | 'wallet' | 'inventory') => setActiveTab(value)}
            variant="scrollable"
            scrollButtons="auto"
            sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab value="expenses" label={`Expense Records (${expenses.length})`} />
            <Tab value="wallet" label={`Wallet Ledger (${ledgerEntries.length})`} />
            <Tab value="inventory" label={`Inventory Batches (${batchRecords.length})`} />
          </Tabs>

          {activeTab === 'expenses' && (
            <Box>
              {expensesQuery.isLoading ? <SectionLoading /> : expensesQuery.isError ? <SectionError label="expense records" /> : (
                expenses.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">No linked expense records.</Typography>
                ) : (
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Date</TableCell>
                          <TableCell>Expense</TableCell>
                          <TableCell>Paid to</TableCell>
                          <TableCell>Payment method</TableCell>
                          <TableCell align="right">Amount</TableCell>
                          <TableCell>Record</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {expenses.map((expense: Expense) => (
                          <TableRow key={expense.id}>
                            <TableCell>{formatDate(expense.date)}</TableCell>
                            <TableCell>{expense.title}</TableCell>
                            <TableCell>{expense.paidTo || '—'}</TableCell>
                            <TableCell sx={{ textTransform: 'capitalize' }}>{expense.paymentMethod || '—'}</TableCell>
                            <TableCell align="right">{formatCurrency(expense.amount)}</TableCell>
                            <TableCell>
                              <Link component={RouterLink} to={`/expenses/${expense.id}`}>View</Link>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )
              )}
            </Box>
          )}

          {activeTab === 'wallet' && (
            <Box>
              {ledgerQuery.isLoading ? <SectionLoading /> : ledgerQuery.isError ? <SectionError label="wallet ledger details" /> : (
                ledgerEntries.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">No linked wallet ledger entries.</Typography>
                ) : (
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Date</TableCell>
                          <TableCell>Wallet</TableCell>
                          <TableCell>Entry</TableCell>
                          <TableCell>Direction</TableCell>
                          <TableCell>Remarks</TableCell>
                          <TableCell align="right">Amount</TableCell>
                          <TableCell>Reference</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {ledgerEntries.map((entry) => (
                          <TableRow key={entry.id}>
                            <TableCell>{formatDate(entry.date)}</TableCell>
                            <TableCell sx={{ textTransform: 'capitalize' }}>{entry.wallet}</TableCell>
                            <TableCell>{entry.entryType}</TableCell>
                            <TableCell sx={{ textTransform: 'capitalize' }}>{entry.direction}</TableCell>
                            <TableCell>{entry.remarks || '—'}</TableCell>
                            <TableCell align="right">{formatCurrency(entry.amount)}</TableCell>
                            <TableCell>
                              <Link
                                component={RouterLink}
                                to={`/accounts?referenceId=${encodeURIComponent(entry.referenceId || purchaseOrder.id)}`}
                              >
                                View
                              </Link>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )
              )}
            </Box>
          )}

          {activeTab === 'inventory' && (
            <Box>
              {batchesQuery.isLoading ? <SectionLoading /> : batchesQuery.isError ? <SectionError label="inventory batches" /> : (
                batchRecords.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">No inventory batches are linked to this order.</Typography>
                ) : (
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Product</TableCell>
                          <TableCell>
                            <TableSortLabel
                              active
                              direction={batchSortDirection}
                              onClick={() => setBatchSortDirection((direction) => direction === 'asc' ? 'desc' : 'asc')}
                            >
                              Batch
                            </TableSortLabel>
                          </TableCell>
                          <TableCell align="right">Received</TableCell>
                          <TableCell align="right">Remaining</TableCell>
                          <TableCell align="right">Unit cost</TableCell>
                          <TableCell>Expiry</TableCell>
                          <TableCell>Received at</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {sortedBatchRecords.map(({ productId, productName, batch }) => (
                          <TableRow key={batch.id}>
                            <TableCell>
                              <Link component={RouterLink} to={`/inventory/${productId}`}>{productName}</Link>
                            </TableCell>
                            <TableCell>{batch.batchNumber}</TableCell>
                            <TableCell align="right">{batch.receivedQuantity ?? '—'}</TableCell>
                            <TableCell align="right">{batch.quantity}</TableCell>
                            <TableCell align="right">{batch.unitCost != null ? formatCurrency(batch.unitCost) : '—'}</TableCell>
                            <TableCell>{batch.expiryDate ? formatExpiryDate(batch.expiryDate) : '—'}</TableCell>
                            <TableCell>{formatDate(batch.receivedAt)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )
              )}
            </Box>
          )}
        </Box>
      </Collapse>
    </Paper>
  );
}
