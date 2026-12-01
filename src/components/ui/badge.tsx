import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { statusTone } from '@/lib/utils';

/** 状态徽标：tone 由 statusTone 映射 */
export function Badge({ code, text, className, ...props }: HTMLAttributes<HTMLSpanElement> & { code: string; text: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', statusTone[code] ?? 'bg-slate-100 text-slate-600', className)} {...props}>
      {text}
    </span>
  );
}