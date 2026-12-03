import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * 通用展示原语。能挂 HeroUI 类的就挂类（Skeleton），
 * 结构差异大的（进度条/分段控件/空状态）保持自定义实现但统一走语义 token，
 * 避免同一个界面里出现两套圆角、两套灰阶。
 */

/** 空状态：细虚线框，一句话 + 一行提示 */
export function EmptyState({ icon, title, hint, action }: {
  icon?: ReactNode; title: string; hint?: string; action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-(--radius) border border-dashed border-border bg-surface/40 px-6 py-12 text-center">
      {icon && <div className="text-muted/50">{icon}</div>}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {hint && <p className="max-w-60 text-xs leading-5 text-muted">{hint}</p>}
      {action}
    </div>
  );
}

/** 页面头部：大标题 + 操作区 */
export function PageHeader({ title, sub, extra }: { title: string; sub?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-xl font-bold tracking-tight text-foreground">{title}</h1>
        {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
      </div>
      {extra && <div className="shrink-0">{extra}</div>}
    </div>
  );
}

/**
 * 进度条：4px 高、圆头、黄铜填充（完成态由调用方传 tone 转苔绿）。
 * 高级感来自“细”，不用 HeroUI 默认那条粗轨道。
 */
export function ProgressBar({ value, tone, className }: { value: number; tone?: string; className?: string }) {
  return (
    <div className={cn('h-1 w-full overflow-hidden rounded-full bg-default', className)}>
      <div
        className={cn('h-full rounded-full transition-[width] duration-500 ease-out', tone ?? 'bg-[var(--renova-brass)]')}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

/** 分段控件：surface 凹槽内白块浮起，选中态靠投影而非变色 */
export function Segmented<T extends string>({ options, value, onChange }: {
  options: Array<{ value: T; label: string; badge?: number }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex items-center gap-0.5 rounded-full border border-border bg-surface-secondary p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            'flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[13px] leading-5 transition-colors',
            value === o.value
              ? 'bg-surface font-semibold text-surface-foreground shadow-surface'
              : 'text-muted hover:text-foreground',
          )}
        >
          {o.label}
          {o.badge !== undefined && o.badge > 0 && (
            <span className={cn('min-w-4 rounded-full px-1 text-center text-[10px] leading-4 tabular-nums',
              value === o.value ? 'bg-accent text-accent-foreground' : 'bg-default text-muted')}>
              {o.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/** 加载骨架：HeroUI 的 shimmer（utilities 层的 rounded 覆盖 .skeleton 的默认小圆角） */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-(--radius)', className)} />;
}
