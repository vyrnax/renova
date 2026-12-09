/**
 * G2 图表的 React 适配层。
 *
 * 两个必须处理的点：
 * 1. 体积：G2 约 1MB，绝不能进主包。这里用动态 import 加载，Vite 会切成
 *    独立 chunk，只有真正渲染图表的页面才会下载它。
 * 2. StrictMode：开发环境 effect 会「挂载→卸载→再挂载」跑两遍。不在 cleanup
 *    里销毁的话，第二次挂载时容器里还留着上一轮的 canvas，表现为图表重叠或
 *    尺寸算错。这里用 disposed 标记挡住已过期的异步回调，并手动清空容器。
 */
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** 模块级缓存 Chart 构造器，多个图表共用一份，不重复解析 */
let ChartCtor: any = null;
async function loadChart() {
  if (ChartCtor) return ChartCtor;
  const mod = await import('@antv/g2');
  ChartCtor = mod.Chart;
  return ChartCtor;
}

/**
 * 声明式渲染一个 G2 图表。
 * @param build 拿到 Chart 实例后设置 option 并 render
 * @param deps  依赖数据；变化时销毁重建（图表数据量小，重建比 diff 更可靠）
 */
export function G2Chart({ build, height = 240, className, deps }: {
  build: (chart: any) => void | Promise<void>;
  height?: number;
  className?: string;
  deps: unknown[];
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let chart: any = null;

    void (async () => {
      try {
        const Chart = await loadChart();
        // await 之后原容器可能已被 StrictMode 卸载
        if (disposed || !hostRef.current) return;
        chart = new Chart({ container: hostRef.current, autoFit: true });
        await build(chart);
        if (!disposed) setFailed(false);
      } catch (e) {
        // 图表挂了不该把整页带崩：留一行说明，同样的数据在下方列表里也能看到
        if (!disposed) setFailed(true);
        console.warn('[G2Chart] 渲染失败', e);
      }
    })();

    return () => {
      disposed = true;
      try { chart?.destroy(); } catch { /* 已销毁 */ }
      host.innerHTML = '';
    };
    // deps 由调用方决定，这里不展开
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  if (failed) {
    return (
      <div
        className={cn('flex items-center justify-center rounded-lg bg-stone-50 text-xs text-stone-400', className)}
        style={{ height }}
      >
        图表加载失败 · 数据见下方列表
      </div>
    );
  }
  return <div ref={hostRef} className={className} style={{ height }} />;
}
