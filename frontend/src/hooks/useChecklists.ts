import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QUERY_KEYS, STALE_TIME } from '@/constants';
import { checklistService, usersService } from '@/services';
import type { OverviewFilters, HistoryFilters } from '@/services/checklistService';
import type {
  ChecklistItemToggleRequest,
  ChecklistVerifyRequest,
  ChecklistTemplateCreateRequest,
  ChecklistTemplateUpdateRequest,
} from '@/types';

export function useMyTodayChecklists(
  enabled = true,
  refetchInterval: number | false = false,
) {
  return useQuery({
    queryKey: QUERY_KEYS.checklistsMyToday,
    queryFn: () => checklistService.getMyTodayChecklists(),
    enabled,
    staleTime: STALE_TIME.standard,
    refetchInterval,
  });
}

export function useToggleChecklistItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      checklistId,
      itemId,
      data,
    }: {
      checklistId: string;
      itemId: string;
      data: ChecklistItemToggleRequest;
    }) => checklistService.toggleChecklistItem(checklistId, itemId, data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.checklistsMyToday });
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'overview'] });
    },
  });
}

export function useChecklistsOverview(filters?: string | OverviewFilters, enabled = true) {
  const keyPart = typeof filters === 'string' ? filters : JSON.stringify(filters || {});
  return useQuery({
    queryKey: [...QUERY_KEYS.checklistsOverview(typeof filters === 'string' ? filters : filters?.date), keyPart],
    queryFn: () => checklistService.getOverview(filters),
    enabled,
    staleTime: STALE_TIME.standard,
  });
}

export function useChecklistsHistory(filters: HistoryFilters, enabled = true) {
  return useQuery({
    queryKey: ['checklists', 'history', filters],
    queryFn: () => checklistService.getHistory(filters),
    enabled,
    staleTime: STALE_TIME.standard,
  });
}

export function useAssignableStaff(enabled = true) {
  return useQuery({
    queryKey: ['users', 'assignable'],
    queryFn: () => usersService.getAssignable(),
    enabled,
    staleTime: STALE_TIME.static,
  });
}

export function useVerifyChecklist() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      checklistId,
      data,
    }: {
      checklistId: string;
      data: ChecklistVerifyRequest;
    }) => checklistService.verifyChecklist(checklistId, data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'overview'] });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.checklistsMyToday });
    },
  });
}

export function useCreateDailyChecklist() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Parameters<typeof checklistService.createDailyChecklist>[0]) =>
      checklistService.createDailyChecklist(data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'overview'] });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.checklistsMyToday });
    },
  });
}

export function useChecklistTemplates(includeInactive = false, enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.checklistTemplates(includeInactive),
    queryFn: () => checklistService.listTemplates(includeInactive),
    enabled,
    staleTime: STALE_TIME.static,
  });
}

export function useCreateChecklistTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: ChecklistTemplateCreateRequest) =>
      checklistService.createTemplate(data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'templates'] });
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'overview'] });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.checklistsMyToday });
    },
  });
}

export function useUpdateChecklistTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      templateId,
      data,
    }: {
      templateId: string;
      data: ChecklistTemplateUpdateRequest;
    }) => checklistService.updateTemplate(templateId, data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'templates'] });
    },
  });
}

export function useDeactivateChecklistTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (templateId: string) => checklistService.deactivateTemplate(templateId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'templates'] });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.checklistsMyToday });
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'overview'] });
    },
  });
}

export function useDeleteDailyChecklist() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (checklistId: string) => checklistService.deleteDailyChecklist(checklistId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.checklistsMyToday });
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'overview'] });
    },
  });
}

export function useGenerateDailyChecklists() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params?: string | { date?: string; includeManual?: boolean }) =>
      typeof params === 'string' || params === undefined
        ? checklistService.generateDaily(params)
        : checklistService.generateDaily(params.date, params.includeManual ?? true),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['checklists', 'overview'] });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.checklistsMyToday });
    },
  });
}
