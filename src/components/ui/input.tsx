import { forwardRef, useRef } from 'react';
import type {
  InputHTMLAttributes, MutableRefObject, Ref, SelectHTMLAttributes, TextareaHTMLAttributes,
} from 'react';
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

/** 原生日历图标在输入框右侧约 40px 内；点它时浏览器已经自己弹了 */
const PICKER_ICON_ZONE = 44;

/**
 * 日期输入：点框内任意位置都弹出选择器。
 *
 * 桌面 Chrome/Edge 默认只有右侧那个小日历图标可点，要点中约 20px 宽的区域，
 * 手机上尤其难按。这里在 click 时调用原生 showPicker()，把整框变成热区。
 *
 * 两个坑：
 * 1. 点击落在原生日历图标上时，浏览器已经弹出选择器，再调一次 showPicker()
 *    会重复触发（表现是"闪一下又关掉"），所以按 offsetX 把图标区排除掉；
 * 2. showPicker() 只能在用户手势里调用，且 disabled / 不支持时会抛错，
 *    因此整体包 try/catch，失败就退回原生行为（点图标仍可用）。
 */
export const DateInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(
  ({ className, onClick, ...props }, outerRef) => {
    const innerRef = useRef<HTMLInputElement | null>(null);
    return (
      <Input
        type="date"
        className={className}
        onClick={(e) => {
          onClick?.(e);
          const el = innerRef.current;
          if (!el || el.disabled || el.readOnly) return;
          if (el.clientWidth - e.nativeEvent.offsetX <= PICKER_ICON_ZONE) return;
          try {
            el.showPicker?.();
          } catch {
            /* 非用户手势或浏览器不支持：保持原生交互即可 */
          }
        }}
        ref={mergeRefs(innerRef, outerRef)}
        {...props}
      />
    );
  },
);
DateInput.displayName = 'DateInput';

/** 把内部 ref 与外部转发 ref 合成一个 callback ref */
function mergeRefs(
  inner: MutableRefObject<HTMLInputElement | null>,
  outer: Ref<HTMLInputElement>,
): (node: HTMLInputElement | null) => void {
  return (node) => {
    inner.current = node;
    if (typeof outer === 'function') outer(node);
    else if (outer) (outer as MutableRefObject<HTMLInputElement | null>).current = node;
  };
}

/** 字段容器：HeroUI 的 .label 口径（小字重、弱化色），控件由子元素自带样式 */
export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      <span className="label text-xs text-muted">{label}</span>
      {children}
    </label>
  );
}
