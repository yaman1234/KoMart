import { useState } from 'react';
import {
  Box,
  Card,
  Typography,
  Button,
  Chip,
  TextField,
  LinearProgress,
  Paper,
  Grid,
  MenuItem,
  Alert,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Divider,
} from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import VerifiedIcon from '@mui/icons-material/Verified';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import PersonIcon from '@mui/icons-material/Person';
import GroupIcon from '@mui/icons-material/Group';

import type { ChecklistHistoryResponse, ChecklistCategory } from '@/types';
import type { HistoryFilters } from '@/services/checklistService';

interface HistoryReportsTabProps {
  data?: ChecklistHistoryResponse;
  loading: boolean;
  filters: HistoryFilters;
  onFiltersChange: (next: HistoryFilters) => void;
  staffList: { id: string; name: string }[];
  categoryLabels: Record<ChecklistCategory, string>;
}

function getIsoDateDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(d);
}

export function HistoryReportsTab({
  data,
  loading,
  filters,
  onFiltersChange,
  staffList,
  categoryLabels,
}: HistoryReportsTabProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const items = data?.items ?? [];
  const summary = data?.summary ?? {
    totalChecklists: 0,
    completedChecklists: 0,
    overdueChecklists: 0,
    verifiedChecklists: 0,
    rejectedChecklists: 0,
    averageCompletionRate: 0,
  };

  const handleExportCsv = () => {
    if (items.length === 0) return;
    const headers = [
      'Date',
      'Due Date',
      'Title',
      'Category',
      'Target Role',
      'Assigned To',
      'Status',
      'Completed Items',
      'Total Items',
      'Completion %',
      'Verification Status',
      'Verified By',
      'Remarks',
    ];
    const escape = (val: unknown) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const rows = items.map((c) => [
      c.date,
      c.dueDate || c.date,
      c.title,
      categoryLabels[c.category] || c.category,
      c.targetRole,
      c.assignedToUserName || 'Role Broadcast',
      c.status,
      c.completedItemsCount,
      c.totalItemsCount,
      c.completionRate,
      c.verificationStatus,
      c.verifiedByName || '',
      c.managerRemarks || '',
    ]);
    const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `checklists-report-${filters.startDate || 'start'}-to-${filters.endDate || 'today'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Box>
      {/* Summary KPIs */}
      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid size={{ xs: 6, sm: 4, md: 2 }}>
          <Card variant="outlined" sx={{ p: 1.5, borderRadius: 2, textAlign: 'center' }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Total Routines
            </Typography>
            <Typography variant="h6" sx={{ fontWeight: 800 }}>
              {summary.totalChecklists}
            </Typography>
          </Card>
        </Grid>
        <Grid size={{ xs: 6, sm: 4, md: 2 }}>
          <Card variant="outlined" sx={{ p: 1.5, borderRadius: 2, textAlign: 'center' }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Completed
            </Typography>
            <Typography variant="h6" color="success.main" sx={{ fontWeight: 800 }}>
              {summary.completedChecklists}
            </Typography>
          </Card>
        </Grid>
        <Grid size={{ xs: 6, sm: 4, md: 2 }}>
          <Card variant="outlined" sx={{ p: 1.5, borderRadius: 2, textAlign: 'center' }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Avg Completion
            </Typography>
            <Typography variant="h6" color="primary.main" sx={{ fontWeight: 800 }}>
              {summary.averageCompletionRate}%
            </Typography>
          </Card>
        </Grid>
        <Grid size={{ xs: 6, sm: 4, md: 2 }}>
          <Card variant="outlined" sx={{ p: 1.5, borderRadius: 2, textAlign: 'center' }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Signed Off
            </Typography>
            <Typography variant="h6" color="success.dark" sx={{ fontWeight: 800 }}>
              {summary.verifiedChecklists}
            </Typography>
          </Card>
        </Grid>
        <Grid size={{ xs: 6, sm: 4, md: 2 }}>
          <Card variant="outlined" sx={{ p: 1.5, borderRadius: 2, textAlign: 'center' }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Overdue
            </Typography>
            <Typography variant="h6" color="error.main" sx={{ fontWeight: 800 }}>
              {summary.overdueChecklists}
            </Typography>
          </Card>
        </Grid>
        <Grid size={{ xs: 6, sm: 4, md: 2 }}>
          <Card variant="outlined" sx={{ p: 1.5, borderRadius: 2, textAlign: 'center' }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Rejected
            </Typography>
            <Typography variant="h6" color="warning.main" sx={{ fontWeight: 800 }}>
              {summary.rejectedChecklists}
            </Typography>
          </Card>
        </Grid>
      </Grid>

      {/* Filter Bar */}
      <Paper variant="outlined" sx={{ p: 2, mb: 3, borderRadius: 2.5 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', justifyContent: 'space-between' }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' }}>
            <TextField
              type="date"
              size="small"
              label="From Date"
              value={filters.startDate || ''}
              onChange={(e) => onFiltersChange({ ...filters, startDate: e.target.value })}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ width: 155 }}
            />
            <TextField
              type="date"
              size="small"
              label="To Date"
              value={filters.endDate || ''}
              onChange={(e) => onFiltersChange({ ...filters, endDate: e.target.value })}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ width: 155 }}
            />
            <Button
              size="small"
              variant="outlined"
              onClick={() =>
                onFiltersChange({
                  ...filters,
                  startDate: getIsoDateDaysAgo(6),
                  endDate: getIsoDateDaysAgo(0),
                })
              }
            >
              Last 7 Days
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={() =>
                onFiltersChange({
                  ...filters,
                  startDate: getIsoDateDaysAgo(29),
                  endDate: getIsoDateDaysAgo(0),
                })
              }
            >
              Last 30 Days
            </Button>
            <TextField
              select
              size="small"
              label="Assigned User"
              value={filters.assignedToUserId || ''}
              onChange={(e) =>
                onFiltersChange({ ...filters, assignedToUserId: e.target.value || undefined })
              }
              sx={{ minWidth: 160 }}
            >
              <MenuItem value="">All Staff</MenuItem>
              <MenuItem value="__role__">Role-Broadcast</MenuItem>
              {staffList.map((u) => (
                <MenuItem key={u.id} value={u.id}>
                  {u.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Category"
              value={filters.category || ''}
              onChange={(e) =>
                onFiltersChange({ ...filters, category: e.target.value || undefined })
              }
              sx={{ minWidth: 145 }}
            >
              <MenuItem value="">All Categories</MenuItem>
              {Object.entries(categoryLabels).map(([k, v]) => (
                <MenuItem key={k} value={k}>
                  {v}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Verification"
              value={filters.verificationStatus || ''}
              onChange={(e) =>
                onFiltersChange({ ...filters, verificationStatus: e.target.value || undefined })
              }
              sx={{ minWidth: 145 }}
            >
              <MenuItem value="">All</MenuItem>
              <MenuItem value="verified">Signed Off</MenuItem>
              <MenuItem value="pending">Awaiting Sign-Off</MenuItem>
              <MenuItem value="rejected">Rejected</MenuItem>
            </TextField>
          </Box>

          <Button
            size="small"
            variant="contained"
            startIcon={<DownloadIcon />}
            disabled={items.length === 0}
            onClick={handleExportCsv}
          >
            Export CSV
          </Button>
        </Box>
      </Paper>

      {/* Historic Records List */}
      {loading ? (
        <LinearProgress />
      ) : items.length === 0 ? (
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          No historic checklist records found for the selected date range and filters.
        </Alert>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {items.map((c) => (
            <Accordion
              key={c.id}
              expanded={Boolean(expandedIds[c.id])}
              onChange={(_, exp) => setExpandedIds((prev) => ({ ...prev, [c.id]: exp }))}
              variant="outlined"
              disableGutters
              sx={{ borderRadius: '10px !important', overflow: 'hidden', '&:before': { display: 'none' } }}
            >
              <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ px: 2 }}>
                <Box
                  sx={{
                    display: 'flex',
                    flexDirection: { xs: 'column', md: 'row' },
                    justifyContent: 'space-between',
                    alignItems: { xs: 'flex-start', md: 'center' },
                    width: '100%',
                    pr: 1.5,
                    gap: 1,
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Chip size="small" label={c.date} sx={{ fontWeight: 700, height: 22 }} />
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                      {c.title}
                    </Typography>
                    <Chip
                      size="small"
                      label={categoryLabels[c.category] || c.category}
                      variant="outlined"
                      sx={{ height: 20, fontSize: '0.7rem' }}
                    />
                    {c.assignedToUserName ? (
                      <Chip
                        size="small"
                        icon={<PersonIcon sx={{ fontSize: '0.8rem !important' }} />}
                        label={c.assignedToUserName}
                        color="primary"
                        variant="outlined"
                        sx={{ height: 20, fontSize: '0.7rem' }}
                      />
                    ) : (
                      <Chip
                        size="small"
                        icon={<GroupIcon sx={{ fontSize: '0.8rem !important' }} />}
                        label={c.targetRole}
                        sx={{ height: 20, fontSize: '0.7rem', textTransform: 'capitalize' }}
                      />
                    )}
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography variant="caption" sx={{ fontWeight: 700 }}>
                      {c.completedItemsCount}/{c.totalItemsCount} ({c.completionRate}%)
                    </Typography>
                    <Chip
                      size="small"
                      label={c.status.replace('_', ' ')}
                      color={
                        c.status === 'completed'
                          ? 'success'
                          : c.status === 'overdue'
                            ? 'error'
                            : 'default'
                      }
                      sx={{ textTransform: 'capitalize', height: 22 }}
                    />
                    {c.verificationStatus === 'verified' && c.verifiedByName && (
                      <Chip
                        size="small"
                        icon={<VerifiedIcon />}
                        label={c.verifiedByName}
                        color="success"
                        variant="outlined"
                        sx={{ height: 22 }}
                      />
                    )}
                    {c.verificationStatus === 'rejected' && (
                      <Chip
                        size="small"
                        icon={<WarningAmberIcon />}
                        label="Rejected"
                        color="warning"
                        sx={{ height: 22 }}
                      />
                    )}
                  </Box>
                </Box>
              </AccordionSummary>

              <AccordionDetails sx={{ pt: 0, px: 2.5, pb: 2 }}>
                <Divider sx={{ mb: 1.5 }} />
                <List dense disablePadding>
                  {c.items.map((item) => (
                    <ListItem key={item.id} disablePadding sx={{ py: 0.5 }}>
                      <ListItemIcon sx={{ minWidth: 30 }}>
                        {item.isCompleted ? (
                          <CheckCircleIcon color="success" fontSize="small" />
                        ) : (
                          <RadioButtonUncheckedIcon color="disabled" fontSize="small" />
                        )}
                      </ListItemIcon>
                      <ListItemText
                        primary={
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <Typography variant="body2">{item.title}</Typography>
                            {item.numericInput !== undefined && item.numericInput !== null && (
                              <Chip
                                size="small"
                                label={`${item.numericInput} ${item.numericUnit || ''}`.trim()}
                                color="primary"
                                variant="outlined"
                                sx={{ height: 20, fontSize: '0.7rem' }}
                              />
                            )}
                          </Box>
                        }
                        secondary={
                          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                            {item.completedByName && (
                              <Typography variant="caption" color="text.secondary">
                                Done by {item.completedByName}
                                {item.completedAt
                                  ? ` at ${new Date(item.completedAt).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}`
                                  : ''}
                              </Typography>
                            )}
                            {item.notes && (
                              <Typography variant="caption" color="text.secondary">
                                Note: "{item.notes}"
                              </Typography>
                            )}
                          </Box>
                        }
                      />
                    </ListItem>
                  ))}
                </List>
                {c.managerRemarks && (
                  <Box sx={{ mt: 1.5, p: 1, bgcolor: 'action.hover', borderRadius: 1.5 }}>
                    <Typography variant="caption" color="text.secondary">
                      <strong>Manager Remarks:</strong> {c.managerRemarks}
                    </Typography>
                  </Box>
                )}
              </AccordionDetails>
            </Accordion>
          ))}
        </Box>
      )}
    </Box>
  );
}
