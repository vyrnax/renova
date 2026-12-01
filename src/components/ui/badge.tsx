import type { HTMLAttributes } from 'react';
import { cn, statusTone } from '@/lib/utils';

/** 状态徽标：低饱和底色 + 圆点，安静但可辨 */
export function Badge({ code, text, className, dot, ...props }: HTMLAttributes<HTMLSpanElement> & { code: string; text: string; dot?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-4',
        statusTone[code] ?? 'bg-stone-100 text-stone-500',
        className,
      )}
      {...props}
    >
      {dot !== false && <span className="h-1 w-1 shrink-0 rounded-full bg-current opacity-70" />}
      {text}
    </span>
  );
}