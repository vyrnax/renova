import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** 移动端底部抽屉 / 桌面居中弹窗（shadcn 风格统一入口） */
export function Sheet({ open, onOpenChange, title, children }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-stone-900/45 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in" />
        <Dialog.Content
          className={cn(
            'fixed z-50 bg-white shadow-2xl',
            'inset-x-0 bottom-0 max-h-[88vh] rounded-t-2xl',
            'md:inset-auto md:left-1/2 md:top-1/2 md:w-[520px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl',
          )}
        >
          <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
            <Dialog.Title className="text-[15px] font-semibold tracking-tight">{title}</Dialog.Title>
            <Dialog.Close className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700">
              <X size={17} />
            </Dialog.Close>
          </div>
          <div className="max-h-[calc(88vh-61px)] overflow-y-auto px-5 py-5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}