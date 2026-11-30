import {
  Box,
  Card,
  CardContent,
  Typography,
  Chip,
  IconButton,
  LinearProgress,
  Grid,
  Alert,
  FormControlLabel,
  Switch,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import PersonIcon from '@mui/icons-material/Person';
import GroupIcon from '@mui/icons-material/Group';
import VerifiedIcon from '@mui/icons-material/Verified';

import type { ChecklistTemplate, ChecklistCategory } from '@/types';

interface TemplatesTabProps {
  templates: ChecklistTemplate[];
  loading: boolean;
  includeInactive: boolean;
  onIncludeInactiveChange: (val: boolean) => void;
  categoryLabels: Record<ChecklistCategory, string>;
  daysOfWeek: { day: number; label: string }[];
  onEditTemplate: (tpl: ChecklistTemplate) => void;
  onToggleActive: (tpl: ChecklistTemplate) => void;
  onDeleteTemplate: (templateId: string, title: string) => void;
}

export function TemplatesTab({
  templates,
  loading,
  includeInactive,
  onIncludeInactiveChange,
  categoryLabels,
  daysOfWeek,
  onEditTemplate,
  onToggleActive,
  onDeleteTemplate,
}: TemplatesTabProps) {
  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 2 }}>
        <FormControlLabel
          control={
            <Switch
              size="small"
              checked={includeInactive}
              onChange={(e) => onIncludeInactiveChange(e.target.checked)}
            />
          }
          label={<Typography variant="body2">Show Paused Templates</Typography>}
        />
      </Box>

      {loading ? (
        <LinearProgress />
      ) : templates.length === 0 ? (
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          No routine templates configured yet. Click "New Template" above to create your first standard daily checklist.
        </Alert>
      ) : (
        <Grid container spacing={2.5}>
          {templates.map((tpl) => (
            <Grid size={{ xs: 12, md: 6 }} key={tpl.id}>
              <Card
                variant="outlined"
                sx={{
                  borderRadius: 2.5,
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  opacity: tpl.isActive ? 1 : 0.65,
                }}
              >
                <CardContent sx={{ flex: 1, pb: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
                    <Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                          {tpl.title}
                        </Typography>
                        {!tpl.isActive && (
                          <Chip size="small" label="Paused" color="default" sx={{ height: 20, fontSize: '0.7rem' }} />
                        )}
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', mt: 0.5 }}>
                        <Chip
                          size="small"
                          label={categoryLabels[tpl.category] || tpl.category}
                          variant="outlined"
                          sx={{ height: 20, fontSize: '0.7rem' }}
                        />
                        {tpl.assignedToUserName ? (
                          <Chip
                            size="small"
                            icon={<PersonIcon sx={{ fontSize: '0.8rem !important' }} />}
                            label={tpl.assignedToUserName}
                            color="primary"
                            variant="outlined"
                            sx={{ height: 20, fontSize: '0.7rem' }}
                          />
                        ) : (
                          <Chip
                            size="small"
                            icon={<GroupIcon sx={{ fontSize: '0.8rem !important' }} />}
                            label={`Role: ${tpl.targetRole}`}
                            sx={{ height: 20, fontSize: '0.7rem', textTransform: 'capitalize' }}
                          />
                        )}
                        {tpl.requiresManagerVerification && (
                          <Chip
                            size="small"
                            icon={<VerifiedIcon sx={{ fontSize: '0.8rem !important' }} />}
                            label="Requires Sign-Off"
                            color="success"
                            variant="outlined"
                            sx={{ height: 20, fontSize: '0.7rem' }}
                          />
                        )}
                      </Box>
                    </Box>

                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      <Switch
                        size="small"
                        checked={tpl.isActive}
                        onChange={() => onToggleActive(tpl)}
                        title={tpl.isActive ? 'Pause Template' : 'Resume Template'}
                      />
                      <IconButton
                        size="small"
                        color="primary"
                        onClick={() => onEditTemplate(tpl)}
                        title="Edit Template"
                      >
                        <EditIcon fontSize="small" />
                      </IconButton>
                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => onDeleteTemplate(tpl.id, tpl.title)}
                        title="Delete Template"
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Box>
                  </Box>

                  {tpl.description && (
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                      {tpl.description}
                    </Typography>
                  )}

                  {/* Active Days */}
                  <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mb: 2 }}>
                    {daysOfWeek.map((d) => (
                      <Chip
                        key={d.day}
                        label={d.label}
                        size="small"
                        color={tpl.daysOfWeek.includes(d.day) ? 'primary' : 'default'}
                        variant={tpl.daysOfWeek.includes(d.day) ? 'filled' : 'outlined'}
                        sx={{ fontSize: '0.72rem', height: 22 }}
                      />
                    ))}
                  </Box>

                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    <strong>{tpl.items.length}</strong> tasks • Auto-run daily:{' '}
                    <strong>{tpl.autoGenerateDaily ? 'Yes' : 'No'}</strong>
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>
      )}
    </Box>
  );
}
