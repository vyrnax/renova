/**
 * 业务类型定义：与 0001 迁移的表结构一一对应。
 * 待 schema 稳定后可用 supabase gen types 替换为本文件自动版本。
 */
import type {
  ProjectStatus, PhaseStatus, ProcurementType, ProcurementStatus,
  ChecklistType, ChecklistStatus, FileType, MemberRole, PaymentMethod,
} from '@/lib/dict';
export type {
  ProcurementType, ProcurementStatus, ChecklistStatus, MemberRole, PaymentMethod, FileType,
} from '@/lib/dict';

export interface Profile {
  id: string;
  display_name: string;
  avatar_url: string | null;
}

export interface Project {
  id: string;
  owner_id: string;
  name: string;
  address: string | null;
  total_budget: number;
  start_date: string | null;
  expected_end_date: string | null;
  status: ProjectStatus;
  progress_mode: 'include_start_day' | 'exclude_start_day';
  weight_mode: 'weighted' | 'average';
  created_at: string;
  updated_at: string;
}

/** v_projects 视图行：项目 + 我的角色 + 汇总 */
export interface ProjectRow extends Project {
  my_role: MemberRole | null;
  member_count: number;
  total_progress: number;
  planned_total: number;
  actual_total: number;
  is_delayed: boolean;
}

export interface ProjectMember {
  id: string;
  project_id: string;
  user_email: string;
  user_id: string | null;
  role: MemberRole;
  joined_at: string | null;
}

export interface Phase {
  id: string;
  project_id: string;
  name: string;
  description: string | null;
  scope: string | null;
  status: PhaseStatus;
  planned_start_date: string | null;
  actual_start_date: string | null;
  planned_duration_days: number | null;
  weight: number;
  progress_source: 'auto' | 'manual';
  manual_progress: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** v_phases 视图行 */
export interface PhaseRow extends Phase {
  progress: number;
  planned_end_date: string | null;
  is_delayed: boolean;
  days_left: number | null;
  self_purchase_pending_count: number;
  acceptance_pending_count: number;
}

export interface ChecklistItem {
  id: string;
  project_id: string;
  phase_id: string;
  title: string;
  detail: string | null;
  type: ChecklistType;
  required: boolean;
  status: ChecklistStatus;
  sort_order: number;
}

export interface Material {
  id: string;
  project_id: string;
  phase_id: string;
  name: string;
  category_id: string | null;
  brand_model: string | null;
  spec: string | null;
  quantity: number | null;
  unit: string | null;
  unit_price: number | null;
  budget_amount: number;
  procurement_type: ProcurementType;
  procurement_status: ProcurementStatus;
  supplier: string | null;
  supplier_url: string | null;
  order_date: string | null;
  arrival_date: string | null;
  install_date: string | null;
  counts_in_budget: boolean;
  notes: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** v_materials 视图行：实际金额派生自 expenses */
export interface MaterialRow extends Material {
  actual_amount: number;
  budget_diff: number;
  is_over_budget: boolean;
  category_name: string | null;
  phase_name: string;
}

export interface Expense {
  id: string;
  project_id: string;
  phase_id: string | null;
  material_id: string | null;
  title: string;
  category_id: string | null;
  amount: number;
  paid_date: string;
  payment_method: PaymentMethod;
  supplier: string | null;
  receipt_file_id: string | null;
  notes: string | null;
  created_at: string;
  created_by: string | null;
}

export interface Category {
  id: string;
  project_id: string | null;
  name: string;
  kind: 'material' | 'expense' | 'both';
  sort_order: number;
}

export interface ProjectFile {
  id: string;
  project_id: string;
  phase_id: string | null;
  file_type: FileType;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  notes: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface PhaseTemplate {
  id: string;
  name: string;
  description: string | null;
  is_system: boolean;
  default_duration_days: number | null;
  default_weight: number | null;
  sort_order: number;
  items?: TemplateItem[];
}

export interface TemplateItem {
  id?: string;
  template_id?: string;
  type: ChecklistType;
  title: string;
  detail: string | null;
  required: boolean;
  sort_order: number;
}

export interface CostRow {
  category_id: string | null;
  planned: number;
  actual: number;
  diff: number;
  usage_rate: number | null;
}

/** get_dashboard RPC 返回结构 */
export interface DashboardData {
  project: { id: string; name: string; status: ProjectStatus; progress_mode: string; weight_mode: string; expected_end_date: string | null };
  total: { total: number; mode: string; phase_count: number };
  phases: Array<{
    id: string; name: string; status: PhaseStatus; progress: number; weight: number;
    sort_order: number; is_delayed: boolean; days_left: number | null;
    planned_end_date: string | null; self_purchase_pending_count: number; acceptance_pending_count: number;
  }>;
  budget: {
    total_budget: number; planned: number; actual: number;
    by_category: Array<{ category_id: string | null; category_name: string; planned: number; actual: number; diff: number; usage_rate: number | null }>;
  };
  risks: Array<{ kind: string; level: string; title: string; detail: string; phase_id?: string; category_id?: string }>;
  todos: Array<{ kind: string; id: string; phase_id: string; phase_name: string; title: string; type?: string; procurement_status?: string }>;
  activities: Array<{ id: string; summary: string; created_at: string; actor_name: string }>;
}