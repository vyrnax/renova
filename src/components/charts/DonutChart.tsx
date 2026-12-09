import { G2Chart } from './G2Chart';
import { fmtMoney } from '@/lib/format';

/** 分段色板：与主题同源（墨 / 黄铜 / 石灰阶），避免彩虹色破坏简约感 */
const INK = '#1c1917';
const BRASS = '#b9863b';

/**
 * 环形图。中心显示一条汇总数字（通常是总预算）。
 * 两种用法（计划书 需求16/17）：
 * 1. 预算消耗环：[已支出, 剩余]，中心 = 总预算；
 * 2. 支出构成环：按类别/阶段分段，中心 = 合计支出。
 */
export interface DonutSlice {
  name: string;
  value: number;
}

export function DonutChart({ slices, centerLabel, centerValue, height = 240, colors }: {
  slices: DonutSlice[];
  centerLabel: string;
  centerValue: string;
  height?: number;
  /** 可选：按分段顺序指定颜色（预算环用固定两色，构成环用默认色板） */
  colors?: string[];
}) {
  const data = slices.filter((s) => s.value > 0);
  if (!data.length) {
    return (
      <div className="flex items-center justify-center rounded-lg bg-stone-50 text-xs text-stone-400" style={{ height }}>
        暂无数据
      </div>
    );
  }
  return (
    <div className="relative">
      <G2Chart
        height={height}
        deps={[JSON.stringify(data), centerLabel, centerValue]}
        build={(chart: any) => {
          chart.options({
            type: 'interval',
            data,
            coordinate: { type: 'theta', outerRadius: 0.88, innerRadius: 0.66 },
            encode: { y: 'value', color: 'name' },
            scale: {
              color: colors
                ? { domain: data.map((d) => d.name), range: colors.slice(0, data.length) }
                : { range: [INK, BRASS, '#a8a29e', '#d6c39a', '#78716c', '#e7e5e4', '#57534e', '#c9a86a'] },
            },
            style: { inset: 2, radius: 4 },
            axis: false,
            legend: false,
            tooltip: {
              items: [{ channel: 'y', name: 'name', valueFormatter: (v: number) => fmtMoney(v) }],
            },
            animate: { enter: { duration: 500 } },
          });
          return chart.render();
        }}
      />
      {/* 中心文字浮在 canvas 上：G2 的 annotations 走插件包，这里用 DOM 更省事也更可控 */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl font-bold leading-none tracking-tight tabular-nums text-stone-900">{centerValue}</span>
        <span className="mt-1.5 text-xs text-stone-400">{centerLabel}</span>
      </div>
    </div>
  );
}
