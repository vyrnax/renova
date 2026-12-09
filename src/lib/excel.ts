/**
 * 明细批量录入的 Excel 模板与解析。
 *
 * 设计要点：
 * 1. 表头与明细编辑抽屉的字段一一对应，用户不需要理解数据库；
 * 2. 枚举列（阶段/类别/归属/状态/是否计入预算）做成单元格下拉，杜绝手打错字；
 * 3. 数值列与日期列同时设置单元格格式与导入校验，双保险；
 * 4. 导入是"批量新增"，不是覆盖——避免误删已有台账。
 */
import type { Category, MaterialRow, PhaseRow } from '@/types';

/** 明细列定义：key 对应 materials 字段，label 是 Excel 表头 */
export const MATERIAL_COLUMNS = [
  { key: 'phase', label: '阶段', required: true, type: 'enum', width: 14, hint: '必填。下拉选择本项目已有阶段；一次可混合多个阶段' },
  { key: 'name', label: '名称', required: true, type: 'text', width: 26, hint: '必填。如「客厅地砖 800×800」' },
  { key: 'space', label: '空间', required: false, type: 'text', width: 10, hint: '选填。如 全屋/客厅/厨房/主卫' },
  { key: 'category', label: '类别', required: false, type: 'enum', width: 12, hint: '选填。下拉选择，留空为未分类' },
  { key: 'brand_model', label: '品牌型号', required: false, type: 'text', width: 18, hint: '选填。如 马可波罗 浅岩600×1200' },
  { key: 'spec', label: '规格尺寸', required: false, type: 'text', width: 18, hint: '选填。如 800×800mm 哑光' },
  { key: 'quantity', label: '数量', required: false, type: 'number', width: 10, hint: '选填。只能数字，≥0' },
  { key: 'unit', label: '单位', required: false, type: 'text', width: 8, hint: '选填。片/个/㎡/樘/台' },
  { key: 'unit_price', label: '单价', required: false, type: 'number', width: 11, hint: '选填。只能数字，≥0' },
  { key: 'budget_amount', label: '预算金额', required: false, type: 'number', width: 13, hint: '可留空：自动=数量×单价；两者都空则该行报错' },
  { key: 'procurement_type', label: '采购归属', required: true, type: 'enum', width: 13, hint: '必填。施工方提供/自购/待定' },
  { key: 'procurement_status', label: '采购状态', required: false, type: 'enum', width: 12, hint: '选填。默认待选' },
  { key: 'supplier', label: '商家/链接', required: false, type: 'text', width: 18, hint: '选填。店名或链接' },
  { key: 'lead_time', label: '预计交期', required: false, type: 'text', width: 12, hint: '选填。如 定制45天' },
  { key: 'order_deadline', label: '最晚下单日', required: false, type: 'date', width: 13, hint: '选填。格式 2026-11-25' },
  { key: 'order_date', label: '下单日', required: false, type: 'date', width: 12, hint: '选填。格式 2026-11-25' },
  { key: 'arrival_date', label: '到货日', required: false, type: 'date', width: 12, hint: '选填。格式 2026-11-25' },
  { key: 'install_date', label: '安装日', required: false, type: 'date', width: 12, hint: '选填。格式 2026-11-25' },
  { key: 'counts_in_budget', label: '计入预算', required: false, type: 'enum', width: 11, hint: '选填。是/否，默认是' },
  { key: 'is_active', label: '启用', required: false, type: 'enum', width: 8, hint: '选填。是/否，默认是。填「否」= 这条暂时不买，不进任何统计' },
  { key: 'notes', label: '备注', required: false, type: 'text', width: 24, hint: '选填' },
] as const;

/** 中文标签 ↔ 数据库 code 映射 */
const PROCUREMENT_TYPE_LABELS: Record<string, string> = { 施工方提供: 'contractor', 自购: 'self', 待定: 'pending' };
const PROCUREMENT_STATUS_LABELS: Record<string, string> = {
  待选: 'to_select', 已选: 'selected', 已下单: 'ordered',
  已到货: 'arrived', 已安装: 'installed', 已取消: 'cancelled',
};
const BOOL_LABELS: Record<string, boolean> = { 是: true, 否: false };

export interface ParsedRow {
  /** Excel 行号（含表头，从 2 起） */
  line: number;
  values: Record<string, unknown>;
  errors: string[];
}

export interface ParseResult {
  rows: ParsedRow[];
  valid: ParsedRow[];
  invalid: ParsedRow[];
  total: number;
}

/** 生成 xlsx 并触发浏览器下载 */
async function writeWorkbook(buf: ArrayBuffer, filename: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  // 锚点与 blob 都要存活到下载真正接管，否则会触发"下载已取消"
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 30_000);
}

/**
 * 「明细与支出」报表（两个 sheet）。
 *
 * 为什么合成一个文件：一条预算（明细）可能对应多笔支出——先付定金、再付尾款、
 * 后面又补一次退货重买。拆成两个 CSV 时用户要自己对行，合到一个工作簿里
 * 就能第一张看"每项预算花了多少"，第二张看"每一笔钱是什么时候付给谁的"。
 *
 * Sheet1 预算汇总：归属阶段 / 归属分类 / 名称 / 预算 / 总支出 / 差额
 * Sheet2 支出明细：日期 / 项目 / 类别 / 金额 / 是否增项 / 支付方式 / 商家 / 关联明细 / 备注
 *   末列「关联明细」是把两张表串起来的钥匙，否则"多次支出对一条预算"仍然要靠猜。
 */
export interface BudgetExpenseRow {
  phase_name: string | null;
  category_name: string | null;
  name: string;
  budget_amount: number | null;
  actual_amount: number | null;
}

export interface ExpenseReportRow {
  paid_date: string | null;
  title: string;
  category_name: string | null;
  amount: number | null;
  is_adjustment: boolean | null;
  payment_method: string | null;
  supplier: string | null;
  material_name: string | null;
  notes: string | null;
}

export interface BudgetExpenseCtx {
  projectName: string;
  budgets: BudgetExpenseRow[];
  expenses: ExpenseReportRow[];
  /** 支付方式 code -> 中文；由调用方从字典传入，避免 lib/excel 反向依赖 lib/dict */
  paymentLabels: Record<string, string>;
}

export async function buildBudgetExpenseWorkbook(ctx: BudgetExpenseCtx): Promise<void> {
  const ExcelJS = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Renova';
  wb.created = new Date();

  /**
   * 统一表头样式：墨底白字，与明细模板一个口径。
   * exceljs 是 await import 进来的，拿不到 ExcelJS.Row 命名空间类型，
   * 因此这里保持内联调用而不抽成独立函数（文件内既有写法也是如此）。
   */
  // ---------------- Sheet1 预算汇总 ----------------
  const s1 = wb.addWorksheet('预算汇总', { views: [{ state: 'frozen', ySplit: 1 }] });
  const h1 = s1.addRow(['归属阶段', '归属分类', '名称', '预算', '总支出', '差额']);
  h1.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF292524' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF78716C' } } };
  });
  h1.height = 24;
  [16, 14, 30, 14, 14, 14].forEach((w, i) => { s1.getColumn(i + 1).width = w; });

  for (const r of ctx.budgets) {
    const budget = Number(r.budget_amount ?? 0);
    const actual = Number(r.actual_amount ?? 0);
    const row = s1.addRow([
      r.phase_name ?? '', r.category_name ?? '未分类', r.name,
      budget, actual, Math.round((budget - actual) * 100) / 100,
    ]);
    // 金额一律两位小数显示，差额为负（超支）标红
    for (const idx of [4, 5, 6]) {
      const cell = row.getCell(idx);
      cell.numFmt = '#,##0.00';
      cell.alignment = { horizontal: 'right' };
    }
    if (actual > budget) row.getCell(6).font = { color: { argb: 'FFB4453C' } };
  }

  // 合计行：预算/支出/差额纵向求和，Excel 里可直接复核。
  // 必须传 { formula, result } 对象——exceljs 只在对象形态下才写 <f>，
  // 传 "=SUM(...)" 字符串会被当成文本单元格，用户看到的就是公式本身而不是结果。
  // result 是预先算好的缓存值：Excel/WPS 打开会重算成公式结果，
  // 而手机预览、Numbers、Google Sheets 这类不重算的查看器直接读它，不会显示空白。
  if (ctx.budgets.length) {
    const last = ctx.budgets.length + 1;
    // 缓存值按"列里实际写入的值"累加，而不是先汇总再相减：
    // 差额列每行都单独 round2 过，两种算法在分位上可能差一分钱，
    // 那样 Excel 一重算，合计就会和肉眼看到的各行之和不一致。
    let tBudget = 0, tActual = 0, tDiff = 0;
    for (const r of ctx.budgets) {
      const b = Number(r.budget_amount ?? 0);
      const a = Number(r.actual_amount ?? 0);
      tBudget += b; tActual += a; tDiff += Math.round((b - a) * 100) / 100;
    }
    tBudget = round2(tBudget); tActual = round2(tActual); tDiff = round2(tDiff);
    const sum = s1.addRow(['合计', '', '']);
    sum.font = { bold: true };
    ([['D', tBudget], ['E', tActual], ['F', tDiff]] as const).forEach(([col, cached]) => {
      const cell = sum.getCell(col);
      cell.value = { formula: `SUM(${col}2:${col}${last})`, result: cached };
      cell.numFmt = '#,##0.00';
      cell.alignment = { horizontal: 'right' };
    });
  }

  // ---------------- Sheet2 支出明细 ----------------
  const s2 = wb.addWorksheet('支出明细', { views: [{ state: 'frozen', ySplit: 1 }] });
  const h2 = s2.addRow(['日期', '项目', '类别', '金额', '是否增项', '支付方式', '商家', '关联明细', '备注']);
  h2.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF292524' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF78716C' } } };
  });
  h2.height = 24;
  [12, 28, 12, 12, 10, 12, 18, 26, 28].forEach((w, i) => { s2.getColumn(i + 1).width = w; });

  for (const r of ctx.expenses) {
    const row = s2.addRow([
      r.paid_date ?? '', r.title, r.category_name ?? '未分类', Number(r.amount ?? 0),
      r.is_adjustment ? '增项' : '', ctx.paymentLabels[r.payment_method ?? ''] ?? r.payment_method ?? '',
      r.supplier ?? '', r.material_name ?? '', r.notes ?? '',
    ]);
    const amt = row.getCell(4);
    amt.numFmt = '#,##0.00';
    amt.alignment = { horizontal: 'right' };
    if (r.is_adjustment) row.getCell(5).font = { color: { argb: 'FFB4453C' } };
  }

  if (ctx.expenses.length) {
    const lastE = ctx.expenses.length + 1;
    const tPaid = round2(ctx.expenses.reduce((a, r) => a + Number(r.amount ?? 0), 0));
    const sum2 = s2.addRow(['合计', '', '']);
    sum2.font = { bold: true };
    const c = sum2.getCell('D');
    c.value = { formula: `SUM(D2:D${lastE})`, result: tPaid };
    c.numFmt = '#,##0.00';
    c.alignment = { horizontal: 'right' };
  }

  const buf = await wb.xlsx.writeBuffer();
  const day = new Date().toISOString().slice(0, 10);
  await writeWorkbook(buf as ArrayBuffer, `明细与支出-${ctx.projectName}-${day}.xlsx`);
}

function colLetter(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

interface TemplateCtx {
  projectName: string;
  phases: Pick<PhaseRow, 'name'>[];
  categories: Pick<Category, 'name'>[];
  /** 已有明细，带上则生成"可编辑后导回"的导出文件 */
  materials?: MaterialRow[];
}

/**
 * 生成明细模板 / 明细导出（含数据验证、示例行）。
 * materials 为空 => 空白模板；否则把现有明细填进去，改完可直接导回。
 */
/** 生成并下载明细录入模板（materials 为空）或明细导出文件（带现有数据） */
export async function buildMaterialsWorkbook(ctx: TemplateCtx): Promise<void> {
  await writeWorkbook(await materialsWorkbookBuffer(ctx), materialsFilename(ctx));
}

/** 生成明细模板/导出文件的字节流（与下载解耦，便于预览、分享等复用） */
async function materialsWorkbookBuffer(ctx: TemplateCtx): Promise<ArrayBuffer> {
  const ExcelJS = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Renova';
  wb.created = new Date();

  const ws = wb.addWorksheet('明细', { views: [{ state: 'frozen', ySplit: 1 }] });
  const header = MATERIAL_COLUMNS.map((c) => (c.required ? `${c.label} *` : c.label));
  const rowHeader = ws.addRow(header);
  rowHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF292524' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF78716C' } } };
  });
  rowHeader.height = 26;

  MATERIAL_COLUMNS.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });

  const MAX_ROW = 1000; // 预置验证范围，避免用户下拉填充时失效

  // ---- 数据验证：枚举列下拉 ----
  const phaseNames = ctx.phases.map((p) => p.name);
  const catNames = ctx.categories.map((c) => c.name);
  const enumOptions: Record<string, string[]> = {
    phase: phaseNames,
    category: catNames,
    procurement_type: Object.keys(PROCUREMENT_TYPE_LABELS),
    procurement_status: Object.keys(PROCUREMENT_STATUS_LABELS),
    counts_in_budget: ['是', '否'],
    is_active: ['是', '否'],
  };

  // exceljs 运行时支持按范围添加数据验证（写盘时自动压缩相邻同规则区间），
  // 但 index.d.ts 未声明该属性，这里补齐最小类型
  const dvs = (ws as unknown as {
    dataValidations: {
      add(
        address: string,
        dv: {
          type: string; operator?: string; allowBlank?: boolean;
          showErrorMessage?: boolean; errorTitle?: string; error?: string;
          formulae: Array<string | number>;
        },
      ): void;
    };
  }).dataValidations;

  /** Excel 内联下拉列表有 255 字符上限，超限则跳过下拉、交由导入校验兜底 */
  function addDropdown(L: string, options: string[], allowBlank: boolean, colLabel: string): void {
    const joined = options.join(',');
    if (!options.length || joined.length > 240) return;
    dvs.add(`${L}2:${L}${MAX_ROW}`, {
      type: 'list',
      allowBlank,
      showErrorMessage: true,
      errorTitle: '取值不在允许范围',
      error: `请从下拉列表选择${colLabel}`,
      formulae: [`"${joined}"`],
    });
  }

  MATERIAL_COLUMNS.forEach((c, i) => {
    const L = colLetter(i);
    const opts = enumOptions[c.key];
    if (opts) {
      addDropdown(L, opts, !c.required, c.label);
    } else if (c.type === 'number') {
      dvs.add(`${L}2:${L}${MAX_ROW}`, {
        type: 'decimal',
        operator: 'greaterThanOrEqual',
        allowBlank: true,
        showErrorMessage: true,
        errorTitle: '需要数字',
        error: `${c.label} 只能填不小于 0 的数字`,
        formulae: [0],
      });
      ws.getColumn(i + 1).numFmt = '#,##0.00';
    } else if (c.type === 'date') {
      dvs.add(`${L}2:${L}${MAX_ROW}`, {
        type: 'date',
        operator: 'between',
        allowBlank: true,
        showErrorMessage: true,
        errorTitle: '日期无效',
        error: `${c.label} 请填写 2020-01-01 至 2040-12-31 之间的日期`,
        formulae: [toExcelSerial('2020-01-01'), toExcelSerial('2040-12-31')],
      });
      ws.getColumn(i + 1).numFmt = 'yyyy-mm-dd';
    }
  });

  // ---- 数据行 ----
  if (ctx.materials?.length) {
    for (const m of ctx.materials) {
      ws.addRow([
        m.phase_name ?? '', m.name, m.space ?? '', m.category_name ?? '', m.brand_model ?? '',
        m.spec ?? '', numOrNull(m.quantity), m.unit ?? '', numOrNull(m.unit_price),
        numOrNull(m.budget_amount), labelOf(PROCUREMENT_TYPE_LABELS, m.procurement_type),
        labelOf(PROCUREMENT_STATUS_LABELS, m.procurement_status), m.supplier ?? '', m.lead_time ?? '',
        excelDate(m.order_deadline), excelDate(m.order_date), excelDate(m.arrival_date),
        excelDate(m.install_date), m.counts_in_budget ? '是' : '否',
        m.is_active ? '是' : '否', m.notes ?? '',
      ]);
    }
  } else {
    // 示例行：让用户一眼看懂格式，导入时会被"示例"字样识别并跳过
    ws.addRow(['拆改改造', '入户门定制', '玄关', '主材', 'TATA 白橡', '2100×900', 1, '樘', 2380, 2380,
      '自购', '已选', '红星美凯龙', '定制45天', new Date('2026-11-25T00:00:00Z'), '', '', '', '是', '是', '示例行，导入前请删除']);
    const demo = ws.getRow(2);
    demo.eachCell((cell) => { cell.font = { color: { argb: 'FFA8A29E' }, italic: true }; });
  }

  // ---- 填写说明 sheet ----
  const guide = wb.addWorksheet('填写说明');
  guide.columns = [{ width: 16 }, { width: 10 }, { width: 12 }, { width: 70 }];
  guide.addRow(['字段', '必填', '类型', '说明']).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF292524' } };
  });
  for (const c of MATERIAL_COLUMNS) {
    guide.addRow([c.label.replace(' *', ''), c.required ? '必填' : '选填', typeLabel(c.type), c.hint]);
  }
  guide.addRow([]);
  guide.addRow(['规则', '', '', `导入为批量新增，不会修改或删除已有明细；自动下拉与数字/日期校验覆盖第 2~1000 行，超出的行仍可导入，只是不带下拉。`]);
  guide.addRow(['', '', '', '阶段名必须与本项目已有阶段一致（下拉可选）；类别留空记为未分类。']);
  guide.addRow(['', '', '', '预算金额可留空，留空时自动按 数量×单价 计算。']);
  guide.addRow(['', '', '', '日期统一 yyyy-mm-dd；数量、单价、预算只接受数字。']);

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** 导出文件名：模板与数据文件区分开 */
function materialsFilename(ctx: TemplateCtx): string {
  return ctx.materials?.length
    ? `renova-明细-${ctx.projectName}-${today()}.xlsx`
    : `renova-明细录入模板-${ctx.projectName}.xlsx`;
}

/** 字符串日期 -> Excel 日期单元格（保持 yyyy-mm-dd 显示，编辑时不串格式） */
function excelDate(v: string | null): Date | '' {
  return v ? new Date(`${v}T00:00:00Z`) : '';
}
function numOrNull(v: number | null | undefined): number | '' {
  return v == null ? '' : Number(v);
}
function labelOf(map: Record<string, string>, code: string): string {
  return Object.keys(map).find((k) => map[k] === code) ?? '';
}
function typeLabel(t: string): string {
  return t === 'number' ? '数字' : t === 'date' ? '日期' : t === 'enum' ? '下拉选择' : '文本';
}
function today(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

/** Excel 日期序列号 -> yyyy-MM-dd（兼容手填数字日期） */
function fromExcelSerial(n: number): string {
  const ms = Math.round((n - 25569) * 86400 * 1000);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date(ms));
}

/** yyyy-MM-dd -> Excel 日期序列号（与 fromExcelSerial 互逆，基准 1899-12-30） */
function toExcelSerial(dateStr: string): number {
  return Math.round(Date.parse(`${dateStr}T00:00:00Z`) / 86400000) + 25569;
}

/** 解析并校验上传的 xlsx 明细表 */
export async function parseMaterialsWorkbook(
  file: File,
  ctx: { phases: Pick<PhaseRow, 'name'>[]; categories: Pick<Category, 'name'>[] },
): Promise<ParseResult> {
  const ExcelJS = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet('明细') ?? wb.worksheets[0];
  if (!ws) throw new Error('文件里没有「明细」工作表');

  // 表头定位：允许用户增删列顺序，按表头文字匹配
  const headerRow = ws.getRow(1);
  const colIndex: Record<string, number> = {};
  headerRow.eachCell((cell, idx) => {
    const text = String(cell.value ?? '').replace(/\s|\*/g, '').trim();
    const found = MATERIAL_COLUMNS.find((c) => c.label.replace(' *', '') === text);
    if (found) colIndex[found.key] = idx;
  });
  const missing = MATERIAL_COLUMNS.filter((c) => c.required && !(c.key in colIndex)).map((c) => c.label);
  if (missing.length) throw new Error(`表头缺少必填列：${missing.join('、')}。请用模板导出的文件填写。`);

  const phaseSet = new Set(ctx.phases.map((p) => p.name));
  const catSet = new Set(ctx.categories.map((c) => c.name));
  const rows: ParsedRow[] = [];


  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const get = (key: string): unknown => (colIndex[key] ? row.getCell(colIndex[key]).value : undefined);
    const raw = (key: string): string => {
      const v = get(key);
      if (v == null) return '';
      if (v instanceof Date) return todayOf(v);
      if (typeof v === 'object' && 'result' in (v as object)) return String((v as { result: unknown }).result ?? '');
      if (typeof v === 'object' && 'richText' in (v as object)) {
        return (v as { richText: Array<{ text: string }> }).richText.map((t) => t.text).join('');
      }
      return String(v).trim();
    };

    const phase = raw('phase');
    const name = raw('name');
    // 整行空 -> 跳过；示例行 -> 跳过
    if (!phase && !name) return;
    if (raw('notes').includes('示例行')) return;

    const errors: string[] = [];

    if (!phase) errors.push('阶段不能为空');
    else if (!phaseSet.has(phase)) errors.push(`阶段「${phase}」不存在，请从下拉选择`);
    if (!name) errors.push('名称不能为空');
    else if (name.length > 200) errors.push('名称过长（≤200 字）');

    const quantity = parseNum(raw('quantity'), '数量', errors);
    const unitPrice = parseNum(raw('unit_price'), '单价', errors);
    let budget = parseNum(raw('budget_amount'), '预算金额', errors);
    if (!raw('budget_amount')) {
      budget = quantity != null && unitPrice != null ? round2(quantity * unitPrice) : null;
      if (budget == null) errors.push('预算金额与 数量×单价 都为空，无法确定预算');
    }

    const ptype = raw('procurement_type');
    const ptypeCode = PROCUREMENT_TYPE_LABELS[ptype];
    if (!ptype) errors.push('采购归属不能为空');
    else if (!ptypeCode) errors.push(`采购归属「${ptype}」无效，请选 施工方提供/自购/待定`);

    const pstatus = raw('procurement_status');
    const pstatusCode = pstatus ? PROCUREMENT_STATUS_LABELS[pstatus] : 'to_select';
    if (pstatus && !pstatusCode) errors.push(`采购状态「${pstatus}」无效`);

    const cat = raw('category');
    if (cat && !catSet.has(cat)) errors.push(`类别「${cat}」不存在`);

    const dates: Record<string, string | null> = {};
    for (const k of ['order_deadline', 'order_date', 'arrival_date', 'install_date']) {
      const v = raw(k);
      if (!v) { dates[k] = null; continue; }
      const norm = normalizeDate(v);
      if (!norm) errors.push(`${labelOfKey(k)}「${v}」不是有效日期，请用 2026-11-25 格式`);
      else dates[k] = norm;
    }

    const cb = raw('counts_in_budget');
    if (cb && !(cb in BOOL_LABELS)) errors.push('计入预算只能填 是 或 否');

    const act = raw('is_active');
    if (act && !(act in BOOL_LABELS)) errors.push('启用只能填 是 或 否');

    rows.push({
      line: rowNumber,
      errors,
      values: {
        phase_name: phase, name,
        space: raw('space') || null,
        category_name: cat || null,
        brand_model: raw('brand_model') || null,
        spec: raw('spec') || null,
        quantity, unit: raw('unit') || null, unit_price: unitPrice,
        budget_amount: budget ?? 0,
        procurement_type: ptypeCode ?? 'pending',
        procurement_status: pstatusCode,
        supplier: raw('supplier') || null,
        lead_time: raw('lead_time') || null,
        order_deadline: dates.order_deadline, order_date: dates.order_date,
        arrival_date: dates.arrival_date, install_date: dates.install_date,
        counts_in_budget: cb ? BOOL_LABELS[cb] : true,
        // 模板/旧文件没有这一列时按"启用"处理，保证老文件仍能导入
        is_active: act ? BOOL_LABELS[act] : true,
        notes: raw('notes') || null,
      },
    });
  });

  const invalid = rows.filter((r) => r.errors.length);
  return { rows, valid: rows.filter((r) => !r.errors.length), invalid, total: rows.length };
}

function todayOf(d: Date): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(d);
}

function parseNum(s: string, label: string, errors: string[]): number | null {
  if (!s) return null;
  const clean = s.replace(/[,，\s¥￥]/g, '');
  if (clean === '') return null;
  const n = Number(clean);
  if (!Number.isFinite(n)) { errors.push(`${label}「${s}」不是数字`); return null; }
  if (n < 0) { errors.push(`${label}不能为负数`); return null; }
  return round2(n);
}

function normalizeDate(s: string): string | null {
  // Excel 日期对象
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // 2026/11/25 或 2026.11.25
  const m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (m) {
    const [, y, mo, d] = m;
    const nMo = Number(mo), nD = Number(d);
    if (nMo >= 1 && nMo <= 12 && nD >= 1 && nD <= 31) {
      return `${y}-${String(nMo).padStart(2, '0')}-${String(nD).padStart(2, '0')}`;
    }
    return null;
  }
  // 纯数字：Excel 日期序列号
  if (/^\d{5}(\.\d+)?$/.test(s)) return fromExcelSerial(Number(s));
  return null;
}

function labelOfKey(key: string): string {
  return MATERIAL_COLUMNS.find((c) => c.key === key)?.label ?? key;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}