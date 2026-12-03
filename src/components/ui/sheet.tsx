import type { ReactNode } from 'react';
import { Sheet as HeroSheet } from '@heroui/react';
import { cn } from '@/lib/utils';

/**
 * 编辑抽屉：HeroUI Sheet（底层 React Aria Dialog）。
 * 焦点陷阱 / Esc / 滚动锁 / 触屏下滑关闭都由它负责。
 *
 * 结构必须严格按 HeroUI anatomy 来，少一层都不渲染：
 *   Root > Backdrop > Content > Dialog > (Handle / Header / Body / Footer)
 * 早先我把 Backdrop 写成自闭合、又漏了 Dialog 层，结果是"点了没反应"
 * 且只在控制台留一条组件报错，非常难查。
 *
 * 桌面端为什么给 Dialog 加 max-w-2xl：HeroUI 底部抽屉的面板始终是满宽的，
 * 在 1440px 上会把表单字段拉到一千多像素，读起来很吃力。这里只收窄 Dialog
 * （标题、正文、底部按钮一起居中），面板本身仍是满宽，不影响下滑手势与投影。
 *
 * 为什么不用 HeroUI Modal：Modal.Root 内部是 RAC 的 DialogTrigger，
 * 要求 children 严格为 [trigger, overlay]，纯受控（没有真触发器）时
 * 浮层根本不渲染。Sheet.Root 直接吃 isOpen / onOpenChange，语义正好
 * 匹配我们「点列表项 -> 打开编辑面板」的用法。
 */
export function Sheet({ open, onOpenChange, title, children, className }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <HeroSheet isOpen={open} onOpenChange={onOpenChange} placement="bottom">
      <HeroSheet.Backdrop variant="blur">
        <HeroSheet.Content className={cn('max-h-[88dvh]', className)}>
          <HeroSheet.Dialog className="mx-auto w-full max-w-2xl">
            <HeroSheet.Handle />
            <HeroSheet.CloseTrigger aria-label="关闭" />
            <HeroSheet.Header className="pe-10">
              <HeroSheet.Heading className="min-w-0 truncate">{title}</HeroSheet.Heading>
            </HeroSheet.Header>
            <HeroSheet.Body>{children}</HeroSheet.Body>
          </HeroSheet.Dialog>
        </HeroSheet.Content>
      </HeroSheet.Backdrop>
    </HeroSheet>
  );
}
