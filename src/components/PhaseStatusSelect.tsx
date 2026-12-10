import { useState } from 'react';
import { useUpsertPhase } from '@/hooks/queries';
import { Sheet } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { DateInput, Field } from '@/components/ui/input';
import { PHASE_STATUS, label } from '@/lib/dict';
import { today } from '@/lib/dates';
import { friendlyError } from '@/lib/utils';
import { cn } from '@/lib/utils';
import type { PhaseRow } from '@/types';

/** 可手动选择的状态：delayed 是视图算出来的，不该出现在选项里 */
const PICKABLE = Object.entries(PHASE_STATUS).filter(([k]) => k !== 'delayed');

/**
 * 阶段状态流转控件（需求20）。
 *
 * 联动规则：进入「进行中」或「已完成」必须先有实际开工日期——
 * 没有就先弹框补日期，选完连同状态一次性保存；取消则状态回退原值。
 * 卡片（阶段总览）和方案页共用这一个组件，两处口径不会漂移。
 */
export function PhaseStatusSelect({ phase, className }: { phase: PhaseRow; className?: string }) {
  const upsert = useUpsertPhase();
  const [picking, setPicking] = useState<{ next: string } | null>(null);
  const [date, setDate] = useState(today());
  const [err, setErr] = useState('');

  function onChange(next: string) {
    if (next === phase.status) return;
    if ((next === 'in_progress' || next === 'completed') && !phase.actual_start_date) {
      setErr('');
      setDate(today());
      setPicking({ next });
      return;
    }
    void commit({ status: next });
  }

  async function commit(patch: Record<string, unknown>) {
    setErr('');
    try {
      await upsert.mutateAsync({ id: phase.id, project_id: phase.project_id, ...patch });
      setPicking(null);
    } catch (e) { setErr(friendlyError(e)); }
  }

  return (
    <span className={cn('inline-flex flex-col gap-1', className)} onClick={(e) => e.stopPropagation()}>
      <select
        value={phase.is_delayed && phase.status !== 'completed' ? 'delayed' : phase.status}
        onChange={(e) => onChange(e.target.value)}
        disabled={upsert.isPending}
        className={cn(
          'cursor-pointer appearance-none rounded-lg border bg-white py-1 pl-2.5 pr-7 text-xs font-medium transition-colors disabled:opacity-50',
          'bg-[url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%2378716c%22 stroke-width=%222%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E")] bg-[position:right_0.4rem_center] bg-no-repeat',
          phase.is_delayed ? 'border-red-200 text-red-600' : 'border-slate-200 text-slate-700 hover:border-slate-300',
        )}>
        {/* 延期是系统判定态，占位展示但不可选 */}
        {phase.is_delayed && <option value="delayed" disabled>延期</option>}
        {PICKABLE.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>

      <Sheet open={!!picking} onOpenChange={(v) => !v && setPicking(null)}
        title={`改为「${picking ? label(PHASE_STATUS, picking.next) : ''}」需要实际开工日期`}>
        <div className="space-y-4">
          <p className="text-xs leading-5 text-slate-500">
            进度和实际工期都从实际开工日算起，所以这一步不能跳过。
            {picking?.next === 'completed' && '完工日期将自动记为今天，之后可在方案页修正。'}
          </p>
          <Field label="实际开工日期"><DateInput value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{err}</p>}
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setPicking(null)}>取消</Button>
            <Button className="flex-1" disabled={upsert.isPending || !date}
              onClick={() => void commit({ status: picking!.next, actual_start_date: date })}>
              保存
            </Button>
          </div>
        </div>
      </Sheet>
    </span>
  );
}
