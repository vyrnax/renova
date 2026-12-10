/**
 * 开发专用 mock：URL 带 ?mock=1 且 DEV 构建时启用，
 * 用于无数据库环境下预览布局与视觉。生产构建零影响。
 */
import type { DashboardData, ProjectRow, PhaseRow, MaterialRow, Expense, ChecklistItem, ProjectMember, ProjectFile, Category, PhaseTemplate, SiteLog } from '@/types';

let mockCache: boolean | null = null;

/**
 * 开发预览开关。URL 带一次 ?mock=1 即写入 sessionStorage，
 * 之后 SPA 内部导航不再依赖 query —— 否则点击切页会丢失 mock，
 * 数据层降级到真实库、判定未登录而跳登录页（表现为"侧栏突然消失")。
 */
export function isMock(): boolean {
  if (!import.meta.env.DEV) return false;
  if (mockCache !== null) return mockCache;
  if (new URLSearchParams(window.location.search).has('mock')) {
    sessionStorage.setItem('renova-mock', '1');
  }
  mockCache = sessionStorage.getItem('renova-mock') === '1';
  return mockCache;
}

export const MOCK_PID = '00000000-0000-0000-0000-000000000001';

export const mockProject: ProjectRow = {
  id: MOCK_PID, owner_id: 'u1', name: '保利天悦 3-2-1801', address: '高新区天府三街',
  total_budget: 380000, start_date: '2026-10-12', expected_end_date: '2027-01-20',
  status: 'in_progress', progress_mode: 'include_start_day', weight_mode: 'weighted',
  actual_start_date: '2026-10-15', actual_end_date: null,
  created_at: '', updated_at: '',
  my_role: 'admin', owner_email: 'mock@renova.dev', member_count: 2, total_progress: 46,
  planned_total: 362000, actual_total: 171800, is_delayed: true,
};

export const mockProjects: ProjectRow[] = [
  mockProject,
  { ...mockProject, id: 'p2', name: '父母家旧房翻新', total_progress: 12, actual_total: 23000, total_budget: 120000, is_delayed: false, my_role: 'editor', owner_email: 'family@example.com', member_count: 1 },
];

export const mockPhases: PhaseRow[] = [
  { id: 'ph1', project_id: MOCK_PID, name: '拆改改造', description: null, scope: null, status: 'completed', planned_start_date: '2026-10-12', actual_start_date: '2026-10-12', planned_duration_days: 7, weight: 5, actual_end_date: '2026-10-18', progress_source: 'auto', manual_progress: null, sort_order: 1, is_active: true, created_at: '', updated_at: '', progress: 100, planned_end_date: '2026-10-18', is_delayed: false, days_left: -43, actual_duration_days: 7, self_purchase_pending_count: 0, acceptance_pending_count: 0 },
  { id: 'ph2', project_id: MOCK_PID, name: '水电改造', description: null, scope: null, status: 'completed', planned_start_date: '2026-10-19', actual_start_date: '2026-10-19', planned_duration_days: 15, weight: 20, actual_end_date: '2026-11-02', progress_source: 'auto', manual_progress: null, sort_order: 2, is_active: true, created_at: '', updated_at: '', progress: 100, planned_end_date: '2026-11-02', is_delayed: false, days_left: -28, actual_duration_days: 15, self_purchase_pending_count: 1, acceptance_pending_count: 0 },
  { id: 'ph3', project_id: MOCK_PID, name: '泥瓦工程', description: null, scope: null, status: 'in_progress', planned_start_date: '2026-11-03', actual_start_date: '2026-11-05', planned_duration_days: 25, weight: 20, actual_end_date: null, progress_source: 'auto', manual_progress: null, sort_order: 3, is_active: true, created_at: '', updated_at: '', progress: 64, planned_end_date: '2026-11-29', is_delayed: false, days_left: -2, actual_duration_days: null, self_purchase_pending_count: 3, acceptance_pending_count: 2 },
  { id: 'ph4', project_id: MOCK_PID, name: '木工工程', description: null, scope: null, status: 'in_progress', planned_start_date: '2026-11-25', actual_start_date: '2026-11-28', planned_duration_days: 15, weight: 15, actual_end_date: null, progress_source: 'auto', manual_progress: null, sort_order: 4, is_active: true, created_at: '', updated_at: '', progress: 27, planned_end_date: '2026-12-12', is_delayed: true, days_left: -11, actual_duration_days: null, self_purchase_pending_count: 2, acceptance_pending_count: 1 },
  { id: 'ph5', project_id: MOCK_PID, name: '油漆工程', description: null, scope: null, status: 'not_started', planned_start_date: '2026-12-15', actual_start_date: null, planned_duration_days: 15, weight: 15, actual_end_date: null, progress_source: 'auto', manual_progress: null, sort_order: 5, is_active: true, created_at: '', updated_at: '', progress: 0, planned_end_date: '2026-12-29', is_delayed: false, days_left: 28, actual_duration_days: null, self_purchase_pending_count: 1, acceptance_pending_count: 0 },
  { id: 'ph6', project_id: MOCK_PID, name: '主材安装', description: null, scope: null, status: 'not_started', planned_start_date: '2026-12-30', actual_start_date: null, planned_duration_days: 15, weight: 20, actual_end_date: null, progress_source: 'auto', manual_progress: null, sort_order: 6, is_active: true, created_at: '', updated_at: '', progress: 0, planned_end_date: '2027-01-13', is_delayed: false, days_left: 43, actual_duration_days: null, self_purchase_pending_count: 4, acceptance_pending_count: 0 },
  { id: 'ph7', project_id: MOCK_PID, name: '收尾验收', description: null, scope: null, status: 'not_started', planned_start_date: null, actual_start_date: null, planned_duration_days: 7, weight: 5, actual_end_date: null, progress_source: 'auto', manual_progress: null, sort_order: 7, is_active: true, created_at: '', updated_at: '', progress: 0, planned_end_date: null, is_delayed: false, days_left: null, actual_duration_days: null, self_purchase_pending_count: 0, acceptance_pending_count: 0 },
];

export const mockMaterials: MaterialRow[] = [
  { id: 'm1', project_id: MOCK_PID, phase_id: 'ph3', name: '客厅地砖 800×800', category_id: 'c1', brand_model: '马可波罗', spec: '800×800mm 哑光通体', quantity: 62, unit: '片', unit_price: 88, budget_amount: 5456, procurement_type: 'self', procurement_status: 'installed', supplier: '富森美 2F', supplier_url: null, order_date: '2026-10-30', arrival_date: '2026-11-02', install_date: '2026-11-10', counts_in_budget: true, space: '客厅', lead_time: '现货', order_deadline: null, is_active: true, notes: null, sort_order: 1, created_at: '', updated_at: '', actual_amount: 5632, budget_diff: -176, is_over_budget: true, is_order_overdue: false, category_name: '主材', category_guidance: '主材先看环保等级与耐磨性，再问安装辅料是否另算。', phase_name: '泥瓦工程', phase_is_active: true, counts: true },
  { id: 'm2', project_id: MOCK_PID, phase_id: 'ph3', name: '卫生间墙砖', category_id: 'c1', brand_model: '东鹏', spec: '300×600', quantity: 96, unit: '片', unit_price: 42, budget_amount: 4032, procurement_type: 'contractor', procurement_status: 'installed', supplier: null, supplier_url: null, order_date: null, arrival_date: null, install_date: null, counts_in_budget: true, space: '卫生间', lead_time: null, order_deadline: null, is_active: true, notes: '施工方包料', sort_order: 2, created_at: '', updated_at: '', actual_amount: 0, budget_diff: 4032, is_over_budget: false, is_order_overdue: false, category_name: '主材', category_guidance: '主材先看环保等级与耐磨性，再问安装辅料是否另算。', phase_name: '泥瓦工程', phase_is_active: true, counts: true },
  { id: 'm3', project_id: MOCK_PID, phase_id: 'ph3', name: '地漏（枪灰）', category_id: 'c3', brand_model: '潜水艇', spec: 'T型 304', quantity: 3, unit: '个', unit_price: 79, budget_amount: 237, procurement_type: 'self', procurement_status: 'ordered', supplier: '京东', supplier_url: null, order_date: '2026-11-20', arrival_date: null, install_date: null, counts_in_budget: true, space: '主卫', lead_time: '3 天', order_deadline: '2026-11-25', is_active: true, notes: null, sort_order: 3, created_at: '', updated_at: '', actual_amount: 237, budget_diff: 0, is_over_budget: false, is_order_overdue: false, category_name: '五金', category_guidance: '五金别省：合页、滑轨、地漏、角阀决定日常手感。', phase_name: '泥瓦工程', phase_is_active: true, counts: true },
  { id: 'm4', project_id: MOCK_PID, phase_id: 'ph4', name: '生态门 ×3', category_id: 'c1', brand_model: 'TATA', spec: '2100×900 白橡', quantity: 3, unit: '樘', unit_price: 2380, budget_amount: 7140, procurement_type: 'self', procurement_status: 'selected', supplier: '红星美凯龙', supplier_url: null, order_date: null, arrival_date: null, install_date: null, counts_in_budget: true, space: '主卧', lead_time: '定制 45 天', order_deadline: '2026-11-25', is_active: true, notes: '待交定金锁定交期', sort_order: 1, created_at: '', updated_at: '', actual_amount: 0, budget_diff: 7140, is_over_budget: false, is_order_overdue: true, category_name: '主材', category_guidance: '家具先量电梯和门洞尺寸，再问板材等级、五金品牌、送货安装是否另收费。', phase_name: '木工工程', phase_is_active: true, counts: true },
  { id: 'm5', project_id: MOCK_PID, phase_id: 'ph4', name: '石膏板/轻钢龙骨', category_id: 'c2', brand_model: '龙牌', spec: null, quantity: 1, unit: '批', unit_price: 1860, budget_amount: 1860, procurement_type: 'contractor', procurement_status: 'installed', supplier: null, supplier_url: null, order_date: null, arrival_date: null, install_date: null, counts_in_budget: true, space: '客厅', lead_time: null, order_deadline: null, is_active: true, notes: null, sort_order: 2, created_at: '', updated_at: '', actual_amount: 0, budget_diff: 1860, is_over_budget: false, is_order_overdue: false, category_name: '建材', category_guidance: null, phase_name: '木工工程', phase_is_active: true, counts: true },
  { id: 'm6', project_id: MOCK_PID, phase_id: 'ph6', name: '集成灶', category_id: 'c4', brand_model: '火星人 F91', spec: '900mm 蒸烤一体', quantity: 1, unit: '台', unit_price: 9800, budget_amount: 9800, procurement_type: 'pending', procurement_status: 'to_select', supplier: null, supplier_url: null, order_date: null, arrival_date: null, install_date: null, counts_in_budget: true, space: '厨房', lead_time: '定制 30 天', order_deadline: '2026-12-20', is_active: true, notes: '橱柜复尺前必须定型号', sort_order: 1, created_at: '', updated_at: '', actual_amount: 0, budget_diff: 9800, is_over_budget: false, is_order_overdue: false, category_name: '家电', category_guidance: '家电先锁定尺寸、功率、散热和水电条件，再比价与售后。', phase_name: '主材安装', phase_is_active: true, counts: true },
];

export const mockExpenses: Expense[] = [
  { id: 'e1', project_id: MOCK_PID, phase_id: 'ph3', material_id: 'm1', title: '客厅地砖货款', amount: 5632, paid_date: '2026-11-02', category_id: 'c1', payment_method: 'wechat', supplier: '富森美', receipt_file_id: null, space: '客厅', is_adjustment: false, notes: null, created_at: '', created_by: 'u1' },
  { id: 'e2', project_id: MOCK_PID, phase_id: 'ph3', material_id: null, title: '泥瓦人工（第一期）', amount: 18000, paid_date: '2026-11-15', category_id: 'c5', payment_method: 'card', supplier: '王工', receipt_file_id: null, space: null, is_adjustment: false, notes: null, created_at: '', created_by: 'u1' },
  { id: 'e3', project_id: MOCK_PID, phase_id: 'ph2', material_id: null, title: '水电人工+材料', amount: 23500, paid_date: '2026-11-05', category_id: 'c5', payment_method: 'card', supplier: '李师傅', receipt_file_id: null, space: null, is_adjustment: true, notes: '含开槽', created_at: '', created_by: 'u1' },
  { id: 'e4', project_id: MOCK_PID, phase_id: 'ph1', material_id: null, title: '拆改+清运', amount: 8600, paid_date: '2026-10-18', category_id: 'c6', payment_method: 'wechat', supplier: null, receipt_file_id: null, space: null, is_adjustment: false, notes: null, created_at: '', created_by: 'u1' },
  { id: 'e5', project_id: MOCK_PID, phase_id: null, material_id: null, title: '设计费尾款', amount: 12000, paid_date: '2026-10-15', category_id: 'c7', payment_method: 'alipay', supplier: '独立设计师', receipt_file_id: null, space: null, is_adjustment: false, notes: null, created_at: '', created_by: 'u1' },
  { id: 'e6', project_id: MOCK_PID, phase_id: 'ph4', material_id: null, title: '木工进场定金', amount: 6000, paid_date: '2026-11-28', category_id: 'c5', payment_method: 'wechat', supplier: '陈师傅', receipt_file_id: null, space: null, is_adjustment: false, notes: null, created_at: '', created_by: 'u1' },
];

export const mockChecklist: ChecklistItem[] = [
  { id: 'k1', project_id: MOCK_PID, phase_id: 'ph3', title: '闭水试验 48 小时楼下无渗漏', detail: null, type: 'acceptance', required: true, status: 'done', sort_order: 1, space: '卫生间', fail_note: null, fixed_at: null },
  { id: 'k2', project_id: MOCK_PID, phase_id: 'ph3', title: '空鼓率逐块检查', detail: '单块<15%，整体<5%', type: 'acceptance', required: true, status: 'pending', sort_order: 2, space: '客厅', fail_note: null, fixed_at: null },
  { id: 'k3', project_id: MOCK_PID, phase_id: 'ph4', title: '吊顶内设备型号确认', detail: '中央空调/新风', type: 'precondition', required: true, status: 'failed', sort_order: 1, space: '客厅', fail_note: '中央空调内机尺寸未确认，吊顶已封，需拆改复核', fixed_at: null },
  { id: 'k4', project_id: MOCK_PID, phase_id: 'ph4', title: '转角整板 7 字切割', detail: null, type: 'key_point', required: true, status: 'done', sort_order: 2, space: null, fail_note: null, fixed_at: null },
];

export const mockDashboard: DashboardData = {
  project: { id: MOCK_PID, name: mockProject.name, status: 'in_progress', progress_mode: 'include_start_day', weight_mode: 'weighted', start_date: mockProject.start_date, expected_end_date: '2027-01-20', actual_start_date: '2026-10-15', actual_end_date: null },
  total: { total: 46, mode: 'weighted', phase_count: 7, inactive_phase_count: 0 },
  phases: mockPhases.map((p) => ({ id: p.id, name: p.name, status: p.status, progress: p.progress, weight: p.weight, sort_order: p.sort_order, is_active: p.is_active, is_delayed: p.is_delayed, days_left: p.days_left, planned_end_date: p.planned_end_date, self_purchase_pending_count: p.self_purchase_pending_count, acceptance_pending_count: p.acceptance_pending_count, planned_start_date: p.planned_start_date, actual_start_date: p.actual_start_date })),
  budget: {
    total_budget: 380000, planned: 362000, actual: 171800, committed: 148000, adjustment: 2400,
    by_category: [
      { category_id: 'c1', category_name: '主材', planned: 128000, actual: 68200, adjustment: 0, diff: 59800, usage_rate: 53.3 },
      { category_id: 'c5', category_name: '人工费', planned: 150000, actual: 96500, adjustment: 2400, diff: 53500, usage_rate: 64.3 },
      { category_id: 'c2', category_name: '建材', planned: 42000, actual: 2100, adjustment: 0, diff: 39900, usage_rate: 5 },
      { category_id: 'c6', category_name: '拆改清运', planned: 9000, actual: 8600, adjustment: 0, diff: 400, usage_rate: 95.6 },
      { category_id: 'c7', category_name: '设计费', planned: 24000, actual: 24000, adjustment: 0, diff: 0, usage_rate: 100 },
      { category_id: 'c8', category_name: '家电', planned: 45000, actual: 0, adjustment: 0, diff: 45000, usage_rate: 0 },
    ],
    by_phase: [
      { phase_id: 'ph1', phase_name: '拆改改造', sort_order: 1, is_active: true, planned: 18000, actual: 17600, adjustment: 0, diff: 400, usage_rate: 97.8 },
      { phase_id: 'ph2', phase_name: '水电改造', sort_order: 2, is_active: true, planned: 68000, actual: 66400, adjustment: 0, diff: 1600, usage_rate: 97.6 },
      { phase_id: 'ph3', phase_name: '泥瓦工程', sort_order: 3, is_active: true, planned: 95000, actual: 43800, adjustment: 0, diff: 51200, usage_rate: 46.1 },
      { phase_id: 'ph4', phase_name: '木工工程', sort_order: 4, is_active: true, planned: 72000, actual: 12000, adjustment: 2400, diff: 60000, usage_rate: 16.7 },
      { phase_id: 'ph5', phase_name: '油漆工程', sort_order: 5, is_active: true, planned: 38000, actual: 0, adjustment: 0, diff: 38000, usage_rate: 0 },
      { phase_id: 'ph6', phase_name: '主材安装', sort_order: 6, is_active: true, planned: 55000, actual: 32000, adjustment: 0, diff: 23000, usage_rate: 58.2 },
      { phase_id: 'ph7', phase_name: '收尾验收', sort_order: 7, is_active: true, planned: 16000, actual: 0, adjustment: 0, diff: 16000, usage_rate: 0 },
    ],
  },
  schedule: [
    { phase_id: 'ph1', phase_name: '拆改改造', sort_order: 1, status: 'completed', is_active: true, progress: 100, start_date: '2026-10-12', end_date: '2026-10-18', duration_days: 7, start_source: 'actual', gap_days: null },
    { phase_id: 'ph2', phase_name: '水电改造', sort_order: 2, status: 'completed', is_active: true, progress: 100, start_date: '2026-10-19', end_date: '2026-11-02', duration_days: 15, start_source: 'actual', gap_days: 0 },
    { phase_id: 'ph3', phase_name: '泥瓦工程', sort_order: 3, status: 'in_progress', is_active: true, progress: 64, start_date: '2026-11-05', end_date: '2026-11-29', duration_days: 25, start_source: 'actual', gap_days: 2 },
    { phase_id: 'ph4', phase_name: '木工工程', sort_order: 4, status: 'in_progress', is_active: true, progress: 27, start_date: '2026-11-28', end_date: '2026-12-12', duration_days: 15, start_source: 'actual', gap_days: -1 },
    { phase_id: 'ph5', phase_name: '油漆工程', sort_order: 5, status: 'not_started', is_active: true, progress: 0, start_date: '2026-12-15', end_date: '2026-12-29', duration_days: 15, start_source: 'planned', gap_days: 2 },
    { phase_id: 'ph6', phase_name: '主材安装', sort_order: 6, status: 'not_started', is_active: true, progress: 0, start_date: '2026-12-30', end_date: '2027-01-13', duration_days: 15, start_source: 'planned', gap_days: 0 },
    { phase_id: 'ph7', phase_name: '收尾验收', sort_order: 7, status: 'not_started', is_active: true, progress: 0, start_date: '2027-01-14', end_date: '2027-01-20', duration_days: 7, start_source: 'derived', gap_days: 0 },
  ],
  risks: [
    { kind: 'delayed_phase', level: 'high', title: '木工工程', detail: '计划完工 2026-12-12，已超期 11 天', phase_id: 'ph4' },
    { kind: 'over_budget', level: 'high', title: '拆改清运', detail: '实际 ¥8,600 已超预算 ¥9,000 的 95%', category_id: 'c6' },
    { kind: 'due_soon', level: 'warn', title: '泥瓦工程', detail: '距计划完工仅剩 2 天，进度 64%', phase_id: 'ph3' },
    { kind: 'order_deadline', level: 'high', title: '生态门 ×3', detail: '最晚下单日 2026-11-25 已过（三樘门），仍未下单会影响工期', phase_id: 'ph4', material_id: 'm4' },
  ],
  todos: [
    { kind: 'acceptance', id: 'k2', phase_id: 'ph3', phase_name: '泥瓦工程', title: '空鼓率逐块检查', type: 'acceptance' },
    { kind: 'rework', id: 'k3', phase_id: 'ph4', phase_name: '木工工程', title: '吊顶内设备型号确认', type: 'precondition', space: '客厅', fail_note: '中央空调内机尺寸未确认，吊顶已封，需拆改复核' },
    { kind: 'purchase', id: 'm4', phase_id: 'ph4', phase_name: '木工工程', title: '生态门 ×3', procurement_status: 'selected' },
    { kind: 'purchase', id: 'm3', phase_id: 'ph3', phase_name: '泥瓦工程', title: '地漏（枪灰）', procurement_status: 'ordered' },
    { kind: 'pending_owner', id: 'm6', phase_id: 'ph6', phase_name: '主材安装', title: '集成灶' },
  ],
  activities: [
    { id: 'a1', summary: '测试用户 将阶段「木工工程」状态改为 进行中', created_at: '2026-12-01T09:24:00+08:00', actor_name: '测试用户' },
    { id: 'a2', summary: '张三 记录支出「木工进场定金」¥6000', created_at: '2026-11-28T20:11:00+08:00', actor_name: '张三' },
    { id: 'a3', summary: '测试用户 更新明细「生态门 ×3」', created_at: '2026-11-27T15:02:00+08:00', actor_name: '测试用户' },
    { id: 'a4', summary: '测试用户 将「闭水试验 48 小时楼下无渗漏」标记为 已完成', created_at: '2026-11-26T11:40:00+08:00', actor_name: '测试用户' },
  ],
};

export const mockMembers: ProjectMember[] = [
  { id: 'mm1', project_id: MOCK_PID, user_email: 'zhangsan@qq.com', user_id: 'u2', role: 'editor', joined_at: '2026-10-20T10:00:00+08:00' },
  { id: 'mm2', project_id: MOCK_PID, user_email: 'gongjiang@example.net', user_id: null, role: 'viewer', joined_at: null },
];

export const mockSiteLogs: SiteLog[] = [
  { id: 'sl1', project_id: MOCK_PID, phase_id: 'ph3', space: '主卫', log_date: '2026-12-01',
    content: '主卫第二次闭水，楼下天花板干燥，48 小时后可通知物业验收。贴砖完成约 60%，客厅地砖铺贴平整度目视 OK，阳角待做护角。',
    created_by: 'u1', created_at: '2026-12-01T19:30:00+08:00', updated_at: '2026-12-01T19:30:00+08:00', photos: [] },
  { id: 'sl2', project_id: MOCK_PID, phase_id: 'ph4', space: '客厅', log_date: '2026-11-29',
    content: '木工进场，吊顶龙骨已打。发现中央空调内机尺寸和图纸不符，已要求停工复核，需拆一段重做——记为增项。',
    created_by: 'u1', created_at: '2026-11-29T15:10:00+08:00', updated_at: '2026-11-29T15:10:00+08:00', photos: [] },
  { id: 'sl3', project_id: MOCK_PID, phase_id: 'ph3', space: '厨房', log_date: '2026-11-26',
    content: '厨房墙砖贴完，空鼓锤抽检查了 20 块，两块边角空鼓，让瓦工返工重贴。',
    created_by: 'u1', created_at: '2026-11-26T10:20:00+08:00', updated_at: '2026-11-26T10:20:00+08:00', photos: [] },
];

export const mockFiles: ProjectFile[] = [];

export const mockCategories: Category[] = [
  { id: 'c1', project_id: null, name: '主材', kind: 'material', sort_order: 1 },
  { id: 'c2', project_id: null, name: '建材', kind: 'material', sort_order: 2 },
  { id: 'c3', project_id: null, name: '五金', kind: 'material', sort_order: 3 },
  { id: 'c4', project_id: null, name: '家电', kind: 'material', sort_order: 4 },
  { id: 'c5', project_id: null, name: '人工费', kind: 'expense', sort_order: 5 },
  { id: 'c6', project_id: null, name: '拆改清运', kind: 'expense', sort_order: 6 },
  { id: 'c7', project_id: null, name: '设计费', kind: 'expense', sort_order: 7 },
];

export const mockTemplates: PhaseTemplate[] = [
  { id: 't1', name: '拆改改造', description: '墙体拆除、新建、铲墙皮、门窗改动与垃圾清运', is_system: true, default_duration_days: 7, default_weight: 5, sort_order: 1, items: [
    { type: 'precondition', title: '确认承重墙位置', detail: '结构图纸与物业确认', required: true, sort_order: 1 },
    { type: 'risk', title: '下水管/地漏做临时封堵', detail: '拆改扬尘大，水泥块掉入极易堵塞', required: true, sort_order: 2 },
    { type: 'acceptance', title: '拆除范围与图纸一致', detail: null, required: true, sort_order: 3 },
  ] },
  { id: 't2', name: '水电改造', description: '给排水、强弱电点位改造，隐蔽工程重中之重', is_system: true, default_duration_days: 15, default_weight: 20, sort_order: 2, items: [
    { type: 'key_point', title: '确认大功率电器回路', detail: '厨房/卫生间/空调独立回路', required: true, sort_order: 1 },
    { type: 'risk', title: '拍照留存水电走向图', detail: '贴砖后无法再看线管位置', required: true, sort_order: 2 },
  ] },
];
