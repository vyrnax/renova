import { useState } from 'react';
import { Link, useNavigate, useParams, useOutletContext } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, CircleAlert, PauseCircle } from 'lucide-react';
import { useDashboard } from '@/hooks/queries';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ProgressBar, Segmented, Skeleton } from '@/components/ui/misc';
import { DonutChart } from '@/components/charts/DonutChart';
import { PhaseGantt } from '@/components/charts/PhaseGantt';
import { fmtMoney } from '@/lib/format';
import { fmtDate, humanDate } from '@/lib/dates';
import { cn } from '@/lib/utils';
import type { ProjectRow } from '@/types';

/**
 * 仪表盘（需求15重构）：
 * 第一块 = 项目总体（介绍 / 周期 / 总预算 vs 实际 / 总进度 + 支出构成环）；
 * 第二块 = 当前所处阶段（预计/实际开工、预计完成、阶段预算 vs 支出、本阶段待办与风险）；
 * 待办 / 预算 / 风险都强制标注阶段归属，让读者知道数据挂在哪一段。
 */
export default function DashboardPage() {
  const { pid = '' } = useParams();
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const nav = useNavigate();
  const { data, isLoading } = useDashboard(pid || null);
  /** 预算构成卡的统计维度（需求14） */
  const [dim, setDim] = useState<'category' | 'phase'>('category');

  if (isLoading || !data) {
    return <div className="grid gap-4 lg:grid-cols-12"><Skeleton className="h-44 lg:col-span-12" /><Skeleton className="h-72 lg:col-span-7" /><Skeleton className="h-72 lg:col-span-5" /></div>;
  }

  const b = data.budget;
  const spent = Number(b.actual);
  const budget = Number(b.total_budget);
  const committed = Number(b.committed ?? 0);
  const adjustment = Number(b.adjustment ?? 0);
  // 可用余额按"已承诺"扣：下单未付的钱已经退不掉了，不能当没发生
  const remaining = budget - Math.max(committed, spent);
  const usedPct = budget > 0 ? Math.min(100, (Math.max(committed, spent) / budget) * 100) : 0;
  // 「当前阶段」只认启用的：停用的阶段不算在做，不该占住首屏标题位
  const activePhases = data.phases.filter((p) => p.is_active);
  const current = activePhases.find((p) => p.status === 'in_progress') ?? activePhases.find((p) => p.status !== 'completed');
  const delayed = activePhases.filter((p) => p.is_delayed).length;
  const pausedPhases = data.phases.length - activePhases.length;
  const overCats = b.by_category.filter((c) => (c.usage_rate ?? 0) > 100).length;
  const reworks = data.todos.filter((x) => x.kind === 'rework').length;

  // 当前阶段的钱与本阶段的待办 / 风险（需求15：强制绑定阶段）
  const curCost = current ? (b.by_phase.find((r) => r.phase_id === current.id)) : undefined;
  const curTodos = current ? data.todos.filter((t) => t.phase_id === current.id) : [];
  const curRisks = current ? data.risks.filter((r) => r.phase_id === current.id) : [];

  // 预算构成：分类 / 阶段 两个维度共用一套条（字段名归一）
  const dims = dim === 'category'
    ? b.by_category.map((c) => ({ key: c.category_id ?? 'uncat', name: c.category_name, planned: Number(c.planned), actual: Number(c.actual), rate: c.usage_rate, inactive: false }))
    : b.by_phase.filter((r) => r.phase_id !== null).map((r) => ({ key: r.phase_id as string, name: r.phase_name, planned: Number(r.planned), actual: Number(r.actual), rate: r.usage_rate, inactive: r.is_active === false }));

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* ======== 第一块：项目总体 ======== */}
      <Card className="p-5 lg:col-span-12 lg:p-6">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* 左：项目信息 + 资金 + 总进度 */}
          <div className="min-w-0 lg:col-span-7">
            <p className="text-xs tracking-widest text-stone-400 uppercase">项目总览</p>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-2xl font-bold tracking-tight">{data.project.name}</h2>
              <Badge code={data.project.status === 'completed' ? 'done' : 'in_progress'}
                text={data.project.status === 'completed' ? '已完成' : data.project.status === 'planning' ? '筹备中' : '施工中'} />
            </div>
            {/* 周期：合同口径 + 实际口径并排，延期与否不用心算 */}
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-400">
              <span>预计周期 {fmtDate(data.project.start_date)} ~ {fmtDate(data.project.expected_end_date)}</span>
              {data.project.actual_start_date && (
                <span>实际开工 <b className="font-medium text-stone-600">{fmtDate(data.project.actual_start_date)}</b></span>
              )}
              {data.project.actual_end_date && (
                <span>实际完工 <b className="font-medium text-stone-600">{fmtDate(data.project.actual_end_date)}</b></span>
              )}
            </div>
            {project.address && <p className="mt-1 truncate text-xs text-stone-400">{project.address}</p>}

            {/* 资金四栏：预算 -> 承诺 -> 实付 -> 可用 */}
            <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-stone-200 sm:grid-cols-4">
              <Stat label="总预算" value={fmtMoney(budget)} />
              <Stat label="已承诺" value={fmtMoney(committed)} sub="下单未退" />
              <Stat label="已支出" value={fmtMoney(spent)}
                sub={adjustment > 0 ? `含增项 ${fmtMoney(adjustment)}` : undefined} />
              <Stat label="还可用" value={fmtMoney(remaining)}
                tone={remaining < 0 ? 'text-red-600' : undefined}
                sub={remaining < 0 ? '已透支' : `用掉 ${usedPct.toFixed(0)}%`} />
            </div>

            {/* 总进度：需求16 统一用进度条（替换原环形） */}
            <div className="mt-5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-stone-400">总进度{data.total.mode === 'weighted' ? '（按权重）' : '（平均）'}</span>
                <span className="text-sm font-bold tabular-nums">{data.total.total}%</span>
              </div>
              <ProgressBar value={data.total.total} className="mt-1.5 h-2"
                tone={data.total.total >= 100 ? 'bg-teal-600' : undefined} />
              <p className="mt-1.5 text-[11px] text-stone-400">
                共 {data.total.phase_count} 个启用阶段
                {data.total.inactive_phase_count > 0 && ` · ${data.total.inactive_phase_count} 个已停用不计入`}
              </p>
            </div>
          </div>

          {/* 右：支出构成环（需求17：中心总预算，一圈实际支出与剩余） */}
          <div className="lg:col-span-5">
            <DonutChart
              height={210}
              centerLabel="总预算"
              centerValue={fmtMoney(budget)}
              colors={spent > budget ? ['#b91c1c', '#fecaca'] : ['#1c1917', '#e7e5e4', '#f0efed']}
              slices={budget <= 0
                ? [{ name: '已支出', value: spent }]
                : spent >= budget
                  ? [{ name: '支出(超预算)', value: budget }, { name: '超出部分', value: spent - budget }]
                  : [{ name: '已支出', value: spent }, { name: '剩余', value: budget - spent }]}
            />
            <p className="-mt-1 text-center text-[11px] text-stone-400">
              支出占比 {budget > 0 ? ((spent / budget) * 100).toFixed(1) : '-'}%
              {adjustment > 0 && <> · 含增项 <b className="text-red-600">{fmtMoney(adjustment)}</b></>}
            </p>
          </div>
        </div>
      </Card>

      {/* ======== 第二块：当前所处阶段 ======== */}
      <Card className="min-w-0 p-5 lg:col-span-7">
        <CardHeader
          title={<span className="flex items-center gap-1.5">当前阶段{delayed > 0 && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-normal text-red-600">{delayed} 个阶段延期</span>}</span>}
          extra={current && <Link className="flex items-center gap-0.5 text-xs text-stone-400 hover:text-stone-800" to={`/p/${pid}/phases/${current.id}`}>进入<ArrowUpRight size={12} /></Link>}
        />
        {!current ? (
          data.phases.length
            ? <p className="py-4 text-center text-xs text-stone-400">全部阶段已完成，去做一次整体验收吧</p>
            : <p className="py-4 text-center text-xs text-stone-400">还没有阶段，去「阶段」页点 + 从模板添加</p>
        ) : (
          <div className="space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex min-w-0 items-baseline gap-2">
                <Link className="truncate text-base font-semibold hover:text-primary-600" to={`/p/${pid}/phases/${current.id}`}>{current.name}</Link>
                {current.is_delayed && <Badge code="delayed" text={`超期 ${current.days_left !== null && current.days_left < 0 ? -current.days_left : '?'} 天`} />}
                {current.status === 'paused' && <Badge code="paused" text="暂停" />}
              </div>
              <span className="shrink-0 text-sm font-bold tabular-nums">{current.progress}%</span>
            </div>
            <ProgressBar value={current.progress} tone={current.is_delayed ? 'bg-red-400' : current.progress >= 100 ? 'bg-teal-600' : undefined} />
            {/* 三个日期，口径一目了然：未开工的显示「未定」而不是消失 */}
            <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg bg-stone-200">
              <Stat label="预计开始" value={humanDate(current.planned_start_date)} />
              <Stat label="实际开始" value={current.actual_start_date ? fmtDate(current.actual_start_date) : '未开工'} tone={current.actual_start_date ? undefined : 'text-stone-300'} />
              <Stat label="预计完成" value={humanDate(current.planned_end_date)} tone={current.is_delayed ? 'text-red-600' : undefined} />
            </div>
            {/* 阶段预算 vs 支出 */}
            {curCost && (Number(curCost.planned) > 0 || Number(curCost.actual) > 0) && (
              <div>
                <div className="flex items-baseline justify-between text-xs">
                  <span className="text-stone-500">阶段预算 <b className="tabular-nums text-stone-900">{fmtMoney(curCost.planned)}</b></span>
                  <span className={cn('tabular-nums', (curCost.usage_rate ?? 0) > 100 ? 'font-semibold text-red-600' : 'text-stone-400')}>
                    已花 {fmtMoney(curCost.actual)}{curCost.usage_rate != null && ` · ${curCost.usage_rate.toFixed(0)}%`}
                  </span>
                </div>
                <ProgressBar className="mt-1.5" value={Math.min(100, curCost.usage_rate ?? (Number(curCost.planned) > 0 ? (Number(curCost.actual) / Number(curCost.planned)) * 100 : 0))}
                  tone={(curCost.usage_rate ?? 0) > 100 ? 'bg-red-500' : undefined} />
              </div>
            )}
            {/* 本阶段待办与风险 */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg bg-stone-50 p-3">
                <p className="mb-1.5 text-[11px] font-medium tracking-wide text-stone-500">本阶段待办 · {curTodos.length}</p>
                {curTodos.length === 0 ? <p className="text-xs text-stone-300">暂无待办</p> : (
                  <ul className="space-y-1">
                    {curTodos.slice(0, 4).map((t) => (
                      <li key={t.kind + t.id}>
                        <button className="flex w-full items-center gap-1.5 text-left text-xs text-stone-600 hover:text-stone-900"
                          onClick={() => nav(`/p/${pid}/phases/${current.id}?tab=${t.kind === 'purchase' || t.kind === 'pending_owner' ? 'items' : 'plan'}`)}>
                          <span className="min-w-0 flex-1 truncate">{t.title}</span>
                          <Badge code={t.kind === 'rework' ? 'failed' : t.kind === 'acceptance' ? 'in_progress' : t.kind === 'purchase' ? 'self' : 'pending'}
                            text={t.kind === 'rework' ? '整改' : t.kind === 'acceptance' ? '验收' : t.kind === 'purchase' ? '待购' : '待定'} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className={cn('rounded-lg p-3', curRisks.length ? 'bg-red-50' : 'bg-stone-50')}>
                <p className="mb-1.5 text-[11px] font-medium tracking-wide text-stone-500">本阶段风险 · {curRisks.length}</p>
                {curRisks.length === 0 ? <p className="text-xs text-stone-300">一切在控</p> : (
                  <ul className="space-y-1">
                    {curRisks.slice(0, 4).map((r, i) => (
                      <li key={i} className="flex items-start gap-1.5 text-xs">
                        <AlertTriangle size={12} className="mt-0.5 shrink-0 text-red-500" />
                        <span className="min-w-0"><span className="font-medium text-stone-700">{r.title}</span> <span className="text-stone-400">{r.detail}</span></span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
        {pausedPhases > 0 && (
          <p className="mt-3 text-[11px] text-stone-400">
            另有 {pausedPhases} 个阶段已停用，不计入总进度与预算
            <Link className="ml-1.5 text-primary-600" to={`/p/${pid}/phases`}>去查看</Link>
          </p>
        )}
      </Card>

      {/* ---- 预算构成（需求14：分类 / 阶段 切换） ---- */}
      <Card className="min-w-0 p-5 lg:col-span-5">
        <CardHeader title="预算构成" extra={
          <div className="flex items-center gap-2">
            <Segmented value={dim} onChange={setDim} options={[{ value: 'category', label: '分类' }, { value: 'phase', label: '阶段' }]} />
            <Link className="flex items-center gap-0.5 text-xs text-stone-400 hover:text-stone-800" to={`/p/${pid}/budget`}>分析<ArrowUpRight size={12} /></Link>
          </div>
        } />
        {/* 总量条 */}
        <div className="mb-5">
          <div className="flex h-7 w-full items-center overflow-hidden rounded-lg bg-stone-100">
            <div className="h-full bg-stone-800 transition-[width] duration-700" style={{ width: `${Math.max(2, usedPct)}%` }} />
          </div>
          <div className="mt-2 flex justify-between text-xs">
            <span className="text-stone-500">已用 <b className="tabular-nums text-stone-900">{fmtMoney(spent)}</b></span>
            <span className="text-stone-400">预算 <b className="tabular-nums">{fmtMoney(budget)}</b></span>
          </div>
        </div>
        {/* 维度占比条 */}
        <div className="space-y-3">
          {dims.slice(0, 7).map((c) => {
            const rate = c.rate ?? (c.planned > 0 ? (c.actual / c.planned) * 100 : 0);
            const over = rate > 100;
            return (
              <div key={c.key}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                  <span className={cn('truncate', c.inactive ? 'text-stone-300 line-through' : 'text-stone-600')}>{c.name}</span>
                  <span className={cn('shrink-0 tabular-nums', over ? 'font-semibold text-red-600' : 'text-stone-400')}>
                    {fmtMoney(c.actual)}{c.planned > 0 && <span className="text-stone-300"> / {fmtMoney(c.planned)}</span>}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <ProgressBar value={Math.min(100, rate)} tone={over ? 'bg-red-500' : c.inactive ? 'bg-stone-200' : 'bg-stone-400'} />
                  <span className={cn('w-9 shrink-0 text-right text-[11px] tabular-nums', over ? 'font-medium text-red-600' : 'text-stone-300')}>{rate ? `${rate.toFixed(0)}%` : '-'}</span>
                </div>
              </div>
            );
          })}
          {dim === 'phase' && b.by_phase.some((r) => r.phase_id === null && Number(r.actual) > 0) && (
            <p className="text-[11px] text-amber-600">有 {fmtMoney(b.by_phase.find((r) => r.phase_id === null)!.actual)} 支出记支出时未关联阶段，在阶段维度里无法归位（分类维度可见）</p>
          )}
          {!dims.length && <p className="py-4 text-center text-xs text-stone-400">暂无数据 · 去阶段明细添加材料或在设置填总预算</p>}
        </div>
      </Card>

      {/* ---- 工期排期（需求17：甘特图看周期/交叉/断档） ---- */}
      <Card className="min-w-0 p-5 lg:col-span-12">
        <CardHeader title="工期排期" extra={<span className="text-xs text-stone-400">区间条=各阶段工期，重叠=交叉，空档=断档</span>} />
        <PhaseGantt rows={data.schedule} />
      </Card>

      {/* ---- 阶段进度主线 ---- */}
      <Card className="min-w-0 p-5 lg:col-span-7">
        <CardHeader title="阶段进度" extra={<Link className="flex items-center gap-0.5 text-xs text-stone-400 hover:text-stone-800" to={`/p/${pid}/phases`}>全部<ArrowUpRight size={12} /></Link>} />
        <div className="space-y-3.5">
          {[...data.phases]
            // 与阶段页同一排序口径：启用在前、停用的沉底
            .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.sort_order - b.sort_order)
            .map((p) => (
            <button key={p.id} className={cn('group block w-full text-left', p.id === current?.id && 'rounded-md bg-primary-50/60 ring-1 ring-primary-100')} onClick={() => nav(`/p/${pid}/phases/${p.id}`)}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2 px-1">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className={cn('truncate text-[13px] font-medium group-hover:text-primary-700',
                    p.is_active ? 'text-stone-800' : 'text-stone-400')}>{p.name}</span>
                  {p.id === current?.id && p.is_active && <span className="shrink-0 rounded bg-primary-100 px-1.5 py-0.5 text-[10px] text-primary-700">进行中</span>}
                  {p.is_active
                    ? <>{p.is_delayed && p.id !== current?.id && <Badge code="delayed" text={`超期 ${p.days_left !== null && p.days_left < 0 ? -p.days_left : '?'} 天`} />}</>
                    : <span className="shrink-0 rounded bg-stone-200 px-1.5 py-0.5 text-[10px] text-stone-500">已停用</span>}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-stone-400">{p.is_active ? `${p.progress}%` : '—'}</span>
              </div>
              {p.is_active
                ? <ProgressBar value={p.progress} tone={p.is_delayed ? 'bg-red-400' : p.progress >= 100 ? 'bg-teal-600' : undefined} />
                : <div className="h-1 w-full rounded-full bg-stone-100" />}
            </button>
          ))}
          {!data.phases.length && <p className="py-6 text-center text-sm text-stone-400">还没有阶段，去「阶段」页点 + 从模板添加</p>}
        </div>
      </Card>

      {/* ---- 全项目风险（含超支类，无阶段归属的也在这里兜底） ---- */}
      <Card className={cn('p-5 lg:col-span-5', data.risks.length > 0 && overCats > 0 ? 'border-red-200' : data.risks.length > 0 && 'border-primary-200')}>
        <CardHeader title={<span className="flex items-center gap-1.5"><AlertTriangle size={14} className="text-primary-600" />风险把控</span>}
          extra={<span className="text-xs tabular-nums text-stone-400">{data.risks.length}</span>} />
        {data.risks.length === 0 ? (
          <p className="py-3 text-center text-xs text-stone-400">一切在控，暂无风险</p>
        ) : (
          <ul className="space-y-2.5">
            {data.risks.slice(0, 6).map((r, i) => (
              <li key={i}>
                <button className="flex w-full items-start gap-2 text-left" onClick={() => r.phase_id && nav(`/p/${pid}/phases/${r.phase_id}`)}>
                  <span className="mt-1 shrink-0">
                    {r.level === 'high' ? <CircleAlert size={13} className="text-red-500" /> : r.level === 'warn' ? <AlertTriangle size={13} className="text-primary-600" /> : <PauseCircle size={13} className="text-stone-400" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-stone-800">
                      {r.title}
                      {r.phase_id && r.kind !== 'delayed_phase' && r.kind !== 'due_soon' && r.kind !== 'paused_long' && (
                        <span className="ml-1.5 rounded bg-stone-100 px-1 py-0.5 text-[10px] font-normal text-stone-400">{data.phases.find((p) => p.id === r.phase_id)?.name ?? ''}</span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-stone-400">{r.detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* ---- 全项目待办 ---- */}
      <Card className="min-w-0 p-5 lg:col-span-12">
        <CardHeader title={<span className="flex items-center gap-1.5">待办提醒{reworks > 0 && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-normal text-red-600">{reworks} 项待整改</span>}</span>} extra={<Link className="flex items-center gap-0.5 text-xs text-stone-400 hover:text-stone-800" to={`/p/${pid}/todos`}>全部<ArrowUpRight size={12} /></Link>} />
        {data.todos.length === 0 ? (
          <p className="py-3 text-center text-xs text-stone-400">没有待办，可以歇会儿</p>
        ) : (
          <ul className="grid min-w-0 gap-x-8 sm:grid-cols-2">
            {data.todos.slice(0, 8).map((t) => (
              <li key={t.kind + t.id}>
                <button className="group flex w-full items-center gap-3 border-b border-stone-50 py-2.5 text-left" onClick={() => nav(`/p/${pid}/phases/${t.phase_id}?tab=${t.kind === 'purchase' || t.kind === 'pending_owner' ? 'items' : 'plan'}`)}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-stone-700 group-hover:text-stone-900">{t.title}</span>
                    <span className="text-xs text-stone-400">{t.phase_name}</span>
                  </span>
                  <Badge code={t.kind === 'rework' ? 'failed' : t.kind === 'acceptance' ? 'in_progress' : t.kind === 'purchase' ? 'self' : 'pending'}
                    text={t.kind === 'rework' ? '待整改' : t.kind === 'acceptance' ? '验收' : t.kind === 'purchase' ? '待购' : '归属待定'} />
                  <ArrowUpRight size={13} className="shrink-0 text-stone-200 group-hover:text-stone-500" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* ---- 动态 ---- */}
      {data.activities.length > 0 && (
        <Card className="min-w-0 p-5 lg:col-span-12">
          <CardHeader title="项目动态" />
          <ul className="grid min-w-0 gap-x-8 gap-y-1.5 sm:grid-cols-2">
            {data.activities.slice(0, 10).map((a) => (
              <li key={a.id} className="flex min-w-0 items-baseline gap-2 text-xs">
                <span className="shrink-0 tabular-nums text-stone-300">{new Date(a.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                <span className="min-w-0 flex-1 truncate text-stone-500">{a.summary}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="bg-white px-3 py-2.5 text-center">
      <p className="text-[11px] tracking-wide text-stone-400">{label}</p>
      <p className={cn('mt-1 truncate text-[15px] font-bold tabular-nums', tone ?? 'text-stone-900')}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-stone-300">{sub}</p>}
    </div>
  );
}
