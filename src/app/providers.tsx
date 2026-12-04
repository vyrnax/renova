import { useEffect, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { isMock } from '@/lib/mock';
import { setUserScope } from '@/lib/queryScope';

/**
 * 全局 Provider：React Query + 路由。
 *
 * staleTime 0：菜单切换、重新进入页面一律重新查库。装修台账的核心诉求是
 * "看到的就是最新的"，30s 缓存会让人误判数据丢了（换账号后项目列表空白）。
 * 真正的重复请求由 react-query 的 in-flight 去重和 gcTime 兜住。
 */
export function AppProviders({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { staleTime: 0, refetchOnWindowFocus: true, retry: 1 },
    },
  }));
  return (
    <QueryClientProvider client={qc}>
      <AuthScopeReset>
        <BrowserRouter>{children}</BrowserRouter>
      </AuthScopeReset>
    </QueryClientProvider>
  );
}

/**
 * 会话变更 = 换人 = 缓存作废。
 *
 * 此前只靠 RLS 保证服务端不越权，但客户端缓存仍会串号：A 退出、B 登录后，
 * 命中旧 queryKey 的组件会先把 A 的数据画出来，看起来像"我的项目不见了"。
 * 这里在 sign-in / sign-out / token 刷新失败时清空全部缓存，并把当前用户 id
 * 写进 queryKey 命名空间（见 lib/queryScope），双保险。
 */
function AuthScopeReset({ children }: { children: ReactNode }) {
  const qc = useQueryClient();

  useEffect(() => {
    if (isMock()) return;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const uid = session?.user?.id ?? null;
      // setUserScope 返回"是否真的换了人"，据此决定要不要清缓存
      const switched = setUserScope(uid);
      // 退出、或同标签页换成另一个账号：缓存整体作废。
      // 只靠 queryKey 里的 scope 隔离还不够——旧 key 的数据会一直躺在缓存里，
      // 直到 gcTime 到期，期间任何一次误命中都是别人的数据。
      // token 续期（TOKEN_REFRESHED）不换人，不动缓存。
      if (switched || event === 'SIGNED_OUT') qc.clear();
    });
    return () => data.subscription.unsubscribe();
  }, [qc]);

  return <>{children}</>;
}