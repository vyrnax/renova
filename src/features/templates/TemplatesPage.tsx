import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAllTemplates, qk } from '@/hooks/queries';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { CHECKLIST_TYPE, label } from '@/lib/dict';
import { friendlyError } from '@/lib/utils';
import type { PhaseTemplate } from '@/types';
import { alertDialog, confirmDialog } from '@/components/ui/dialog';

/** 模板管理（计划书 3.11）：系统模板只读浏览 + 我的模板删除 */
export default function TemplatesPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data: templates, isLoading } = useAllTemplates();
  const [openId, setOpenId] = useState<string | null>(null);

  const system = (templates ?? []).filter((t) => t.is_system);
  const mine = (templates ?? []).filter((t) => !t.is_system);

  async function removeTpl(t: PhaseTemplate) {
    if (!(await confirmDialog(`删除模板「${t.name}」？`, { danger: true, title: '确认删除' }))) return;
    try {
      const { error } = await supabase.from('phase_templates').delete().eq('id', t.id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: qk.templates });
    } catch (e) { void alertDialog(friendlyError(e)); }
  }

  return (
    <div className="page-shell max-w-3xl">
      <div className="mb-4 flex items-center gap-2 pt-6">
        <button className="rounded-full p-1 hover:bg-slate-100" onClick={() => nav(-1)}><ChevronLeft size={20} /></button>
        <h1 className="text-lg font-bold">阶段模板</h1>
      </div>
      {isLoading ? <Skeleton className="h-64" /> : (
        <div className="space-y-4">
          <section>
            <h2 className="mb-2 px-1 text-sm font-semibold text-slate-600">系统模板（只读）</h2>
            <div className="space-y-2">
              {system.map((t) => <TplCard key={t.id} t={t} open={openId === t.id} onToggle={() => setOpenId(openId === t.id ? null : t.id)} />)}
            </div>
          </section>
          <section>
            <h2 className="mb-2 px-1 text-sm font-semibold text-slate-600">我的模板</h2>
            {mine.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-slate-200 bg-white/50 px-4 py-6 text-center text-sm text-slate-400">
                还没有自建模板。在任意阶段的「方案」页底部点「另存为我的模板」即可创建。
              </p>
            ) : (
              <div className="space-y-2">
                {mine.map((t) => (
                  <div key={t.id}>
                    <TplCard t={t} open={openId === t.id} onToggle={() => setOpenId(openId === t.id ? null : t.id)} />
                    <button className="mt-1 text-xs text-red-400 hover:text-red-500" onClick={() => void removeTpl(t)}>删除此模板</button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function TplCard({ t, open, onToggle }: { t: PhaseTemplate; open: boolean; onToggle: () => void }) {
  return (
    <Card className="p-0">
      <button className="flex w-full items-center justify-between px-4 py-3 text-left" onClick={onToggle}>
        <span>
          <span className="text-sm font-semibold">{t.name}</span>
          <span className="ml-2 text-xs text-slate-400">约 {t.default_duration_days ?? '-'} 天 · 权重 {t.default_weight ?? '-'}</span>
        </span>
        {open ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
      </button>
      {open && (
        <div className="border-t border-slate-50 px-4 pb-4">
          {t.description && <p className="mt-2 text-xs text-slate-500">{t.description}</p>}
          <ul className="mt-2 space-y-1.5">
            {(t.items ?? []).slice().sort((a, b) => a.sort_order - b.sort_order).map((i, idx) => (
              <li key={idx} className="text-sm text-slate-600">
                <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{label(CHECKLIST_TYPE, i.type)}</span>
                {i.title}
                {i.detail && <span className="block pl-1 text-xs text-slate-400">{i.detail}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}