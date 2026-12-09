import { G2Chart } from './G2Chart';
import { fmtDate, diffDays, today } from '@/lib/dates';

/** 与主题同源的排期色：实=墨、计划=黄铜、推算=浅石灰、停用=更浅 */
const C_ACTUAL = '#1c1917';
const C_PLANNED = '#b9863b';
const C_DERIVED = '#d6d3d1';
const C_TODAY = '#dc2626';

const SOURCE_LABEL: Record<string, string> = {
  actual: '实际开工',
  planned: '按计划',
  derived: '顺延推算',
  project: '项目开工日',
  none: '未定',
};

export interface GanttRow {
  phase_id: string;
  phase_name: string;
  sort_order: number;
  status: string;
  is_active: boolean;
  progress: number;
  start_date: string | null;
  end_date: string | null;
  duration_days: number | null;
  start_source: string;
  gap_days: number | null;
}

/**
 * 阶段甘特图（计划书 需求17）：横轴=日期，每行一个阶段区间条。
 * 回答三个问题：周期多长、阶段有没有交叉重叠、中间有没有断档。
 * 日期轴的实现：把日期统一换算成「距原点天数」，避免 G2 时间轴的时区坑。
 */
export function PhaseGantt({ rows }: { rows: GanttRow[] }) {
  const withDates = rows.filter((r) => r.is_active && r.start_date && r.end_date);
  const noDates = rows.filter((r) => r.is_active && (!r.start_date || !r.end_date));
  const inactive = rows.filter((r) => !r.is_active);

  if (!withDates.length) {
    return (
      <div className="rounded-lg bg-stone-50 px-4 py-6 text-center text-xs text-stone-400">
        暂无可排期的阶段：给阶段填上计划/实际开工日期后，这里会显示工期、交叉与断档
      </div>
    );
  }

  const now = today();
  // 原点取「最早开工」与「项目开始」中更早者；右端至少盖到今天
  const dates = withDates.flatMap((r) => [r.start_date as string, r.end_date as string]).concat(now);
  const origin = dates.reduce((a, b) => (a < b ? a : b));
  const last = dates.reduce((a, b) => (a > b ? a : b));
  const totalDays = Math.max(1, diffDays(origin, last) + 1);
  const off = (d: string) => diffDays(origin, d);

  // 倒序传入：transpose 之后 band 轴自下而上排，反转后第一个阶段出现在最上方
  const data = [...withDates]
    .sort((a, b) => b.sort_order - a.sort_order)
    .map((r) => ({
      name: r.phase_name,
      s: off(r.start_date as string),
      e: off(r.end_date as string) + 1, // 含首尾：末日的条延伸到次日零点
      days: r.duration_days ?? 0,
      source: SOURCE_LABEL[r.start_source] ?? r.start_source,
      status: r.status,
      sd: r.start_date as string,
      ed: r.end_date as string,
    }));

  const height = Math.max(150, data.length * 34 + 56);
  const gapIssues = withDates
    .filter((r) => r.gap_days !== null && r.gap_days !== 0 && r.start_source !== 'derived')
    .map((r) => ({ name: r.phase_name, gap: r.gap_days as number }));

  return (
    <div>
      <G2Chart
        height={height}
        deps={[JSON.stringify(data), now, origin, totalDays]}
        build={(chart: any) => {
          chart.options({
            type: 'view',
            data,
            coordinate: { transform: [{ type: 'transpose' }] },
            // 轴在 view 级声明：子 mark 的 axis 在组合视图里不可靠
            // x=阶段名（transpose 后画在纵侧）、y=天数（画在底部，格式化成日期）
            axis: {
              x: { title: false, tick: false, labelFontSize: 12, labelFill: '#57534e', grid: false },
              y: {
                title: false,
                tickCount: Math.min(7, Math.max(3, Math.ceil(totalDays / 15))),
                labelFormatter: (v: number) => tickLabel(addOrigin(origin, v)),
                labelFontSize: 10,
                labelFill: '#a8a29e',
                gridLineDash: [3, 3],
                gridStroke: '#e7e5e4',
              },
            },
            children: [
              {
                type: 'interval',
                encode: { x: 'name', y: ['s', 'e'], color: 'source' },
                scale: {
                  y: { type: 'linear', domain: [0, totalDays], nice: false },
                  color: { domain: ['实际开工', '按计划', '顺延推算', '项目开工日'], range: [C_ACTUAL, C_PLANNED, C_DERIVED, C_PLANNED] },
                  x: { padding: 0.28 },
                },
                style: { radius: 5, maxWidth: 14 },
                tooltip: {
                  items: [
                    { name: '周期', value: (d: any) => `${fmtDate(d.sd)} ~ ${fmtDate(d.ed)}` },
                    { name: '工期', value: (d: any) => `${d.days} 天` },
                    { name: '口径', value: (d: any) => d.source },
                  ],
                },
                labels: [
                  {
                    text: (d: any) => `${d.days}天`,
                    position: 'right',
                    style: { fill: '#a8a29e', fontSize: 10, textBaseline: 'middle', dx: 4 },
                  },
                ],
              },
              // 今天标线：红色竖虚线，一眼看出哪些阶段该动却没动
              {
                type: 'lineY',
                data: [{ day: off(now) + 0.5 }],
                encode: { y: 'day' },
                style: { stroke: C_TODAY, lineWidth: 1, lineDash: [4, 3], strokeOpacity: 0.7 },
                tooltip: false,
              },
            ],
            legend: false,
            animate: { enter: { duration: 450 } },
          });
          return chart.render();
        }}
      />
      {/* 图例与异常说明：颜色语义 + 断档/交叉，宁可写一行字也不让用户猜 */}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-400">
        <Legend color={C_ACTUAL} text="实际开工" />
        <Legend color={C_PLANNED} text="按计划/推算" />
        <span className="inline-flex items-center gap-1"><i className="h-px w-3 border-t border-dashed border-red-500" />今天</span>
        {gapIssues.map((g) => (
          <span key={g.name} className="text-amber-600">
            {g.name}前{g.gap > 0 ? `断档 ${g.gap} 天` : `提前 ${-g.gap} 天插入(交叉)`}
          </span>
        ))}
      </div>
      {(noDates.length > 0 || inactive.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {noDates.map((r) => (
            <span key={r.phase_id} className="rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-400">{r.phase_name} · 排期待定</span>
          ))}
          {inactive.map((r) => (
            <span key={r.phase_id} className="rounded bg-stone-50 px-1.5 py-0.5 text-[11px] text-stone-300 line-through">{r.phase_name} · 已停用</span>
          ))}
        </div>
      )}
    </div>
  );
}

/** 刻度标签：同一年只显示 MM-DD，跨年才带年份，省地方 */
function tickLabel(d: string): string {
  return d.slice(5);
}

/** origin + n 天，返回 yyyy-MM-dd */
function addOrigin(origin: string, n: number): string {
  const t = new Date(origin + 'T00:00:00');
  t.setDate(t.getDate() + n);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <i className="h-2 w-2 rounded-sm" style={{ background: color }} />
      {text}
    </span>
  );
}
