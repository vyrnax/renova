import { useNavigate } from 'react-router-dom';
import { usePhases } from '@/hooks/queries';
import { cn } from '@/lib/utils';
import { ChevronLeft } from 'lucide-react';

export type TabKey = 'plan' | 'drawings' | 'items';

/**
 * 阶段详情外壳的导航：返回 + 阶段横向切换 + Tab 条（计划书 2.2 钻取式）。
 */
export function PhaseChrome({ pid, phId, tab }: { pid: string; phId: string; tab: TabKey }) {
  const nav = useNavigate();
  const { data: phases } = usePhases(pid || null);
  const current = phases?.find((p) => p.id === phId);
  const others = phases ?? [];

  return (
    <div className="sticky -top-4 z-20 -mx-4 mb-3 bg-surface/95 px-4 pb-1 pt-4 backdrop-blur md:-mx-8 md:px-8">
      <div className="mb-2 flex items-center gap-2">
        <button className="rounded-full p-1 hover:bg-slate-100" onClick={() => nav(-1)}><ChevronLeft size={20} /></button>
        <h1 className="truncate text-base font-bold">{current?.name ?? '阶段'}</h1>
      </div>
      {/* 阶段切换器 */}
      <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto">
        {others.map((p) => (
          <button key={p.id}
            className={cn('shrink-0 rounded-full px-3 py-1 text-xs',
              p.id === phId ? 'bg-slate-800 font-medium text-white' : 'bg-slate-100 text-slate-500',
              p.is_delayed && p.id !== phId && 'bg-red-50 text-red-500')}
            onClick={() => nav(`/p/${pid}/phases/${p.id}?tab=${tab}`)}>
            {p.name} <span className="opacity-60">{p.progress}%</span>
          </button>
        ))}
      </div>
      {/* Tab */}
      <div className="flex gap-1 border-b border-slate-200">
        {([['plan', '方案'], ['drawings', '图纸'], ['items', '明细']] as const).map(([k, t]) => (
          <button key={k}
            className={cn('relative px-4 py-2 text-sm', tab === k ? 'font-semibold text-slate-900' : 'text-slate-400 hover:text-slate-600')}
            onClick={() => nav(`?tab=${k}`)}>
            {t}
            {tab === k && <span className="absolute inset-x-3 -bottom-px h-0.5 rounded bg-primary-500" />}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 从路由读取当前 Tab */
export function useTab(): TabKey {
  const q = new URLSearchParams(window.location.search).get('tab');
  return q === 'drawings' || q === 'items' ? q : 'plan';
}