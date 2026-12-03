import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * 状态徽标：HeroUI 的 .chip 体系。
 * code 是数据库里的英文状态，这里集中映射到语义色，页面不各写各的。
 */
const CHIP_TONE: Record<string, string> = {
  // 阶段 / 项目状态
  not_started: 'chip--secondary text-muted',
  planning: 'chip--secondary text-muted',
  in_progress: 'chip--accent',
  paused: 'chip--secondary text-muted',
  completed: 'chip--success',
  delayed: 'chip--danger',
  failed: 'chip--danger',
  // 采购状态
  to_select: 'chip--secondary text-muted',
  selected: 'chip--accent',
  ordered: 'chip--accent',
  arrived: 'chip--success',
  installed: 'chip--success',
  cancelled: 'chip--secondary text-muted line-through',
  // 验收 / 待办
  pending: 'chip--warning',
  done: 'chip--success',
};

export function Badge({ code, text, className, dot, ...props }: HTMLAttributes<HTMLSpanElement> & { code: string; text: string; dot?: boolean }) {
  return (
    <span className={cn('chip chip--sm gap-1', CHIP_TONE[code] ?? 'chip--secondary text-muted', className)} {...props}>
      {dot !== false && <span className="h-1 w-1 shrink-0 rounded-full bg-current opacity-70" />}
      {text}
    </span>
  );
}
