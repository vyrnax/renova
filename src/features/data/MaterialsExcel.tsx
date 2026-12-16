import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { isMock } from '@/lib/mock';
import { usePhases, useCategories, useMaterials, useInvalidate } from '@/hooks/queries';
import { buildMaterialsWorkbook, parseMaterialsWorkbook, type ParsedRow, type ParseResult } from '@/lib/excel';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { friendlyError, importError } from '@/lib/utils';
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
      setMsg(`已导出 ${materials!.length} 条明细。改完直接导回即可——导入是整表替换，不会重复叠加。`);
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

  /**
   * 批量入库（需求29）：整表替换收进一个 RPC，单事务。
   * 之前是「分批 insert 追加」，删掉的行导完还在；现在先清空再写入，
   * 任何一行失败数据库会整体回滚，不会出现清空了却没写进来的半截状态。
   */
  async function commitImport(rows: ParsedRow[]) {
    if (!rows.length) return;
    // 预览模式没有真实项目，RPC 会被权限挡掉，直接说明而不是报一堆错
    if (isMock()) { setMsg('预览模式（mock）下不支持批量导入，请登录真实项目使用。'); setPreview(null); return; }
    setImporting(true);
    try {
      // sort_order 按阶段内出现顺序重排，替换后顺序与表格一致
      const seen: Record<string, number> = {};
      const payload = rows.map((r) => {
        const pn = String((r.values as Record<string, unknown>).phase_name ?? '');
        seen[pn] = (seen[pn] ?? 0) + 1;
        return { ...r.values, sort_order: seen[pn] };
      });
      const { data, error } = await supabase.rpc('import_materials', {
        p_project: pid, p_rows: payload,
      });
      if (error) throw error;
      const r = (data ?? {}) as { deleted?: number; inserted?: number; relinked?: number };
      inv(pid);
      setPreview(null);
      setMsg(`导入完成：清空 ${r.deleted ?? 0} 条旧明细，写入 ${r.inserted ?? 0} 条`
        + (r.relinked ? `，已自动接回 ${r.relinked} 笔支出的关联` : '') + '。');
    } catch (e) { setMsg(importError(e)); }
    finally { setImporting(false); }
  }

  const existingCount = materials?.length ?? 0;
  const invalid = preview?.result.invalid ?? [];
  const valid = preview?.result.valid ?? [];

  return (
    <>
      <Card>
        <CardHeader title="明细批量录入（Excel）" />
        <p className="mb-3 text-xs leading-5 text-stone-500">
          一条一条在手机上添明细太慢：下载模板（或在电脑 Excel/WPS 里照样例），
          填完整批导入。阶段/类别/归属/状态都是下拉，数量/日期有格式限制；
          导入前会逐行校验并列出问题。
          <b>导入是整表替换</b>：先清空本项目现有明细，再写入文件里的内容，
          所以表格里删掉的行导完就真的没有了。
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

            {/* 替换式导入是破坏性操作，必须在确认前说清楚后果 */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs leading-5 text-amber-900">
              <b>导入会先清空本项目现有 {existingCount} 条明细</b>，再写入下面这些行——
              表格里删掉的行导完就真的没了。已记录的<b>支出流水不会删除</b>，
              同名明细会自动接回原来的支出；对不上名字的会保留但解除关联。
              整个过程是一个事务，中途失败会自动还原，不会留下半截数据。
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
              <p className="text-xs leading-5 text-red-600">
                有 {invalid.length} 行未通过校验，<b>本次不能导入</b>。
                替换式导入会先清空现有明细，若只写合法行，异常行对应的数据就无声丢了。
                请按上面的行号修好文件后重新导入。
              </p>
            ) : (
              <p className="text-xs leading-5 text-stone-500">全部数据通过校验，确认后即可入库。</p>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPreview(null)} disabled={importing}>取消</Button>
              <Button variant={invalid.length > 0 ? 'secondary' : 'danger'}
                onClick={() => void commitImport(valid)} disabled={importing || invalid.length > 0 || !valid.length}>
                {importing ? '导入中…' : `清空并导入 ${valid.length} 行`}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {msg && <p className="rounded-lg bg-stone-100 px-3 py-2 text-xs leading-5 text-stone-600">{msg}</p>}
    </>
  );
}
