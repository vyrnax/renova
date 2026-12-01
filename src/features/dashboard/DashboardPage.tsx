import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, CheckSquare, Wallet, ChevronRight } from 'lucide-react';
import { useDashboard } from '@/hooks/queries';
import { ProgressRing } from './ProgressRing';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ProgressBar, Skeleton } from '@/components/ui/misc';
import { fmtMoney } from '@/lib/format';
import { label, PROCUREMENT_STATUS } from '@/lib/dict';

/** 仪表盘：总进度 / 阶段进度条 / 预算概览 / 风险 / 待办 / 动态（计划书 3.1） */
export default function DashboardPage() {
  const { pid = '' } = useParams();
  const nav = useNavigate();
  const { data, isLoading } = useDashboard(pid || null);

  if (isLoading || !data) {
    return <div className="space-y-4"><Skeleton className="h-40" /><Skeleton className="h-56" /><Skeleton className="h-44" /></div>;
  }

  const b = data.budget;
  const remaining = b.total_budget - b.actual;
  const current = data.phases.find((p) => p.status === 'in_progress') ?? data.phases.find((p) => p.status !== 'completed');

  return (
    <div className="space-y-4">
      {/* 总进度 */}
      <Card>
        <div className="flex items-center gap-5">
          <ProgressRing value={data.total.total} />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-500">{data.project.name}</p>
            <p className="mt-1 truncate text-lg font-semibold">
              {current ? (<>当前阶段：<Link className="text-primary-600" to={`phases/${current.id}`}>{current.name}</Link></>) : '全部阶段已完成'}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {data.total.phase_count} 个阶段 · 共 {data.phases.filter((p) => p.is_delayed).length === 0 ? '无延期' : `${data.phases.filter((p) => p.is_delayed).length} 个延期`}
              {data.project.expected_end_date && <> · 预计完工 {data.project.expected_end_date}</>}
            </p>
          </div>
        </div>
      </Card>

      {/* 阶段进度 */}
      <Card>
        <CardHeader title="阶段进度" extra={<Link className="text-xs text-primary-600" to="phases">全部阶段 <ChevronRight className="inline" size={14} /></Link>} />
        <div className="space-y-3">
          {data.phases.map((p) => (
            <button key={p.id} className="block w-full text-left" onClick={() => nav(`phases/${p.id}`)}>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 truncate">
                  {p.name}
                  {p.is_delayed && <span className="rounded-full bg-red-50 px-1.5 text-[11px] text-red-600">延期{p.days_left !== null && ` ${-p.days_left} 天`}</span>}
                  {p.self_purchase_pending_count > 0 && <span className="rounded-full bg-primary-50 px-1.5 text-[11px] text-primary-700">采购 {p.self_purchase_pending_count}</span>}
                </span>
                <span className="shrink-0 text-xs text-slate-400">{p.progress}%</span>
              </div>
              <ProgressBar value={p.progress} tone={p.is_delayed ? 'bg-red-400' : undefined} />
            </button>
          ))}
        </div>
      </Card>

      {/* 预算概览 */}
      <Card>
        <CardHeader title="预算与支出" extra={<Link className="text-xs text-primary-600" to="budget">明细 <ChevronRight className="inline" size={14} /></Link>} />
        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <div><p className="text-xs text-slate-400">总预算</p><p className="font-semibold">{fmtMoney(b.total_budget)}</p></div>
          <div><p className="text-xs text-slate-400">已支出</p><p className="font-semibold text-primary-600">{fmtMoney(b.actual)}</p></div>
          <div><p className="text-xs text-slate-400">剩余</p><p className={`font-semibold ${remaining < 0 ? 'text-red-500' : ''}`}>{fmtMoney(remaining)}</p></div>
        </div>
        <div className="space-y-2">
          {b.by_category.slice(0, 5).map((c) => (
            <div key={c.category_name}>
              <div className="flex justify-between text-xs text-slate-500">
                <span>{c.category_name}</span><span>{fmtMoney(c.actual)} / {fmtMoney(c.planned)}</span>
              </div>
              <div className="mt-0.5 flex items-center gap-1">
                <ProgressBar value={Math.min(100, c.usage_rate ?? (c.planned > 0 ? (c.actual / c.planned) * 100 : 0))} tone={(c.usage_rate ?? 0) > 100 ? 'bg-red-500' : 'bg-blue-400'} />
                {(c.usage_rate ?? 0) > 100 && <span className="shrink-0 text-[11px] text-red-500">超支</span>}
              </div>
            </div>
          ))}
          {b.by_category.length === 0 && <p className="text-xs text-slate-400">暂无预算数据，去「明细」添加材料或在设置里设总预算</p>}
        </div>
      </Card>

      {/* 风险 */}
      {data.risks.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/50">
          <CardHeader title={<span className="flex items-center gap-1.5"><AlertTriangle size={15} className="text-amber-600" />风险提示</span>} />
          <ul className="space-y-2">
            {data.risks.map((r, i) => (
              <li key={i} className="flex items-start justify-between gap-2 text-sm">
                <span className="min-w-0"><Badge code={r.kind === 'over_budget' ? 'delayed' : 'paused'} text={r.level === 'high' ? '高' : '提醒'} /> <span className="ml-1.5 font-medium">{r.title}</span></span>
                <span className="shrink-0 text-xs text-slate-500">{r.detail}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* 待办 */}
      <Card>
        <CardHeader title={<span className="flex items-center gap-1.5"><CheckSquare size={15} className="text-blue-600" />待办事项</span>} extra={<Link className="text-xs text-primary-600" to="todos">全部 <ChevronRight className="inline" size={14} /></Link>} />
        {data.todos.length === 0 ? (
          <p className="py-2 text-center text-sm text-slate-400">太棒了，暂无待办</p>
        ) : (
          <ul className="divide-y divide-slate-50">
            {data.todos.slice(0, 6).map((t) => (
              <li key={t.kind + t.id}>
                <button className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm" onClick={() => nav(`phases/${t.phase_id}?tab=${t.kind === 'purchase' || t.kind === 'pending_owner' ? 'items' : 'plan'}`)}>
                  <span className="min-w-0 truncate">
                    <span className="mr-1.5 text-xs text-slate-400">{t.phase_name}</span>{t.title}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">{t.procurement_status ? label(PROCUREMENT_STATUS, t.procurement_status) : (t.kind === 'acceptance' ? '验收' : '待定')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* 动态 */}
      {data.activities.length > 0 && (
        <Card>
          <CardHeader title={<span className="flex items-center gap-1.5"><Wallet size={15} className="text-slate-500" />项目动态</span>} />
          <ul className="space-y-1.5 text-xs text-slate-500">
            {data.activities.slice(0, 8).map((a) => (
              <li key={a.id} className="truncate">{a.summary} <span className="text-slate-300">{new Date(a.created_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}