import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2, FileDown } from 'lucide-react';
import { usePhases, useChecklist, useUpsertChecklist, useUpsertPhase, useSavePhaseAsTemplate } from '@/hooks/queries';
import { useOutletContext } from 'react-router-dom';
import type { ProjectRow, ChecklistItem } from '@/types';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Textarea, Field } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { ProgressBar, EmptyState } from '@/components/ui/misc';
import { CHECKLIST_TYPE, PHASE_STATUS, label } from '@/lib/dict';
import { fmtDate } from '@/lib/dates';
import { friendlyError } from '@/lib/utils';
import { cn } from '@/lib/utils';

const GROUPS: Array<{ type: ChecklistItem['type']; hint: string }> = [
  { type: 'key_point', hint: '专业方案设计与规划要点' },
  { type: 'precondition', hint: '进入本阶段前必须完成' },
  { type: 'notice', hint: '施工中需要留意的事项' },
  { type: 'risk', hint: '容易踩坑的风险点' },
  { type: 'acceptance', hint: '完工时要逐项检查' },
];

/** 方案 Tab（计划书 3.3）：状态维护 + 工作范围 + 分组清单 */
export default function PlanTab({ pid, phId }: { pid: string; phId: string }) {
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const canEdit = project.my_role === 'admin' || project.my_role === 'editor';
  const { data: phases } = usePhases(pid || null);
  const { data: items } = useChecklist(pid || null);
  const upsertPhase = useUpsertPhase();
  const upsertItem = useUpsertChecklist();
  const saveTpl = useSavePhaseAsTemplate();
  const qc = useQueryClient();
  const phase = phases?.find((p) => p.id === phId);
  const myItems = (items ?? []).filter((i) => i.phase_id === phId);

  const [editingScope, setEditingScope] = useState(false);
  const [scopeDraft, setScopeDraft] = useState('');
  const [editItem, setEditItem] = useState<ChecklistItem | 'new' | null>(null);
  const [form, setForm] = useState({ title: '', detail: '', type: 'notice' as ChecklistItem['type'], required: true });

  if (!phase) return <EmptyState title="阶段不存在" />;

  async function patch(p: Record<string, unknown>) {
    try { await upsertPhase.mutateAsync({ id: phId, project_id: pid, ...p }); }
    catch (e) { alert(friendlyError(e)); }
  }

  async function saveItem() {
    if (!form.title.trim()) return;
    try {
      if (editItem === 'new') {
        await upsertItem.mutateAsync({ project_id: pid, phase_id: phId, title: form.title.trim(), detail: form.detail || null, type: form.type, required: form.required, sort_order: myItems.length + 1 });
      } else if (editItem) {
        await upsertItem.mutateAsync({ id: editItem.id, project_id: pid, phase_id: phId, title: form.title.trim(), detail: form.detail || null, type: form.type, required: form.required });
      }
      setEditItem(null);
    } catch (e) { alert(friendlyError(e)); }
  }

  async function removeItem(id: string) {
    if (!confirm('\u5220\u9664\u8be5\u6e05\u5355\u9879\uff1f')) return;
    try {
      const { supabase: sb } = await import('@/lib/supabase');
      const { error } = await sb.from('phase_checklist_items').delete().eq('id', id);
      if (error) throw error;
      void qc.invalidateQueries({ queryKey: ['projects', pid] });
    } catch (e) { alert(friendlyError(e)); }
  }

  return (
    <div className="space-y-4">
      {/* 状态与进度 */}
      <Card>
        <div className="mb-2 flex items-center justify-between">
          <Badge code={phase.is_delayed ? 'delayed' : phase.status} text={phase.is_delayed ? '延期' : label(PHASE_STATUS, phase.status)} />
          <span className="text-sm font-semibold">{phase.progress}%</span>
        </div>
        <ProgressBar value={phase.progress} tone={phase.is_delayed ? 'bg-red-400' : undefined} />
        {canEdit && (
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <Field label="状态">
              <select className="w-full rounded-xl border border-slate-300 bg-white px-2 py-2 text-sm"
                value={phase.status} onChange={(e) => void patch({ status: e.target.value })}>
                {Object.entries(PHASE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="实际开工日期">
              <Input type="date" value={phase.actual_start_date ?? ''} onChange={(e) => void patch({ actual_start_date: e.target.value || null })} />
            </Field>
            <Field label="预计工期（天）">
              <Input type="number" min={1} value={phase.planned_duration_days ?? ''}
                onChange={(e) => void patch({ planned_duration_days: e.target.value ? Number(e.target.value) : null })} />
            </Field>
            <Field label="手动进度（%）">
              <div className="flex gap-1">
                <Input type="number" min={0} max={100} className="flex-1"
                  value={phase.progress_source === 'manual' ? (phase.manual_progress ?? 0) : ''}
                  placeholder={phase.progress_source === 'auto' ? `自动 ${phase.progress}%` : ''}
                  onFocus={() => { if (phase.progress_source !== 'manual') void patch({ progress_source: 'manual', manual_progress: phase.progress }); }}
                  onChange={(e) => void patch({ progress_source: 'manual', manual_progress: Number(e.target.value) })} />
                {phase.progress_source === 'manual' && (
                  <Button size="sm" variant="outline" onClick={() => void patch({ progress_source: 'auto' })}>自动</Button>
                )}
              </div>
            </Field>
          </div>
        )}
        {phase.planned_end_date && (
          <p className="mt-2 text-xs text-slate-400">
            计划完工 {fmtDate(phase.planned_end_date)}
            {phase.days_left !== null && (phase.days_left >= 0 ? `（还剩 ${phase.days_left} 天）` : `（已超 ${-phase.days_left} 天）`)}
          </p>
        )}
      </Card>

      {/* 工作范围 */}
      <Card>
        <CardHeader title="工作范围" extra={canEdit && !editingScope && (
          <button className="text-slate-300 hover:text-slate-600" onClick={() => { setScopeDraft(phase.scope ?? ''); setEditingScope(true); }}><Pencil size={15} /></button>
        )} />
        {editingScope ? (
          <div className="space-y-2">
            <Textarea value={scopeDraft} onChange={(e) => setScopeDraft(e.target.value)} placeholder="本阶段包含哪些施工/改造项目，一行一个" />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditingScope(false)}>取消</Button>
              <Button size="sm" onClick={async () => { await patch({ scope: scopeDraft }); setEditingScope(false); }}>保存</Button>
            </div>
          </div>
        ) : (
          <p className={cn('whitespace-pre-wrap text-sm', phase.scope ? 'text-slate-700' : 'text-slate-300')}>
            {phase.description || phase.scope || '（未填写。这里是本阶段要做什么、改什么）'}
          </p>
        )}
      </Card>

      {/* 分组清单 */}
      {GROUPS.map((g) => {
        const list = myItems.filter((i) => i.type === g.type).sort((a, b) => a.sort_order - b.sort_order);
        const undone = list.filter((i) => i.status === 'pending' && i.required).length;
        return (
          <Card key={g.type}>
            <CardHeader title={<span>{label(CHECKLIST_TYPE, g.type)}{undone > 0 && <span className="ml-1.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-normal text-amber-600">{undone} 项未完成</span>}</span>}
              extra={canEdit && (
                <button className="text-slate-300 hover:text-primary-600" onClick={() => { setForm({ title: '', detail: '', type: g.type, required: true }); setEditItem('new'); }}>
                  <Plus size={16} />
                </button>
              )} />
            {list.length === 0 ? (
              <p className="text-xs text-slate-300">{g.hint}{canEdit && '，点 + 添加'}</p>
            ) : (
              <ul className="space-y-1">
                {list.map((it) => (
                  <li key={it.id} className="group flex items-start gap-2 py-1">
                    {canEdit ? (
                      <button className="mt-0.5 shrink-0" onClick={() => void upsertItem.mutateAsync({ id: it.id, project_id: pid, phase_id: phId, status: it.status === 'done' ? 'pending' : 'done' })}>
                        <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border text-[11px]',
                          it.status === 'done' ? 'border-emerald-500 bg-emerald-500 text-white' : it.status === 'skipped' ? 'border-slate-300 bg-slate-100 text-slate-400' : 'border-slate-300')}>
                          {it.status === 'done' ? '✓' : it.status === 'skipped' ? '–' : ''}
                        </span>
                      </button>
                    ) : (
                      <span className={cn('mt-0.5 h-5 w-5 shrink-0 rounded-full border text-center text-[11px] leading-5', it.status === 'done' ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300')}>{it.status === 'done' ? '✓' : ''}</span>
                    )}
                    <span className={cn('min-w-0 flex-1 text-sm', it.status !== 'pending' && 'text-slate-400 line-through decoration-slate-300')}>
                      {it.title}
                      {it.required && it.status === 'pending' && <span className="ml-1 align-middle text-[10px] text-red-400">必做</span>}
                      {it.detail && <span className="block text-xs font-normal not-italic text-slate-400 line-through-none">{it.detail}</span>}
                    </span>
                    {canEdit && (
                      <span className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button className="text-slate-300 hover:text-slate-600" onClick={() => { setForm({ title: it.title, detail: it.detail ?? '', type: it.type, required: it.required }); setEditItem(it); }}><Pencil size={13} /></button>
                        <button className="text-slate-300 hover:text-red-400" onClick={() => void removeItem(it.id)}><Trash2 size={13} /></button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}

      {canEdit && (
        <Button variant="outline" className="w-full" disabled={saveTpl.isPending}
          onClick={async () => {
            const name = prompt('把本阶段存为「我的模板」，模板名称：', phase.name);
            if (!name) return;
            try { await saveTpl.mutateAsync({ phaseId: phId, name }); alert('已保存到我的模板'); }
            catch (e) { alert(friendlyError(e)); }
          }}>
          <FileDown size={15} /> 另存为我的模板
        </Button>
      )}

      {/* 清单项编辑 */}
      <Sheet open={!!editItem} onOpenChange={(v) => !v && setEditItem(null)} title={editItem === 'new' ? '添加条目' : '编辑条目'}>
        <div className="space-y-3">
          <Field label="标题"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus /></Field>
          <Field label="说明（选填）"><Textarea value={form.detail} onChange={(e) => setForm({ ...form, detail: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.required} onChange={(e) => setForm({ ...form, required: e.target.checked })} /> 必做项（未完成会进入待办与风险统计）
          </label>
          <Button className="w-full" onClick={saveItem} disabled={upsertItem.isPending}>保存</Button>
        </div>
      </Sheet>
    </div>
  );
}
