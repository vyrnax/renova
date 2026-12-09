import { useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useDashboard } from '@/hooks/queries';
import { Card, CardHeader } from '@/components/ui/card';
import { PageHeader, ProgressBar, Segmented, Skeleton } from '@/components/ui/misc';
import { DonutChart } from '@/components/charts/DonutChart';
import { fmtMoneyExact } from '@/lib/format';

/**
 * 预算分析（计划书 3.7）：「预算 / 实际 / 差额 / 使用率」表，支持分类与阶段两个维度。
 * 数据来自 dashboard RPC（by_category / by_phase），避免额外请求。
 */
export default function BudgetPage() {
  const { pid = '' } = useParams();
  const nav = useNavigate();
  const { data, isLoading } = useDashboard(pid || null);

  /** 对比表维度：分类 / 阶段（与仪表盘预算构成卡同一口径） */
  const [dim, setDim] = useState<'category' | 'phase'>('category');
  const rows = useMemo(() => {
    const src = dim === 'category'
      ? (data?.budget.by_category ?? []).map((c) => ({ key: c.category_id ?? 'uncat', name: c.category_name, planned: Number(c.planned), actual: Number(c.actual), adjustment: Number(c.adjustment), diff: Number(c.diff), rate: c.usage_rate }))
      : (data?.budget.by_phase ?? []).map((r) => ({ key: r.phase_id ?? 'none', name: r.phase_name, planned: Number(r.planned), actual: Number(r.actual), adjustment: Number(r.adjustment), diff: Number(r.diff), rate: r.usage_rate }));
    return src.sort((a, b) => b.actual - a.actual);
  }, [data, dim]);

  if (isLoading || !data) return <div className="space-y-4"><Skeleton className="h-36" /><Skeleton className="h-72" /></div>;

  const b = data.budget;
  const remaining = b.total_budget - b.actual;

  return (
    <div>
      <PageHeader title="预算分析" />
      <div className="space-y-4">
        <Card>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div><p className="text-xs text-slate-400">总预算</p><p className="mt-1 text-lg font-bold">{fmtMoneyExact(b.total_budget)}</p></div>
            <div><p className="text-xs text-slate-400">实际支出</p><p className="mt-1 text-lg font-bold text-primary-600">{fmtMoneyExact(b.actual)}</p></div>
            <div><p className="text-xs text-slate-400">剩余</p><p className={`mt-1 text-lg font-bold ${remaining < 0 ? 'text-red-500' : 'text-emerald-600'}`}>{fmtMoneyExact(remaining)}</p></div>
          </div>
          {b.total_budget > 0 && (
            <div className="mt-3">
              <ProgressBar value={Math.min(100, (b.actual / Number(b.total_budget)) * 100)} tone={b.actual > Number(b.total_budget) ? 'bg-red-500' : undefined} />
              <p className="mt-1 text-right text-xs text-slate-400">预算使用 {((b.actual / Number(b.total_budget)) * 100).toFixed(1)}%</p>
            </div>
          )}
        </Card>

        {/* 支出构成环（需求16：占比一律饼图） */}
        <Card>
          <div className="grid items-center gap-4 sm:grid-cols-2">
            <DonutChart
              height={200}
              centerLabel="总预算"
              centerValue={fmtMoneyExact(b.total_budget)}
              colors={b.actual > b.total_budget ? ['#b91c1c', '#fecaca'] : ['#1c1917', '#e7e5e4']}
              slices={b.total_budget <= 0
                ? [{ name: '已支出', value: b.actual }]
                : b.actual >= b.total_budget
                  ? [{ name: '支出(预算内)', value: b.total_budget }, { name: '超出部分', value: b.actual - b.total_budget }]
                  : [{ name: '已支出', value: b.actual }, { name: '剩余', value: b.total_budget - b.actual }]}
            />
            <DonutChart
              height={200}
              centerLabel="已支出"
              centerValue={fmtMoneyExact(b.actual)}
              slices={rows.filter((r) => r.actual > 0).slice(0, 6).map((r) => ({ name: r.name, value: r.actual }))}
            />
          </div>
          <p className="mt-1 text-center text-[11px] text-slate-400">左：预算消耗；右：支出集中在哪些{'分'}类{dim === 'phase' ? '（当前按阶段）' : ''}</p>
        </Card>

        <Card>
          <CardHeader title={dim === 'category' ? '分类对比' : '阶段对比'} extra={<Segmented value={dim} onChange={setDim} options={[{ value: 'category', label: '分类' }, { value: 'phase', label: '阶段' }]} />} />
          {rows.length === 0 ? <p className="text-sm text-slate-400">暂无预算/支出数据</p> : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-400">
                  <th className="pb-2 font-normal">{dim === 'category' ? '类别' : '阶段'}</th><th className="pb-2 text-right font-normal">预算</th>
                  <th className="pb-2 text-right font-normal">实际</th><th className="pb-2 text-right font-normal">增项</th>
                  <th className="pb-2 text-right font-normal">差额</th>
                  <th className="pb-2 text-right font-normal">使用率</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.key} className="border-b border-slate-50 last:border-0">
                    <td className="py-2.5">{c.name}</td>
                    <td className="py-2.5 text-right text-slate-500">{fmtMoneyExact(c.planned)}</td>
                    <td className="py-2.5 text-right font-medium">{fmtMoneyExact(c.actual)}</td>
                    <td className="py-2.5 text-right">{c.adjustment > 0 ? <span className="text-red-600">{fmtMoneyExact(c.adjustment)}</span> : <span className="text-slate-200">-</span>}</td>
                    <td className={`py-2.5 text-right ${c.diff < 0 ? 'text-red-500' : 'text-slate-400'}`}>{fmtMoneyExact(c.diff)}</td>
                    <td className="py-2.5 text-right">
                      {c.rate != null
                        ? <span className={c.rate > 100 ? 'font-semibold text-red-500' : ''}>{c.rate}%</span>
                        : <span className="text-slate-300">-</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-3 text-xs text-slate-400">预算 = 明细预算金额（勾选计入预算）；实际 = 支出流水。点阶段明细行的钱包图标即可记一笔。</p>
        </Card>

        {/* 阶段投入：钱(预算/支出) + 进度，一行看全 */}
        <Card>
          <CardHeader title="阶段投入" extra={<button className="text-xs text-primary-600" onClick={() => nav(`/p/${pid}/expenses`)}>全部流水</button>} />
          <div className="space-y-2.5">
            {data.phases.map((p) => {
              const cost = b.by_phase.find((r) => r.phase_id === p.id);
              return (
                <div key={p.id}>
                  <div className="mb-0.5 flex justify-between text-xs text-slate-500">
                    <button className="hover:text-primary-600" onClick={() => nav(`/p/${pid}/phases/${p.id}?tab=items`)}>
                      {p.name}{!p.is_active && <span className="ml-1 text-[10px] text-slate-300">已停用</span>}
                    </button>
                    <span className="tabular-nums">
                      {cost && Number(cost.actual) > 0 && <span className="text-slate-400">{fmtMoneyExact(cost.actual)} · </span>}
                      {p.is_active ? `${p.progress}%` : '—'}
                    </span>
                  </div>
                  {p.is_active
                    ? <ProgressBar value={p.progress} tone={p.is_delayed ? 'bg-red-400' : p.progress >= 100 ? 'bg-teal-600' : undefined} />
                    : <div className="h-1 w-full rounded-full bg-slate-100" />}
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}