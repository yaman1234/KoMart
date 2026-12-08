import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  Collapse,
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
  Tooltip,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import LinkOutlinedIcon from '@mui/icons-material/LinkOutlined';
import { Link as RouterLink } from 'react-router-dom';
import { inventoryService, walletService } from '@/services';
import type { InventoryMovement, Transaction, WalletLedgerEntry } from '@/types';
import { formatAmount, formatCurrency } from '@/utils';
import { useFormatDate } from '@/hooks/useFormatDate';

function SectionLoading() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
      <CircularProgress size={22} />
    </Box>
  );
}

function SectionError({ label }: { label: string }) {
  return <Alert severity="error">Unable to load {label} for this sale.</Alert>;
}

async function fetchAllSaleMovements(transaction: Transaction): Promise<InventoryMovement[]> {
  const pageSize = 100;
  const fetchPage = (page: number, search?: string) =>
    inventoryService.getMovements({
      referenceId: search ? undefined : transaction.id,
      search,
      page,
      pageSize,
    });
  const first = await fetchPage(1);
  let search: string | undefined;
  if (first.total === 0) {
    // Older sales may not carry reference ids on their stock rows; fall back
    // to matching the bill number, which the movement search supports.
    const fallback = await fetchPage(1, transaction.transactionNumber);
    if (fallback.total > 0) {
      first.data = fallback.data;
      first.total = fallback.total;
      first.totalPages = fallback.totalPages;
      search = transaction.transactionNumber;
    }
  }
  const movements = [...first.data];
  const totalPages = first.totalPages ?? 1;
  const remaining = [];
  for (let page = 2; page <= totalPages; page += 1) {
    remaining.push(
      inventoryService
        .getMovements({
          referenceId: search ? undefined : transaction.id,
          search,
          page,
          pageSize,
        })
        .then((res) => res.data),
    );
  }
  const laterPages = await Promise.all(remaining);
  return movements.concat(...laterPages);
}

export function SaleAssociatedRecords({ transaction }: { transaction: Transaction }) {
  const [activeTab, setActiveTab] = useState<'wallet' | 'movements'>('wallet');
  const [recordsOpen, setRecordsOpen] = useState(false);
  const formatDate = useFormatDate();

  const walletQuery = useQuery({
    queryKey: ['saleWalletLedger', transaction.id],
    queryFn: () => walletService.getLedger({ referenceId: transaction.id, limit: 100 }),
  });
  const walletEntries = (walletQuery.data ?? []) as WalletLedgerEntry[];

  const movementsQuery = useQuery({
    queryKey: ['saleMovements', transaction.id],
    queryFn: () => fetchAllSaleMovements(transaction),
  });
  const movements = (movementsQuery.data ?? []).slice().sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  const totalMovementOut = movements
    .filter((m) => m.quantity < 0)
    .reduce((sum, m) => sum + Math.abs(m.quantity), 0);
  const totalMovementIn = movements
    .filter((m) => m.quantity > 0)
    .reduce((sum, m) => sum + m.quantity, 0);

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
            label={`Wallet: ${walletEntries.length}`}
            size="small"
            sx={{ height: 20, fontSize: '0.7rem', bgcolor: 'rgba(255,255,255,0.18)', color: '#fff', border: '1px solid rgba(255,255,255,0.35)', fontWeight: 600 }}
          />
          <Chip
            label={`Movements: ${movements.length}`}
            size="small"
            sx={{ height: 20, fontSize: '0.7rem', bgcolor: 'rgba(255,255,255,0.18)', color: '#fff', border: '1px solid rgba(255,255,255,0.35)', fontWeight: 600 }}
          />
          <Tooltip title={recordsOpen ? 'Collapse associated records' : 'Expand associated records'}>
            <IconButton
              size="small"
              aria-label={recordsOpen ? 'Collapse associated records' : 'Expand associated records'}
              aria-expanded={recordsOpen}
              aria-controls="sale-associated-records"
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

      <Collapse id="sale-associated-records" in={recordsOpen} timeout="auto" unmountOnExit>
        <Box sx={{ p: 2 }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Wallet movements and stock ledger entries created for sale {transaction.transactionNumber}
            (matched by transaction ID {transaction.id}).
          </Typography>
          <Tabs
            value={activeTab}
            onChange={(_, value: 'wallet' | 'movements') => setActiveTab(value)}
            variant="scrollable"
            scrollButtons="auto"
            sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab value="wallet" label={`Wallet Ledger (${walletEntries.length})`} />
            <Tab value="movements" label={`Movement Ledger (${movements.length})`} />
          </Tabs>

          {activeTab === 'wallet' && (
            <Box>
              {walletQuery.isLoading ? <SectionLoading /> : walletQuery.isError ? <SectionError label="wallet ledger entries" /> : (
                walletEntries.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    No linked wallet ledger entries (cash sales post to the cash wallet; credit or unpaid methods do not).
                  </Typography>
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
                        {walletEntries.map((entry) => (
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
                                to={`/accounts?referenceId=${encodeURIComponent(entry.referenceId || transaction.id)}`}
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

          {activeTab === 'movements' && (
            <Box>
              {movementsQuery.isLoading ? <SectionLoading /> : movementsQuery.isError ? <SectionError label="inventory movement ledger" /> : (
                movements.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    No linked inventory movement entries.
                  </Typography>
                ) : (
                  <>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                      Qty out: {formatAmount(totalMovementOut)} · Qty back in: {formatAmount(totalMovementIn)}
                    </Typography>
                    <TableContainer>
                      <Table size="small">
                        <TableHead>
                          <TableRow>
                            <TableCell>Date</TableCell>
                            <TableCell>Product</TableCell>
                            <TableCell>Movement</TableCell>
                            <TableCell>Direction</TableCell>
                            <TableCell align="right">Qty</TableCell>
                            <TableCell align="right">Stock after</TableCell>
                            <TableCell>Reason</TableCell>
                            <TableCell>Reference</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {movements.map((movement) => (
                            <TableRow key={movement.id}>
                              <TableCell>{formatDate(movement.createdAt)}</TableCell>
                              <TableCell>
                                <Link component={RouterLink} to={`/inventory/${movement.productId}`}>
                                  {movement.productName || movement.productSku}
                                </Link>
                              </TableCell>
                              <TableCell>{movement.movementLabel}</TableCell>
                              <TableCell sx={{ textTransform: 'capitalize' }}>{movement.direction}</TableCell>
                              <TableCell
                                align="right"
                                sx={{ color: movement.quantity < 0 ? 'error.main' : 'success.main', fontWeight: 600 }}
                              >
                                {movement.quantity > 0 ? `+${movement.quantity}` : movement.quantity}
                              </TableCell>
                              <TableCell align="right">{movement.stockAfter}</TableCell>
                              <TableCell>{movement.reason || '—'}</TableCell>
                              <TableCell>{movement.transactionNumber || movement.referenceLabel}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </>
                )
              )}
            </Box>
          )}
        </Box>
      </Collapse>
    </Paper>
  );
}
