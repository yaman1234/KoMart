import { useState, useMemo } from 'react';
import {
  Box,
  Card,
  Typography,
  Button,
  Chip,
  IconButton,
  TextField,
  LinearProgress,
  Paper,
  Grid,
  MenuItem,
  Alert,
  Tooltip,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Divider,
} from '@mui/material';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import DeleteIcon from '@mui/icons-material/Delete';
import VerifiedIcon from '@mui/icons-material/Verified';
import SpeedIcon from '@mui/icons-material/Speed';
import PendingActionsIcon from '@mui/icons-material/PendingActions';
import PlayCircleFilledWhiteIcon from '@mui/icons-material/PlayCircleFilledWhite';
import TodayIcon from '@mui/icons-material/Today';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import PersonIcon from '@mui/icons-material/Person';
import GroupIcon from '@mui/icons-material/Group';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import DateRangeIcon from '@mui/icons-material/DateRange';

import type { DailyChecklist, ChecklistCategory } from '@/types';
import type { OverviewFilters } from '@/services/checklistService';

interface StoreMonitorTabProps {
  overviewList: DailyChecklist[];
  loading: boolean;
  filters: OverviewFilters;
  onFiltersChange: (next: OverviewFilters) => void;
  staffList: { id: string; name: string }[];
  categoryLabels: Record<ChecklistCategory, string>;
  onGenerateDaily: () => void;
  isGenerating: boolean;
  onOpenVerify: (checklist: DailyChecklist) => void;
  onDeleteChecklist: (checklistId: string, title: string) => void;
}

export function StoreMonitorTab({
  overviewList,
  loading,
  filters,
  onFiltersChange,
  staffList,
  categoryLabels,
  onGenerateDaily,
  isGenerating,
  onOpenVerify,
  onDeleteChecklist,
}: StoreMonitorTabProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const overviewStats = useMemo(() => {
    const list = Array.isArray(overviewList) ? overviewList : [];
    const total = list.length;
    const completed = list.filter((c) => c.status === 'completed').length;
    const totalItems = list.reduce((acc, c) => acc + (c?.totalItemsCount || 0), 0);
    const completedItems = list.reduce((acc, c) => acc + (c?.completedItemsCount || 0), 0);
    const overallRate = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;
    const pendingVerification = list.filter(
      (c) =>
        c.status === 'completed' &&
        c.verificationStatus !== 'verified' &&
        !c.verifiedByUserId
    ).length;

    return { total, completed, overallRate, pendingVerification };
  }, [overviewList]);

  const allExpanded =
    overviewList.length > 0 && overviewList.every((c) => Boolean(expandedIds[c.id]));

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedIds({});
    } else {
      const next: Record<string, boolean> = {};
      overviewList.forEach((c) => {
        next[c.id] = true;
      });
      setExpandedIds(next);
    }
  };

  const handleAccordionChange = (id: string) => (_: unknown, isExpanded: boolean) => {
    setExpandedIds((prev) => ({ ...prev, [id]: isExpanded }));
  };

  return (
    <Box>
      {/* KPI Summary Cards */}
      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid size={{ xs: 6, sm: 3 }}>
          <Card variant="outlined" sx={{ p: 2, borderRadius: 2.5, textAlign: 'center' }}>
            <Box sx={{ display: 'flex', justifyContent: 'center', mb: 0.5 }}>
              <AssignmentTurnedInIcon color="action" fontSize="small" />
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Active Routines
            </Typography>
            <Typography variant="h5" sx={{ fontWeight: 800, mt: 0.5 }}>
              {overviewStats.total}
            </Typography>
          </Card>
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <Card variant="outlined" sx={{ p: 2, borderRadius: 2.5, textAlign: 'center' }}>
            <Box sx={{ display: 'flex', justifyContent: 'center', mb: 0.5 }}>
              <CheckCircleIcon color="success" fontSize="small" />
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Fully Done
            </Typography>
            <Typography variant="h5" color="success.main" sx={{ fontWeight: 800, mt: 0.5 }}>
              {overviewStats.completed}
            </Typography>
          </Card>
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <Card variant="outlined" sx={{ p: 2, borderRadius: 2.5, textAlign: 'center' }}>
            <Box sx={{ display: 'flex', justifyContent: 'center', mb: 0.5 }}>
              <SpeedIcon color="primary" fontSize="small" />
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Store Progress
            </Typography>
            <Typography variant="h5" color="primary.main" sx={{ fontWeight: 800, mt: 0.5 }}>
              {overviewStats.overallRate}%
            </Typography>
          </Card>
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <Card variant="outlined" sx={{ p: 2, borderRadius: 2.5, textAlign: 'center' }}>
            <Box sx={{ display: 'flex', justifyContent: 'center', mb: 0.5 }}>
              <PendingActionsIcon color="warning" fontSize="small" />
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Awaiting Sign-Off
            </Typography>
            <Typography variant="h5" color="warning.main" sx={{ fontWeight: 800, mt: 0.5 }}>
              {overviewStats.pendingVerification}
            </Typography>
          </Card>
        </Grid>
      </Grid>

      {/* Filters & Generation Control */}
      <Paper variant="outlined" sx={{ p: 2, mb: 3, borderRadius: 2.5 }}>
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 1.5,
          }}
        >
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
            <TextField
              type="date"
              size="small"
              label="Audit Date"
              value={filters.date || ''}
              onChange={(e) => onFiltersChange({ ...filters, date: e.target.value })}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ width: 160 }}
            />
            <TextField
              select
              size="small"
              label="Assigned User"
              value={filters.assignedToUserId || ''}
              onChange={(e) =>
                onFiltersChange({ ...filters, assignedToUserId: e.target.value || undefined })
              }
              sx={{ minWidth: 170 }}
            >
              <MenuItem value="">All Staff</MenuItem>
              <MenuItem value="__role__">Role-Broadcast Only</MenuItem>
              {staffList.map((u) => (
                <MenuItem key={u.id} value={u.id}>
                  {u.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Role"
              value={filters.targetRole || ''}
              onChange={(e) =>
                onFiltersChange({ ...filters, targetRole: e.target.value || undefined })
              }
              sx={{ minWidth: 130 }}
            >
              <MenuItem value="">All Roles</MenuItem>
              <MenuItem value="all">All Staff</MenuItem>
              <MenuItem value="cashier">Cashier</MenuItem>
              <MenuItem value="manager">Manager</MenuItem>
            </TextField>
            <TextField
              select
              size="small"
              label="Status"
              value={filters.status || ''}
              onChange={(e) =>
                onFiltersChange({ ...filters, status: e.target.value || undefined })
              }
              sx={{ minWidth: 140 }}
            >
              <MenuItem value="">All Statuses</MenuItem>
              <MenuItem value="pending">Pending</MenuItem>
              <MenuItem value="in_progress">In Progress</MenuItem>
              <MenuItem value="completed">Completed</MenuItem>
              <MenuItem value="overdue">Overdue</MenuItem>
            </TextField>
            <TextField
              select
              size="small"
              label="Category"
              value={filters.category || ''}
              onChange={(e) =>
                onFiltersChange({ ...filters, category: e.target.value || undefined })
              }
              sx={{ minWidth: 150 }}
            >
              <MenuItem value="">All Categories</MenuItem>
              {Object.entries(categoryLabels).map(([k, v]) => (
                <MenuItem key={k} value={k}>
                  {v}
                </MenuItem>
              ))}
            </TextField>
            {filters.date && (
              <Button
                size="small"
                startIcon={<TodayIcon />}
                onClick={() => onFiltersChange({ ...filters, date: '' })}
              >
                Today
              </Button>
            )}
          </Box>

          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            {overviewList.length > 0 && (
              <Button
                size="small"
                variant="text"
                startIcon={allExpanded ? <UnfoldLessIcon /> : <UnfoldMoreIcon />}
                onClick={handleToggleExpandAll}
              >
                {allExpanded ? 'Collapse All' : 'Expand All'}
              </Button>
            )}
            <Tooltip title="Generates checklist instances from all active templates scheduled for this date">
              <Button
                variant="outlined"
                size="small"
                startIcon={<PlayCircleFilledWhiteIcon />}
                disabled={isGenerating}
                onClick={onGenerateDaily}
              >
                {isGenerating ? 'Generating...' : "Generate Today's Checklists"}
              </Button>
            </Tooltip>
          </Box>
        </Box>
      </Paper>

      {/* Accordion List */}
      {loading ? (
        <LinearProgress />
      ) : overviewList.length === 0 ? (
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          No checklists match the selected filters for this date. Click "Generate Today's Checklists" to load routines from active templates.
        </Alert>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {overviewList.map((c) => {
            const hasIncompleteMandatory = c.items.some((i) => i.isMandatory && !i.isCompleted);
            const hasNoCompletedItems = c.totalItemsCount > 0 && c.completedItemsCount === 0;
            const cannotVerify = hasIncompleteMandatory || hasNoCompletedItems;

            return (
              <Accordion
                key={c.id}
                expanded={Boolean(expandedIds[c.id])}
                onChange={handleAccordionChange(c.id)}
                variant="outlined"
                disableGutters
                sx={{
                  borderRadius: '10px !important',
                  overflow: 'hidden',
                  '&:before': { display: 'none' },
                  borderLeft: '4px solid',
                  borderLeftColor:
                    c.isOverdue
                      ? 'error.main'
                      : c.verificationStatus === 'rejected'
                        ? 'warning.main'
                        : c.status === 'completed'
                          ? c.verifiedByName
                            ? 'success.main'
                            : 'warning.main'
                          : 'primary.main',
                }}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ px: 2, py: 0.75 }}>
                  <Box
                    sx={{
                      display: 'flex',
                      flexDirection: { xs: 'column', md: 'row' },
                      justifyContent: 'space-between',
                      alignItems: { xs: 'flex-start', md: 'center' },
                      width: '100%',
                      pr: 1.5,
                      gap: 1.5,
                    }}
                  >
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                          {c.title}
                        </Typography>
                        <Chip
                          size="small"
                          label={categoryLabels[c.category] || c.category}
                          variant="outlined"
                          sx={{ height: 22, fontSize: '0.72rem' }}
                        />
                        {c.assignedToUserName ? (
                          <Chip
                            size="small"
                            icon={<PersonIcon sx={{ fontSize: '0.85rem !important' }} />}
                            label={c.assignedToUserName}
                            color="primary"
                            variant="outlined"
                            sx={{ height: 22, fontSize: '0.72rem', fontWeight: 600 }}
                          />
                        ) : (
                          <Chip
                            size="small"
                            icon={<GroupIcon sx={{ fontSize: '0.85rem !important' }} />}
                            label={`Role: ${c.targetRole}`}
                            sx={{ height: 22, fontSize: '0.72rem', textTransform: 'capitalize' }}
                          />
                        )}
                        {c.taskType === 'multi_day' && c.dueDate && (
                          <Chip
                            size="small"
                            icon={<DateRangeIcon sx={{ fontSize: '0.85rem !important' }} />}
                            label={`Due ${c.dueDate}`}
                            color={c.isOverdue ? 'error' : 'info'}
                            variant="outlined"
                            sx={{ height: 22, fontSize: '0.72rem' }}
                          />
                        )}
                      </Box>
                    </Box>

                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1.5,
                        flexWrap: 'wrap',
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Box sx={{ width: 120 }}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.25 }}>
                          <Typography variant="caption" color="text.secondary">
                            {c.completedItemsCount}/{c.totalItemsCount}
                          </Typography>
                          <Typography variant="caption" sx={{ fontWeight: 700 }}>
                            {c.completionRate}%
                          </Typography>
                        </Box>
                        <LinearProgress
                          variant="determinate"
                          value={c.completionRate}
                          color={
                            c.isOverdue
                              ? 'error'
                              : c.status === 'completed'
                                ? 'success'
                                : 'primary'
                          }
                          sx={{ height: 6, borderRadius: 3 }}
                        />
                      </Box>

                      <Chip
                        size="small"
                        label={c.status.replace('_', ' ')}
                        color={
                          c.status === 'completed'
                            ? 'success'
                            : c.status === 'overdue'
                              ? 'error'
                              : c.status === 'in_progress'
                                ? 'primary'
                                : 'default'
                        }
                        sx={{ textTransform: 'capitalize', fontWeight: 600 }}
                      />

                      {c.verificationStatus === 'verified' && c.verifiedByName && (
                        <Chip
                          icon={<VerifiedIcon />}
                          label={`Signed off (${c.verifiedByName})`}
                          color="success"
                          size="small"
                          variant="outlined"
                        />
                      )}
                      {c.verificationStatus === 'rejected' && (
                        <Chip
                          icon={<WarningAmberIcon />}
                          label="Rework Requested"
                          color="warning"
                          size="small"
                        />
                      )}

                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => onDeleteChecklist(c.id, c.title)}
                        title="Delete this checklist"
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Box>
                  </Box>
                </AccordionSummary>

                <AccordionDetails sx={{ pt: 0, px: 2.5, pb: 2 }}>
                  <Divider sx={{ mb: 1.5 }} />
                  {c.description && (
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                      {c.description}
                    </Typography>
                  )}

                  {c.items.length === 0 ? (
                    <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
                      No task items in this checklist.
                    </Typography>
                  ) : (
                    <List dense disablePadding>
                      {c.items.map((item) => (
                        <ListItem
                          key={item.id}
                          disablePadding
                          sx={{
                            py: 0.75,
                            borderBottom: '1px dashed',
                            borderColor: 'divider',
                            '&:last-child': { borderBottom: 'none' },
                          }}
                        >
                          <ListItemIcon sx={{ minWidth: 32 }}>
                            {item.isCompleted ? (
                              <CheckCircleIcon color="success" fontSize="small" />
                            ) : (
                              <RadioButtonUncheckedIcon color="disabled" fontSize="small" />
                            )}
                          </ListItemIcon>
                          <ListItemText
                            primary={
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                <Typography
                                  variant="body2"
                                  sx={{
                                    fontWeight: item.isMandatory ? 600 : 400,
                                    textDecoration: item.isCompleted ? 'line-through' : 'none',
                                    color: item.isCompleted ? 'text.secondary' : 'text.primary',
                                  }}
                                >
                                  {item.title}
                                  {item.isMandatory && (
                                    <Box component="span" sx={{ color: 'error.main', ml: 0.5 }}>
                                      *
                                    </Box>
                                  )}
                                </Typography>
                                {item.numericInput !== undefined && item.numericInput !== null && (
                                  <Chip
                                    size="small"
                                    color="primary"
                                    variant="outlined"
                                    label={`${item.numericInput} ${item.numericUnit || ''}`.trim()}
                                    sx={{ height: 20, fontSize: '0.7rem', fontWeight: 600 }}
                                  />
                                )}
                              </Box>
                            }
                            secondary={
                              <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mt: 0.25 }}>
                                {item.completedByName && item.isCompleted && (
                                  <Typography variant="caption" color="text.secondary">
                                    Done by <strong>{item.completedByName}</strong>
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
                  )}

                  <Divider sx={{ my: 1.5 }} />

                  {/* Verification Bar */}
                  <Box
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 1.5,
                    }}
                  >
                    <Box>
                      {c.verificationStatus === 'verified' && c.verifiedByName && (
                        <Typography variant="caption" color="success.dark" sx={{ fontWeight: 600 }}>
                          Signed off by {c.verifiedByName}
                          {c.verifiedAt
                            ? ` on ${new Date(c.verifiedAt).toLocaleString()}`
                            : ''}
                          {c.managerRemarks ? ` — "${c.managerRemarks}"` : ''}
                        </Typography>
                      )}
                      {c.verificationStatus === 'rejected' && (
                        <Typography variant="caption" color="warning.dark" sx={{ fontWeight: 600 }}>
                          Rejected by {c.rejectedByName || 'Manager'}
                          {c.managerRemarks ? `: "${c.managerRemarks}"` : ''}
                        </Typography>
                      )}
                      {c.verificationStatus !== 'verified' &&
                        c.verificationStatus !== 'rejected' &&
                        cannotVerify && (
                          <Typography variant="caption" color="text.secondary">
                            Complete all mandatory tasks before signing off.
                          </Typography>
                        )}
                    </Box>

                    <Box sx={{ display: 'flex', gap: 1 }}>
                      <Tooltip
                        title={
                          cannotVerify
                            ? 'Complete mandatory tasks first (or use Force Override inside dialog)'
                            : 'Review tasks and sign off or request rework'
                        }
                      >
                        <span>
                          <Button
                            size="small"
                            variant={c.verificationStatus === 'verified' ? 'outlined' : 'contained'}
                            color={c.verificationStatus === 'verified' ? 'inherit' : 'success'}
                            startIcon={<VerifiedIcon />}
                            onClick={() => onOpenVerify(c)}
                          >
                            {c.verificationStatus === 'verified'
                              ? 'Review / Re-verify'
                              : 'Verify & Sign Off'}
                          </Button>
                        </span>
                      </Tooltip>
                    </Box>
                  </Box>
                </AccordionDetails>
              </Accordion>
            );
          })}
        </Box>
      )}
    </Box>
  );
}
