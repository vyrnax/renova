import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** 卡片容器 */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl border border-slate-200 bg-white p-4 shadow-sm', className)} {...props} />;
}

/** 卡片标题行 */
export function CardHeader({ title, extra }: { title: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
      {extra}
    </div>
  );
}