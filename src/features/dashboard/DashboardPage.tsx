import { Link, useNavigate, useParams, useOutletContext } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, CircleAlert, PauseCircle } from 'lucide-react';
import { useDashboard } from '@/hooks/queries';
import { ProgressRing } from './ProgressRing';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ProgressBar, Skeleton } from '@/components/ui/misc';
import { fmtMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ProjectRow } from '@/types';

/**
 * 仪表盘：一屏回答「到哪了 / 花超没 / 哪里拖 / 现在做什么」。
 * 桌面双栏网格（左=进度主线，右=钱的账户），移动单列按重要性堆叠。
 */
export default function DashboardPage() {
  const { pid = '' } = useParams();
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const nav = useNavigate();
  const { data, isLoading } = useDashboard(pid || null);

  if (isLoading || !data) {
    return <div className="grid gap-4 lg:grid-cols-12"><Skeleton className="h-40 lg:col-span-12" /><Skeleton className="h-72 lg:col-span-7" /><Skeleton className="h-72 lg:col-span-5" /></div>;
  }

  const b = data.budget;
  const spent = Number(b.actual);
  const budget = Number(b.total_budget);
  const committed = Number(b.committed ?? 0);
  const adjustment = Number(b.adjustment ?? 0);
  // 可用余额按"已承诺"扣：下单未付的钱已经退不掉了，不能当没发生
  const remaining = budget - Math.max(committed, spent);
  const usedPct = budget > 0 ? Math.min(100, (Math.max(committed, spent) / budget) * 100) : 0;
  // 「当前阶段」只认启用的：暂停的阶段不算在做，不该占住首屏标题位
  const activePhases = data.phases.filter((p) => p.is_active);
  const current = activePhases.find((p) => p.status === 'in_progress') ?? activePhases.find((p) => p.status !== 'completed');
  const delayed = activePhases.filter((p) => p.is_delayed).length;
  const pausedPhases = data.phases.length - activePhases.length;
  const overCats = b.by_category.filter((c) => (c.usage_rate ?? 0) > 100).length;
  const reworks = data.todos.filter((x) => x.kind === 'rework').length;

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* ---- 首屏主卡：总进度 + 关键数字 ---- */}
      <Card className="p-5 lg:col-span-12 lg:p-6">
        <div className="flex flex-col items-center gap-6 sm:flex-row sm:gap-8">
          <ProgressRing value={data.total.total} size={112} done={data.total.total >= 100} className="sm:hidden" />
            <ProgressRing value={data.total.total} size={132} done={data.total.total >= 100} className="hidden sm:block" />
          <div className="min-w-0 flex-1 self-stretch">
            <p className="text-xs tracking-widest text-stone-400 uppercase">
              {data.project.name}
            </p>
            <p className="mt-1.5 truncate text-2xl font-bold tracking-tight">
              {current
                ? <Link className="hover:text-primary-600" to={`/p/${pid}/phases/${current.id}`}>{current.name}</Link>
                : '全部阶段已完成'}
            </p>
            {current && (
              <div className="mt-3 max-w-xs"><ProgressBar value={current.progress} /></div>
            )}
            {/* 资金四栏：预算 -> 承诺 -> 实付 -> 可用，顺着装修花钱的时间线读 */}
            <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-stone-200 sm:grid-cols-4">
              <Stat label="总预算" value={fmtMoney(budget)} />
              <Stat label="已承诺" value={fmtMoney(committed)} sub="下单未退" />
              <Stat label="已支出" value={fmtMoney(spent)}
                sub={adjustment > 0 ? `含增项 ${fmtMoney(adjustment)}` : undefined} />
              <Stat label="还可用" value={fmtMoney(remaining)}
                tone={remaining < 0 ? 'text-red-600' : undefined}
                sub={remaining < 0 ? '已透支' : `用掉 ${usedPct.toFixed(0)}%`} />
            </div>
            {adjustment > 0 && (
              <p className="mt-2 text-xs text-stone-400">
                增项合计 <b className="text-red-600">{fmtMoney(adjustment)}</b>
                ，占已支出 {spent > 0 ? ((adjustment / spent) * 100).toFixed(0) : '-'}%
              </p>
            )}
            {pausedPhases > 0 && (
              <p className="mt-2 text-xs text-stone-400">
                另有 {pausedPhases} 个阶段已停用，不计入总进度与预算
                <Link className="ml-1.5 text-primary-600" to={`/p/${pid}/phases`}>去查看</Link>
              </p>
            )}
            {data.project.expected_end_date && (
              <p className="mt-3 text-xs text-stone-400">
                合同预计完工 {data.project.expected_end_date}
                {project.is_delayed && <span className="ml-2 text-red-500">· 已超出</span>}
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* ---- 左：阶段进度主线 ---- */}
      <Card className="min-w-0 p-5 lg:col-span-7">
        <CardHeader title={<span className="flex items-center gap-1.5">阶段进度{delayed > 0 && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-normal text-red-600">{delayed} 个延期</span>}</span>} extra={<Link className="flex items-center gap-0.5 text-xs text-stone-400 hover:text-stone-800" to={`/p/${pid}/phases`}>全部<ArrowUpRight size={12} /></Link>} />
        <div className="space-y-3.5">
          {[...data.phases]
            // 与阶段页同一排序口径：启用在前、停用的沉底，
            // 否则这里"水电改造 100%"排在上面，读者会拿它去对总进度 50% 而对不上
            .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.sort_order - b.sort_order)
            .map((p) => (
            <button key={p.id} className="group block w-full text-left" onClick={() => nav(`/p/${pid}/phases/${p.id}`)}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className={cn('truncate text-[13px] font-medium group-hover:text-primary-700',
                    p.is_active ? 'text-stone-800' : 'text-stone-400')}>{p.name}</span>
                  {p.is_active
                    ? <>{p.is_delayed && <Badge code="delayed" text={`超期 ${p.days_left !== null ? -p.days_left : '?'} 天`} />}
                        {p.status === 'paused' && <Badge code="paused" text="暂停" />}</>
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

      {/* ---- 右：预算构成 ---- */}
      <Card className="min-w-0 p-5 lg:col-span-5">
        <CardHeader title="预算构成" extra={<Link className="flex items-center gap-0.5 text-xs text-stone-400 hover:text-stone-800" to={`/p/${pid}/budget`}>分析<ArrowUpRight size={12} /></Link>} />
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
        {/* 分类占比条 */}
        <div className="space-y-3">
          {b.by_category.slice(0, 6).map((c) => {
            const rate = c.usage_rate ?? (Number(c.planned) > 0 ? (Number(c.actual) / Number(c.planned)) * 100 : 0);
            const over = rate > 100;
            return (
              <div key={c.category_name}>
                <div className="mb-1 flex items-baseline justify-between text-xs">
                  <span className="text-stone-600">{c.category_name}</span>
                  <span className={cn('tabular-nums', over ? 'font-semibold text-red-600' : 'text-stone-400')}>
                    {fmtMoney(c.actual)}{Number(c.planned) > 0 && <span className="text-stone-300"> / {fmtMoney(c.planned)}</span>}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <ProgressBar value={Math.min(100, rate)} tone={over ? 'bg-red-500' : 'bg-stone-400'} />
                  <span className={cn('w-9 shrink-0 text-right text-[11px] tabular-nums', over ? 'font-medium text-red-600' : 'text-stone-300')}>{rate ? `${rate.toFixed(0)}%` : '-'}</span>
                </div>
              </div>
            );
          })}
          {!b.by_category.length && <p className="py-4 text-center text-xs text-stone-400">暂无数据 · 去阶段明细添加材料或在设置填总预算</p>}
        </div>
      </Card>

      {/* ---- 风险 ---- */}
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
                    <span className="block truncate text-[13px] font-medium text-stone-800">{r.title}</span>
                    <span className="block truncate text-xs text-stone-400">{r.detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* ---- 待办 ---- */}
      <Card className="min-w-0 p-5 lg:col-span-7">
        <CardHeader title={<span className="flex items-center gap-1.5">待办提醒{reworks > 0 && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-normal text-red-600">{reworks} 项待整改</span>}</span>} extra={<Link className="flex items-center gap-0.5 text-xs text-stone-400 hover:text-stone-800" to={`/p/${pid}/todos`}>全部<ArrowUpRight size={12} /></Link>} />
        {data.todos.length === 0 ? (
          <p className="py-3 text-center text-xs text-stone-400">没有待办，可以歇会儿</p>
        ) : (
          <ul className="-my-1 divide-y divide-stone-100">
            {data.todos.slice(0, 6).map((t) => (
              <li key={t.kind + t.id}>
                <button className="group flex w-full items-center gap-3 py-2.5 text-left" onClick={() => nav(`/p/${pid}/phases/${t.phase_id}?tab=${t.kind === 'purchase' || t.kind === 'pending_owner' ? 'items' : 'plan'}`)}>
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
      <p className={cn('mt-1 text-[15px] font-bold tabular-nums', tone ?? 'text-stone-900')}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-stone-300">{sub}</p>}
    </div>
  );
}