import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/**
 * 全站唯一按钮体系：
 * 主操作 = 墨色实底（克制、高级）；黄铜色只留给进度与状态高亮，不做按钮色。
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-all disabled:pointer-events-none disabled:opacity-45 active:scale-[0.985]',
  {
    variants: {
      variant: {
        default: 'bg-stone-900 text-white hover:bg-stone-700',
        secondary: 'bg-stone-100 text-stone-800 hover:bg-stone-200',
        outline: 'border border-stone-300 bg-white text-stone-700 hover:border-stone-400 hover:bg-stone-50',
        ghost: 'text-stone-500 hover:bg-stone-100 hover:text-stone-800',
        danger: 'bg-white text-red-600 border border-red-200 hover:bg-red-50 hover:border-red-300',
      },
      size: {
        default: 'h-9 px-4',
        sm: 'h-7 px-2.5 text-xs',
        lg: 'h-11 px-6 text-[15px]',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
  },
);
Button.displayName = 'Button';