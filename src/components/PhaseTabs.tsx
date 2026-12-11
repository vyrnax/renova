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
        {/* 固定回阶段列表，不用 nav(-1)：
            从 A 阶段切到 B 阶段是一次 push，nav(-1) 会退回 A 而不是列表，
            用户按"返回"却看到另一个阶段，很反直觉。 */}
        <button className="-ml-1 rounded-lg p-1.5 text-stone-500 hover:bg-stone-200/70"
          onClick={() => nav(`/p/${pid}/phases`)}><ChevronLeft size={19} /></button>
        <h1 className="truncate text-[17px] font-bold tracking-tight">{current?.name ?? '阶段'}</h1>
        {current && (
          <span className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-stone-500">{current.progress}%</span>
        )}
      </div>
      {phases && phases.length > 1 && (
        <div className="no-scrollbar mb-2.5 flex gap-1.5 overflow-x-auto">
          {[...phases].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.sort_order - b.sort_order).map((p) => (
            <button key={p.id}
              className={cn('shrink-0 rounded-lg px-2.5 py-1 text-xs transition-all',
                !p.is_active
                  ? 'bg-stone-100 text-stone-400 ring-1 ring-stone-200 line-through'
                  : p.id === phId
                    ? 'bg-stone-900 font-semibold text-white'
                    : p.is_delayed
                      ? 'bg-red-50 text-red-600 hover:bg-red-100'
                      : 'bg-white text-stone-500 ring-1 ring-stone-200 hover:text-stone-800')}
              onClick={() => nav(`/p/${pid}/phases/${p.id}?tab=${tab}`)}>
              {p.name}
              {/* 停用阶段不显示百分比：它已经退出总进度，
                  这里再挂个"100%"只会让人拿它去对总进度而对不上 */}
              {p.is_active && (
                <span className={cn('ml-1 tabular-nums', p.id === phId ? 'text-stone-300' : 'opacity-50')}>{p.progress}%</span>
              )}
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-5 border-b border-stone-200">
        {/* 需求27：图纸挪到最后。方案(怎么做) -> 明细(买什么) 是施工中的主线，
            图纸是参考资料，放最后不挡主流程 */}
        {([['plan', '方案'], ['items', '明细'], ['drawings', '图纸']] as const).map(([k, t]) => (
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