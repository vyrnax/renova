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
  /** 实际开工日：真正进场施工，可与预计开工不同 */
  actual_start_date: string | null;
  /** 实际完工日：整体验收交付，未交付为空 */
  actual_end_date: string | null;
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
  /** 项目所有者邮箱：成员页据此标识所有者，不能假设就是当前用户 */
  owner_email: string | null;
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
  /** 实际完工日：进入已完成时由触发器自动记当天，离开已完成时清空 */
  actual_end_date: string | null;
  planned_duration_days: number | null;
  weight: number;
  progress_source: 'auto' | 'manual';
  manual_progress: number | null;
  sort_order: number;
  /** 启用开关：关闭后不参与进度/预算/待办/风险统计，数据保留、随时可再开启 */
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** v_phases 视图行 */
export interface PhaseRow extends Phase {
  progress: number;
  planned_end_date: string | null;
  is_delayed: boolean;
  days_left: number | null;
  /** 实际工期（天）：已完成 = 完工-开工+1（含首尾）；未完成为 null */
  actual_duration_days: number | null;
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
  /** 使用空间 */
  space: string | null;
  /** 不合格说明：哪里不行、要求怎么改 */
  fail_note: string | null;
  /** 整改完成时间（failed -> done 自动写入） */
  fixed_at: string | null;
}

/** 现场记录：今天做了什么、发现什么问题 */
export interface SiteLog {
  id: string;
  project_id: string;
  phase_id: string | null;
  space: string | null;
  log_date: string;
  content: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  /** 随记录上传的照片（前端关联查询填充） */
  photos?: ProjectFile[];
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
  /** 使用空间：全屋/客厅/厨房/主卫… 自由填写 */
  space: string | null;
  /** 预计交期，如"定制 45 天" */
  lead_time: string | null;
  /** 最晚下单日：过了仍未下单即影响工期 */
  order_deadline: string | null;
  /** 启用开关：关闭后不参与任何统计；所属阶段关闭时同样不参与 */
  is_active: boolean;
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
  /** 最晚下单日已过但仍未下单 */
  is_order_overdue: boolean;
  category_name: string | null;
  /** 所属品类的选购要点，选中类别后在抽屉里就地显示 */
  category_guidance: string | null;
  phase_name: string;
  /** 所属阶段是否启用：阶段关掉时明细跟着灰，前端要能区分是谁关的 */
  phase_is_active: boolean;
  /** 视图算好的「参与统计」= is_active && phase_is_active */
  counts: boolean;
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
  /** 使用空间 */
  space: string | null;
  /** 合同外增项：计入已支出，同时单独汇总 */
  is_adjustment: boolean;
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
  /** 选购要点 */
  guidance?: string | null;
}

export interface ProjectFile {
  id: string;
  project_id: string;
  phase_id: string | null;
  file_type: FileType;
  site_log_id: string | null;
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
  /** 其中增项金额 */
  adjustment: number;
  diff: number;
  usage_rate: number | null;
}

/** v_phase_costs：按阶段的预算与实际（planned 只算启用，actual 全量） */
export interface PhaseCostRow {
  phase_id: string | null;
  phase_name: string;
  sort_order: number;
  /** null = 未关联阶段的支出桶 */
  is_active: boolean | null;
  planned: number;
  actual: number;
  adjustment: number;
  diff: number;
  usage_rate: number | null;
}

/** phase_schedule(project_id)：阶段排期，甘特图与断档/交叉提示的数据源 */
export interface ScheduleRow {
  phase_id: string;
  phase_name: string;
  sort_order: number;
  status: PhaseStatus;
  is_active: boolean;
  progress: number;
  /** 取值优先级：实际开工 > 计划开工 > 上一阶段顺延 > 项目开工日 */
  start_date: string | null;
  end_date: string | null;
  duration_days: number | null;
  start_source: 'actual' | 'planned' | 'derived' | 'project' | 'none';
  /** 与上一阶段的衔接：正数=断档天数，负数=交叉天数，0=紧挨 */
  gap_days: number | null;
}

/** get_dashboard RPC 返回结构 */
export interface DashboardData {
  project: {
    id: string; name: string; status: ProjectStatus; progress_mode: string; weight_mode: string;
    start_date: string | null; expected_end_date: string | null;
    actual_start_date: string | null; actual_end_date: string | null;
  };
  total: {
    total: number; mode: string;
    /** 只数启用的阶段 */
    phase_count: number;
    /** 暂停中的阶段数：仪表盘要解释"总进度为什么和阶段数对不上" */
    inactive_phase_count: number;
  };
  phases: Array<{
    id: string; name: string; status: PhaseStatus; progress: number; weight: number;
    sort_order: number; is_delayed: boolean; days_left: number | null;
    planned_end_date: string | null; self_purchase_pending_count: number; acceptance_pending_count: number;
    is_active: boolean;
    /** 0016 起返回：当前阶段卡要分开讲预计与实际开工 */
    planned_start_date: string | null; actual_start_date: string | null;
  }>;
  budget: {
    total_budget: number; planned: number; actual: number;
    by_category: Array<{ category_id: string | null; category_name: string; planned: number; actual: number; adjustment: number; diff: number; usage_rate: number | null }>;
    /** 已承诺：已下单/已到货/已安装的明细预算合计（钱退不掉了） */
    committed: number;
    /** 全项目增项合计 */
    adjustment: number;
    /** 阶段维度的预算/实际（仪表盘「分类 / 阶段」切换与当前阶段卡使用） */
    by_phase: PhaseCostRow[];
  };
  /** phase_schedule RPC 的排期行：甘特图数据源 */
  schedule: ScheduleRow[];
  todos: Array<{ kind: string; id: string; phase_id: string; phase_name: string; title: string; type?: string; procurement_status?: string; space?: string | null; fail_note?: string | null }>;
  risks: Array<{ kind: string; level: string; title: string; detail: string; phase_id?: string; category_id?: string; material_id?: string }>;
  activities: Array<{ id: string; summary: string; created_at: string; actor_name: string }>;
}
