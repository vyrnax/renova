import { useState } from 'react';
import { useParams, useOutletContext, useNavigate } from 'react-router-dom';
import { Download, Upload, FileSpreadsheet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { useMaterials, useExpenses, useCategories } from '@/hooks/queries';
import { buildBudgetExpenseWorkbook } from '@/lib/excel';
import { PAYMENT_METHOD } from '@/lib/dict';
import { friendlyError } from '@/lib/utils';
import { Card, CardHeader } from '@/components/ui/card';
import { MaterialsExcelPanel } from './MaterialsExcel';
import { Button } from '@/components/ui/button';
import type { ProjectRow } from '@/types';
import { confirmDialog } from '@/components/ui/dialog';

/** 备份文件结构 */
interface Backup {
  app: 'renova';
  schemaVersion: 1;
  exportedAt: string;
  project: Record<string, unknown>;
  data: {
    phases: Array<Record<string, unknown>>;
    phase_checklist_items: Array<Record<string, unknown>>;
    materials: Array<Record<string, unknown>>;
    expenses: Array<Record<string, unknown>>;
    site_logs: Array<Record<string, unknown>>;
    project_files: Array<Record<string, unknown>>;
    project_members: Array<Record<string, unknown>>;
  };
}

/**
 * 数据备份与迁移（吸收筑记"导出"模块）。
 * 导出 = 全量 JSON（可回灌）+ 明细与支出 Excel 报表（给人看/对账）；
 * 导入 = 复制成新项目，绝不覆盖现有数据。
 */
export default function DataPage() {
  const { pid = '' } = useParams();
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const nav = useNavigate();
  const { user } = useAuth();
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const { data: materials } = useMaterials(pid);
  const { data: expenses } = useExpenses(pid);
  const { data: categories } = useCategories();

  async function collect(): Promise<Backup> {
    const pick = async (table: string, order?: string) => {
      let q = supabase.from(table).select('*').eq('project_id', pid);
      if (order) q = q.order(order);
      const { data, error } = await q;
      if (error) throw new Error(`${table} 读取失败：${error.message}`);
      return (data ?? []) as Array<Record<string, unknown>>;
    };
    const { data: proj, error: pe } = await supabase.from('projects').select('*').eq('id', pid).single();
    if (pe) throw pe;
    return {
      app: 'renova',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      project: proj as Record<string, unknown>,
      data: {
        phases: await pick('phases', 'sort_order'),
        phase_checklist_items: await pick('phase_checklist_items'),
        materials: await pick('materials', 'sort_order'),
        expenses: await pick('expenses', 'paid_date'),
        site_logs: await pick('site_logs', 'log_date'),
        project_files: await pick('project_files'),
        project_members: await pick('project_members'),
      },
    };
  }

  async function exportJson() {
    setBusy('json'); setMsg('');
    try {
      const b = await collect();
      const name = String(b.project.name ?? 'project');
      const blob = new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `renova-${name}-${b.exportedAt.slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      // 锚点与 blob 都要存活到下载真正接管，否则会触发"下载已取消"
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 30_000);
      const n = Object.values(b.data).reduce((s, arr) => s + arr.length, 0);
      setMsg(`已导出 ${n} 条记录。照片文件本体不在备份内，只保留文件名与元信息。`);
    } catch (e) { setMsg(friendlyError(e)); }
    finally { setBusy(''); }
  }

  /**
   * 导出「明细与支出」Excel 报表（两个 sheet）。
   * 取代原先的"明细 CSV + 支出 CSV"：一条预算常对应多笔支出，
   * 拆两个文件时用户要自己对行，合并后第一张看预算 vs 总支出、
   * 第二张逐笔流水并用「关联明细」串回同一条预算。
   *
   * 数据走已有的 hooks 而不是另开三条 supabase 查询：
   * 一来复用缓存不重复打库，二来 mock 预览下也能导出（直接查库会在 mock 里失败）。
   */
  async function exportReport() {
    setBusy('report'); setMsg('');
    try {
      const exps = expenses ?? [];
      // 报表要"同一阶段的明细相邻"，而 useMaterials 只按 sort_order 排；
      // 这里自己按 阶段 -> sort_order 重排，不动 hooks 的查询口径。
      const mats = [...(materials ?? [])].sort(
        (a, b) => (a.phase_name ?? '').localeCompare(b.phase_name ?? '', 'zh') || a.sort_order - b.sort_order,
      );
      if (!mats.length && !exps.length) { setMsg('当前没有可导出的数据。'); return; }

      const catMap = new Map((categories ?? []).map((c) => [c.id, c.name]));
      // 支出 -> 明细名：靠 expenses.material_id 反查，这是两张表唯一的关联键
      const matNameById = new Map(mats.map((m) => [m.id, m.name] as const));

      await buildBudgetExpenseWorkbook({
        projectName: project.name,
        budgets: mats.map((m) => ({
          phase_name: m.phase_name ?? null,
          category_name: m.category_name ?? null,
          name: m.name,
          budget_amount: Number(m.budget_amount ?? 0),
          actual_amount: Number(m.actual_amount ?? 0),
        })),
        expenses: exps.map((r) => ({
          paid_date: r.paid_date ?? null,
          title: r.title,
          category_name: r.category_id ? catMap.get(r.category_id) ?? '未分类' : '未分类',
          amount: Number(r.amount ?? 0),
          is_adjustment: !!r.is_adjustment,
          payment_method: r.payment_method ?? null,
          supplier: r.supplier ?? null,
          material_name: r.material_id ? matNameById.get(r.material_id) ?? null : null,
          notes: r.notes ?? null,
        })),
        paymentLabels: PAYMENT_METHOD as unknown as Record<string, string>,
      });
      setMsg(`已导出：预算 ${mats.length} 项、支出 ${exps.length} 笔。`);
    } catch (e) { setMsg(friendlyError(e)); }
    finally { setBusy(''); }
  }

  /**
   * 导入 = 新建项目 + 原样搬入子数据。
   * 关键设计：子表沿用备份里的原始 id —— 新项目的 id 是新生成的，
   * 子表 id 不会与既有数据冲突，于是完全不需要 id 重映射，关联天然保持。
   */
  async function importJson(file: File) {
    setBusy('import'); setMsg('');
    try {
      const b = JSON.parse(await file.text()) as Backup;
      if (b.app !== 'renova') throw new Error('这不是 Renova 导出的备份文件');
      const srcName = String(b.project.name ?? '导入项目');
      if (!(await confirmDialog(`将「${srcName}」作为新项目导入到你名下（不改动任何现有项目）。继续？`, { danger: true, title: '确认删除' }))) return;

      // 系统类别全局共享可直接复用；项目自建类别不在备份里，置空避免外键失败
      const { data: sysCats } = await supabase.from('categories').select('id').is('project_id', null);
      const sysCatIds = new Set((sysCats ?? []).map((c) => c.id));

      const { data: np, error } = await supabase.from('projects').insert({
        ...b.project,
        owner_id: user!.id,
        id: undefined, created_at: undefined, updated_at: undefined,
      }).select('id').single();
      if (error) throw error;
      const newPid = np.id as string;

      const order = ['phases', 'phase_checklist_items', 'materials', 'site_logs', 'expenses'] as const;
      let count = 0;
      for (const table of order) {
        const rows = b.data[table];
        if (!rows.length) continue;
        const list = rows.map((r) => {
          const clone: Record<string, unknown> = {
            ...r, project_id: newPid,
            created_at: undefined, updated_at: undefined, created_by: undefined,
          };
          if (clone.category_id && !sysCatIds.has(String(clone.category_id))) clone.category_id = null;
          if (clone.receipt_file_id) clone.receipt_file_id = null; // 票据文件不随备份走
          return clone;
        });
        const { error: e2 } = await supabase.from(table).insert(list);
        if (e2) throw new Error(`${table} 导入失败：${e2.message}`);
        count += list.length;
      }

      const dropped = b.data.project_files.length + b.data.project_members.length;
      setMsg(`导入完成：新项目 + ${count} 条记录。${dropped ? `照片 ${b.data.project_files.length} 条与成员 ${b.data.project_members.length} 条未迁移，需重新上传/邀请。` : ''}`);
      nav(`/p/${newPid}`);
    } catch (e) { setMsg(friendlyError(e)); }
    finally { setBusy(''); }
  }

  const canWrite = project.my_role === 'admin' || project.my_role === 'editor';

  return (
    <div className="space-y-4">
      <MaterialsExcelPanel pid={pid} project={project} />

      <Card>
        <CardHeader title="导出备份" />
        <p className="mb-3 text-xs leading-5 text-stone-500">
          JSON 是完整数据（换设备、从本地搬到云端时用它，可以导回）；
          明细与支出是给 Excel 看的报表，两个 sheet：预算汇总 + 支出流水。
          照片文件本体不在备份里，只保留文件名。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={exportJson} disabled={!!busy}><Download size={15} />导出 JSON 全量</Button>
          <Button variant="outline" onClick={exportReport} disabled={!!busy}>
            <FileSpreadsheet size={15} />明细与支出
          </Button>
        </div>
      </Card>

      {canWrite && (
        <Card>
          <CardHeader title="从备份导入" />
          <p className="mb-3 text-xs leading-5 text-stone-500">
            导入会<b>新建一个项目</b>，不覆盖、不修改现有数据，可以放心试。
            自建类别与票据照片不在备份范围，导入后需重新设置。
          </p>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm hover:border-stone-400">
            <Upload size={15} />选择 JSON 文件
            <input type="file" accept="application/json,.json" hidden
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void importJson(f); e.target.value = ''; }} />
          </label>
        </Card>
      )}

      {msg && <p className="rounded-lg bg-stone-100 px-3 py-2 text-xs leading-5 text-stone-600">{msg}</p>}
    </div>
  );
}