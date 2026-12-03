import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Plus, GripVertical } from 'lucide-react';
import { usePhases, useUpsertPhase, useDeletePhase } from '@/hooks/queries';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { ProgressBar, PageHeader, EmptyState, Skeleton } from '@/components/ui/misc';
import { humanDate } from '@/lib/dates';
import { fmtDate } from '@/lib/dates';
import { label, PHASE_STATUS } from '@/lib/dict';
import { friendlyError } from '@/lib/utils';
import type { PhaseRow } from '@/types';

/** 阶段总览（计划书 3.2）：卡片列表 + 新增/编辑/删除 */
export default function PhasesPage() {
  const { pid = '' } = useParams();
  const nav = useNavigate();
  const { data: phases, isLoading } = usePhases(pid || null);
  const upsert = useUpsertPhase();
  const del = useDeletePhase();
  const [editing, setEditing] = useState<PhaseRow | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', planned_duration_days: '', weight: '' });
  const [err, setErr] = useState('');

  async function save() {
    if (!form.name.trim()) { setErr('请填写阶段名称'); return; }
    setErr('');
    try {
      if (editing === 'new') {
        await upsert.mutateAsync({
          project_id: pid, name: form.name.trim(),
          planned_duration_days: form.planned_duration_days ? Number(form.planned_duration_days) : 10,
          weight: form.weight ? Number(form.weight) : 10,
          sort_order: (phases?.length ?? 0) + 1,
        });
      } else if (editing) {
        await upsert.mutateAsync({
          id: editing.id, project_id: pid, name: form.name.trim(),
          planned_duration_days: form.planned_duration_days ? Number(form.planned_duration_days) : null,
          weight: form.weight ? Number(form.weight) : editing.weight,
        });
      }
      setEditing(null);
    } catch (e) { setErr(friendlyError(e)); }
  }

  return (
    <div>
      <PageHeader title="阶段总览" extra={<Button size="icon" onClick={() => { setEditing('new'); setForm({ name: '', planned_duration_days: '10', weight: '10' }); }}><Plus size={18} /></Button>} />

      {isLoading ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>
        : !phases?.length ? (
        <EmptyState title="还没有阶段" hint="去「项目设置」套用模板，或点右上角 + 手动添加" action={<Button variant="outline" onClick={() => nav(`/p/${pid}/settings`)}>项目设置</Button>} />
      ) : (
        <div className="space-y-3">
          {phases.map((p) => (
            <Card key={p.id} className="cursor-pointer transition-shadow hover:shadow-md" onClick={() => nav(`/p/${pid}/phases/${p.id}`)}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <GripVertical size={14} className="shrink-0 text-slate-200" />
                  <span className="truncate font-semibold">{p.name}</span>
                  <Badge code={p.is_delayed ? 'delayed' : p.status} text={p.is_delayed ? '延期' : label(PHASE_STATUS, p.status)} />
                </div>
                <span className="shrink-0 text-sm text-slate-500">{p.progress}%</span>
              </div>
              <ProgressBar value={p.progress} tone={p.is_delayed ? 'bg-red-400' : undefined} />
              <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
                <span>
                  {p.actual_start_date ? `实际开工 ${fmtDate(p.actual_start_date)}` : p.planned_start_date ? `计划 ${fmtDate(p.planned_start_date)}` : '未定开工日'}
                  {p.planned_duration_days && <> · 工期 {p.planned_duration_days} 天</>}
                  {p.planned_end_date && <> · 完工约 {humanDate(p.planned_end_date)}</>}
                </span>
                <button className="text-slate-300 hover:text-red-400" onClick={(e) => {
                  e.stopPropagation();
                  if (confirm(`删除阶段「${p.name}」？其明细、支出关联、图纸将一并删除`)) void del.mutateAsync({ id: p.id, projectId: pid });
                }}>删除</button>
              </div>
              {(p.self_purchase_pending_count > 0 || p.acceptance_pending_count > 0) && (
                <div className="mt-2 flex gap-2 text-[11px]">
                  {p.self_purchase_pending_count > 0 && <span className="rounded-full bg-primary-50 px-2 py-0.5 text-primary-700">采购待办 {p.self_purchase_pending_count}</span>}
                  {p.acceptance_pending_count > 0 && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-700">验收未完成 {p.acceptance_pending_count}</span>}
                </div>
              )}
              <button className="mt-2 text-xs text-primary-600" onClick={(e) => {
                e.stopPropagation(); setEditing(p);
                setForm({ name: p.name, planned_duration_days: String(p.planned_duration_days ?? ''), weight: String(p.weight) });
              }}>编辑基础信息</button>
            </Card>
          ))}
        </div>
      )}

      <Sheet open={!!editing} onOpenChange={(v) => !v && setEditing(null)} title={editing === 'new' ? '新增阶段' : '编辑阶段'}>
        <div className="space-y-4">
          <Field label="阶段名称"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：软装搭配" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="预计工期（天）"><Input type="number" min={1} value={form.planned_duration_days} onChange={(e) => setForm({ ...form, planned_duration_days: e.target.value })} /></Field>
            <Field label="权重（占总进度）"><Input type="number" min={0} value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} /></Field>
          </div>
          {err && <p className="text-sm text-red-500">{err}</p>}
          <Button className="w-full" onClick={save} disabled={upsert.isPending}>保存</Button>
        </div>
      </Sheet>
    </div>
  );
}