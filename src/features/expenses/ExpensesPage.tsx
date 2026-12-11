import { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { useExpenses, useDeleteExpense, usePhases } from '@/hooks/queries';
import { useParams, useOutletContext } from 'react-router-dom';
import { ExpenseSheet } from './ExpenseSheet';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader, EmptyState, Skeleton } from '@/components/ui/misc';
import { fmtMoneyExact } from '@/lib/format';
import { friendlyError } from '@/lib/utils';
import { PAYMENT_METHOD, label } from '@/lib/dict';
import type { ProjectRow, Expense } from '@/types';
import { alertDialog, confirmDialog } from '@/components/ui/dialog';

/** 支出流水（计划书 3.6）：全局台账，按月分组小计，类别/阶段筛选 */
export default function ExpensesPage() {
  const { pid = '' } = useParams();
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const canEdit = project.my_role === 'admin' || project.my_role === 'editor';
  const { data: expenses, isLoading } = useExpenses(pid || null);
  const { data: phases } = usePhases(pid || null);
  const del = useDeleteExpense();
  const [sheet, setSheet] = useState<{ open: boolean; expense: Expense | null }>({ open: false, expense: null });
  const [phaseFilter, setPhaseFilter] = useState('');

  const phaseName = (id: string | null) => phases?.find((p) => p.id === id)?.name;

  const groups = useMemo(() => {
    const list = (expenses ?? []).filter((e) => !phaseFilter || e.phase_id === phaseFilter);
    const map = new Map<string, { rows: Expense[]; sum: number }>();
    for (const e of list) {
      const key = e.paid_date.slice(0, 7);
      const g = map.get(key) ?? { rows: [], sum: 0 };
      g.rows.push(e); g.sum += Number(e.amount);
      map.set(key, g);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [expenses, phaseFilter]);

  const total = groups.reduce((s, [, g]) => s + g.sum, 0);

  return (
    <div>
      <PageHeader title="支出流水" sub={`共 ${fmtMoneyExact(total)}`}
        extra={canEdit && <Button size="icon" onClick={() => setSheet({ open: true, expense: null })}><Plus size={18} /></Button>} />

      {/* 阶段筛选 */}
      <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto">
        <button className={cnChip(!phaseFilter)} onClick={() => setPhaseFilter('')}>全部</button>
        {phases?.map((p) => (
          <button key={p.id} className={cnChip(phaseFilter === p.id)} onClick={() => setPhaseFilter(p.id)}>{p.name}</button>
        ))}
      </div>

      {isLoading ? <Skeleton className="h-64" /> : groups.length === 0 ? (
        <EmptyState title="还没有支出记录" hint={canEdit ? '从右上角 + 记一笔，或在阶段明细里点钱包图标' : undefined} />
      ) : (
        <div className="space-y-4">
          {groups.map(([month, g]) => (
            <Card key={month}>
              <div className="mb-2 flex justify-between text-sm">
                <b>{month.replace('-', ' 年 ')} 月</b>
                <span className="text-slate-500">{fmtMoneyExact(g.sum)}</span>
              </div>
              <ul className="divide-y divide-slate-50">
                {g.rows.map((e) => (
                  <li key={e.id} className="group flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{e.title}</p>
                      <p className="text-xs text-slate-400">
                        {e.paid_date}
                        {phaseName(e.phase_id) && <> · {phaseName(e.phase_id)}</>}
                        {e.supplier && <> · {e.supplier}</>}
                        {' · '}{label(PAYMENT_METHOD, e.payment_method)}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold">{fmtMoneyExact(e.amount)}</span>
                    {canEdit && (
                      <span className="flex shrink-0 gap-1 opacity-0 group-hover:opacity-100">
                        <button className="text-slate-300 hover:text-slate-600" onClick={() => setSheet({ open: true, expense: e })}><Pencil size={14} /></button>
                        <button className="text-slate-300 hover:text-red-400" onClick={async () => {
                          if (!(await confirmDialog(`删除支出「${e.title}」？`, { danger: true, title: '确认删除' }))) return;
                          void del.mutateAsync({ id: e.id, projectId: pid }).catch((err) => void alertDialog(friendlyError(err)));
                        }}><Trash2 size={14} /></button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}

      <ExpenseSheet open={sheet.open} onOpenChange={(v) => setSheet({ open: v, expense: v ? sheet.expense : null })}
        pid={pid} expense={sheet.expense} />
    </div>
  );
}

function cnChip(active: boolean): string {
  return `shrink-0 rounded-full px-3 py-1 text-xs ${active ? 'bg-slate-800 font-medium text-white' : 'bg-slate-100 text-slate-500'}`;
}