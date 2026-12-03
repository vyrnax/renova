import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Home, LogOut, FileStack } from 'lucide-react';
import { useProjects, useCreateProject } from '@/hooks/queries';
import { signOut } from '@/hooks/useAuth';
import { useAppStore } from '@/hooks/useAppStore';
import { fmtMoney } from '@/lib/format';
import { friendlyError } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Sheet } from '@/components/ui/sheet';
import { ProgressBar, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { label, PROJECT_STATUS } from '@/lib/dict';

/** 项目列表：全部我可见的项目（自己创建 + 被邀请），支持新建 */
export default function ProjectsPage() {
  const { data: projects, isLoading } = useProjects();
  const nav = useNavigate();
  const setCurrent = useAppStore((s) => s.setCurrentProject);
  const [open, setOpen] = useState(false);
  const create = useCreateProject();
  const [form, setForm] = useState({ name: '', address: '', total_budget: '', start_date: '', expected_end_date: '' });
  const [err, setErr] = useState('');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      const pid = await create.mutateAsync({
        name: form.name.trim(),
        address: form.address || undefined,
        total_budget: form.total_budget ? Number(form.total_budget) : 0,
        start_date: form.start_date || undefined,
        expected_end_date: form.expected_end_date || undefined,
        // 新项目默认套用全部系统模板，一键生成标准阶段
        template_ids: ALL_SYSTEM_TEMPLATES,
      });
      setCurrent(pid);
      nav(`/p/${pid}`);
    } catch (e2) { setErr(friendlyError(e2)); }
  }

  return (
    <div className="page-shell max-w-3xl py-6">
      <PageHeader title="我的装修项目" extra={
        <div className="flex gap-2">
          <Button variant="ghost" size="icon" onClick={() => nav('/templates')} title="阶段模板"><FileStack size={18} /></Button>
          <Button variant="ghost" size="icon" onClick={() => { void signOut(); }} title="退出登录"><LogOut size={18} /></Button>
          <Button size="icon" onClick={() => setOpen(true)}><Plus size={18} /></Button>
        </div>
      } />

      {isLoading ? (
        <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      ) : !projects?.length ? (
        <EmptyState icon={<Home size={40} />} title="还没有装修项目" hint="创建一个项目，系统会自动生成标准装修阶段"
          action={<Button onClick={() => setOpen(true)} className="mt-2">新建项目</Button>} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {projects.map((p) => (
            <button key={p.id} className="text-left" onClick={() => { setCurrent(p.id); nav(`/p/${p.id}`); }}>
              <Card className="h-full transition-shadow hover:shadow-md">
                <div className="mb-1 flex items-center justify-between">
                  <span className="truncate text-base font-semibold">{p.name}</span>
                  <span className="ml-2 shrink-0 text-xs text-slate-400">{label(PROJECT_STATUS, p.status)}</span>
                </div>
                {p.address && <p className="mb-2 truncate text-xs text-slate-400">{p.address}</p>}
                <div className="mb-1.5"><ProgressBar value={p.total_progress} /></div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>总进度 {p.total_progress}%{p.is_delayed && <b className="ml-1 text-red-500">有延期</b>}</span>
                  <span>{fmtMoney(p.actual_total)} / {fmtMoney(p.total_budget)}</span>
                </div>
                {p.my_role !== 'admin' && (
                  <span className="mt-2 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">协作项目 · {p.member_count + 1} 人</span>
                )}
              </Card>
            </button>
          ))}
        </div>
      )}

      <Sheet open={open} onOpenChange={setOpen} title="新建装修项目">
        <form className="space-y-4" onSubmit={onSubmit}>
          <Field label="项目名称"><Input required placeholder="如：XX小区 3-2-1801" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="地址（选填）"><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field label="总预算（元）"><Input type="number" min={0} step="0.01" inputMode="decimal" value={form.total_budget} onChange={(e) => setForm({ ...form, total_budget: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="预计开工"><Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></Field>
            <Field label="预计完工"><Input type="date" value={form.expected_end_date} onChange={(e) => setForm({ ...form, expected_end_date: e.target.value })} /></Field>
          </div>
          <p className="text-xs text-slate-400">将自动生成 7 个标准阶段（拆改/水电/泥瓦/木工/油漆/安装/收尾），创建后可自由调整。</p>
          {err && <p className="text-sm text-red-500">{err}</p>}
          <Button type="submit" className="w-full" size="lg" disabled={create.isPending}>{create.isPending ? '创建中…' : '创建项目'}</Button>
        </form>
      </Sheet>
    </div>
  );
}

/** 系统模板固定 id（与 seed.sql 一致） */
const ALL_SYSTEM_TEMPLATES = [
  'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004',
  'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000006',
  'a0000000-0000-4000-8000-000000000007',
];