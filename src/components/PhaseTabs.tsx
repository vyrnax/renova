import { useNavigate } from 'react-router-dom';
import { usePhases } from '@/hooks/queries';
import { cn } from '@/lib/utils';
import { ChevronLeft } from 'lucide-react';

export type TabKey = 'plan' | 'drawings' | 'items';

/**
 * 阶段详情导航壳：返回 + 阶段横向切换 + 下划线 Tab。
 * 阶段胶囊即迷你进度条：底色深浅表示完成度。
 */
export function PhaseChrome({ pid, phId, tab }: { pid: string; phId: string; tab: TabKey }) {
  const nav = useNavigate();
  const { data: phases } = usePhases(pid || null);
  const current = phases?.find((p) => p.id === phId);

  return (
    <div className="sticky -top-4 z-20 -mx-4 mb-4 bg-canvas/90 px-4 pb-0 pt-4 backdrop-blur md:-mx-8 md:px-8">
      <div className="mb-2.5 flex items-center gap-1.5">
        <button className="-ml-1 rounded-lg p-1.5 text-stone-500 hover:bg-stone-200/70" onClick={() => nav(-1)}><ChevronLeft size={19} /></button>
        <h1 className="truncate text-[17px] font-bold tracking-tight">{current?.name ?? '阶段'}</h1>
        {current && (
          <span className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-stone-500">{current.progress}%</span>
        )}
      </div>
      {phases && phases.length > 1 && (
        <div className="no-scrollbar mb-2.5 flex gap-1.5 overflow-x-auto">
          {phases.map((p) => (
            <button key={p.id}
              className={cn('shrink-0 rounded-lg px-2.5 py-1 text-xs transition-all',
                p.id === phId
                  ? 'bg-stone-900 font-semibold text-white'
                  : p.is_delayed
                    ? 'bg-red-50 text-red-600 hover:bg-red-100'
                    : 'bg-white text-stone-500 ring-1 ring-stone-200 hover:text-stone-800')}
              onClick={() => nav(`/p/${pid}/phases/${p.id}?tab=${tab}`)}>
              {p.name}
              <span className={cn('ml-1 tabular-nums', p.id === phId ? 'text-stone-300' : 'opacity-50')}>{p.progress}%</span>
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-5 border-b border-stone-200">
        {([['plan', '方案'], ['drawings', '图纸'], ['items', '明细']] as const).map(([k, t]) => (
          <button key={k}
            className={cn('relative -mb-px pb-2.5 pt-1 text-[13px] tracking-wide',
              tab === k ? 'font-semibold text-stone-900' : 'text-stone-400 hover:text-stone-600')}
            onClick={() => nav(`?tab=${k}`)}>
            {t}
            {tab === k && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-stone-900" />}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 从 URL 读取当前 Tab */
export function useTab(): TabKey {
  const q = new URLSearchParams(window.location.search).get('tab');
  return q === 'drawings' || q === 'items' ? q : 'plan';
}