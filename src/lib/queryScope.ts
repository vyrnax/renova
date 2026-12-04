/**
 * React Query 的用户作用域。
 *
 * 目的：把"当前登录用户"编进 queryKey 的第一段。
 * 没有它的时候，A 退出、B 在同一标签页登录，queryKey 仍是 ['projects']，
 * react-query 会直接把 A 的缓存结果画出来（服务端 RLS 是安全的，但客户端
 * 看到的是别人的数据，或者反过来"我的项目怎么空了"）。
 *
 * 用法：所有 queryKey 通过 qk.* 生成，qk 内部拼 scopeKey()，调用方无感。
 * 会话变化时由 app/providers.tsx 的 AuthScopeReset 调 setUserScope()。
 */
import { isMock } from '@/lib/mock';

// 模块加载时就确定作用域：等到 effect 里再设，首次渲染会用着 'anon' 发一轮请求，
// 换完 key 再发第二轮 —— mock 预览下表现为多一次无谓的重新查询。
let scope = isMock() ? 'mock' : 'anon';

/** 当前作用域标识：用户 id，未登录为 'anon'，mock 预览为 'mock' */
export function scopeKey(): string {
  return scope;
}

/** 设置作用域；返回是否真的发生了变化 */
export function setUserScope(uid: string | null): boolean {
  const next = uid ?? 'anon';
  if (next === scope) return false;
  scope = next;
  return true;
}

