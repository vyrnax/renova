import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { friendlyError } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/input';

/** 注册页：显示名进 user_metadata，触发器据此建 profiles */
export default function RegisterPage() {
  const { user, loading } = useAuth();
  const nav = useNavigate();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to="/projects" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) { setErr('密码至少 8 位'); return; }
    setBusy(true); setErr('');
    try {
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { data: { display_name: displayName } },
      });
      if (error) throw error;
      if (data.session) nav('/projects');
      else setDone(true); // 开了邮箱验证
    } catch (e2) {
      const msg = friendlyError(e2);
      setErr(/already registered|User already registered/i.test(msg) ? '该邮箱已注册，请直接登录' : msg);
    } finally { setBusy(false); }
  }

  if (done) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-sm flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-lg font-semibold">注册成功</p>
        <p className="text-sm text-slate-500">确认邮件已发送到 {email}，请前往邮箱完成验证后登录。</p>
        <Link className="text-sm text-primary-600" to="/login">返回登录</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6">
      <h1 className="mb-6 text-xl font-bold">注册</h1>
      <form className="space-y-4" onSubmit={onSubmit}>
        <Field label="称呼"><Input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="如：张三" /></Field>
        <Field label="邮箱"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
        <Field label="密码（至少 8 位）"><Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>
        {err && <p className="text-sm text-red-500">{err}</p>}
        <Button type="submit" className="w-full" size="lg" disabled={busy}>{busy ? '提交中…' : '注册'}</Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        已有账号？<Link className="text-primary-600" to="/login">去登录</Link>
        {' · '}<Link className="text-primary-600" to="/forgot">忘记密码</Link>
      </p>
    </div>
  );
}