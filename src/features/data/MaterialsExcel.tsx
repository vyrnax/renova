import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { usePhases, useCategories, useMaterials, useInvalidate } from '@/hooks/queries';
import { buildMaterialsWorkbook, parseMaterialsWorkbook, type ParsedRow, type ParseResult } from '@/lib/excel';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { friendlyError } from '@/lib/utils';
import type { ProjectRow } from '@/types';

interface Props {
  pid: string;
  project: ProjectRow;
}

/**
 * 明细批量录入（Excel）。
 * 三个入口：下载空白模板 / 导出当前明细（改完可导回）/ 导入 Excel。
 * 导入语义 = 批量新增，绝不覆盖已有台账；提交前强制先看校验结果。
 */
export function MaterialsExcelPanel({ pid, project }: Props) {
  const nav = useNavigate();
  const canWrite = project.my_role === 'admin' || project.my_role === 'editor';
  const { data: phases } = usePhases(pid);
  const { data: allCategories } = useCategories();
  const { data: materials } = useMaterials(pid);
  const inv = useInvalidate();

  const [busy, setBusy] = useState<'' | 'template' | 'export'>('');
  const [msg, setMsg] = useState('');
  const [preview, setPreview] = useState<{ fileName: string; result: ParseResult } | null>(null);
  const [importing, setImporting] = useState(false);

  /** 本项目可用类别 = 系统内置 + 本项目自建，避免把别的项目的自建类别混进下拉 */
  const categories = useMemo(
    () => (allCategories ?? []).filter((c) => !c.project_id || c.project_id === pid),
    [allCategories, pid],
  );

  async function downloadTemplate() {
    setBusy('template'); setMsg('');
    try {
      if (!(phases ?? []).length) { nav(`/p/${pid}/phases`); setMsg('请先创建阶段，模板的「阶段」下拉依赖已有阶段。'); return; }
      await buildMaterialsWorkbook({ projectName: project.name, phases: phases ?? [], categories });
      setMsg('模板已下载：枚举列自带下拉，数字/日期列自带格式限制；内含一行示例（导入时自动忽略）。');
    } catch (e) { setMsg(friendlyError(e)); }
    finally { setBusy(''); }
  }

  async function exportMaterials() {
    setBusy('export'); setMsg('');
    try {
      if (!(materials ?? []).length) { setMsg('当前还没有明细可导出。'); return; }
      await buildMaterialsWorkbook({
        projectName: project.name, phases: phases ?? [], categories, materials: materials ?? [],
      });
      setMsg(`已导出 ${materials!.length} 条明细。提醒：导入是批量新增，导回同一份文件会产生重复条目。`);
    } catch (e) { setMsg(friendlyError(e)); }
    finally { setBusy(''); }
  }

  async function onPickFile(file: File) {
    setMsg('');
    try {
      const result = await parseMaterialsWorkbook(file, { phases: phases ?? [], categories });
      if (!result.total) { setMsg('没有读到数据行（空行与示例行会被自动忽略）。'); return; }
      setPreview({ fileName: file.name, result });
    } catch (e) { setMsg(friendlyError(e)); }
  }

  /** 批量入库：阶段名/类别名映射回 id；同一阶段内接续现有 sort_order */
  async function commitImport(rows: ParsedRow[]) {
    if (!rows.length) return;
    setImporting(true);
    try {
      const phaseByName = new Map((phases ?? []).map((p) => [p.name, p.id]));
      const catByName = new Map(categories.map((c) => [c.name, c.id]));
      const nextSort: Record<string, number> = {};
      for (const m of materials ?? []) {
        nextSort[m.phase_id] = Math.max(nextSort[m.phase_id] ?? 0, (m.sort_order ?? 0) + 1);
      }
      const list = rows.map((r) => {
        const { phase_name, category_name, ...rest } = r.values as Record<string, unknown>;
        const phaseId = phaseByName.get(String(phase_name)) as string;
        return {
          ...rest,
          project_id: pid,
          phase_id: phaseId,
          category_id: category_name ? catByName.get(String(category_name)) ?? null : null,
          sort_order: nextSort[phaseId] ?? 0,
        };
      });
      // 分批插入，避免单请求过大被网关掐断
      for (let i = 0; i < list.length; i += 200) {
        const { error } = await supabase.from('materials').insert(list.slice(i, i + 200));
        if (error) throw error;
      }
      inv(pid);
      setPreview(null);
      setMsg(`导入成功：新增 ${list.length} 条明细，可到各阶段「明细」页查看。`);
    } catch (e) { setMsg(friendlyError(e)); }
    finally { setImporting(false); }
  }

  const invalid = preview?.result.invalid ?? [];
  const valid = preview?.result.valid ?? [];

  return (
    <>
      <Card>
        <CardHeader title="明细批量录入（Excel）" />
        <p className="mb-3 text-xs leading-5 text-stone-500">
          一条一条在手机上添明细太慢：下载模板（或在电脑 Excel/WPS 里照样例），
          填完整批导入。阶段/类别/归属/状态都是下拉，数量/日期有格式限制；
          导入前会逐行校验并列出问题。导入为<b>批量新增</b>，不会覆盖已有明细。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void downloadTemplate()} disabled={!!busy || !canWrite}>
            <Download size={15} />下载录入模板
          </Button>
          <Button variant="outline" onClick={() => void exportMaterials()} disabled={!!busy || !canWrite}>
            <FileSpreadsheet size={15} />导出当前明细
          </Button>
          {canWrite && (
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 transition-all hover:border-stone-400 hover:bg-stone-50">
              <Upload size={15} />导入 Excel
              <input type="file" accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden
                onChange={(e) => { const fl = e.target.files?.[0]; if (fl) void onPickFile(fl); e.target.value = ''; }} />
            </label>
          )}
          {!canWrite && <span className="self-center text-xs text-stone-400">你是只读成员，仅可下载模板/明细</span>}
        </div>
      </Card>

      <Dialog open={!!preview} onOpenChange={(v) => !v && setPreview(null)} title="导入预览">
        {preview && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="max-w-full truncate text-stone-500">{preview.fileName}</span>
              <span className="font-medium tabular-nums">共 {preview.result.total} 行</span>
              <span className="text-emerald-600 tabular-nums">可导入 {valid.length} 行</span>
              {invalid.length > 0 && <span className="text-red-500 tabular-nums">异常 {invalid.length} 行</span>}
            </div>

            {invalid.length > 0 && (
              <div className="max-h-64 overflow-y-auto rounded-xl border border-red-100 bg-red-50/50">
                {invalid.slice(0, 60).map((r) => (
                  <div key={r.line} className="flex gap-2 border-b border-red-100/70 px-3 py-2 text-xs last:border-0">
                    <span className="shrink-0 font-medium tabular-nums text-red-500">第 {r.line} 行</span>
                    <span className="text-stone-600">{r.errors.join('；')}</span>
                  </div>
                ))}
                {invalid.length > 60 && (
                  <p className="px-3 py-2 text-xs text-red-400">其余 {invalid.length - 60} 行问题略，请先修完列出的部分再重新导入。</p>
                )}
              </div>
            )}

            {invalid.length > 0 ? (
              <p className="text-xs leading-5 text-stone-500">
                有 {invalid.length} 行未通过校验。可以修好文件后重新导入（推荐），
                或先导入其余 {valid.length} 行合法数据。
              </p>
            ) : (
              <p className="text-xs leading-5 text-stone-500">全部数据通过校验，确认后即可入库。</p>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPreview(null)} disabled={importing}>取消</Button>
              {invalid.length > 0 && valid.length > 0 && (
                <Button variant="secondary" onClick={() => void commitImport(valid)} disabled={importing}>
                  {importing ? '导入中…' : `仅导入 ${valid.length} 行合法数据`}
                </Button>
              )}
              {invalid.length === 0 && (
                <Button onClick={() => void commitImport(valid)} disabled={importing || !valid.length}>
                  {importing ? '导入中…' : `确认导入 ${valid.length} 行`}
                </Button>
              )}
            </div>
          </div>
        )}
      </Dialog>

      {msg && <p className="rounded-lg bg-stone-100 px-3 py-2 text-xs leading-5 text-stone-600">{msg}</p>}
    </>
  );
}
