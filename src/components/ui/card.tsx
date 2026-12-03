import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * 全站唯一卡片：视觉走 HeroUI 的语义 token（surface 底、border 细线、
 * radius-3xl 圆角、surface-shadow 极浅投影），但保持 block 布局。
 *
 * 为什么不直接用 HeroUI 的 .card：它是 flex flex-col，会把没有写宽度的
 * 行内子元素（如「选择文件」这种 inline-flex <label>）拉成整行。
 * 旧卡片一直是 block，35 个调用点里的间距都靠各自的 mb 与 space-y 控制，
 * 换成 flex 会连带改变所有卡片的内部节奏。这里只借外观，不动布局语义。
 *
 * 内距是新加的：旧卡片没有 padding，28/35 个调用点的内容直接贴在边框上，
 * 这正是「没有边界感」的来源。
 */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-(--radius-3xl) border border-border bg-surface p-4 shadow-surface sm:p-5',
        className,
      )}
      {...props}
    />
  );
}

/** 卡片标题行：左标题右操作 */
export function CardHeader({ title, extra }: { title: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h3 className="min-w-0 truncate text-[13px] font-semibold tracking-wide text-surface-foreground">{title}</h3>
      {extra}
    </div>
  );
}
