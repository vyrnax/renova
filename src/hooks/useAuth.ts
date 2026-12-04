import { useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { isMock } from '@/lib/mock';
import { setUserScope } from '@/lib/queryScope';

interface AuthState {
  user: User | null;
  session: Session | null;
  loading: boolean;
}

/**
 * 订阅 Supabase Auth 会话：初始恢复 + 变更监听。
 * @returns 当前用户、会话与加载态
 */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>(() =>
    isMock()
      ? { user: { id: 'u1', email: 'mock@renova.dev', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' } as never, session: null, loading: false }
      : { user: null, session: null, loading: true },
  );

  useEffect(() => {
    // mock 预览的作用域在 queryScope 模块加载时已定为 'mock'，
    // 这里不需要订阅真实会话，也不需要写状态（初始 state 已给好 mock 用户）。
    if (isMock()) return;
    let mounted = true;
    // 先定 scope 再放行 loading：否则首个查询可能用着 'anon' 的 key 发出去，
    // 与随后 AuthScopeReset 里的 clear 抢顺序，出现"刷新一下才正常"的怪现象。
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setUserScope(data.session?.user?.id ?? null);
      setState({ user: data.session?.user ?? null, session: data.session, loading: false });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (!mounted) return;
      setUserScope(session?.user?.id ?? null);
      setState({ user: session?.user ?? null, session, loading: false });
    });
    return () => { mounted = false; sub.subscription.unsubscribe(); };
  }, []);

  return state;
}

/** 退出登录 */
export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}