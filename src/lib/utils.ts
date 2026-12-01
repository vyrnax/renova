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

/** 状态徽标颜色（与 label 配套） */
export const statusTone: Record<string, string> = {
  not_started: 'bg-slate-100 text-slate-600',
  in_progress: 'bg-blue-50 text-blue-700',
  paused: 'bg-amber-50 text-amber-700',
  completed: 'bg-emerald-50 text-emerald-700',
  delayed: 'bg-red-50 text-red-700',
  to_select: 'bg-slate-100 text-slate-600',
  selected: 'bg-sky-50 text-sky-700',
  ordered: 'bg-violet-50 text-violet-700',
  arrived: 'bg-teal-50 text-teal-700',
  installed: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-slate-100 text-slate-400 line-through',
  pending: 'bg-amber-50 text-amber-700',
  done: 'bg-emerald-50 text-emerald-700',
  skipped: 'bg-slate-100 text-slate-400',
  contractor: 'bg-slate-100 text-slate-600',
  self: 'bg-primary-100 text-primary-700',
};