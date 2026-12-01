import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * 移动端底部抽屉（编辑表单容器），桌面端居中弹窗。
 * 明细/支出/阶段编辑统一使用，避免路由跳转丢失列表状态。
 */
export function Sheet({ open, onOpenChange, title, children }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in" />
        <Dialog.Content
          className={cn(
            'fixed z-50 bg-white shadow-xl transition-all',
            'inset-x-0 bottom-0 max-h-[88vh] rounded-t-2xl',
            'md:inset-auto md:left-1/2 md:top-1/2 md:w-[520px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl',
          )}
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close className="rounded-full p-1 text-slate-400 hover:bg-slate-100">
              <X size={18} />
            </Dialog.Close>
          </div>
          <div className="max-h-[calc(88vh-56px)] overflow-y-auto px-4 py-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}