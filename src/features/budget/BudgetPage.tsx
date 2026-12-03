import { useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useDashboard } from '@/hooks/queries';
import { Card, CardHeader } from '@/components/ui/card';
import { PageHeader, ProgressBar, Skeleton } from '@/components/ui/misc';
import { fmtMoneyExact } from '@/lib/format';

/**
 * 预算分析（计划书 3.7）：类别「预算 / 实际 / 差额 / 使用率」表 + 占比条。
 * 数据来自 dashboard RPC 的 budget.by_category，避免额外请求。
 */
export default function BudgetPage() {
  const { pid = '' } = useParams();
  const nav = useNavigate();
  const { data, isLoading } = useDashboard(pid || null);

  const cats = useMemo(() => (data?.budget.by_category ?? []).slice().sort((a, b) => b.actual - a.actual), [data]);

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

        <Card>
          <CardHeader title="分类对比" />
          {cats.length === 0 ? <p className="text-sm text-slate-400">暂无预算/支出数据</p> : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-400">
                  <th className="pb-2 font-normal">类别</th><th className="pb-2 text-right font-normal">预算</th>
                  <th className="pb-2 text-right font-normal">实际</th><th className="pb-2 text-right font-normal">增项</th>
                  <th className="pb-2 text-right font-normal">差额</th>
                  <th className="pb-2 text-right font-normal">使用率</th>
                </tr>
              </thead>
              <tbody>
                {cats.map((c) => (
                  <tr key={c.category_name} className="border-b border-slate-50 last:border-0">
                    <td className="py-2.5">{c.category_name}</td>
                    <td className="py-2.5 text-right text-slate-500">{fmtMoneyExact(c.planned)}</td>
                    <td className="py-2.5 text-right font-medium">{fmtMoneyExact(c.actual)}</td>
                    <td className="py-2.5 text-right">{Number(c.adjustment) > 0 ? <span className="text-red-600">{fmtMoneyExact(c.adjustment)}</span> : <span className="text-slate-200">-</span>}</td>
                    <td className={`py-2.5 text-right ${c.diff < 0 ? 'text-red-500' : 'text-slate-400'}`}>{fmtMoneyExact(c.diff)}</td>
                    <td className="py-2.5 text-right">
                      {c.usage_rate != null
                        ? <span className={c.usage_rate > 100 ? 'font-semibold text-red-500' : ''}>{c.usage_rate}%</span>
                        : <span className="text-slate-300">-</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-3 text-xs text-slate-400">预算 = 明细预算金额（勾选计入预算）；实际 = 支出流水。点阶段明细行的钱包图标即可记一笔。</p>
        </Card>

        {/* 按阶段视图入口 */}
        <Card>
          <CardHeader title="阶段投入" extra={<button className="text-xs text-primary-600" onClick={() => nav(`/p/${pid}/expenses`)}>全部流水</button>} />
          <div className="space-y-2">
            {data.phases.map((p) => (
              <div key={p.id}>
                <div className="mb-0.5 flex justify-between text-xs text-slate-500">
                  <button className="hover:text-primary-600" onClick={() => nav(`/p/${pid}/phases/${p.id}?tab=items`)}>{p.name}</button>
                  <span>{p.progress}%</span>
                </div>
                <ProgressBar value={p.progress} tone={p.is_delayed ? 'bg-red-400' : p.progress >= 100 ? 'bg-teal-600' : undefined} />
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}