import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cn } from '@/lib/utils';

/**
 * 全站唯一按钮：外观用 HeroUI 的 .button 类，元素仍是原生 <button>。
 *
 * 为什么不用 HeroUI 的 <Button>（React Aria）：
 * 它会把 props 过一遍 filterDOMProps，title / type / value / name 等
 * 不在白名单里的原生属性会被静默丢弃（图标按钮的 title 提示就没了）。
 * 而 .button 的 hover / focus-visible / disabled / active 全部有标准 CSS
 * 选择器兜底，挂在原生元素上视觉与状态反馈完全一致，还省掉每个按钮
 * 挂 press/hover/focus 三个 hook 的开销。原生 <button> 自带 Enter/Space
 * 触发，键盘可达性不受影响。
 *
 * 不要给 type 兜底默认值：原生 <button> 在 <form> 内默认就是 submit，
 * 一旦组件写成 type="button"，全站四个表单的提交按钮会集体静默失效
 * （点登录没反应就是这个坑）。需要纯按钮的调用方自己显式声明。
 *
 * 主题层把 --accent 设为墨色，因此 primary 就是"墨色实底"，
 * 与 Renova 一贯的主操作风格一致；黄铜只留给进度与选中态。
 */
const VARIANT_CLASS = {
  default: 'button--primary',
  secondary: 'button--secondary',
  outline: 'button--outline',
  ghost: 'button--ghost',
  danger: 'button--danger-soft',
} as const;

const SIZE_CLASS = {
  default: 'button--md',
  sm: 'button--sm',
  lg: 'button--lg',
  icon: 'button--md',
} as const;

type Variant = keyof typeof VARIANT_CLASS;
type Size = keyof typeof SIZE_CLASS;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** 用唯一子元素（如 <a>）替换外层节点 */
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'default', asChild = false, ...props }, ref) => {
    const classes = cn(
      'button',
      VARIANT_CLASS[variant],
      SIZE_CLASS[size],
      size === 'icon' && 'button--icon-only',
      className,
    );

    // asChild：只借视觉类，不额外产生节点
    if (asChild) return <Slot ref={ref} className={classes} {...(props as object)} />;

    return <button ref={ref} className={classes} {...props} />;
  },
);
Button.displayName = 'Button';
