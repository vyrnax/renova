import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Plus, Trash2, Pencil } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { usePhases, useUpsertPhase, useDeletePhase, useAllTemplates, useInvalidate } from '@/hooks/queries';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { ProgressBar, PageHeader, EmptyState, Skeleton } from '@/components/ui/misc';
import { humanDate, fmtDate } from '@/lib/dates';
import { label, PHASE_STATUS } from '@/lib/dict';
import { friendlyError, cn } from '@/lib/utils';
import type { PhaseRow } from '@/types';

/**
 * 阶段总览。
 *
 * 三条口径：
 * 1. 阶段只能从模板生成，不给自由命名——阶段名要和权重、模板自带的验收项
 *    对上，随便写个名字会让后面的数据没有落点；要自定义请先去「阶段模板」建。
 * 2. 每个阶段带"启用"开关。关掉不等于删除：数据都留着，但从总进度、预算、
 *    待办、风险里整个摘出去（口径在数据库视图与 get_dashboard 里统一实现）。
 * 3. 列表按 启用 -> sort_order -> 关闭 排列，关掉的沉底，
 *    这样"当前在干什么"永远在屏幕最上面。
 */
export default function PhasesPage() {
  const { pid = '' } = useParams();
  const nav = useNavigate();
  const { data: phases, isLoading } = usePhases(pid || null);
  const { data: templates } = useAllTemplates();
  const upsert = useUpsertPhase();
  const del = useDeletePhase();
  const inv = useInvalidate();
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<PhaseRow | null>(null);
  const [form, setForm] = useState({ name: '', planned_duration_days: '', weight: '' });
  const [err, setErr] = useState('');

  const ordered = useMemo(
    () => [...(phases ?? [])].sort(
      (a, b) => Number(b.is_active) - Number(a.is_active) || a.sort_order - b.sort_order,
    ),
    [phases],
  );
  /** 已套过的模板名：置灰防止同一阶段被重复生成 */
  const usedNames = useMemo(() => new Set((phases ?? []).map((p) => p.name)), [phases]);

  async function applyTemplate(id: string) {
    setErr('');
    try {
      const { error } = await supabase.rpc('instantiate_templates', { p_project: pid, p_template_ids: [id] });
      if (error) throw error;
      setPicking(false);
      inv(pid);
    } catch (e) { setErr(friendlyError(e)); }
  }

  async function toggle(p: PhaseRow) {
    setErr('');
    try {
      await upsert.mutateAsync({ id: p.id, project_id: pid, is_active: !p.is_active });
    } catch (e) { setErr(friendlyError(e)); }
  }

  async function save() {
    if (!form.name.trim()) { setErr('请填写阶段名称'); return; }
    setErr('');
    try {
      if (editing) {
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
      <PageHeader
        title="阶段总览"
        extra={<Button size="icon" onClick={() => { setPicking(true); setErr(''); }}><Plus size={18} /></Button>} />

      {err && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{err}</p>}

      {isLoading ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>
        : !ordered.length ? (
        <EmptyState title="还没有阶段" hint="点右上角 + 从模板生成，或去「项目设置」一次套用多个"
          action={<Button variant="outline" onClick={() => setPicking(true)}>选择阶段模板</Button>} />
      ) : (
        <div className="space-y-3">
          {ordered.map((p) => (
            <Card key={p.id}
              className={cn('transition-shadow', p.is_active && 'cursor-pointer hover:shadow-md',
                !p.is_active && 'bg-surface-secondary/60')}>
              {/* 标题行：整行可点进详情；开关放最右，拇指好够 */}
              <div className="flex items-center gap-2">
                <button className="min-w-0 flex-1 text-left" onClick={() => nav(`/p/${pid}/phases/${p.id}`)}>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cn('truncate font-semibold', !p.is_active && 'text-slate-400')}>{p.name}</span>
                    {p.is_active
                      ? <Badge code={p.is_delayed ? 'delayed' : p.status} text={p.is_delayed ? '延期' : label(PHASE_STATUS, p.status)} />
                      : <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] text-slate-500">已停用</span>}
                  </div>
                </button>
                <span className="shrink-0 text-sm text-slate-500 tabular-nums">{p.is_active ? `${p.progress}%` : '—'}</span>
                <SwitchPhase active={p.is_active} busy={upsert.isPending} onToggle={() => void toggle(p)} />
              </div>

              {/* 关闭的阶段只留标题：日期/工期/待办这些数字已经不参与统计，摊开只会误导 */}
              {p.is_active && (
                <>
                  <div className="mt-2"><ProgressBar value={p.progress} tone={p.is_delayed ? 'bg-red-400' : undefined} /></div>
                  <div className="mt-2 text-xs text-slate-400">
                    {p.actual_start_date ? `实际开工 ${fmtDate(p.actual_start_date)}` : p.planned_start_date ? `计划 ${fmtDate(p.planned_start_date)}` : '未定开工日'}
                    {p.planned_duration_days && <> · 工期 {p.planned_duration_days} 天</>}
                    {p.planned_end_date && <> · 完工约 {humanDate(p.planned_end_date)}</>}
                  </div>
                  {(p.self_purchase_pending_count > 0 || p.acceptance_pending_count > 0) && (
                    <div className="mt-2 flex gap-2 text-[11px]">
                      {p.self_purchase_pending_count > 0 && <span className="rounded-full bg-primary-50 px-2 py-0.5 text-primary-700">采购待办 {p.self_purchase_pending_count}</span>}
                      {p.acceptance_pending_count > 0 && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-700">验收未完成 {p.acceptance_pending_count}</span>}
                    </div>
                  )}
                </>
              )}

              {/* 操作区：编辑与删除并排，都是图标按钮，位置和开关一样靠右，好点也好认 */}
              <div className="mt-2 flex items-center justify-end gap-1 border-t border-slate-100 pt-2">
                <button className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                  title="编辑基础信息"
                  onClick={() => { setEditing(p); setErr(''); setForm({ name: p.name, planned_duration_days: String(p.planned_duration_days ?? ''), weight: String(p.weight) }); }}>
                  <Pencil size={13} />编辑
                </button>
                <button className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500"
                  title="删除阶段"
                  onClick={() => {
                    if (!confirm(`删除阶段「${p.name}」？其明细、支出关联、图纸将一并删除`)) return;
                    void del.mutateAsync({ id: p.id, projectId: pid });
                  }}>
                  <Trash2 size={13} />删除
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* 新增 = 选模板 */}
      <Sheet open={picking} onOpenChange={setPicking} title="选择阶段模板">
        <div className="space-y-2">
          <p className="mb-3 text-xs leading-5 text-slate-500">
            阶段从模板生成，自带的工期、权重和验收项会一并带过来。
            需要自定义内容，先去「阶段模板」页新建自己的模板。
          </p>
          {(templates ?? []).map((t) => {
            const used = usedNames.has(t.name);
            return (
              <button key={t.id} disabled={used}
                className={cn('w-full rounded-xl border px-3 py-2.5 text-left transition-colors',
                  used ? 'cursor-not-allowed border-slate-100 bg-slate-50 opacity-60'
                       : 'border-slate-200 bg-white hover:border-primary-500 hover:bg-primary-50/40')}
                onClick={() => void applyTemplate(t.id)}>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{t.name}</span>
                  <span className="text-[11px] text-slate-400">约 {t.default_duration_days ?? '-'} 天 · 权重 {t.default_weight ?? '-'}</span>
                  {used && <span className="ml-auto shrink-0 text-[11px] text-slate-400">已添加</span>}
                </div>
                {t.description && <p className="mt-0.5 text-xs leading-5 text-slate-500">{t.description}</p>}
              </button>
            );
          })}
        </div>
      </Sheet>

      <Sheet open={!!editing} onOpenChange={(v) => !v && setEditing(null)} title="编辑阶段">
        <div className="space-y-4">
          <Field label="阶段名称"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="预计工期（天）"><Input type="number" min={1} value={form.planned_duration_days} onChange={(e) => setForm({ ...form, planned_duration_days: e.target.value })} /></Field>
            <Field label="权重（占总进度）"><Input type="number" min={0} value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} /></Field>
          </div>
          <p className="text-xs leading-5 text-slate-400">权重决定这个阶段在总进度里占多大比重。停用的阶段不计入总进度、预算和待办。</p>
          <Button className="w-full" onClick={save} disabled={upsert.isPending}>保存</Button>
        </div>
      </Sheet>
    </div>
  );
}

/** 阶段启用开关：用原生 checkbox + aria，避免引入额外依赖 */
function SwitchPhase({ active, busy, onToggle }: { active: boolean; busy: boolean; onToggle: () => void }) {
  return (
    <button role="switch" aria-checked={active} aria-label={active ? '停用该阶段' : '重新启用该阶段'}
      title={active ? '停用：从进度与预算统计中摘出（不同于状态里的"暂停"，那个照样计入）' : '启用：重新计入统计'}
      disabled={busy}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-50',
        active ? 'bg-stone-900' : 'bg-slate-300')}>
      <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all',
        active ? 'left-[1.125rem]' : 'left-0.5')} />
    </button>
  );
}
