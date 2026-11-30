import { apiClient } from './apiClient';
import type {
  ChecklistTemplate,
  DailyChecklist,
  ChecklistItemToggleRequest,
  ChecklistVerifyRequest,
  ChecklistTemplateCreateRequest,
  ChecklistTemplateUpdateRequest,
  ChecklistHistoryResponse,
  TaskType,
} from '../types/checklist';

export interface OverviewFilters {
  date?: string;
  assignedToUserId?: string;
  targetRole?: string;
  status?: string;
  category?: string;
}

export interface HistoryFilters {
  startDate?: string;
  endDate?: string;
  assignedToUserId?: string;
  targetRole?: string;
  status?: string;
  category?: string;
  verificationStatus?: string;
}

export const checklistService = {
  getMyTodayChecklists: async (): Promise<DailyChecklist[]> => {
    const res = await apiClient.get<DailyChecklist[]>('/checklists/my-today');
    return res.data;
  },

  toggleChecklistItem: async (
    checklistId: string,
    itemId: string,
    data: ChecklistItemToggleRequest
  ): Promise<DailyChecklist> => {
    const res = await apiClient.patch<DailyChecklist>(`/checklists/${checklistId}/items/${itemId}`, data);
    return res.data;
  },

  getOverview: async (filters?: string | OverviewFilters): Promise<DailyChecklist[]> => {
    const params =
      typeof filters === 'string'
        ? { date: filters }
        : filters
          ? {
              date: filters.date || undefined,
              assigned_to_user_id: filters.assignedToUserId || undefined,
              target_role: filters.targetRole || undefined,
              status: filters.status || undefined,
              category: filters.category || undefined,
            }
          : undefined;
    const res = await apiClient.get<DailyChecklist[]>('/checklists/overview', { params });
    return res.data;
  },

  getHistory: async (filters?: HistoryFilters): Promise<ChecklistHistoryResponse> => {
    const params = filters
      ? {
          start_date: filters.startDate || undefined,
          end_date: filters.endDate || undefined,
          assigned_to_user_id: filters.assignedToUserId || undefined,
          target_role: filters.targetRole || undefined,
          status: filters.status || undefined,
          category: filters.category || undefined,
          verification_status: filters.verificationStatus || undefined,
        }
      : undefined;
    const res = await apiClient.get<ChecklistHistoryResponse>('/checklists/history', { params });
    return res.data;
  },

  createDailyChecklist: async (data: {
    title: string;
    description?: string;
    category: string;
    targetRole: string;
    assignedToUserId?: string;
    shiftId?: string;
    taskType?: TaskType;
    startDate?: string;
    dueDate?: string;
    carryOver?: boolean;
    requiresManagerVerification?: boolean;
    items: {
      id: string;
      title: string;
      description?: string;
      isMandatory: boolean;
      order: number;
      numericUnit?: string;
    }[];
  }): Promise<DailyChecklist> => {
    const res = await apiClient.post<DailyChecklist>('/checklists', data);
    return res.data;
  },

  verifyChecklist: async (
    checklistId: string,
    data: ChecklistVerifyRequest
  ): Promise<DailyChecklist> => {
    const res = await apiClient.post<DailyChecklist>(`/checklists/${checklistId}/verify`, data);
    return res.data;
  },

  listTemplates: async (includeInactive = false): Promise<ChecklistTemplate[]> => {
    const res = await apiClient.get<ChecklistTemplate[]>('/checklists/templates', {
      params: { include_inactive: includeInactive },
    });
    return res.data;
  },

  createTemplate: async (data: ChecklistTemplateCreateRequest): Promise<ChecklistTemplate> => {
    const res = await apiClient.post<ChecklistTemplate>('/checklists/templates', data);
    return res.data;
  },

  updateTemplate: async (
    templateId: string,
    data: ChecklistTemplateUpdateRequest
  ): Promise<ChecklistTemplate> => {
    const res = await apiClient.patch<ChecklistTemplate>(`/checklists/templates/${templateId}`, data);
    return res.data;
  },

  deleteDailyChecklist: async (checklistId: string): Promise<{ message: string }> => {
    const res = await apiClient.delete<{ message: string }>(`/checklists/${checklistId}`);
    return res.data;
  },

  deactivateTemplate: async (templateId: string): Promise<{ message: string }> => {
    const res = await apiClient.delete<{ message: string }>(`/checklists/templates/${templateId}`);
    return res.data;
  },

  generateDaily: async (
    date?: string,
    includeManual = true
  ): Promise<{ checklists: DailyChecklist[]; generatedCount: number; skippedCount: number }> => {
    const params: Record<string, string | boolean> = { include_manual: includeManual };
    if (date) params.date = date;
    const res = await apiClient.post<DailyChecklist[]>('/checklists/generate-daily', null, { params });
    const generatedCount = Number(res.headers['x-generated-count'] ?? 0);
    const skippedCount = Number(res.headers['x-skipped-count'] ?? 0);
    return {
      checklists: res.data,
      generatedCount: Number.isNaN(generatedCount) ? 0 : generatedCount,
      skippedCount: Number.isNaN(skippedCount) ? 0 : skippedCount,
    };
  },
};
