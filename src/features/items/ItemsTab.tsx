import { useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { FileSpreadsheet, Plus, Wallet } from 'lucide-react';
import { useMaterials, useUpsertMaterial } from '@/hooks/queries';
import { useAppStore } from '@/hooks/useAppStore';
import { MaterialSheet } from './MaterialSheet';
import { ExpenseSheet } from '@/features/expenses/ExpenseSheet';
import { friendlyError, cn } from '@/lib/utils';
import { fmtMoneyExact } from '@/lib/format';
import { PROCUREMENT_TYPE, PROCUREMENT_STATUS, PROCUREMENT_STATUS_ORDER, label } from '@/lib/dict';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Segmented, EmptyState, Skeleton, PageHeader } from '@/components/ui/misc';
import type { ProjectRow, MaterialRow, ProcurementStatus } from '@/types';

type Seg = 'all' | 'self' | 'pending';

/**
 * 明细 Tab（计划书 3.5）：全部 / 自购 / 待定 分段视图。
 * 自购视图按采购状态分组，单击徽标流转到下一状态——逛建材市场的主屏。
 */
export default function ItemsTab({ pid, phId }: { pid: string; phId: string }) {
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const canEdit = project.my_role === 'admin' || project.my_role === 'editor';
  const { data: all, isLoading } = useMaterials(pid || null);
  const upsert = useUpsertMaterial();
  const [seg, setSeg] = useState<Seg>('all');
  const [editing, setEditing] = useState<MaterialRow | 'new' | null>(null);
  const [expenseFor, setExpenseFor] = useState<MaterialRow | null>(null);
  const currentProjectId = useAppStore((s) => s.currentProjectId);

  const list = useMemo(() => (all ?? []).filter((m) => m.phase_id === phId), [all, phId]);
  const counts = useMemo(() => ({
    all: list.length,
    self: list.filter((m) => m.procurement_type === 'self').length,
    pending: list.filter((m) => m.procurement_type === 'pending').length,
  }), [list]);

  const shown = list.filter((m) =>
    seg === 'all' ? true : seg === 'self' ? m.procurement_type === 'self' : m.procurement_type === 'pending');

  /** 徽标点击流转：to_select→selected→ordered→arrived→installed */
  async function advance(m: MaterialRow) {
    if (!canEdit) return;
    const idx = PROCUREMENT_STATUS_ORDER.indexOf(m.procurement_status as never);
    if (idx < 0 || idx >= PROCUREMENT_STATUS_ORDER.length - 1) return;
    const next = PROCUREMENT_STATUS_ORDER[idx + 1] as ProcurementStatus;
    try { await upsert.mutateAsync({ id: m.id, project_id: pid, phase_id: phId, procurement_status: next } as never); }
    catch (e) { alert(friendlyError(e)); }
  }

  const nextHint = (m: MaterialRow) => {
    const idx = PROCUREMENT_STATUS_ORDER.indexOf(m.procurement_status as never);
    return canEdit && idx >= 0 && idx < PROCUREMENT_STATUS_ORDER.length - 1
      ? `→ ${label(PROCUREMENT_STATUS, PROCUREMENT_STATUS_ORDER[idx + 1])}` : '';
  };

  const grouped = useMemo(() => {
    if (seg !== 'self') return null;
    return PROCUREMENT_STATUS_ORDER
      .map((st) => ({ st, items: shown.filter((m) => m.procurement_status === st) }))
      .filter((g) => g.items.length > 0);
  }, [seg, shown]);

  return (
    <div>
      <PageHeader title="材料明细" sub={
        <Segmented<Seg> value={seg} onChange={setSeg} options={[
          { value: 'all', label: '全部', badge: counts.all },
          { value: 'self', label: '自购', badge: counts.self },
          { value: 'pending', label: '待定', badge: counts.pending },
        ]} />
      } extra={(
        <div className="flex items-center gap-1.5">
          <Link to={`/p/${pid}/data`} title="Excel 批量录入" className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700">
            <FileSpreadsheet size={17} />
          </Link>
          {canEdit && <Button size="icon" onClick={() => setEditing('new')}><Plus size={18} /></Button>}
        </div>
      )} />

      {isLoading ? <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}</div>
      : shown.length === 0 ? (
        <EmptyState title={seg === 'self' ? '暂无自购物项' : seg === 'pending' ? '归属都已确定' : '本阶段还没有明细'}
          hint={seg === 'self' ? '明细中添加物品并把归属设为「自购」即可出现在这里' : canEdit ? '点右上角 + 添加' : undefined} />
      ) : grouped ? (
        /* 自购：按状态分组 */
        <div className="space-y-4">
          {grouped.map((g) => (
            <section key={g.st}>
              <h3 className="mb-1.5 px-1 text-xs font-semibold text-slate-500">
                {label(PROCUREMENT_STATUS, g.st)} <span className="text-slate-300">{g.items.length}</span>
              </h3>
              <ul className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {g.items.map((m, i) => <Row key={m.id} m={m} i={i} onClick={() => setEditing(m)} canEdit={canEdit} onAdvance={advance} nextHint={nextHint(m)} onExpense={() => setExpenseFor(m)} />)}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {shown.map((m, i) => <Row key={m.id} m={m} i={i} onClick={() => setEditing(m)} canEdit={canEdit} onAdvance={advance} nextHint={nextHint(m)} onExpense={() => setExpenseFor(m)} />)}
        </ul>
      )}

      <MaterialSheet open={!!editing} onOpenChange={(v) => !v && setEditing(null)}
        pid={pid} phaseId={phId} material={editing === 'new' ? null : editing} />
      <ExpenseSheet open={!!expenseFor} onOpenChange={(v) => !v && setExpenseFor(null)}
        pid={currentProjectId ?? pid} presetMaterial={expenseFor} />
    </div>
  );
}

/** 明细行：名称/品牌/数量 + 归属徽标 + 可点击流转的采购状态徽标 + 预算实际 */
function Row({ m, i, onClick, canEdit, onAdvance, nextHint, onExpense }: {
  m: MaterialRow; i: number; onClick: () => void; canEdit: boolean;
  onAdvance: (m: MaterialRow) => void; nextHint: string; onExpense: () => void;
}) {
  return (
    <li className={cn('flex items-center gap-3 px-4 py-3', i > 0 && 'border-t border-slate-50')}>
      <button className="min-w-0 flex-1 text-left" onClick={onClick}>
        <div className="flex items-center gap-2">
          <span className={cn('truncate text-sm font-medium', m.procurement_status === 'cancelled' && 'text-slate-400 line-through')}>{m.name}</span>
          <span className="shrink-0 text-[10px] text-slate-400">{label(PROCUREMENT_TYPE, m.procurement_type)}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
          {m.space && <span className="shrink-0 rounded bg-slate-100 px-1 text-[10px] text-slate-500">{m.space}</span>}
          {m.brand_model && <span className="truncate">{m.brand_model}</span>}
          {m.quantity != null && <span className="shrink-0">{m.quantity}{m.unit ?? ''}</span>}
          <span className={cn('shrink-0', m.is_over_budget && 'font-medium text-red-500')}>
            {fmtMoneyExact(m.actual_amount)} / {fmtMoneyExact(m.budget_amount)}
          </span>
          {m.is_order_overdue && (
            <span className="shrink-0 rounded bg-red-50 px-1 text-[10px] font-medium text-red-600">
              该下单了
            </span>
          )}
        </div>
        {m.lead_time && !m.is_order_overdue && (
          <div className="mt-0.5 text-[10px] text-slate-300">交期 {m.lead_time}{m.order_deadline ? ` · 最晚 ${m.order_deadline} 下单` : ''}</div>
        )}
      </button>
      {canEdit && (
        <button className="shrink-0 rounded-full p-1.5 text-slate-300 hover:bg-slate-50 hover:text-primary-600" title="记一笔支出" onClick={onExpense}>
          <Wallet size={15} />
        </button>
      )}
      <button disabled={!canEdit || !nextHint}
        className="shrink-0"
        title={nextHint ? `点击推进${nextHint}` : ''}
        onClick={() => onAdvance(m)}>
        <Badge code={m.procurement_status} text={label(PROCUREMENT_STATUS, m.procurement_status) + (nextHint ? ` ${nextHint}` : '')} />
      </button>
    </li>
  );
}