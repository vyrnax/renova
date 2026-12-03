import { forwardRef } from 'react';
import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * 表单控件：外观直接挂 HeroUI 的 .input / .textarea 类。
 *
 * 为什么不换成 HeroUI 的 <Input>：它是 React Aria 组件，onChange 回调给的是
 * 字符串值而不是事件对象，全站 120+ 处 onChange={(e) => e.target.value} 会当场失效。
 * HeroUI 的 .input 状态全部走标准 CSS 选择器（:focus / :disabled / :autofill），
 * 因此挂在原生元素上视觉与交互完全一致，语义零损失。
 */

/** 下拉箭头：内联 SVG，避免依赖字体或图标字体 */
const CHEVRON =
  'bg-[url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%2378716c%22 stroke-width=%222%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E")] bg-[position:right_0.7rem_center] bg-no-repeat pr-9';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn('input w-full', className)} {...props} />,
);
Input.displayName = 'Input';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea ref={ref} className={cn('textarea w-full min-h-20 leading-6', className)} {...props} />
  ),
);
Textarea.displayName = 'Textarea';

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <select ref={ref} className={cn('input w-full cursor-pointer appearance-none', CHEVRON, className)} {...props}>
      {children}
    </select>
  ),
);
Select.displayName = 'Select';

/** 字段容器：HeroUI 的 .label 口径（小字重、弱化色），控件由子元素自带样式 */
export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      <span className="label text-xs text-muted">{label}</span>
      {children}
    </label>
  );
}
