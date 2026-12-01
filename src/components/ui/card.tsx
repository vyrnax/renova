import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** 全站唯一卡片：白底 · 细线 · 12px 圆角 · 极浅投影（不嵌套） */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]',
        className,
      )}
      {...props}
    />
  );
}

/** 卡片标题行：小字重、大字距的标签风格 */
export function CardHeader({ title, extra }: { title: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h3 className="text-[13px] font-semibold tracking-wide text-stone-900">{title}</h3>
      {extra}
    </div>
  );
}