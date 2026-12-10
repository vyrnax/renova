import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RefreshCw, ArrowDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/** 触发刷新需要拉过的距离（px）；阻尼后的视觉位移 */
const THRESHOLD = 56;
const MAX_PULL = 84;

/**
 * 移动端下拉刷新（需求18）。
 *
 * 只在页面滚到顶部时接管触摸下拉，其余滚动行为完全交还浏览器：
 * - touchmove 用非 passive 监听，才能 preventDefault 掉浏览器的
 *   原生下拉（Chrome 自带的整页刷新在 PWA standalone 下不可控）；
 * - 位移做 0.38 阻尼，拉到阈值松手才真正调 onRefresh；
 * - 指示器 fixed 在视口顶部，pointer-events-none，不挡任何点击。
 */
export function PullToRefresh({ onRefresh, children }: {
  onRefresh: () => Promise<unknown>;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // 回调与状态放 ref：原生监听器只挂一次，避免闭包读到旧值
  const pullRef = useRef(0);
  const startYRef = useRef<number | null>(null);
  const refreshingRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  refreshingRef.current = refreshing;

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const set = (v: number) => { pullRef.current = v; setPull(v); };

    function onStart(e: TouchEvent) {
      if (refreshingRef.current) return;
      startYRef.current = window.scrollY <= 0 ? e.touches[0].clientY : null;
    }
    function onMove(e: TouchEvent) {
      if (startYRef.current == null || refreshingRef.current) return;
      const dy = e.touches[0].clientY - startYRef.current;
      if (dy <= 0) { set(0); return; }
      // 顶部继续下拉才接管；一旦页面被拉动就交还给浏览器
      if (window.scrollY > 0) { startYRef.current = null; set(0); return; }
      e.preventDefault();
      set(Math.min(MAX_PULL, dy * 0.38));
    }
    async function onEnd() {
      startYRef.current = null;
      if (pullRef.current < THRESHOLD || refreshingRef.current) { set(0); return; }
      setRefreshing(true);
      set(THRESHOLD * 0.6);
      try { await onRefreshRef.current(); } catch { /* 失败也要收手 */ }
      setRefreshing(false);
      set(0);
    }

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  const ready = pull >= THRESHOLD;
  return (
    <div ref={rootRef}>
      {children}
      {(pull > 4 || refreshing) && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center">
          <span className={cn(
            'mt-2 flex h-9 w-9 items-center justify-center rounded-full bg-stone-900 text-white shadow-lg transition-transform',
            refreshing ? 'opacity-90' : 'opacity-80',
          )} style={{ transform: `translateY(${refreshing ? 0 : pull - 46}px)` }}>
            {refreshing
              ? <RefreshCw size={16} className="animate-spin" />
              : <ArrowDown size={16} className={cn('transition-transform', ready && 'rotate-180')} />}
          </span>
        </div>
      )}
    </div>
  );
}
