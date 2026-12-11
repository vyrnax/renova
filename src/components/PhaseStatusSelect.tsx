import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Wrench } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { isMock, mockChecklist, mockMaterials } from '@/lib/mock';
import { usePhases, useUpsertPhase, useUpdateProject } from '@/hooks/queries';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { DateInput, Field } from '@/components/ui/input';
import { PHASE_STATUS, label } from '@/lib/dict';
import { today, fmtDate } from '@/lib/dates';
import { friendlyError, cn } from '@/lib/utils';
import type { PhaseRow, ProjectRow } from '@/types';

/** 可手动选择的状态：延期由 sync_phase_delayed 自动打；暂停（需求26）已从用户可选状态移除，
 *  挂起用「停用」开关，超期自然进「延期」 */
const PICKABLE = Object.entries(PHASE_STATUS).filter(([k]) => k !== 'delayed' && k !== 'paused');

/** phase_blockers 返回行 */
interface Blocker { kind: string; item_id: string; title: string; hint: string; blocking: boolean }

const KIND_LABEL: Record<string, string> = {
  rework: '待整改', acceptance: '验收/前置', purchase: '采购未走完', pending_owner: '归属待定',
};

/**
 * 阶段状态流转控件（需求20/24/26/28 的唯一入口）。
 *
 * 规则全部集中在这里，卡片和方案页共用，不会出现两处口径不一致：
 * - 进「进行中/已完成」必须有实际开工日，缺了就在同一个弹窗里补；
 * - 打「已完成」先查拦路项：待整改与必做验收硬拦（不能跳过），
 *   采购类只提醒（可能确实不买了），给「仍要完成」；
 * - 项目实际开工日：第一个进入施工的阶段触发补录；
 * - 项目实际完工日：最后一个启用阶段完成时触发补录。
 * 补录都是二选一——默认「就用今天」（即本次操作日），也可以自己挑。
 */
export function PhaseStatusSelect({ phase, project, className }: {
  phase: PhaseRow;
  /** 传项目行用于实际开工/完工日联动；不传则内部按 pid 查 */
  project?: ProjectRow | null;
  className?: string;
}) {
  const nav = useNavigate();
  const upsert = useUpsertPhase();
  const updateProject = useUpdateProject();
  const { data: phases } = usePhases(phase.project_id);
  const own = project ?? null;

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  /** 拦路项弹窗（需求24） */
  const [blockers, setBlockers] = useState<Blocker[] | null>(null);
  /** 补录弹窗：状态 + 需要一起写的日期 */
  const [ask, setAsk] = useState<{
    next: string;
    phaseStart?: string;
    projStart?: string;
    projEnd?: string;
    softOnly?: Blocker[];
  } | null>(null);
  const [dates, setDates] = useState<{ phaseStart: string; projStart: string; projEnd: string }>({
    phaseStart: today(), projStart: today(), projEnd: today(),
  });

  const proj = own;

  /** 拦路项：真实库走 RPC（口径唯一），mock 预览用本地数据现算同一套规则 */
  async function fetchBlockers(): Promise<Blocker[]> {
    if (isMock()) {
      const items = mockChecklist.filter((c) => c.phase_id === phase.id);
      const mats = mockMaterials.filter((m) => m.phase_id === phase.id && m.is_active);
      const out: Blocker[] = [];
      items.filter((c) => c.status === 'failed').forEach((c) =>
        out.push({ kind: 'rework', item_id: c.id, title: c.title, hint: c.fail_note || '验收不合格，待整改', blocking: true }));
      items.filter((c) => (c.type === 'acceptance' || c.type === 'precondition') && c.status === 'pending').forEach((c) =>
        out.push({ kind: 'acceptance', item_id: c.id, title: c.title, hint: c.type === 'precondition' ? '前置条件未满足' : '验收项未验', blocking: c.required }));
      mats.filter((m) => m.procurement_type === 'self' && (m.procurement_status === 'to_select' || m.procurement_status === 'selected')).forEach((m) =>
        out.push({ kind: 'purchase', item_id: m.id, title: m.name, hint: m.procurement_status === 'to_select' ? '还没选定' : '已选定未下单', blocking: false }));
      mats.filter((m) => m.procurement_type === 'pending').forEach((m) =>
        out.push({ kind: 'pending_owner', item_id: m.id, title: m.name, hint: '还没决定由谁提供', blocking: false }));
      return out;
    }
    const { data, error } = await supabase.rpc('phase_blockers', { p_phase: phase.id });
    if (error) throw error;
    return (data ?? []) as Blocker[];
  }

  async function onChange(next: string) {
    if (next === phase.status || busy) return;
    setErr('');

    // 需求24：打已完成之前先查拦路项
    if (next === 'completed') {
      setBusy(true);
      try {
        const rows = await fetchBlockers();
        const hard = rows.filter((r) => r.blocking);
        if (hard.length) { setBlockers(rows); setBusy(false); return; }
        if (rows.length) {
          // 只剩采购类：提醒但放行
          openAsk(next, rows);
          setBusy(false);
          return;
        }
      } catch (e) {
        setErr(friendlyError(e));
        setBusy(false);
        return;
      }
      setBusy(false);
    }

    openAsk(next);
  }

  /** 组装需要补录的日期，一次弹窗问完 */
  function openAsk(next: string, softOnly?: Blocker[]) {
    const needPhaseStart = (next === 'in_progress' || next === 'completed') && !phase.actual_start_date;
    // 需求28：第一个进入施工的阶段 -> 项目实际开工日
    const needProjStart = (next === 'in_progress' || next === 'completed') && !proj?.actual_start_date;
    // 需求28：最后一个启用阶段完成 -> 项目实际完工日
    const others = (phases ?? []).filter((p) => p.is_active && p.id !== phase.id);
    const isLast = next === 'completed' && others.every((p) => p.status === 'completed');
    const needProjEnd = isLast && !proj?.actual_end_date;

    if (!needPhaseStart && !needProjStart && !needProjEnd && !softOnly?.length) {
      void commit({ status: next });
      return;
    }
    setDates({ phaseStart: today(), projStart: today(), projEnd: today() });
    setAsk({
      next,
      phaseStart: needPhaseStart ? today() : undefined,
      projStart: needProjStart ? today() : undefined,
      projEnd: needProjEnd ? today() : undefined,
      softOnly,
    });
  }

  async function commit(patch: Record<string, unknown>, projectPatch?: Record<string, unknown>) {
    setErr('');
    setBusy(true);
    try {
      await upsert.mutateAsync({ id: phase.id, project_id: phase.project_id, ...patch });
      if (projectPatch && proj) await updateProject.mutateAsync({ id: proj.id, patch: projectPatch });
      setAsk(null);
      setBlockers(null);
    } catch (e) { setErr(friendlyError(e)); }
    setBusy(false);
  }

  /** 弹窗确认：把补录的日期和状态一次性写下去 */
  function submitAsk() {
    if (!ask) return;
    const patch: Record<string, unknown> = { status: ask.next };
    if (ask.phaseStart) patch.actual_start_date = dates.phaseStart;
    const ppatch: Record<string, unknown> = {};
    if (ask.projStart) ppatch.actual_start_date = dates.projStart;
    if (ask.projEnd) ppatch.actual_end_date = dates.projEnd;
    void commit(patch, Object.keys(ppatch).length ? ppatch : undefined);
  }

  const hard = (blockers ?? []).filter((b) => b.blocking);
  const soft = (blockers ?? []).filter((b) => !b.blocking);

  return (
    <span className={cn('inline-flex flex-col gap-1', className)} onClick={(e) => e.stopPropagation()}>
      <select
        value={phase.status}
        onChange={(e) => void onChange(e.target.value)}
        disabled={upsert.isPending || busy}
        className={cn(
          'cursor-pointer appearance-none rounded-lg border bg-white py-1 pl-2.5 pr-7 text-xs font-medium transition-colors disabled:opacity-50',
          'bg-[url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%2378716c%22 stroke-width=%222%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E")] bg-[position:right_0.4rem_center] bg-no-repeat',
          phase.status === 'delayed' ? 'border-red-200 text-red-600' : 'border-slate-200 text-slate-700 hover:border-slate-300',
        )}>
        {/* 延期是系统自动态，只占位展示，不可手动选 */}
        {phase.status === 'delayed' && <option value="delayed" disabled>延期</option>}
        {PICKABLE.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>

      {/* ---- 需求24：拦路项弹窗 ---- */}
      <Dialog open={!!blockers} onClose={() => setBlockers(null)}
        title={hard.length ? '还有未完成的事项' : '采购还没走完'} size="md"
        footer={(
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setBlockers(null)}>知道了</Button>
            <Button className="flex-1" variant={hard.length ? undefined : 'danger'}
              onClick={() => { setBlockers(null); nav(`/p/${phase.project_id}/phases/${phase.id}?tab=plan`); }}>
              {hard.length ? '去处理事项' : '仍要标记完成'}
            </Button>
          </div>
        )}>
        <div className="space-y-3 text-sm">
          {hard.length > 0 && (
            <p className="text-xs leading-5 text-slate-500">
              阶段要标记「已完成」，下面这些必须先处理完——它们是这阶段真正欠着的账。
            </p>
          )}
          {!!hard.length && (
            <ul className="space-y-1.5">
              {hard.slice(0, 8).map((b) => (
                <li key={b.item_id} className="flex items-start gap-2 rounded-lg bg-red-50 px-2.5 py-2">
                  {b.kind === 'rework' ? <Wrench size={13} className="mt-0.5 shrink-0 text-red-600" /> : <AlertTriangle size={13} className="mt-0.5 shrink-0 text-red-600" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-stone-800">{b.title}</span>
                    <span className="block text-xs text-red-600">{KIND_LABEL[b.kind]} · {b.hint}</span>
                  </span>
                </li>
              ))}
              {hard.length > 8 && <li className="text-xs text-slate-400">…共 {hard.length} 项</li>}
            </ul>
          )}
          {soft.length > 0 && (
            <div>
              <p className="mb-1 text-xs text-slate-400">{hard.length ? '另外：' : ''}以下采购还没走完，不影响标记完成（可能确实不买了）</p>
              <ul className="space-y-1">
                {soft.slice(0, 6).map((b) => (
                  <li key={b.item_id} className="flex items-baseline gap-2 text-xs text-slate-500">
                    <span className="truncate">{b.title}</span>
                    <span className="shrink-0 text-slate-300">{KIND_LABEL[b.kind]} · {b.hint}</span>
                  </li>
                ))}
                {soft.length > 6 && <li className="text-xs text-slate-400">…共 {soft.length} 项</li>}
              </ul>
            </div>
          )}
          {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{err}</p>}
        </div>
      </Dialog>

      {/* ---- 需求20/28：状态 + 日期一次性补录 ---- */}
      <Dialog open={!!ask} onClose={() => setAsk(null)}
        title={`改为「${ask ? label(PHASE_STATUS, ask.next) : ''}」`} size="md"
        footer={(
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setAsk(null)}>取消</Button>
            <Button className="flex-1" disabled={busy} onClick={submitAsk}>保存</Button>
          </div>
        )}>
        <div className="space-y-4 text-sm">
          {!!ask?.softOnly?.length && (
            <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
              还有 {ask.softOnly.length} 项采购没走完（{ask.softOnly.slice(0, 3).map((b) => b.title).join('、')}{ask.softOnly.length > 3 && '…'}）。
              确认这阶段确实收口了？
            </div>
          )}
          {ask?.phaseStart && (
            <Field label="阶段实际开工日期">
              <DateInput value={dates.phaseStart} onChange={(e) => setDates((d) => ({ ...d, phaseStart: e.target.value }))} />
            </Field>
          )}
          {ask?.projStart && (
            <Field label="项目实际开工日期">
              <p className="text-xs leading-5 text-slate-500">这是本项目第一个进场的阶段，顺手把整体开工日也定下来。</p>
              <DateInput value={dates.projStart} onChange={(e) => setDates((d) => ({ ...d, projStart: e.target.value }))} />
            </Field>
          )}
          {ask?.projEnd && (
            <Field label="项目实际完工日期">
              <p className="text-xs leading-5 text-slate-500">最后一个启用阶段收口了，记一下整体完工日。</p>
              <DateInput value={dates.projEnd} onChange={(e) => setDates((d) => ({ ...d, projEnd: e.target.value }))} />
            </Field>
          )}
          <p className="text-xs text-slate-400">
            默认「{fmtDate(today())}」就是本次操作当天，直接保存即可；实际补的日期改一下就行。
          </p>
          {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{err}</p>}
        </div>
      </Dialog>
    </span>
  );
}
