import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { create } from 'zustand';
import { Button } from './button';
import { cn } from '@/lib/utils';

/**
 * 居中弹窗基元（需求25）。
 *
 * 为什么不用 HeroUI Modal / Sheet：
 * - Sheet 的 placement 只有 top/bottom/left/right，压根没有居中；
 * - Modal.Root 底层是 RAC DialogTrigger，纯受控（没有真触发器）时浮层不渲染，
 *   当初做编辑面板已经为它踩过一次坑。
 * 这里自己实现一个最小但完整的对话框：Esc 关闭、点遮罩关闭、背景滚动锁、
 * 焦点进入面板、aria 语义齐全。所有新增/编辑弹窗都走它。
 */
export function Dialog({ open, onClose, onOpenChange, title, children, footer, size = 'md', className }: {
  open: boolean;
  onClose?: () => void;
  /** 兼容旧 Sheet 调用点的受控写法：onOpenChange(false) */
  onOpenChange?: (v: boolean) => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** 追加到面板上的类（旧 Sheet 的宽度收窄就是这么传的） */
  className?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  // 关闭动画：先收透明度再卸载，否则弹窗是"啪"地消失
  const [shown, setShown] = useState(open);
  const close = () => { onClose?.(); onOpenChange?.(false); };

  useEffect(() => {
    if (open) { setShown(true); return; }
    const t = setTimeout(() => setShown(false), 160);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    // 弹窗打开时锁背景滚动（移动端尤其重要）
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!shown) return null;

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center p-4 transition-opacity duration-150',
        open ? 'opacity-100' : 'opacity-0',
      )}
    >
      {/* 遮罩：模糊 + 压暗，点它关闭 */}
      <div className="absolute inset-0 bg-stone-900/45 backdrop-blur-[2px]" onClick={close} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={cn(
          'relative flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-2xl bg-white outline-none',
          'shadow-[0_24px_70px_-12px_rgba(28,25,23,0.35)] transition-transform duration-150',
          open ? 'scale-100' : 'scale-[0.97]',
          size === 'sm' && 'max-w-sm', size === 'md' && 'max-w-lg', size === 'lg' && 'max-w-2xl',
          className,
        )}
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-stone-100 px-5 py-4">
          <h2 className="min-w-0 flex-1 text-[15px] font-semibold tracking-tight text-stone-900">{title}</h2>
          <button className="-mr-1 -mt-0.5 shrink-0 rounded-lg p-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
            onClick={close} title="关闭"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="shrink-0 border-t border-stone-100 px-5 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------------- 全局确认 / 提示 / 输入：替代浏览器系统弹窗 ---------------- */

interface AskState {
  open: boolean;
  title: string;
  message?: ReactNode;
  confirmText: string;
  cancelText: string | null;
  danger: boolean;
  /** 有值时渲染一个输入框（替代 window.prompt） */
  input?: { value: string; placeholder?: string };
  resolve: ((v: string | null) => void) | null;
}

const useAsk = create<AskState>(() => ({
  open: false, title: '', message: undefined,
  confirmText: '确定', cancelText: '取消', danger: false, input: undefined, resolve: null,
}));

function settle(result: string | null) {
  const s = useAsk.getState();
  s.resolve?.(result);
  useAsk.setState({ open: false, resolve: null });
}

/**
 * 应用内确认框（替代 window.confirm）：
 * `if (!await confirmDialog('删除该明细？', { danger: true })) return;`
 */
export function confirmDialog(
  message: ReactNode,
  opts: { title?: string; confirmText?: string; cancelText?: string | null; danger?: boolean } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    useAsk.setState({
      open: true,
      title: opts.title ?? '请确认',
      message,
      confirmText: opts.confirmText ?? '确定',
      cancelText: opts.cancelText === undefined ? '取消' : opts.cancelText,
      danger: !!opts.danger,
      input: undefined,
      resolve: (v) => resolve(v !== null),
    });
  });
}

/** 应用内提示（替代 window.alert） */
export function alertDialog(title: string, message?: ReactNode): Promise<boolean> {
  return confirmDialog(message, { title, confirmText: '知道了', cancelText: null });
}

/** 应用内输入框（替代 window.prompt）；取消返回 null */
export function promptDialog(message: ReactNode, opts: {
  title?: string; value?: string; placeholder?: string; confirmText?: string;
} = {}): Promise<string | null> {
  return new Promise((resolve) => {
    useAsk.setState({
      open: true,
      title: opts.title ?? '请输入',
      message,
      confirmText: opts.confirmText ?? '确定',
      cancelText: '取消',
      danger: false,
      input: { value: opts.value ?? '', placeholder: opts.placeholder },
      resolve,
    });
  });
}

/** 挂在路由根部，全局只渲染一次 */
export function DialogHost() {
  const s = useAsk();
  const [draft, setDraft] = useState('');
  // 每次打开用初始值重置输入框
  useEffect(() => { if (s.open) setDraft(s.input?.value ?? ''); }, [s.open, s.input?.value]);

  return (
    <Dialog
      open={s.open}
      onClose={() => settle(null)}
      title={s.title}
      size="sm"
      footer={(
        <div className="flex gap-2">
          {s.cancelText && (
            <Button variant="ghost" className="flex-1" onClick={() => settle(null)}>{s.cancelText}</Button>
          )}
          <Button className="flex-1" variant={s.danger ? 'danger' : undefined}
            disabled={!!s.input && !draft.trim()} onClick={() => settle(s.input ? draft.trim() : '')}>
            {s.confirmText}
          </Button>
        </div>
      )}
    >
      <div className="space-y-3 text-sm leading-6 text-stone-600">
        {s.message}
        {s.input && (
          <input className="input w-full" autoFocus value={draft} placeholder={s.input.placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && draft.trim()) settle(draft.trim()); }} />
        )}
      </div>
    </Dialog>
  );
}
