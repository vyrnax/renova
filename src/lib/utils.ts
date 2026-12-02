import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Tailwind class 合并（shadcn 约定） */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** 从 supabase 错误映射为中文提示；RLS 拒绝单独提示 */
export function friendlyError(e: unknown): string {
  const err = e as { message?: string; code?: string } | null;
  const msg = err?.message ?? '';
  if (/row-level security|42501/i.test(msg)) return '你没有该操作的权限（当前角色可能为只读）';
  if (/duplicate key/i.test(msg)) return '该记录已存在，请勿重复添加';
  if (/foreign key/i.test(msg)) return '关联数据不存在或已被删除，请刷新后重试';
  if (/RENOVA_FORBIDDEN/.test(msg)) return '你没有该操作的权限';
  if (/Failed to fetch|NetworkError/i.test(msg)) return '网络异常，请检查连接后重试';
  return msg || '操作失败，请重试';
}

/**
 * 状态色板（低饱和、暖底）：与 index.css 的 stone 体系同源。
 * 进行中=墨青，完成=苔绿，延期=砖红，暂停=黄铜，中性=石灰。
 */
export const statusTone: Record<string, string> = {
  not_started: 'bg-stone-100 text-stone-500',
  in_progress: 'bg-teal-50 text-teal-700',
  paused: 'bg-primary-50 text-primary-700',
  completed: 'bg-emerald-50 text-emerald-700',
  delayed: 'bg-red-50 text-red-600',
  to_select: 'bg-stone-100 text-stone-500',
  selected: 'bg-sky-50 text-sky-700',
  ordered: 'bg-indigo-50 text-indigo-700',
  arrived: 'bg-teal-50 text-teal-700',
  installed: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-stone-100 text-stone-400 line-through',
  pending: 'bg-primary-50 text-primary-700',
  done: 'bg-emerald-50 text-emerald-700',
  skipped: 'bg-stone-100 text-stone-400',
  failed: 'bg-red-50 text-red-600',
  rework: 'bg-red-50 text-red-600',
  order_deadline: 'bg-red-50 text-red-600',
  contractor: 'bg-stone-100 text-stone-500',
  self: 'bg-primary-50 text-primary-700',
  high: 'bg-red-50 text-red-600',
  warn: 'bg-primary-50 text-primary-700',
  info: 'bg-stone-100 text-stone-500',
};