import { useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { isMock } from '@/lib/mock';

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
    if (isMock()) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) setState({ user: data.session?.user ?? null, session: data.session, loading: false });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (mounted) setState({ user: session?.user ?? null, session, loading: false });
    });
    return () => { mounted = false; sub.subscription.unsubscribe(); };
  }, []);

  return state;
}

/** 退出登录 */
export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}