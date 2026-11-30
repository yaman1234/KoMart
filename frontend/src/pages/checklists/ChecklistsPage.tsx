import { useState, useMemo } from 'react';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Tabs,
  Tab,
  Button,
  Chip,
  IconButton,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  LinearProgress,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Checkbox,
  Divider,
  Paper,
  Grid,
  MenuItem,
  FormControlLabel,
  Switch,
  Alert,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import AddIcon from '@mui/icons-material/Add';
import VerifiedIcon from '@mui/icons-material/Verified';
import DeleteIcon from '@mui/icons-material/Delete';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import HistoryIcon from '@mui/icons-material/History';
import DateRangeIcon from '@mui/icons-material/DateRange';
import PersonIcon from '@mui/icons-material/Person';
import ReplayIcon from '@mui/icons-material/Replay';

import {
  useMyTodayChecklists,
  useToggleChecklistItem,
  useChecklistsOverview,
  useChecklistsHistory,
  useAssignableStaff,
  useVerifyChecklist,
  useChecklistTemplates,
  useCreateChecklistTemplate,
  useUpdateChecklistTemplate,
  useDeactivateChecklistTemplate,
  useDeleteDailyChecklist,
  useCreateDailyChecklist,
  useGenerateDailyChecklists,
} from '@/hooks/useChecklists';
import { useAuthStore } from '@/store';
import { showError, showSuccess } from '@/utils/toast';
import { StoreMonitorTab } from '@/components/checklists/StoreMonitorTab';
import { HistoryReportsTab } from '@/components/checklists/HistoryReportsTab';
import { TemplatesTab } from '@/components/checklists/TemplatesTab';
import type { OverviewFilters, HistoryFilters } from '@/services/checklistService';
import type {
  DailyChecklist,
  DailyChecklistItem,
  ChecklistTemplate,
  ChecklistCategory,
  TargetRole,
} from '@/types';

const CATEGORY_LABELS: Record<ChecklistCategory, string> = {
  opening: 'Opening Routine',
  mid_day: 'Mid-Day Check',
  closing: 'Closing Routine',
  hygiene_safety: 'Hygiene & Safety',
  inventory: 'Inventory & Restock',
  general: 'General Operations',
};

const DAYS_OF_WEEK = [
  { day: 0, label: 'Mon' },
  { day: 1, label: 'Tue' },
  { day: 2, label: 'Wed' },
  { day: 3, label: 'Thu' },
  { day: 4, label: 'Fri' },
  { day: 5, label: 'Sat' },
  { day: 6, label: 'Sun' },
];

function getTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
}

function getIsoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(d);
}

export function ChecklistsPage() {
  const { user } = useAuthStore();
  const isManagerOrAdmin = user?.role === 'manager' || user?.role === 'admin';

  const [currentTab, setCurrentTab] = useState(0);

  // Filter states
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [overviewFilters, setOverviewFilters] = useState<OverviewFilters>({ date: '' });
  const [historyFilters, setHistoryFilters] = useState<HistoryFilters>({
    startDate: getIsoDaysAgo(6),
    endDate: getTodayIso(),
  });
  const [includeInactiveTemplates, setIncludeInactiveTemplates] = useState(false);

  // Inline input state for numeric fields in My Tasks
  const [taskInputs, setTaskInputs] = useState<Record<string, { numericInput?: number; notes?: string }>>({});

  // Queries & Mutations
  const { data: myTodayList = [], isLoading: loadingMyToday } = useMyTodayChecklists();
  const toggleItemMutation = useToggleChecklistItem();

  const { data: overviewList = [], isLoading: loadingOverview } = useChecklistsOverview(
    overviewFilters,
    isManagerOrAdmin && currentTab === 1
  );
  const { data: historyData, isLoading: loadingHistory } = useChecklistsHistory(
    historyFilters,
    isManagerOrAdmin && currentTab === 2
  );
  const { data: staffList = [] } = useAssignableStaff(
    isManagerOrAdmin && (currentTab === 1 || currentTab === 2)
  );
  const verifyMutation = useVerifyChecklist();

  const { data: templates = [], isLoading: loadingTemplates } = useChecklistTemplates(
    includeInactiveTemplates,
    isManagerOrAdmin && currentTab === 3
  );
  const createTemplateMutation = useCreateChecklistTemplate();
  const updateTemplateMutation = useUpdateChecklistTemplate();
  const deactivateTemplateMutation = useDeactivateChecklistTemplate();
  const deleteDailyMutation = useDeleteDailyChecklist();
  const createDailyMutation = useCreateDailyChecklist();
  const generateDailyMutation = useGenerateDailyChecklists();

  // Verify / Reject Dialog state
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);
  const [verifyingChecklist, setVerifyingChecklist] = useState<DailyChecklist | null>(null);
  const [verifyRemarks, setVerifyRemarks] = useState('');
  const [forceOverride, setForceOverride] = useState(false);

  // Template Modal state
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ChecklistTemplate | null>(null);
  const [templateForm, setTemplateForm] = useState<{
    title: string;
    description: string;
    category: ChecklistCategory;
    assignmentMode: 'role' | 'user';
    targetRole: TargetRole;
    assignedToUserId: string;
    requiresManagerVerification: boolean;
    autoGenerateDaily: boolean;
    daysOfWeek: number[];
    items: {
      id: string;
      title: string;
      description?: string;
      isMandatory: boolean;
      order: number;
      requiresNumericInput?: boolean;
      numericUnit?: string;
      requiresNote?: boolean;
    }[];
  }>({
    title: '',
    description: '',
    category: 'opening',
    assignmentMode: 'role',
    targetRole: 'all',
    assignedToUserId: '',
    requiresManagerVerification: false,
    autoGenerateDaily: true,
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    items: [{ id: 'item-1', title: '', isMandatory: true, order: 1 }],
  });

  // Quick Task Modal state
  const [adHocModalOpen, setAdHocModalOpen] = useState(false);
  const [adHocForm, setAdHocForm] = useState<{
    title: string;
    description: string;
    category: ChecklistCategory;
    assignmentMode: 'role' | 'user';
    targetRole: TargetRole;
    assignedToUserId: string;
    validityMode: 'today' | 'multi_day';
    startDate: string;
    dueDate: string;
    carryOver: boolean;
    requiresManagerVerification: boolean;
    items: { id: string; title: string; isMandatory: boolean; order: number }[];
  }>({
    title: '',
    description: '',
    category: 'general',
    assignmentMode: 'role',
    targetRole: 'cashier',
    assignedToUserId: '',
    validityMode: 'today',
    startDate: getTodayIso(),
    dueDate: getTodayIso(),
    carryOver: false,
    requiresManagerVerification: false,
    items: [{ id: 'task-1', title: '', isMandatory: true, order: 1 }],
  });

  // Delete Confirmation Dialog State
  const [deleteConfirm, setDeleteConfirm] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
    loading?: boolean;
  }>({
    open: false,
    title: '',
    message: '',
    confirmLabel: 'Delete',
    onConfirm: async () => {},
    loading: false,
  });

  // Handlers for item toggle
  const handleToggle = async (
    checklist: DailyChecklist,
    item: DailyChecklistItem,
    checked: boolean
  ) => {
    const currentInput = taskInputs[item.id] || {};
    try {
      await toggleItemMutation.mutateAsync({
        checklistId: checklist.id,
        itemId: item.id,
        data: {
          isCompleted: checked,
          numericInput:
            currentInput.numericInput !== undefined ? currentInput.numericInput : item.numericInput,
          notes: currentInput.notes !== undefined ? currentInput.notes : item.notes,
        },
      });
      if (checked) {
        showSuccess(`"${item.title}" completed`);
      }
    } catch {
      showError('Failed to update task');
    }
  };

  // Verification / Rejection
  const handleOpenVerify = (checklist: DailyChecklist) => {
    setVerifyingChecklist(checklist);
    setVerifyRemarks(checklist.managerRemarks || '');
    setForceOverride(false);
    setVerifyDialogOpen(true);
  };

  const handleConfirmVerify = async (action: 'approve' | 'reject') => {
    if (!verifyingChecklist) return;
    if (action === 'reject' && !verifyRemarks.trim()) {
      showError('Please provide remarks explaining what needs rework');
      return;
    }
    try {
      await verifyMutation.mutateAsync({
        checklistId: verifyingChecklist.id,
        data: {
          action,
          remarks: verifyRemarks.trim() || undefined,
          forceOverride: action === 'approve' ? forceOverride : false,
        },
      });
      showSuccess(
        action === 'approve'
          ? `Checklist "${verifyingChecklist.title}" signed off`
          : `Checklist "${verifyingChecklist.title}" sent back for rework`
      );
      setVerifyDialogOpen(false);
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        'Failed to process verification';
      showError(detail);
    }
  };

  // Template Modal Handlers
  const handleOpenCreateTemplate = () => {
    setEditingTemplate(null);
    setTemplateForm({
      title: '',
      description: '',
      category: 'opening',
      assignmentMode: 'role',
      targetRole: 'all',
      assignedToUserId: '',
      requiresManagerVerification: false,
      autoGenerateDaily: true,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      items: [{ id: 'item-1', title: '', isMandatory: true, order: 1 }],
    });
    setTemplateModalOpen(true);
  };

  const handleOpenEditTemplate = (tpl: ChecklistTemplate) => {
    setEditingTemplate(tpl);
    setTemplateForm({
      title: tpl.title,
      description: tpl.description || '',
      category: tpl.category,
      assignmentMode: tpl.assignedToUserId ? 'user' : 'role',
      targetRole: tpl.targetRole,
      assignedToUserId: tpl.assignedToUserId || '',
      requiresManagerVerification: Boolean(tpl.requiresManagerVerification),
      autoGenerateDaily: tpl.autoGenerateDaily,
      daysOfWeek: tpl.daysOfWeek,
      items: tpl.items.map((i) => ({
        id: i.id,
        title: i.title,
        description: i.description,
        isMandatory: i.isMandatory,
        order: i.order,
        requiresNumericInput: i.requiresNumericInput,
        numericUnit: i.numericUnit,
        requiresNote: i.requiresNote,
      })),
    });
    setTemplateModalOpen(true);
  };

  const handleSaveTemplate = async () => {
    if (!templateForm.title.trim()) {
      showError('Template title is required');
      return;
    }
    if (templateForm.assignmentMode === 'user' && !templateForm.assignedToUserId) {
      showError('Please select a staff member');
      return;
    }
    const validItems = templateForm.items.filter((i) => i.title.trim() !== '');
    if (validItems.length === 0) {
      showError('Please add at least one task item');
      return;
    }

    const assignedUserId =
      templateForm.assignmentMode === 'user' ? templateForm.assignedToUserId : undefined;

    try {
      if (editingTemplate) {
        await updateTemplateMutation.mutateAsync({
          templateId: editingTemplate.id,
          data: {
            title: templateForm.title.trim(),
            description: templateForm.description.trim() || undefined,
            category: templateForm.category,
            targetRole: templateForm.targetRole,
            assignedToUserId: assignedUserId ?? null,
            requiresManagerVerification: templateForm.requiresManagerVerification,
            autoGenerateDaily: templateForm.autoGenerateDaily,
            daysOfWeek: templateForm.daysOfWeek,
            items: validItems,
          },
        });
        showSuccess('Template updated successfully');
      } else {
        await createTemplateMutation.mutateAsync({
          title: templateForm.title.trim(),
          description: templateForm.description.trim() || undefined,
          category: templateForm.category,
          targetRole: templateForm.targetRole,
          assignedToUserId: assignedUserId,
          requiresManagerVerification: templateForm.requiresManagerVerification,
          autoGenerateDaily: templateForm.autoGenerateDaily,
          daysOfWeek: templateForm.daysOfWeek,
          items: validItems,
        });
        showSuccess('Checklist template created successfully');
      }
      setTemplateModalOpen(false);
    } catch {
      showError('Failed to save checklist template');
    }
  };

  const handleToggleTemplateActive = async (tpl: ChecklistTemplate) => {
    try {
      await updateTemplateMutation.mutateAsync({
        templateId: tpl.id,
        data: { isActive: !tpl.isActive },
      });
      showSuccess(tpl.isActive ? `Template "${tpl.title}" paused` : `Template "${tpl.title}" resumed`);
    } catch {
      showError('Failed to update template status');
    }
  };

  const handleDeleteTemplate = (templateId: string, title: string) => {
    setDeleteConfirm({
      open: true,
      title: 'Delete Routine Template',
      message: `Are you sure you want to permanently delete template "${title}"? This will also remove any tasks generated from it today (past records are preserved).`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await deactivateTemplateMutation.mutateAsync(templateId);
          showSuccess(`Template "${title}" deleted`);
        } catch {
          showError('Failed to delete template');
        }
      },
    });
  };

  const handleDeleteDailyChecklist = (checklistId: string, title: string) => {
    setDeleteConfirm({
      open: true,
      title: 'Delete Checklist',
      message: `Are you sure you want to delete "${title}"? This cannot be undone.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await deleteDailyMutation.mutateAsync(checklistId);
          showSuccess(`Checklist "${title}" deleted`);
        } catch {
          showError('Failed to delete checklist');
        }
      },
    });
  };

  const handleGenerateDaily = async () => {
    try {
      const result = await generateDailyMutation.mutateAsync({
        date: overviewFilters.date || undefined,
        includeManual: true,
      });
      if (result.generatedCount > 0) {
        showSuccess(`Generated ${result.generatedCount} new checklist(s)`);
      } else {
        showSuccess('All active templates for this date are already generated');
      }
    } catch {
      showError('Failed to generate daily checklists');
    }
  };

  // Ad-hoc create handler
  const handleSaveAdHoc = async () => {
    if (!adHocForm.title.trim()) {
      showError('Title is required');
      return;
    }
    if (adHocForm.assignmentMode === 'user' && !adHocForm.assignedToUserId) {
      showError('Please select a staff member');
      return;
    }
    const validItems = adHocForm.items.filter((i) => i.title.trim() !== '');
    if (validItems.length === 0) {
      showError('Add at least one task item');
      return;
    }
    if (adHocForm.validityMode === 'multi_day' && adHocForm.dueDate < adHocForm.startDate) {
      showError('Due date cannot be earlier than start date');
      return;
    }

    try {
      await createDailyMutation.mutateAsync({
        title: adHocForm.title.trim(),
        description: adHocForm.description.trim() || undefined,
        category: adHocForm.category,
        targetRole: adHocForm.targetRole,
        assignedToUserId:
          adHocForm.assignmentMode === 'user' ? adHocForm.assignedToUserId : undefined,
        taskType: adHocForm.validityMode === 'multi_day' ? 'multi_day' : 'quick_task',
        startDate: adHocForm.validityMode === 'multi_day' ? adHocForm.startDate : undefined,
        dueDate: adHocForm.validityMode === 'multi_day' ? adHocForm.dueDate : undefined,
        carryOver: adHocForm.validityMode === 'multi_day' ? true : adHocForm.carryOver,
        requiresManagerVerification: adHocForm.requiresManagerVerification,
        items: validItems,
      });
      showSuccess('Task assigned successfully');
      setAdHocModalOpen(false);
    } catch {
      showError('Failed to assign task');
    }
  };

  // Filtered Today's lists
  const filteredTodayChecklists = useMemo(() => {
    if (categoryFilter === 'all') return myTodayList;
    return myTodayList.filter((c) => c.category === categoryFilter);
  }, [myTodayList, categoryFilter]);

  // Overall My Today stats
  const myTodayStats = useMemo(() => {
    let total = 0;
    let completed = 0;
    myTodayList.forEach((c) => {
      total += c.totalItemsCount || 0;
      completed += c.completedItemsCount || 0;
    });
    return {
      total,
      completed,
      pct: total > 0 ? Math.round((completed / total) * 100) : 0,
    };
  }, [myTodayList]);

  const verifyHasIncompleteMandatory = Boolean(
    verifyingChecklist?.items.some((i) => i.isMandatory && !i.isCompleted)
  );
  const verifyHasNoCompleted = Boolean(
    verifyingChecklist &&
      verifyingChecklist.totalItemsCount > 0 &&
      verifyingChecklist.completedItemsCount === 0
  );
  const verifyNeedsOverride = verifyHasIncompleteMandatory || verifyHasNoCompleted;

  return (
    <Box sx={{ p: { xs: 2, md: 3 } }}>
      {/* Page Header */}
      <Box
        sx={{
          display: 'flex',
          flexDirection: { xs: 'column', sm: 'row' },
          justifyContent: 'space-between',
          alignItems: { xs: 'flex-start', sm: 'center' },
          gap: 2,
          mb: 3,
        }}
      >
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Typography variant="h5" sx={{ fontWeight: 700 }}>
              Store Checklists
            </Typography>
            {myTodayStats.total > 0 && (
              <Chip
                size="small"
                label={`${myTodayStats.completed}/${myTodayStats.total} done today`}
                color={myTodayStats.completed === myTodayStats.total ? 'success' : 'primary'}
                sx={{ fontWeight: 600 }}
              />
            )}
          </Box>
          <Typography variant="body2" color="text.secondary">
            Daily routines, multi-day assignments, opening & closing procedures, and compliance reports.
          </Typography>
        </Box>

        {isManagerOrAdmin && (
          <Box sx={{ display: 'flex', gap: 1.5 }}>
            <Button
              variant="outlined"
              size="small"
              startIcon={<PlaylistAddIcon />}
              onClick={() => {
                const today = getTodayIso();
                setAdHocForm({
                  title: '',
                  description: '',
                  category: 'general',
                  assignmentMode: 'role',
                  targetRole: 'cashier',
                  assignedToUserId: '',
                  validityMode: 'today',
                  startDate: today,
                  dueDate: today,
                  carryOver: false,
                  requiresManagerVerification: false,
                  items: [{ id: 'task-1', title: '', isMandatory: true, order: 1 }],
                });
                setAdHocModalOpen(true);
              }}
            >
              Assign Task
            </Button>
            <Button
              variant="contained"
              size="small"
              startIcon={<AddIcon />}
              onClick={handleOpenCreateTemplate}
            >
              New Template
            </Button>
          </Box>
        )}
      </Box>

      {/* Tabs */}
      <Paper sx={{ mb: 3, borderRadius: 2 }} elevation={0} variant="outlined">
        <Tabs
          value={currentTab}
          onChange={(_, val) => setCurrentTab(val)}
          variant="scrollable"
          scrollButtons="auto"
          sx={{ px: 2, minHeight: 48 }}
        >
          <Tab
            icon={<AssignmentTurnedInIcon fontSize="small" />}
            iconPosition="start"
            label="My Tasks"
            sx={{ fontWeight: 600, textTransform: 'none' }}
          />
          {isManagerOrAdmin && (
            <Tab
              icon={<FactCheckIcon fontSize="small" />}
              iconPosition="start"
              label="Store Monitor"
              sx={{ fontWeight: 600, textTransform: 'none' }}
            />
          )}
          {isManagerOrAdmin && (
            <Tab
              icon={<HistoryIcon fontSize="small" />}
              iconPosition="start"
              label="History & Reports"
              sx={{ fontWeight: 600, textTransform: 'none' }}
            />
          )}
          {isManagerOrAdmin && (
            <Tab
              icon={<PlaylistAddIcon fontSize="small" />}
              iconPosition="start"
              label="Templates"
              sx={{ fontWeight: 600, textTransform: 'none' }}
            />
          )}
        </Tabs>
      </Paper>

      {/* ── TAB 0: MY TASKS ────────────────────────────────────────────────────── */}
      {currentTab === 0 && (
        <Box>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 3 }}>
            <Chip
              label="All"
              clickable
              color={categoryFilter === 'all' ? 'primary' : 'default'}
              variant={categoryFilter === 'all' ? 'filled' : 'outlined'}
              onClick={() => setCategoryFilter('all')}
              sx={{ fontWeight: 600 }}
            />
            {Object.entries(CATEGORY_LABELS).map(([catKey, catLabel]) => (
              <Chip
                key={catKey}
                label={catLabel}
                clickable
                color={categoryFilter === catKey ? 'primary' : 'default'}
                variant={categoryFilter === catKey ? 'filled' : 'outlined'}
                onClick={() => setCategoryFilter(catKey)}
                sx={{ fontWeight: 600 }}
              />
            ))}
          </Box>

          {loadingMyToday ? (
            <LinearProgress />
          ) : filteredTodayChecklists.length === 0 ? (
            <Paper variant="outlined" sx={{ p: 5, textAlign: 'center', borderRadius: 3 }}>
              <CheckCircleIcon sx={{ fontSize: 52, color: 'success.main', mb: 1.5 }} />
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                All caught up for today!
              </Typography>
              <Typography variant="body2" color="text.secondary">
                No active checklist routines assigned or pending in this category.
              </Typography>
            </Paper>
          ) : (
            <Grid container spacing={2.5}>
              {filteredTodayChecklists.map((checklist) => (
                <Grid size={{ xs: 12, md: 6 }} key={checklist.id}>
                  <Card
                    variant="outlined"
                    sx={{
                      borderRadius: 2.5,
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      borderColor: checklist.isOverdue
                        ? 'error.main'
                        : checklist.status === 'completed'
                          ? 'success.light'
                          : 'divider',
                    }}
                  >
                    <CardContent sx={{ flex: 1, pb: 2 }}>
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
                        <Box>
                          <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                            {checklist.title}
                          </Typography>
                          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center', mt: 0.5 }}>
                            <Typography variant="caption" color="text.secondary">
                              {CATEGORY_LABELS[checklist.category] || checklist.category}
                              {checklist.shiftName ? ` • ${checklist.shiftName}` : ''}
                            </Typography>
                            {checklist.assignedToUserName && (
                              <Chip
                                size="small"
                                icon={<PersonIcon sx={{ fontSize: '0.75rem !important' }} />}
                                label="Assigned to you"
                                color="primary"
                                variant="outlined"
                                sx={{ height: 18, fontSize: '0.68rem' }}
                              />
                            )}
                            {checklist.taskType === 'multi_day' && checklist.dueDate && (
                              <Chip
                                size="small"
                                icon={<DateRangeIcon sx={{ fontSize: '0.75rem !important' }} />}
                                label={`Due ${checklist.dueDate}`}
                                color={checklist.isOverdue ? 'error' : 'info'}
                                variant="outlined"
                                sx={{ height: 18, fontSize: '0.68rem' }}
                              />
                            )}
                          </Box>
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                          <Chip
                            label={
                              checklist.isOverdue
                                ? 'Overdue'
                                : checklist.status === 'completed'
                                  ? 'Completed'
                                  : checklist.status === 'in_progress'
                                    ? 'In Progress'
                                    : 'Pending'
                            }
                            color={
                              checklist.isOverdue
                                ? 'error'
                                : checklist.status === 'completed'
                                  ? 'success'
                                  : checklist.status === 'in_progress'
                                    ? 'primary'
                                    : 'default'
                            }
                            size="small"
                            sx={{ fontWeight: 600 }}
                          />
                          {isManagerOrAdmin && (
                            <IconButton
                              size="small"
                              color="error"
                              onClick={() => handleDeleteDailyChecklist(checklist.id, checklist.title)}
                              title="Delete this checklist"
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          )}
                        </Box>
                      </Box>

                      {checklist.verificationStatus === 'rejected' && (
                        <Alert severity="warning" icon={<ReplayIcon fontSize="small" />} sx={{ mb: 1.5, py: 0.5 }}>
                          <Typography variant="caption" sx={{ fontWeight: 600, display: 'block' }}>
                            Rework requested by {checklist.rejectedByName || 'Manager'}
                          </Typography>
                          {checklist.managerRemarks && (
                            <Typography variant="caption">"{checklist.managerRemarks}"</Typography>
                          )}
                        </Alert>
                      )}

                      {checklist.description && (
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                          {checklist.description}
                        </Typography>
                      )}

                      <Box sx={{ mb: 2, mt: 1 }}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                          <Typography variant="caption" sx={{ fontWeight: 600 }}>
                            {checklist.completedItemsCount} of {checklist.totalItemsCount} completed
                          </Typography>
                          <Typography variant="caption" sx={{ fontWeight: 700 }}>
                            {checklist.completionRate}%
                          </Typography>
                        </Box>
                        <LinearProgress
                          variant="determinate"
                          value={checklist.completionRate}
                          color={
                            checklist.isOverdue
                              ? 'error'
                              : checklist.status === 'completed'
                                ? 'success'
                                : 'primary'
                          }
                          sx={{ height: 6, borderRadius: 3 }}
                        />
                      </Box>

                      <Divider sx={{ my: 1.5 }} />

                      <List dense disablePadding>
                        {checklist.items.map((item) => {
                          const hasUnit = Boolean(item.numericUnit);
                          return (
                            <ListItem
                              key={item.id}
                              disablePadding
                              sx={{
                                flexDirection: 'column',
                                alignItems: 'stretch',
                                py: 0.75,
                                borderBottom: '1px solid',
                                borderColor: 'divider',
                                '&:last-child': { borderBottom: 'none' },
                              }}
                            >
                              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <Box
                                  sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    flex: 1,
                                    cursor: 'pointer',
                                    py: 0.5,
                                    borderRadius: 1,
                                    '&:hover': { bgcolor: 'action.hover' },
                                  }}
                                  onClick={() => handleToggle(checklist, item, !item.isCompleted)}
                                >
                                  <ListItemIcon sx={{ minWidth: 36 }}>
                                    <Checkbox
                                      edge="start"
                                      size="small"
                                      checked={item.isCompleted}
                                      disabled={toggleItemMutation.isPending}
                                      tabIndex={-1}
                                      disableRipple
                                    />
                                  </ListItemIcon>
                                  <ListItemText
                                    primary={
                                      <Typography
                                        variant="body2"
                                        sx={{
                                          textDecoration: item.isCompleted ? 'line-through' : 'none',
                                          color: item.isCompleted ? 'text.secondary' : 'text.primary',
                                          fontWeight: item.isMandatory ? 600 : 400,
                                        }}
                                      >
                                        {item.title}
                                        {item.isMandatory && (
                                          <Box component="span" sx={{ color: 'error.main', ml: 0.5 }}>
                                            *
                                          </Box>
                                        )}
                                      </Typography>
                                    }
                                    secondary={
                                      item.description ? (
                                        <Typography variant="caption" color="text.secondary">
                                          {item.description}
                                        </Typography>
                                      ) : null
                                    }
                                  />
                                </Box>

                                {hasUnit && !item.isCompleted && (
                                  <Box sx={{ ml: 1, display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                    <TextField
                                      size="small"
                                      type="number"
                                      placeholder="Value"
                                      value={taskInputs[item.id]?.numericInput ?? ''}
                                      onChange={(e) => {
                                        const val = e.target.value ? parseFloat(e.target.value) : undefined;
                                        setTaskInputs((prev) => ({
                                          ...prev,
                                          [item.id]: { ...prev[item.id], numericInput: val },
                                        }));
                                      }}
                                      slotProps={{
                                        input: {
                                          sx: { height: 28, width: 80, fontSize: '0.8rem', px: 1 },
                                        },
                                      }}
                                    />
                                    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                                      {item.numericUnit}
                                    </Typography>
                                  </Box>
                                )}
                              </Box>

                              {item.isCompleted && (
                                <Box sx={{ pl: 4.5, pt: 0.25, display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                                  {item.completedByName && (
                                    <Typography variant="caption" color="text.secondary">
                                      Done by: <strong>{item.completedByName}</strong>
                                    </Typography>
                                  )}
                                  {item.numericInput !== undefined && item.numericInput !== null && item.numericUnit && (
                                    <Typography variant="caption" color="primary.main" sx={{ fontWeight: 600 }}>
                                      Recorded: {item.numericInput} {item.numericUnit}
                                    </Typography>
                                  )}
                                  {item.notes && (
                                    <Typography variant="caption" color="text.secondary">
                                      Note: {item.notes}
                                    </Typography>
                                  )}
                                </Box>
                              )}
                            </ListItem>
                          );
                        })}
                      </List>

                      {checklist.verifiedByName && (
                        <Box
                          sx={{
                            mt: 2,
                            p: 1.5,
                            bgcolor: 'success.50',
                            border: '1px solid',
                            borderColor: 'success.200',
                            borderRadius: 1.5,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1.5,
                          }}
                        >
                          <VerifiedIcon color="success" fontSize="small" />
                          <Box>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: 'success.dark', display: 'block' }}>
                              Signed off by {checklist.verifiedByName}
                            </Typography>
                            {checklist.managerRemarks && (
                              <Typography variant="caption" color="text.secondary">
                                "{checklist.managerRemarks}"
                              </Typography>
                            )}
                          </Box>
                        </Box>
                      )}
                    </CardContent>
                  </Card>
                </Grid>
              ))}
            </Grid>
          )}
        </Box>
      )}

      {/* ── TAB 1: STORE MONITOR ───────────────────────────────────────────────── */}
      {currentTab === 1 && isManagerOrAdmin && (
        <StoreMonitorTab
          overviewList={overviewList}
          loading={loadingOverview}
          filters={overviewFilters}
          onFiltersChange={setOverviewFilters}
          staffList={staffList}
          categoryLabels={CATEGORY_LABELS}
          onGenerateDaily={handleGenerateDaily}
          isGenerating={generateDailyMutation.isPending}
          onOpenVerify={handleOpenVerify}
          onDeleteChecklist={handleDeleteDailyChecklist}
        />
      )}

      {/* ── TAB 2: HISTORY & REPORTS ───────────────────────────────────────────── */}
      {currentTab === 2 && isManagerOrAdmin && (
        <HistoryReportsTab
          data={historyData}
          loading={loadingHistory}
          filters={historyFilters}
          onFiltersChange={setHistoryFilters}
          staffList={staffList}
          categoryLabels={CATEGORY_LABELS}
        />
      )}

      {/* ── TAB 3: TEMPLATES ───────────────────────────────────────────────────── */}
      {currentTab === 3 && isManagerOrAdmin && (
        <TemplatesTab
          templates={templates}
          loading={loadingTemplates}
          includeInactive={includeInactiveTemplates}
          onIncludeInactiveChange={setIncludeInactiveTemplates}
          categoryLabels={CATEGORY_LABELS}
          daysOfWeek={DAYS_OF_WEEK}
          onEditTemplate={handleOpenEditTemplate}
          onToggleActive={handleToggleTemplateActive}
          onDeleteTemplate={handleDeleteTemplate}
        />
      )}

      {/* ── VERIFY / REJECT DIALOG ─────────────────────────────────────────────── */}
      <Dialog
        open={verifyDialogOpen}
        onClose={() => setVerifyDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 700, pb: 1 }}>Review, Sign Off or Request Rework</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Reviewing <strong>{verifyingChecklist?.title}</strong> (
            {verifyingChecklist?.completedItemsCount ?? 0}/{verifyingChecklist?.totalItemsCount ?? 0} completed).
          </Typography>

          {verifyingChecklist && verifyingChecklist.items.length > 0 && (
            <Paper variant="outlined" sx={{ p: 1.5, mb: 2, maxHeight: 220, overflowY: 'auto', borderRadius: 2 }}>
              <List dense disablePadding>
                {verifyingChecklist.items.map((it) => (
                  <ListItem key={it.id} disablePadding sx={{ py: 0.4 }}>
                    <ListItemIcon sx={{ minWidth: 28 }}>
                      <CheckCircleIcon
                        fontSize="small"
                        color={it.isCompleted ? 'success' : 'disabled'}
                      />
                    </ListItemIcon>
                    <ListItemText
                      primary={
                        <Typography variant="body2" sx={{ fontSize: '0.82rem' }}>
                          {it.title}
                          {it.numericInput !== undefined && it.numericInput !== null
                            ? ` (${it.numericInput} ${it.numericUnit || ''})`
                            : ''}
                        </Typography>
                      }
                      secondary={it.notes ? `Note: ${it.notes}` : undefined}
                    />
                  </ListItem>
                ))}
              </List>
            </Paper>
          )}

          {verifyNeedsOverride && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              Mandatory tasks are not yet completed.
              <FormControlLabel
                sx={{ display: 'block', mt: 0.5 }}
                control={
                  <Checkbox
                    size="small"
                    checked={forceOverride}
                    onChange={(e) => setForceOverride(e.target.checked)}
                  />
                }
                label={<Typography variant="caption">Force override and sign off anyway</Typography>}
              />
            </Alert>
          )}

          <TextField
            fullWidth
            label="Manager Inspection Remarks (Required if rejecting)"
            placeholder="e.g. Fridge temperatures verified. Or: Please recount register float."
            multiline
            rows={3}
            size="small"
            value={verifyRemarks}
            onChange={(e) => setVerifyRemarks(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, justifyContent: 'space-between' }}>
          <Button
            color="warning"
            variant="outlined"
            startIcon={<ReplayIcon />}
            onClick={() => handleConfirmVerify('reject')}
            disabled={verifyMutation.isPending}
          >
            Request Rework
          </Button>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button onClick={() => setVerifyDialogOpen(false)} color="inherit">
              Cancel
            </Button>
            <Button
              variant="contained"
              color="success"
              onClick={() => handleConfirmVerify('approve')}
              disabled={verifyMutation.isPending || (verifyNeedsOverride && !forceOverride)}
              startIcon={
                verifyMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <VerifiedIcon />
              }
            >
              Confirm Sign Off
            </Button>
          </Box>
        </DialogActions>
      </Dialog>

      {/* ── TEMPLATE MODAL ────────────────────────────────────────────────────── */}
      <Dialog
        open={templateModalOpen}
        onClose={() => setTemplateModalOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 700 }}>
          {editingTemplate ? 'Edit Template' : 'New Routine Template'}
        </DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            <TextField
              label="Template Title"
              placeholder="e.g. Register Opening & Float Count"
              fullWidth
              size="small"
              value={templateForm.title}
              onChange={(e) => setTemplateForm((p) => ({ ...p, title: e.target.value }))}
            />

            <TextField
              label="Description (Optional)"
              placeholder="Instructions or guidelines for staff"
              fullWidth
              multiline
              rows={2}
              size="small"
              value={templateForm.description}
              onChange={(e) => setTemplateForm((p) => ({ ...p, description: e.target.value }))}
            />

            <TextField
              select
              fullWidth
              size="small"
              label="Category"
              value={templateForm.category}
              onChange={(e) =>
                setTemplateForm((p) => ({
                  ...p,
                  category: e.target.value as ChecklistCategory,
                }))
              }
            >
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <MenuItem key={k} value={k}>
                  {v}
                </MenuItem>
              ))}
            </TextField>

            <Box>
              <Typography variant="caption" sx={{ fontWeight: 600, display: 'block', mb: 0.75 }}>
                Assign To:
              </Typography>
              <ToggleButtonGroup
                size="small"
                exclusive
                fullWidth
                value={templateForm.assignmentMode}
                onChange={(_, val) => {
                  if (val) setTemplateForm((p) => ({ ...p, assignmentMode: val }));
                }}
                sx={{ mb: 1.5 }}
              >
                <ToggleButton value="role">By Role</ToggleButton>
                <ToggleButton value="user">Specific Staff Member</ToggleButton>
              </ToggleButtonGroup>

              {templateForm.assignmentMode === 'role' ? (
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Target Role"
                  value={templateForm.targetRole}
                  onChange={(e) =>
                    setTemplateForm((p) => ({
                      ...p,
                      targetRole: e.target.value as TargetRole,
                    }))
                  }
                >
                  <MenuItem value="all">All Store Staff</MenuItem>
                  <MenuItem value="cashier">Cashiers</MenuItem>
                  <MenuItem value="manager">Duty Managers</MenuItem>
                </TextField>
              ) : (
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Select Staff Member"
                  value={templateForm.assignedToUserId}
                  onChange={(e) =>
                    setTemplateForm((p) => ({ ...p, assignedToUserId: e.target.value }))
                  }
                >
                  {staffList.map((u) => (
                    <MenuItem key={u.id} value={u.id}>
                      {u.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </Box>

            <Box>
              <Typography variant="caption" sx={{ fontWeight: 600, display: 'block', mb: 1 }}>
                Scheduled Active Days:
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                {DAYS_OF_WEEK.map((d) => {
                  const selected = templateForm.daysOfWeek.includes(d.day);
                  return (
                    <Chip
                      key={d.day}
                      label={d.label}
                      clickable
                      color={selected ? 'primary' : 'default'}
                      variant={selected ? 'filled' : 'outlined'}
                      onClick={() => {
                        const newDays = selected
                          ? templateForm.daysOfWeek.filter((x) => x !== d.day)
                          : [...templateForm.daysOfWeek, d.day];
                        setTemplateForm((p) => ({ ...p, daysOfWeek: newDays }));
                      }}
                    />
                  );
                })}
              </Box>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              <FormControlLabel
                control={
                  <Switch
                    checked={templateForm.autoGenerateDaily}
                    onChange={(e) =>
                      setTemplateForm((p) => ({ ...p, autoGenerateDaily: e.target.checked }))
                    }
                  />
                }
                label="Auto-generate for staff every morning"
              />
              <FormControlLabel
                control={
                  <Switch
                    checked={templateForm.requiresManagerVerification}
                    onChange={(e) =>
                      setTemplateForm((p) => ({
                        ...p,
                        requiresManagerVerification: e.target.checked,
                      }))
                    }
                  />
                }
                label="Requires Manager Sign-Off"
              />
            </Box>

            <Divider />

            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                Tasks ({templateForm.items.length})
              </Typography>
              <Button
                size="small"
                startIcon={<AddIcon />}
                onClick={() => {
                  setTemplateForm((p) => ({
                    ...p,
                    items: [
                      ...p.items,
                      {
                        id: `item-${Date.now()}`,
                        title: '',
                        isMandatory: true,
                        order: p.items.length + 1,
                      },
                    ],
                  }));
                }}
              >
                Add Task
              </Button>
            </Box>

            {templateForm.items.map((item, idx) => (
              <Paper key={item.id} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 1 }}>
                  <TextField
                    size="small"
                    placeholder={`Task #${idx + 1} Title`}
                    value={item.title}
                    onChange={(e) => {
                      const updated = [...templateForm.items];
                      updated[idx].title = e.target.value;
                      setTemplateForm((p) => ({ ...p, items: updated }));
                    }}
                    sx={{ flex: 1 }}
                  />
                  <IconButton
                    size="small"
                    color="error"
                    disabled={templateForm.items.length <= 1}
                    onClick={() => {
                      setTemplateForm((p) => ({
                        ...p,
                        items: p.items.filter((_, i) => i !== idx),
                      }));
                    }}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Box>

                <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={item.isMandatory}
                        onChange={(e) => {
                          const updated = [...templateForm.items];
                          updated[idx].isMandatory = e.target.checked;
                          setTemplateForm((p) => ({ ...p, items: updated }));
                        }}
                      />
                    }
                    label={<Typography variant="caption">Mandatory</Typography>}
                  />

                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={Boolean(item.requiresNumericInput)}
                        onChange={(e) => {
                          const updated = [...templateForm.items];
                          updated[idx].requiresNumericInput = e.target.checked;
                          if (!e.target.checked) updated[idx].numericUnit = undefined;
                          setTemplateForm((p) => ({ ...p, items: updated }));
                        }}
                      />
                    }
                    label={<Typography variant="caption">Requires Number</Typography>}
                  />

                  {item.requiresNumericInput && (
                    <TextField
                      size="small"
                      placeholder="Unit (e.g. °C, NPR)"
                      value={item.numericUnit || ''}
                      onChange={(e) => {
                        const updated = [...templateForm.items];
                        updated[idx].numericUnit = e.target.value;
                        setTemplateForm((p) => ({ ...p, items: updated }));
                      }}
                      sx={{ width: 130 }}
                      slotProps={{ input: { sx: { height: 30, fontSize: '0.8rem' } } }}
                    />
                  )}
                </Box>
              </Paper>
            ))}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setTemplateModalOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveTemplate}>
            Save Template
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── ASSIGN TASK (QUICK OR MULTI-DAY) MODAL ────────────────────────────── */}
      <Dialog
        open={adHocModalOpen}
        onClose={() => setAdHocModalOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 700 }}>Assign Task / Checklist</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            <TextField
              size="small"
              label="Task Title"
              placeholder="e.g. Deep Clean Freezer & Restock"
              fullWidth
              value={adHocForm.title}
              onChange={(e) => setAdHocForm((p) => ({ ...p, title: e.target.value }))}
            />

            <TextField
              select
              size="small"
              label="Category"
              fullWidth
              value={adHocForm.category}
              onChange={(e) =>
                setAdHocForm((p) => ({ ...p, category: e.target.value as ChecklistCategory }))
              }
            >
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <MenuItem key={k} value={k}>
                  {v}
                </MenuItem>
              ))}
            </TextField>

            <Box>
              <Typography variant="caption" sx={{ fontWeight: 600, display: 'block', mb: 0.75 }}>
                Assign To:
              </Typography>
              <ToggleButtonGroup
                size="small"
                exclusive
                fullWidth
                value={adHocForm.assignmentMode}
                onChange={(_, val) => {
                  if (val) setAdHocForm((p) => ({ ...p, assignmentMode: val }));
                }}
                sx={{ mb: 1.5 }}
              >
                <ToggleButton value="role">By Role</ToggleButton>
                <ToggleButton value="user">Specific Staff Member</ToggleButton>
              </ToggleButtonGroup>

              {adHocForm.assignmentMode === 'role' ? (
                <TextField
                  select
                  size="small"
                  label="Target Role"
                  fullWidth
                  value={adHocForm.targetRole}
                  onChange={(e) =>
                    setAdHocForm((p) => ({ ...p, targetRole: e.target.value as TargetRole }))
                  }
                >
                  <MenuItem value="all">All Staff</MenuItem>
                  <MenuItem value="cashier">Cashiers</MenuItem>
                  <MenuItem value="manager">Managers</MenuItem>
                </TextField>
              ) : (
                <TextField
                  select
                  size="small"
                  label="Select Staff Member"
                  fullWidth
                  value={adHocForm.assignedToUserId}
                  onChange={(e) =>
                    setAdHocForm((p) => ({ ...p, assignedToUserId: e.target.value }))
                  }
                >
                  {staffList.map((u) => (
                    <MenuItem key={u.id} value={u.id}>
                      {u.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </Box>

            <Box>
              <Typography variant="caption" sx={{ fontWeight: 600, display: 'block', mb: 0.75 }}>
                Duration / Validity:
              </Typography>
              <ToggleButtonGroup
                size="small"
                exclusive
                fullWidth
                value={adHocForm.validityMode}
                onChange={(_, val) => {
                  if (val) setAdHocForm((p) => ({ ...p, validityMode: val }));
                }}
                sx={{ mb: 1.5 }}
              >
                <ToggleButton value="today">Today Only</ToggleButton>
                <ToggleButton value="multi_day">Multi-Day / Custom Due Date</ToggleButton>
              </ToggleButtonGroup>

              {adHocForm.validityMode === 'multi_day' ? (
                <Grid container spacing={1.5}>
                  <Grid size={{ xs: 6 }}>
                    <TextField
                      type="date"
                      size="small"
                      label="Start Date"
                      fullWidth
                      value={adHocForm.startDate}
                      onChange={(e) => setAdHocForm((p) => ({ ...p, startDate: e.target.value }))}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                  </Grid>
                  <Grid size={{ xs: 6 }}>
                    <TextField
                      type="date"
                      size="small"
                      label="Due Date"
                      fullWidth
                      value={adHocForm.dueDate}
                      onChange={(e) => setAdHocForm((p) => ({ ...p, dueDate: e.target.value }))}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                  </Grid>
                </Grid>
              ) : (
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={adHocForm.carryOver}
                      onChange={(e) =>
                        setAdHocForm((p) => ({ ...p, carryOver: e.target.checked }))
                      }
                    />
                  }
                  label={
                    <Typography variant="caption">
                      Keep visible as Overdue if not completed today
                    </Typography>
                  }
                />
              )}
            </Box>

            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={adHocForm.requiresManagerVerification}
                  onChange={(e) =>
                    setAdHocForm((p) => ({
                      ...p,
                      requiresManagerVerification: e.target.checked,
                    }))
                  }
                />
              }
              label={<Typography variant="body2">Requires Manager Sign-Off</Typography>}
            />

            <TextField
              size="small"
              label="Instructions (Optional)"
              placeholder="Details or check instructions"
              fullWidth
              multiline
              rows={2}
              value={adHocForm.description}
              onChange={(e) => setAdHocForm((p) => ({ ...p, description: e.target.value }))}
            />

            <Divider />

            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                Checklist Items ({adHocForm.items.length})
              </Typography>
              <Button
                size="small"
                startIcon={<AddIcon />}
                onClick={() =>
                  setAdHocForm((p) => ({
                    ...p,
                    items: [
                      ...p.items,
                      {
                        id: `task-${Date.now()}`,
                        title: '',
                        isMandatory: true,
                        order: p.items.length + 1,
                      },
                    ],
                  }))
                }
              >
                Add Item
              </Button>
            </Box>

            {adHocForm.items.map((item, idx) => (
              <Box key={item.id} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                <TextField
                  size="small"
                  fullWidth
                  placeholder={`Item #${idx + 1} (e.g. Sweep and mop aisle 3)`}
                  value={item.title}
                  onChange={(e) => {
                    const updated = [...adHocForm.items];
                    updated[idx].title = e.target.value;
                    setAdHocForm((p) => ({ ...p, items: updated }));
                  }}
                />
                <IconButton
                  size="small"
                  color="error"
                  disabled={adHocForm.items.length <= 1}
                  onClick={() =>
                    setAdHocForm((p) => ({
                      ...p,
                      items: p.items.filter((_, i) => i !== idx),
                    }))
                  }
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Box>
            ))}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setAdHocModalOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveAdHoc}>
            Assign Task
          </Button>
        </DialogActions>
      </Dialog>

      {/* Confirmation Dialog */}
      <Dialog
        open={deleteConfirm.open}
        onClose={() => !deleteConfirm.loading && setDeleteConfirm((prev) => ({ ...prev, open: false }))}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 1 }}>
          <WarningAmberIcon color="warning" sx={{ fontSize: 28 }} />
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            {deleteConfirm.title}
          </Typography>
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            {deleteConfirm.message}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            onClick={() => setDeleteConfirm((prev) => ({ ...prev, open: false }))}
            disabled={deleteConfirm.loading}
            color="inherit"
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={async () => {
              setDeleteConfirm((prev) => ({ ...prev, loading: true }));
              try {
                await deleteConfirm.onConfirm();
                setDeleteConfirm((prev) => ({ ...prev, open: false, loading: false }));
              } catch {
                setDeleteConfirm((prev) => ({ ...prev, loading: false }));
              }
            }}
            disabled={deleteConfirm.loading}
            startIcon={
              deleteConfirm.loading ? <CircularProgress size={16} color="inherit" /> : <DeleteIcon />
            }
          >
            {deleteConfirm.loading ? 'Processing...' : deleteConfirm.confirmLabel}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
