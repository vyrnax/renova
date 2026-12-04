import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { scopeKey } from '@/lib/queryScope';
import { isMock, mockProjects, mockPhases, mockMaterials, mockExpenses, mockChecklist, mockMembers, mockFiles, mockCategories, mockTemplates, mockDashboard, mockSiteLogs } from '@/lib/mock';
import type {
  ProjectRow, PhaseRow, MaterialRow, Expense, ChecklistItem,
  ProjectMember, ProjectFile, Category, PhaseTemplate, DashboardData, Material, Phase, SiteLog,
} from '@/types';

/**
 * QueryKey 工厂：失效范围一目了然。
 *
 * 每段前面都拼 scopeKey()（当前登录用户 id），这样换账号后 key 天然不同，
 * 不会把上一个人的缓存当成自己的数据渲染出来。
 */
export const qk = {
  // 无参的 key 必须写成 getter：模块级常量会在加载时把 scopeKey() 固化，
  // 换账号后就再也不会变，等于白加。getter 保证每次访问都取当前用户。
  get projects() { return [scopeKey(), 'projects'] as const; },
  get categories() { return [scopeKey(), 'categories'] as const; },
  get templates() { return [scopeKey(), 'templates'] as const; },
  project: (pid: string) => [scopeKey(), 'projects', pid] as const,
  dashboard: (pid: string) => [scopeKey(), 'projects', pid, 'dashboard'] as const,
  phases: (pid: string) => [scopeKey(), 'projects', pid, 'phases'] as const,
  checklist: (pid: string) => [scopeKey(), 'projects', pid, 'checklist'] as const,
  materials: (pid: string) => [scopeKey(), 'projects', pid, 'materials'] as const,
  expenses: (pid: string) => [scopeKey(), 'projects', pid, 'expenses'] as const,
  costs: (pid: string) => [scopeKey(), 'projects', pid, 'costs'] as const,
  files: (pid: string) => [scopeKey(), 'projects', pid, 'files'] as const,
  members: (pid: string) => [scopeKey(), 'projects', pid, 'members'] as const,
  siteLogs: (pid: string) => [scopeKey(), 'projects', pid, 'site-logs'] as const,
};

/** 全局失效工具：任何写操作后刷新项目相关缓存 */
export function useInvalidate() {
  const qc = useQueryClient();
  return (pid: string) => {
    qc.invalidateQueries({ queryKey: qk.project(pid) });
    qc.invalidateQueries({ queryKey: qk.projects });
  };
}

// ---------- 项目 ----------
export function useProjects() {
  return useQuery({
    queryKey: qk.projects,
    queryFn: async () => {
      if (isMock()) return mockProjects;
      const { data, error } = await supabase.rpc('my_projects');
      if (error) throw error;
      return (data ?? []) as ProjectRow[];
    },
  });
}

export function useCreateProject() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async (input: {
      name: string; address?: string; total_budget?: number;
      start_date?: string; expected_end_date?: string; template_ids?: string[];
    }) => {
      const { data: proj, error } = await supabase
        .from('projects')
        .insert({
          owner_id: (await supabase.auth.getUser()).data.user!.id,
          name: input.name, address: input.address || null,
          total_budget: input.total_budget ?? 0,
          start_date: input.start_date || null,
          expected_end_date: input.expected_end_date || null,
        })
        .select().single();
      if (error) throw error;
      if (input.template_ids?.length) {
        const { error: e2 } = await supabase.rpc('instantiate_templates', {
          p_project: proj.id, p_template_ids: input.template_ids,
        });
        if (e2) throw e2;
      }
      return proj.id as string;
    },
    onSuccess: (pid) => inv(pid),
  });
}

export function useUpdateProject() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Record<string, unknown> }) => {
      const { error } = await supabase.from('projects').update(patch).eq('id', id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => inv(v.id),
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('projects').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.projects }),
  });
}

// ---------- 仪表盘 ----------
export function useDashboard(pid: string | null) {
  return useQuery({
    queryKey: qk.dashboard(pid ?? ''),
    enabled: !!pid,
    queryFn: async () => {
      if (isMock()) return mockDashboard;
      const { data, error } = await supabase.rpc('get_dashboard', { p_project: pid });
      if (error) throw error;
      return data as DashboardData;
    },
  });
}

// ---------- 阶段 ----------
export function usePhases(pid: string | null) {
  return useQuery({
    queryKey: qk.phases(pid ?? ''),
    enabled: !!pid,
    queryFn: async () => {
      if (isMock()) return mockPhases;
      const { data, error } = await supabase
        .from('v_phases').select('*').eq('project_id', pid!).order('sort_order');
      if (error) throw error;
      return (data ?? []) as PhaseRow[];
    },
  });
}

export function useUpsertPhase() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async (phase: Partial<Phase> & { id?: string }) => {
      if (phase.id) {
        const { error } = await supabase.from('phases').update(phase).eq('id', phase.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('phases').insert(phase);
        if (error) throw error;
      }
    },
    onSuccess: (_d, v) => v.project_id && inv(v.project_id),
  });
}

export function useDeletePhase() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, projectId }: { id: string; projectId: string }) => {
      const { error } = await supabase.from('phases').delete().eq('id', id);
      if (error) throw error;
      inv(projectId);
    },
  });
}

// ---------- 清单项 ----------
export function useChecklist(pid: string | null) {
  return useQuery({
    queryKey: qk.checklist(pid ?? ''),
    enabled: !!pid,
    queryFn: async () => {
      if (isMock()) return mockChecklist;
      const { data, error } = await supabase
        .from('phase_checklist_items').select('*').eq('project_id', pid!).order('sort_order');
      if (error) throw error;
      return (data ?? []) as ChecklistItem[];
    },
  });
}

export function useUpsertChecklist() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async (item: Partial<ChecklistItem> & { id?: string }) => {
      if (item.id) {
        const { error } = await supabase.from('phase_checklist_items').update(item).eq('id', item.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('phase_checklist_items').insert(item);
        if (error) throw error;
      }
    },
    onSuccess: (_d, v) => v.project_id && inv(v.project_id),
  });
}

// ---------- 明细 ----------
export function useMaterials(pid: string | null) {
  return useQuery({
    queryKey: qk.materials(pid ?? ''),
    enabled: !!pid,
    queryFn: async () => {
      if (isMock()) return mockMaterials;
      const { data, error } = await supabase
        .from('v_materials').select('*').eq('project_id', pid!).order('sort_order');
      if (error) throw error;
      return (data ?? []) as MaterialRow[];
    },
  });
}

export function useUpsertMaterial() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async (m: Partial<Material> & { id?: string }) => {
      if (m.id) {
        const { error } = await supabase.from('materials').update(m).eq('id', m.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('materials').insert(m);
        if (error) throw error;
      }
    },
    onSuccess: (_d, v) => v.project_id && inv(v.project_id),
  });
}

export function useDeleteMaterial() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, projectId }: { id: string; projectId: string }) => {
      const { error } = await supabase.from('materials').delete().eq('id', id);
      if (error) throw error;
      inv(projectId);
    },
  });
}

// ---------- 支出 ----------
export function useExpenses(pid: string | null) {
  return useQuery({
    queryKey: qk.expenses(pid ?? ''),
    enabled: !!pid,
    queryFn: async () => {
      if (isMock()) return mockExpenses;
      const { data, error } = await supabase
        .from('expenses').select('*').eq('project_id', pid!).order('paid_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Expense[];
    },
  });
}

export function useUpsertExpense() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async (e: Partial<Expense> & { id?: string }) => {
      if (e.id) {
        const { error } = await supabase.from('expenses').update(e).eq('id', e.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('expenses').insert(e);
        if (error) throw error;
      }
    },
    onSuccess: (_d, v) => v.project_id && inv(v.project_id),
  });
}

export function useDeleteExpense() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, projectId }: { id: string; projectId: string }) => {
      const { error } = await supabase.from('expenses').delete().eq('id', id);
      if (error) throw error;
      inv(projectId);
    },
  });
}

// ---------- 成员 ----------
export function useMembers(pid: string | null) {
  return useQuery({
    queryKey: qk.members(pid ?? ''),
    enabled: !!pid,
    queryFn: async () => {
      if (isMock()) return mockMembers;
      const { data, error } = await supabase
        .from('project_members').select('*').eq('project_id', pid!).order('created_at');
      if (error) throw error;
      return (data ?? []) as ProjectMember[];
    },
  });
}

export function useUpsertMember() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async (m: { id?: string; project_id: string; user_email?: string; role?: string }) => {
      if (m.id) {
        const { error } = await supabase.from('project_members').update({ role: m.role }).eq('id', m.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('project_members').insert({
          project_id: m.project_id, user_email: (m.user_email ?? '').toLowerCase().trim(), role: m.role,
          invited_by: (await supabase.auth.getUser()).data.user!.id,
        });
        if (error) throw error;
      }
    },
    onSuccess: (_d, v) => inv(v.project_id),
  });
}

export function useRemoveMember() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, projectId }: { id: string; projectId: string }) => {
      const { error } = await supabase.from('project_members').delete().eq('id', id);
      if (error) throw error;
      inv(projectId);
    },
  });
}

// ---------- 文件 ----------
export function useFiles(pid: string | null, phaseId?: string | null) {
  return useQuery({
    queryKey: [...qk.files(pid ?? ''), phaseId ?? 'all'],
    enabled: !!pid,
    queryFn: async () => {
      if (isMock()) return mockFiles;
      let query = supabase.from('project_files').select('*').eq('project_id', pid!);
      if (phaseId) query = query.eq('phase_id', phaseId);
      // 现场记录名下的照片属于「现场」，不在图纸里重复出现
      query = query.is('site_log_id', null);
      const { data, error } = await query.order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as ProjectFile[];
    },
  });
}

export function useDeleteFile() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, projectId, storagePath }: { id: string; projectId: string; storagePath: string }) => {
      const { error } = await supabase.from('project_files').delete().eq('id', id);
      if (error) throw error;
      await supabase.storage.from('project-files').remove([storagePath]);
      inv(projectId);
    },
  });
}

// ---------- 类别与模板 ----------
export function useCategories() {
  return useQuery({
    queryKey: qk.categories,
    queryFn: async () => {
      if (isMock()) return mockCategories;
      const { data, error } = await supabase.from('categories').select('*').order('sort_order');
      if (error) throw error;
      return (data ?? []) as Category[];
    },
  });
}

export function useTemplates() {
  return useQuery({
    queryKey: qk.templates,
    queryFn: async () => {
      if (isMock()) return mockTemplates;
      const { data, error } = await supabase
        .from('phase_templates').select('*, items:phase_template_items(*)')
        .eq('is_system', true).order('sort_order');
      if (error) throw error;
      return (data ?? []) as PhaseTemplate[];
    },
  });
}

/** 系统 + 我的模板 */
export function useAllTemplates() {
  return useQuery({
    queryKey: [...qk.templates, 'all'],
    queryFn: async () => {
      if (isMock()) return mockTemplates;
      const uid = (await supabase.auth.getUser()).data.user?.id;
      const { data, error } = await supabase
        .from('phase_templates')
        .select('*, items:phase_template_items(*)')
        .or(`is_system.eq.true,owner_id.eq.${uid}`)
        .order('is_system', { ascending: false }).order('sort_order');
      if (error) throw error;
      return (data ?? []) as PhaseTemplate[];
    },
  });
}

export function useSavePhaseAsTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ phaseId, name }: { phaseId: string; name: string }) => {
      const { data, error } = await supabase.rpc('save_phase_as_template', { p_phase: phaseId, p_name: name });
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.templates }),
  });
}
// ---------- 现场记录 ----------
export function useSiteLogs(pid: string | null) {
  return useQuery({
    queryKey: qk.siteLogs(pid ?? ''),
    enabled: !!pid,
    queryFn: async () => {
      if (isMock()) return mockSiteLogs;
      const { data, error } = await supabase
        .from('site_logs').select('*').eq('project_id', pid!)
        .order('log_date', { ascending: false }).order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as SiteLog[];
    },
  });
}

export function useUpsertSiteLog() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async (log: Partial<SiteLog> & { id?: string }) => {
      if (log.id) {
        const { error } = await supabase.from('site_logs').update(log).eq('id', log.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('site_logs').insert(log);
        if (error) throw error;
      }
    },
    onSuccess: (_d, v) => v.project_id && inv(v.project_id),
  });
}

export function useDeleteSiteLog() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, projectId }: { id: string; projectId: string }) => {
      const { error } = await supabase.from('site_logs').delete().eq('id', id);
      if (error) throw error;
      inv(projectId);
    },
  });
}