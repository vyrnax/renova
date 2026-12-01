import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** 空状态占位 */
export function EmptyState({ icon, title, hint, action }: {
  icon?: ReactNode; title: string; hint?: string; action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-white/50 px-6 py-10 text-center">
      {icon && <div className="text-slate-300">{icon}</div>}
      <p className="text-sm font-medium text-slate-600">{title}</p>
      {hint && <p className="text-xs text-slate-400">{hint}</p>}
      {action}
    </div>
  );
}

/** 页面顶部：标题 + 操作区 */
export function PageHeader({ title, sub, extra }: { title: string; sub?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-lg font-bold">{title}</h1>
        {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
      </div>
      {extra && <div className="shrink-0">{extra}</div>}
    </div>
  );
}

/** 进度条（横向） */
export function ProgressBar({ value, tone }: { value: number; tone?: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div
        className={cn('h-full rounded-full transition-all', tone ?? (value >= 100 ? 'bg-emerald-500' : 'bg-primary-500'))}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

/** 分段控件（全部/自购/待定） */
export function Segmented<T extends string>({ options, value, onChange }: {
  options: Array<{ value: T; label: string; badge?: number }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-full bg-slate-100 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            'flex items-center gap-1 rounded-full px-3.5 py-1.5 text-sm transition-all',
            value === o.value ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-500',
          )}
        >
          {o.label}
          {o.badge !== undefined && o.badge > 0 && (
            <span className="rounded-full bg-primary-100 px-1.5 text-xs text-primary-700">{o.badge}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** 加载骨架 */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-slate-100', className)} />;
}