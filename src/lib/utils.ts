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

