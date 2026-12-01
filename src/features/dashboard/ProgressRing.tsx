import { cn } from '@/lib/utils';

/**
 * 环形进度。尺寸由外部控制（移动 112 / 桌面 132）。
 * 线宽随尺寸约 7.5% 缩放；黄铜色，完成态转墨青。
 */
export function ProgressRing({ value, size = 112, done, className }: {
  value: number; size?: number; done?: boolean; className?: string;
}) {
  const stroke = Math.max(6, Math.round(size * 0.075));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.min(100, Math.max(0, value));
  return (
    <div className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e7e5e4" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={done || pct >= 100 ? '#0d9488' : '#b9863b'}
          strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-bold leading-none tracking-tight tabular-nums text-stone-900" style={{ fontSize: size * 0.26 }}>
          {pct}
          <span className="text-stone-400" style={{ fontSize: size * 0.13 }}>%</span>
        </span>
        <span className="mt-1 text-stone-400" style={{ fontSize: Math.max(9, size * 0.09) }}>总进度</span>
      </div>
    </div>
  );
}