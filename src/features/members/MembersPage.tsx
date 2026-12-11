import { useState } from 'react';
import { useParams, useOutletContext } from 'react-router-dom';
import { Crown, UserPlus, Trash2 } from 'lucide-react';
import { useMembers, useUpsertMember, useRemoveMember } from '@/hooks/queries';
import { useAuth } from '@/hooks/useAuth';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Field, Select } from '@/components/ui/input';
import { PageHeader, Skeleton } from '@/components/ui/misc';
import { MEMBER_ROLE, label } from '@/lib/dict';
import { friendlyError } from '@/lib/utils';
import type { ProjectRow, MemberRole } from '@/types';
import { confirmDialog } from '@/components/ui/dialog';

/** 成员与权限（计划书 3.9）：邮箱添加、角色调整、移除；仅 admin 可操作 */
export default function MembersPage() {
  const { pid = '' } = useParams();
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const { user } = useAuth();
  const isAdmin = project.my_role === 'admin';
  const { data: members, isLoading } = useMembers(pid || null);
  const upsert = useUpsertMember();
  const remove = useRemoveMember();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MemberRole>('editor');
  const [err, setErr] = useState('');

  const myEmail = user?.email?.toLowerCase() ?? '';
  const ownerEmail = (project.owner_email ?? '').toLowerCase();
  // 项目所有者由 projects.owner_id 决定，与"我是不是管理员"是两回事：
  // 被邀请成 admin 的人同样能进这页，此前这里硬编码"我（项目所有者）"，
  // 于是任何管理员登录都看到"我"是所有者。
  const iAmOwner = !!ownerEmail && ownerEmail === myEmail;

  async function invite() {
    const e = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { setErr('邮箱格式不正确'); return; }
    if (e === user?.email?.toLowerCase()) { setErr('你自己已经是成员了'); return; }
    setErr('');
    try { await upsert.mutateAsync({ project_id: pid, user_email: e, role }); setEmail(''); }
    catch (e2) {
      const m = friendlyError(e2);
      setErr(/duplicate|unique/i.test(m) ? '该邮箱已在成员列表中' : m);
    }
  }

  return (
    <div>
      <PageHeader title="成员与权限" sub={isAdmin ? '邀请家人或施工方协作' : '仅项目管理员可修改成员'} />
      <div className="space-y-4">
        {isAdmin && (
          <Card>
            <CardHeader title="添加成员" />
            <div className="flex items-end gap-2">
              <Field label="邮箱" className="flex-1">
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ta@example.com" />
              </Field>
              <Field label="角色" className="w-28">
                <Select value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
                  {Object.entries(MEMBER_ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              <Button onClick={invite} disabled={upsert.isPending}><UserPlus size={16} />添加</Button>
            </div>
            {err && <p className="mt-2 text-sm text-red-500">{err}</p>}
            <p className="mt-2 text-xs text-slate-400">对方用该邮箱注册并登录后，会自动看到本项目；施工方建议给「只读」。</p>
          </Card>
        )}

        <Card>
          <CardHeader title={`项目成员（${(members?.length ?? 0) + 1}）`} />
          {isLoading ? <Skeleton className="h-24" /> : (
            <ul className="divide-y divide-slate-50">
              <li className="flex items-center gap-3 py-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-50 text-primary-700">
                  <Crown size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {iAmOwner ? '我' : (ownerEmail || '项目所有者')}
                    <span className="ml-1 text-xs font-normal text-slate-400">（项目所有者）</span>
                  </p>
                  <p className="truncate text-xs text-slate-400">全部权限</p>
                </div>
              </li>
              {members?.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500 text-xs">
                    {m.user_email.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">
                      {m.user_email.toLowerCase() === myEmail ? '我' : m.user_email}
                      {m.user_email.toLowerCase() === myEmail && (
                        <span className="ml-1 text-xs text-slate-400">（{m.user_email}）</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-400">{m.joined_at ? `已加入 ${new Date(m.joined_at).toLocaleDateString('zh-CN')}` : '待注册（用此邮箱注册后自动生效）'}</p>
                  </div>
                  {isAdmin ? (
                    <div className="flex items-center gap-1.5">
                      <Select className="h-8 w-24 text-xs" value={m.role} disabled={upsert.isPending}
                        onChange={(e) => void upsert.mutateAsync({ id: m.id, project_id: pid, role: e.target.value })}>
                        {Object.entries(MEMBER_ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </Select>
                      <button className="text-slate-300 hover:text-red-400" onClick={async () => {
                        if (!(await confirmDialog(`移除成员 ${m.user_email}？`, { danger: true, title: '确认删除' }))) return;
                        void remove.mutateAsync({ id: m.id, projectId: pid });
                      }}><Trash2 size={15} /></button>
                    </div>
                  ) : <BadgeRole role={m.role} />}
                </li>
              ))}
            </ul>
          )}
          {!members?.length && <p className="py-4 text-center text-sm text-slate-400">还没有邀请任何人</p>}
        </Card>

        <Card className="bg-slate-50/60">
          <p className="text-xs leading-6 text-slate-500">
            <b>角色说明：</b><br />
            管理员 · 可改项目设置、邀请/移除成员、增删所有内容<br />
            编辑 · 可维护阶段、明细、支出、图纸、验收<br />
            只读 · 仅查看（适合施工工长或长辈）<br />
            权限由数据库 RLS 强制，前端隐藏按钮只是体验。
          </p>
        </Card>
      </div>
    </div>
  );
}

function BadgeRole({ role }: { role: string }) {
  return <span className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-500">{label(MEMBER_ROLE as never, role)}</span>;
}
