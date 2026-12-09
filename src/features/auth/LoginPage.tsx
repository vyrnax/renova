import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { friendlyError } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/input';

/** 登录页 */
export default function LoginPage() {
  const { user, loading } = useAuth();
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/projects';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to={from} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      nav(from, { replace: true });
    } catch (e2) {
      const msg = friendlyError(e2);
      setErr(/Invalid login credentials/i.test(msg) ? '邮箱或密码不正确' : msg);
    } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6">
      {/* 品牌位用 public/icons/logo.svg（墨色描边，白底正好），比纯文字更像产品 */}
      <img src="/icons/logo.svg" alt="Renova" width={164} height={64}
        className="mb-1 h-11 w-auto" />
      <p className="mb-8 text-sm text-slate-500">装修进度管理 · 打开手机看清一切</p>
      <form className="space-y-4" onSubmit={onSubmit}>
        <Field label="邮箱"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></Field>
        <Field label="密码"><Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
        {err && <p className="text-sm text-red-500">{err}</p>}
        <Button type="submit" className="w-full" size="lg" disabled={busy}>{busy ? '登录中…' : '登录'}</Button>
      </form>
      <div className="mt-6 flex justify-between text-sm text-slate-500">
        <Link className="hover:text-primary-600" to="/register">注册新账号</Link>
        <Link className="hover:text-primary-600" to="/forgot">忘记密码？</Link>
      </div>
    </div>
  );
}