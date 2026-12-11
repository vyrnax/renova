import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Plus, Pencil, Trash2, FileDown, Wrench } from 'lucide-react';
import { usePhases, useChecklist, useUpsertChecklist, useUpsertPhase, useSavePhaseAsTemplate } from '@/hooks/queries';
import type { ProjectRow, ChecklistItem } from '@/types';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DateInput, Field, Input, Select, Textarea } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { ProgressBar, EmptyState } from '@/components/ui/misc';
import { CHECKLIST_TYPE, PHASE_STATUS, label } from '@/lib/dict';
import { fmtDate } from '@/lib/dates';
import { friendlyError, cn } from '@/lib/utils';
import { SpaceInput } from '@/components/SpaceInput';
import { PhaseStatusSelect } from '@/components/PhaseStatusSelect';
import { alertDialog, confirmDialog, promptDialog } from '@/components/ui/dialog';

/**
 * 清单分组。验收项走"未验 / 通过 / 不合格待整改"三态闭环，
 * 其余分组只是勾选记录，两态足够。
 */
const GROUPS: Array<{ type: ChecklistItem['type']; hint: string; checkable?: boolean }> = [
  { type: 'key_point', hint: '本阶段的专业做法与关键决策' },
  { type: 'precondition', hint: '开工前必须满足，否则不要进场' },
  { type: 'notice', hint: '施工中要盯的地方' },
  { type: 'risk', hint: '容易踩坑、返工代价大的点' },
  { type: 'shopping_guide', hint: '自购时怎么挑、比什么' },
  { type: 'acceptance', hint: '完工逐项检查，不合格就记下来让施工方改', checkable: true },
];

/** 方案 Tab（计划书 3.3）：状态维护 + 工作范围 + 分组清单 + 验收整改闭环 */
export default function PlanTab({ pid, phId }: { pid: string; phId: string }) {
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const canEdit = project.my_role === 'admin' || project.my_role === 'editor';
  const { data: phases } = usePhases(pid || null);
  const { data: items } = useChecklist(pid || null);
  const upsertPhase = useUpsertPhase();
  const upsertItem = useUpsertChecklist();
  const saveTpl = useSavePhaseAsTemplate();
  const phase = phases?.find((p) => p.id === phId);
  const myItems = (items ?? []).filter((i) => i.phase_id === phId);

  const [editingScope, setEditingScope] = useState(false);
  const [scopeDraft, setScopeDraft] = useState('');
  const [editItem, setEditItem] = useState<ChecklistItem | 'new' | null>(null);
  const [form, setForm] = useState({ title: '', detail: '', type: 'notice' as ChecklistItem['type'], required: true, space: '' });
  // 不合格整改弹窗
  const [failFor, setFailFor] = useState<ChecklistItem | null>(null);
  const [failNote, setFailNote] = useState('');

  if (!phase) return <EmptyState title="阶段不存在" />;

  async function patch(p: Record<string, unknown>) {
    try { await upsertPhase.mutateAsync({ id: phId, project_id: pid, ...p }); }
    catch (e) { void alertDialog(friendlyError(e)); }
  }

  async function saveItem() {
    if (!form.title.trim()) return;
    try {
      if (editItem === 'new') {
        await upsertItem.mutateAsync({
          project_id: pid, phase_id: phId, title: form.title.trim(),
          detail: form.detail || null, type: form.type, required: form.required,
          space: form.space || null, sort_order: myItems.length + 1,
        });
      } else if (editItem) {
        await upsertItem.mutateAsync({
          id: editItem.id, project_id: pid, phase_id: phId, title: form.title.trim(),
          detail: form.detail || null, type: form.type, required: form.required,
          space: form.space || null,
        });
      }
      setEditItem(null);
    } catch (e) { void alertDialog(friendlyError(e)); }
  }

  async function removeItem(id: string) {
    if (!(await confirmDialog('删除该清单项？', { danger: true, title: '确认删除' }))) return;
    try {
      const { supabase: sb } = await import('@/lib/supabase');
      const { error } = await sb.from('phase_checklist_items').delete().eq('id', id);
      if (error) throw error;
    } catch (e) { void alertDialog(friendlyError(e)); }
  }

  /** 验收项三态流转：pending -> done -> failed -> pending */
  async function cycleAcceptance(it: ChecklistItem) {
    if (it.status === 'pending') {
      await upsertItem.mutateAsync({ id: it.id, project_id: pid, phase_id: phId, status: 'done' });
    } else if (it.status === 'done') {
      await upsertItem.mutateAsync({ id: it.id, project_id: pid, phase_id: phId, status: 'pending' });
    } else {
      await upsertItem.mutateAsync({ id: it.id, project_id: pid, phase_id: phId, status: 'pending', fail_note: null });
    }
  }

  async function submitFail() {
    if (!failFor) return;
    try {
      await upsertItem.mutateAsync({ id: failFor.id, project_id: pid, phase_id: phId, status: 'failed', fail_note: failNote.trim() || '验收不合格，需整改' });
      setFailFor(null); setFailNote('');
    } catch (e) { void alertDialog(friendlyError(e)); }
  }

  return (
    <div className="space-y-4">
      {/* 状态与进度 */}
      <Card>
        <div className="mb-2 flex items-center justify-between">
          <Badge code={phase.is_delayed ? 'delayed' : phase.status} text={phase.is_delayed ? '延期' : label(PHASE_STATUS, phase.status)} />
          <span className="text-sm font-semibold tabular-nums">{phase.progress}%</span>
        </div>
        <ProgressBar value={phase.progress} tone={phase.is_delayed ? 'bg-red-400' : undefined} />
        {canEdit && (
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            {/* 需求19：阶段总览的「编辑基础信息」收编到这里，名称/工期/权重都在方案页改 */}
            <Field label="阶段名称" className="col-span-2">
              <Input defaultValue={phase.name} onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== phase.name) void patch({ name: v });
              }} />
            </Field>
            <Field label="状态">
              {/* 需求20：改「进行中/已完成」缺实际开工日时先弹框补日期，一起保存 */}
              <PhaseStatusSelect phase={phase} project={project} />
            </Field>
            <Field label="实际开工日期">
              <DateInput value={phase.actual_start_date ?? ''} onChange={(e) => void patch({ actual_start_date: e.target.value || null })} />
            </Field>
            <Field label="计划开工日期">
              <DateInput value={phase.planned_start_date ?? ''} onChange={(e) => void patch({ planned_start_date: e.target.value || null })} />
            </Field>
            <Field label="预计工期（天）">
              <Input type="number" min={1} value={phase.planned_duration_days ?? ''}
                onChange={(e) => void patch({ planned_duration_days: e.target.value ? Number(e.target.value) : null })} />
            </Field>
            <Field label="权重（占总进度）">
              <Input type="number" min={0} defaultValue={String(phase.weight)} onBlur={(e) => {
                const v = e.target.value === '' ? null : Number(e.target.value);
                if (v !== null && v !== phase.weight) void patch({ weight: v });
              }} />
            </Field>
            {phase.status === 'completed' && (
              <Field label="实际完工日期">
                {/* 标记完成时自动记当天；补录场景可以在这里修正，工期跟着重算 */}
                <DateInput value={phase.actual_end_date ?? ''} onChange={(e) => void patch({ actual_end_date: e.target.value || null })} />
              </Field>
            )}
          </div>
        )}
        {/* 需求23：实际工期自动生成、不可手动修改（含首尾，与计划工期同口径） */}
        {phase.actual_duration_days !== null && (
          <p className="mt-2 text-xs text-slate-400">
            实际工期 <b className="font-medium text-slate-600 tabular-nums">{phase.actual_duration_days} 天</b>
            （由实际开工与完工日期自动计算）
          </p>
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

      {/* 不合格整改：置顶单列，这是今天要盯的事 */}
      {(() => {
        const failed = myItems.filter((i) => i.status === 'failed');
        if (!failed.length) return null;
        return (
          <Card className="border-red-200 bg-red-50/40">
            <CardHeader title={<span className="flex items-center gap-1.5 text-red-700"><Wrench size={14} />待整改（{failed.length}）</span>} />
            <ul className="space-y-2.5">
              {failed.map((it) => (
                <li key={it.id} className="text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="font-medium text-slate-800">{it.title}</span>
                      {it.space && <span className="ml-1.5 rounded bg-white px-1 text-[10px] text-slate-500">{it.space}</span>}
                      {it.fail_note && <span className="mt-0.5 block text-xs text-red-600">{it.fail_note}</span>}
                    </span>
                    {canEdit && (
                      <Button size="sm" variant="outline" className="shrink-0"
                        onClick={() => void upsertItem.mutateAsync({ id: it.id, project_id: pid, phase_id: phId, status: 'done' })}>
                        整改完成
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        );
      })()}

      {/* 分组清单 */}
      {GROUPS.map((g) => {
        const list = myItems.filter((i) => i.type === g.type).sort((a, b) => a.sort_order - b.sort_order);
        if (!list.length && g.type !== 'acceptance') return null;
        const undone = list.filter((i) => i.status === 'pending' && i.required).length;
        return (
          <Card key={g.type}>
            <CardHeader
              title={<span>{label(CHECKLIST_TYPE, g.type)}{undone > 0 && <span className="ml-1.5 rounded-full bg-primary-50 px-1.5 py-0.5 text-[11px] font-normal text-primary-700">{undone} 项未完成</span>}</span>}
              extra={canEdit && (
                <button className="text-slate-300 hover:text-primary-600"
                  onClick={() => { setForm({ title: '', detail: '', type: g.type, required: true, space: '' }); setEditItem('new'); }}>
                  <Plus size={16} />
                </button>
              )} />
            {list.length === 0 ? (
              <p className="text-xs text-slate-300">{g.hint}{canEdit && '，点 + 添加'}</p>
            ) : (
              <ul className="space-y-0.5">
                {list.map((it) => (
                  <li key={it.id} className="group flex items-start gap-2.5 rounded-lg py-1.5 transition-colors hover:bg-slate-50/70">
                    {canEdit ? (
                      <button className="mt-0.5 shrink-0" title={g.checkable ? '点击：未验 → 通过 → 取消' : '点击标记完成'}
                        onClick={() => g.checkable ? void cycleAcceptance(it) : void upsertItem.mutateAsync({ id: it.id, project_id: pid, phase_id: phId, status: it.status === 'done' ? 'pending' : 'done' })}>
                        <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border text-[11px] transition-colors',
                          it.status === 'done' ? 'border-emerald-600 bg-emerald-600 text-white'
                            : it.status === 'failed' ? 'border-red-500 bg-red-500 text-white'
                              : it.status === 'skipped' ? 'border-slate-300 bg-slate-100 text-slate-400'
                                : 'border-slate-300 hover:border-primary-500')}>
                          {it.status === 'done' ? '✓' : it.status === 'failed' ? '!' : it.status === 'skipped' ? '–' : ''}
                        </span>
                      </button>
                    ) : (
                      <span className={cn('mt-0.5 h-5 w-5 shrink-0 rounded-full border text-center text-[11px] leading-5',
                        it.status === 'done' ? 'border-emerald-600 bg-emerald-600 text-white'
                          : it.status === 'failed' ? 'border-red-500 bg-red-500 text-white' : 'border-slate-300')}>
                        {it.status === 'done' ? '✓' : it.status === 'failed' ? '!' : ''}
                      </span>
                    )}

                    <span className="min-w-0 flex-1 text-sm">
                      <span className={cn(it.status !== 'pending' && it.status !== 'failed' && 'text-slate-400 line-through decoration-slate-300')}>
                        {it.title}
                        {it.space && <span className="ml-1.5 align-middle rounded bg-slate-100 px-1 text-[10px] font-normal text-slate-500 no-underline">{it.space}</span>}
                        {it.required && it.status === 'pending' && <span className="ml-1 align-middle text-[10px] text-red-400">必做</span>}
                      </span>
                      {it.detail && <span className="block text-xs text-slate-400">{it.detail}</span>}
                      {it.fixed_at && (
                        <span className="block text-[11px] text-emerald-600">
                          整改完成于 {new Date(it.fixed_at).toLocaleDateString('zh-CN')}
                        </span>
                      )}
                    </span>

                    {canEdit && g.checkable && it.status === 'pending' && (
                      <button className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-red-500 opacity-0 transition-opacity hover:bg-red-50 group-hover:opacity-100"
                        onClick={() => { setFailFor(it); setFailNote(''); }}>
                        不合格
                      </button>
                    )}
                    {canEdit && (
                      <span className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button className="text-slate-300 hover:text-slate-600"
                          onClick={() => { setForm({ title: it.title, detail: it.detail ?? '', type: it.type, required: it.required, space: it.space ?? '' }); setEditItem(it); }}>
                          <Pencil size={13} />
                        </button>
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
            const name = await promptDialog('把本阶段存为「我的模板」，模板名称：', { title: '另存为我的模板', value: phase.name, placeholder: '模板名称' });
            if (!name) return;
            try { await saveTpl.mutateAsync({ phaseId: phId, name }); void alertDialog('已保存到我的模板'); }
            catch (e) { void alertDialog(friendlyError(e)); }
          }}>
          <FileDown size={15} /> 另存为我的模板
        </Button>
      )}

      {/* 清单项编辑 */}
      <Dialog open={!!editItem} onOpenChange={(v) => !v && setEditItem(null)} title={editItem === 'new' ? '添加条目' : '编辑条目'}>
        <div className="space-y-3">
          <Field label="标题"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus /></Field>
          <Field label="说明（选填）"><Textarea value={form.detail} onChange={(e) => setForm({ ...form, detail: e.target.value })} /></Field>
          {editItem === 'new' && (
            <Field label="类型">
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as ChecklistItem['type'] })}>
                {Object.entries(CHECKLIST_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
          )}
          <SpaceInput value={form.space} onChange={(v) => setForm({ ...form, space: v })} compact />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.required} onChange={(e) => setForm({ ...form, required: e.target.checked })} /> 必做项（未完成会进入待办与风险统计）
          </label>
          <Button className="w-full" onClick={saveItem} disabled={upsertItem.isPending}>保存</Button>
        </div>
      </Dialog>

      {/* 不合格整改说明 */}
      <Dialog open={!!failFor} onOpenChange={(v) => !v && setFailFor(null)} title={`标记不合格：${failFor?.title ?? ''}`}>
        <div className="space-y-3">
          <p className="text-xs text-slate-500">写清楚哪里不行、要求怎么改。这条会进入「待整改」和仪表盘风险区，直到施工方改完你点「整改完成」。</p>
          <Textarea value={failNote} onChange={(e) => setFailNote(e.target.value)}
            placeholder="如：主卫门槛石未做挡水，淋浴区地漏处积水 3mm，要求拆开重铺并复测坡度" autoFocus />
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setFailFor(null)}>取消</Button>
            <Button className="flex-1" variant="danger" onClick={() => void submitFail()}>确认不合格</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}