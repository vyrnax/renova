/**
 * 中英文案字典：数据库存英文 code，界面展示统一从这里取中文。
 * 所有 features 禁止硬编码枚举中文，防止口径漂移。
 */

export const PROJECT_STATUS = {
  planning: '规划中',
  in_progress: '进行中',
  paused: '已暂停',
  completed: '已完成',
  archived: '已归档',
} as const;

export const PHASE_STATUS = {
  not_started: '未开始',
  in_progress: '进行中',
  paused: '暂停',
  completed: '已完成',
  delayed: '延期',
} as const;

export const PROCUREMENT_TYPE = {
  contractor: '施工方提供',
  self: '自购',
  pending: '待定',
} as const;

/** 采购状态的展示顺序与流转顺序（单击徽标流转到下一个状态） */
export const PROCUREMENT_STATUS_ORDER = [
  'to_select', 'selected', 'ordered', 'arrived', 'installed',
] as const;

export const PROCUREMENT_STATUS = {
  to_select: '待选',
  selected: '已选',
  ordered: '已下单',
  arrived: '已到货',
  installed: '已安装',
  cancelled: '已取消',
} as const;

export const CHECKLIST_TYPE = {
  key_point: '方案要点',
  precondition: '前置条件',
  notice: '注意事项',
  risk: '风险提醒',
  acceptance: '验收项',
  shopping_guide: '选购要点',
} as const;

export const CHECKLIST_STATUS = {
  pending: '未完成',
  done: '已完成',
  skipped: '已跳过',
  failed: '不合格',
} as const;

/**
 * 空间候选：装修现场沟通天然按房间说。
 * 仅作输入建议，允许自由填写（自家可能有"阳台""玄关""书房"等）。
 */
export const SPACE_OPTIONS = [
  '全屋', '客厅', '餐厅', '厨房', '玄关', '走廊',
  '主卧', '次卧', '书房', '儿童房',
  '主卫', '客卫', '卫生间', '阳台', '其他',
] as const;

export const FILE_TYPE = {
  design: '设计图',
  render: '效果图',
  construction: '施工图',
  site_photo: '现场照片',
  contract: '合同',
  quote: '报价单',
  receipt: '票据',
  other: '其他',
} as const;

export const MEMBER_ROLE = {
  admin: '管理员',
  editor: '编辑',
  viewer: '只读',
} as const;

export const PAYMENT_METHOD = {
  cash: '现金',
  wechat: '微信',
  alipay: '支付宝',
  card: '银行卡',
  loan: '贷款/分期',
  other: '其他',
} as const;

export const PROGRESS_MODE = {
  include_start_day: '含开工当天',
  exclude_start_day: '不含开工当天',
} as const;

export const WEIGHT_MODE = {
  weighted: '按阶段权重',
  average: '阶段简单平均',
} as const;

export const TODO_KIND = {
  acceptance: '验收项',
  purchase: '自购待办',
  pending_owner: '归属待定',
} as const;

export const RISK_LEVEL = { high: '高', warn: '中', info: '低' } as const;

export type ProjectStatus = keyof typeof PROJECT_STATUS;
export type PhaseStatus = keyof typeof PHASE_STATUS;
export type ProcurementType = keyof typeof PROCUREMENT_TYPE;
export type ProcurementStatus = keyof typeof PROCUREMENT_STATUS;
export type ChecklistType = keyof typeof CHECKLIST_TYPE;
export type FileType = keyof typeof FILE_TYPE;
export type MemberRole = keyof typeof MEMBER_ROLE;
export type ChecklistStatus = keyof typeof CHECKLIST_STATUS;
export type ChecklistTypeKey = keyof typeof CHECKLIST_TYPE;
export type PaymentMethod = keyof typeof PAYMENT_METHOD;

/** 通用取值：dict[status] ?? status，兜底显示原始 code，避免界面空白 */
export function label<K extends string>(dict: Record<K, string>, code: string | null | undefined): string {
  if (!code) return '-';
  return (dict as Record<string, string>)[code] ?? code;
}