import { useParams, useNavigate } from 'react-router-dom';
import { ClipboardCheck, ShoppingCart, HelpCircle, Wrench } from 'lucide-react';
import { useDashboard, useUpsertChecklist } from '@/hooks/queries';
import { useOutletContext } from 'react-router-dom';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PageHeader, EmptyState, Skeleton } from '@/components/ui/misc';
import { label, PROCUREMENT_STATUS } from '@/lib/dict';
import { friendlyError } from '@/lib/utils';
import type { ProjectRow } from '@/types';
import { alertDialog } from '@/components/ui/dialog';

/** 待办中心（计划书 3.8）：验收/前置 + 自购未下单 + 归属待定，点击直达定位 */
export default function TodosPage() {
  const { pid = '' } = useParams();
  const nav = useNavigate();
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const canEdit = project.my_role === 'admin' || project.my_role === 'editor';
  const { data, isLoading } = useDashboard(pid || null);
  const upsert = useUpsertChecklist();

  if (isLoading || !data) return <Skeleton className="h-64" />;

  const rework = data.todos.filter((t) => t.kind === 'rework');
  const acceptance = data.todos.filter((t) => t.kind === 'acceptance');
  const purchase = data.todos.filter((t) => t.kind === 'purchase');
  const pendingOwner = data.todos.filter((t) => t.kind === 'pending_owner');

  const go = (phaseId: string, tab: string) => nav(`/p/${pid}/phases/${phaseId}?tab=${tab}`);

  return (
    <div>
      <PageHeader title="待办与验收" sub={`共 ${data.todos.length} 项`} />
      {data.todos.length === 0 ? (
        <EmptyState title="全部完成，没有待办" hint="去仪表盘看看有没有新提醒吧" />
      ) : (
        <div className="space-y-4">
          {rework.length > 0 && (
            <Card className="border-red-200 bg-red-50/40">
              <CardHeader title={<span className="flex items-center gap-1.5 text-red-700"><Wrench size={15} />待整改（{rework.length}）· 施工方改完再勾</span>} />
              <ul className="divide-y divide-red-100/70">
                {rework.map((t) => (
                  <li key={t.id} className="flex items-start gap-3 py-2.5">
                    <button className="mt-0.5 shrink-0 rounded-md border border-red-300 bg-white px-2 py-0.5 text-[11px] text-red-600 hover:bg-red-50 disabled:opacity-40"
                      disabled={!canEdit}
                      onClick={async () => {
                        try { await upsert.mutateAsync({ id: t.id, project_id: pid, phase_id: t.phase_id, status: 'done' }); }
                        catch (e) { void alertDialog(friendlyError(e)); }
                      }}>
                      完成
                    </button>
                    <button className="min-w-0 flex-1 text-left" onClick={() => go(t.phase_id, 'plan')}>
                      <span className="block text-sm">
                        <span className="mr-2 text-xs text-slate-400">{t.phase_name}</span>{t.title}
                        {t.space && <span className="ml-1.5 rounded bg-white px-1 text-[10px] text-slate-500">{t.space}</span>}
                      </span>
                      {t.fail_note && <span className="mt-0.5 block text-xs text-red-600">{t.fail_note}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {acceptance.length > 0 && (
            <Card>
              <CardHeader title={<span className="flex items-center gap-1.5"><ClipboardCheck size={15} className="text-[var(--renova-brass)]" />验收与前置（{acceptance.length}）</span>} />
              <ul className="divide-y divide-slate-50">
                {acceptance.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 py-2.5">
                    {canEdit && t.type === 'acceptance' ? (
                      <button className="h-5 w-5 shrink-0 rounded-full border border-slate-300 hover:border-emerald-500"
                        onClick={async () => {
                          try { await upsert.mutateAsync({ id: t.id, project_id: pid, phase_id: t.phase_id, status: 'done' }); }
                          catch (e) { void alertDialog(friendlyError(e)); }
                        }} />
                    ) : <span className="h-5 w-5 shrink-0" />}
                    <button className="min-w-0 flex-1 text-left text-sm" onClick={() => go(t.phase_id, 'plan')}>
                      <span className="mr-2 text-xs text-slate-400">{t.phase_name}</span>{t.title}
                    </button>
                    <Badge code="pending" text={t.type === 'precondition' ? '前置' : '验收'} />
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {purchase.length > 0 && (
            <Card>
              <CardHeader title={<span className="flex items-center gap-1.5"><ShoppingCart size={15} className="text-primary-600" />自购待办（{purchase.length}）</span>} />
              <ul className="divide-y divide-slate-50">
                {purchase.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 py-2.5">
                    <button className="min-w-0 flex-1 text-left text-sm" onClick={() => go(t.phase_id, 'items')}>
                      <span className="mr-2 text-xs text-slate-400">{t.phase_name}</span>{t.title}
                    </button>
                    <span className="shrink-0 text-xs text-slate-400">{label(PROCUREMENT_STATUS, t.procurement_status ?? 'to_select')}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {pendingOwner.length > 0 && (
            <Card className="border-amber-200">
              <CardHeader title={<span className="flex items-center gap-1.5"><HelpCircle size={15} className="text-amber-600" />归属待定（{pendingOwner.length}）· 尽快和施工方确认</span>} />
              <ul className="divide-y divide-slate-50">
                {pendingOwner.map((t) => (
                  <li key={t.id}>
                    <button className="w-full py-2.5 text-left text-sm" onClick={() => go(t.phase_id, 'items')}>
                      <span className="mr-2 text-xs text-slate-400">{t.phase_name}</span>{t.title}
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}