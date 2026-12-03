import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/input';

/** 找回密码：发送重置邮件 */
export default function ForgotPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/login`,
      });
      if (error) throw error;
      setSent(true);
    } catch (e2) { setErr(friendlyError(e2)); }
    finally { setBusy(false); }
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6">
      <h1 className="mb-6 text-xl font-bold">忘记密码</h1>
      {sent ? (
        <p className="text-sm text-slate-600">重置邮件已发送至 <b>{email}</b>，请按邮件指引设置新密码。<br /><Link className="text-primary-600" to="/login">返回登录</Link></p>
      ) : (
        <form className="space-y-4" onSubmit={onSubmit}>
          <Field label="注册邮箱"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {err && <p className="text-sm text-red-500">{err}</p>}
          <Button type="submit" className="w-full" disabled={busy}>{busy ? '发送中…' : '发送重置邮件'}</Button>
        </form>
      )}
    </div>
  );
}