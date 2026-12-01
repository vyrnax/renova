import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** 空状态：细虚线框，一句话 + 一行提示 */
export function EmptyState({ icon, title, hint, action }: {
  icon?: ReactNode; title: string; hint?: string; action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 px-6 py-12 text-center">
      {icon && <div className="text-stone-300">{icon}</div>}
      <p className="text-sm font-medium text-stone-600">{title}</p>
      {hint && <p className="max-w-60 text-xs leading-5 text-stone-400">{hint}</p>}
      {action}
    </div>
  );
}

/** 页面头部：大标题 + 操作区（字重 700，紧字距） */
export function PageHeader({ title, sub, extra }: { title: string; sub?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-xl font-bold tracking-tight">{title}</h1>
        {sub && <div className="mt-1 text-xs text-stone-500">{sub}</div>}
      </div>
      {extra && <div className="shrink-0">{extra}</div>}
    </div>
  );
}

/**
 * 进度条：4px 高、圆头、黄铜填充（完成态转苔绿）。
 * 高级感来自"细"，不要胖条。
 */
export function ProgressBar({ value, tone, className }: { value: number; tone?: string; className?: string }) {
  return (
    <div className={cn('h-1 w-full overflow-hidden rounded-full bg-stone-200/80', className)}>
      <div
        className={cn('h-full rounded-full transition-[width] duration-500 ease-out', tone ?? 'bg-primary-500')}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

/** 分段控件：胶囊容器内白块浮起，选中态带阴影而非变色 */
export function Segmented<T extends string>({ options, value, onChange }: {
  options: Array<{ value: T; label: string; badge?: number }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex items-center gap-0.5 rounded-full border border-stone-200 bg-stone-100/80 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            'flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[13px] leading-5',
            value === o.value
              ? 'bg-white font-semibold text-stone-900 shadow-[0_1px_3px_rgba(28,25,23,0.08)]'
              : 'text-stone-500 hover:text-stone-700',
          )}
        >
          {o.label}
          {o.badge !== undefined && o.badge > 0 && (
            <span className={cn('min-w-4 rounded-full px-1 text-center text-[10px] leading-4',
              value === o.value ? 'bg-stone-900 text-white' : 'bg-stone-200 text-stone-500')}>
              {o.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/** 加载骨架 */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-stone-200/60', className)} />;
}