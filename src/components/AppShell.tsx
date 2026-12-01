import { NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { LayoutDashboard, Layers, ClipboardList, Wallet, MoreHorizontal, LogOut } from 'lucide-react';
import { useAuth, signOut } from '@/hooks/useAuth';
import { useProjects } from '@/hooks/queries';
import { useAppStore } from '@/hooks/useAppStore';
import { cn } from '@/lib/utils';
import { useState } from 'react';

/** 移动端底部导航项 */
const NAV = [
  { to: '', icon: LayoutDashboard, label: '仪表盘' },
  { to: 'phases', icon: Layers, label: '阶段' },
  { to: 'todos', icon: ClipboardList, label: '待办' },
  { to: 'expenses', icon: Wallet, label: '支出' },
];

/**
 * 项目内布局壳：桌面左侧边栏 + 移动底部导航。
 * 未选择项目时回落跳转项目列表。
 */
export function AppShell() {
  const { pid = '' } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { data: projects } = useProjects();
  const setCurrent = useAppStore((s) => s.setCurrentProject);
  const [moreOpen, setMoreOpen] = useState(false);
  const project = projects?.find((p) => p.id === pid);

  if (projects && !project && projects.length > 0) {
    // 项目不存在或已删除：回到列表
    setTimeout(() => nav('/projects', { replace: true }), 0);
    return null;
  }
  if (projects?.length === 0) {
    setTimeout(() => nav('/projects', { replace: true }), 0);
    return null;
  }

  const base = `/p/${pid}`;
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    cn('flex items-center gap-2 rounded-xl px-3 py-2 text-sm', isActive ? 'bg-primary-50 font-medium text-primary-700' : 'text-slate-500 hover:bg-slate-100');

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-6xl">
      {/* 桌面侧栏 */}
      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-slate-200 bg-white p-3 md:flex">
        <button className="mb-2 truncate rounded-lg px-3 py-2 text-left text-sm font-bold hover:bg-slate-50" onClick={() => nav('/projects')}>
          {project?.name ?? 'Renova'}
        </button>
        <nav className="flex flex-1 flex-col gap-0.5">
          {NAV.map((n) => <NavLink key={n.to} to={`${base}/${n.to}`} end={n.to === ''} className={linkCls}><n.icon size={16} />{n.label}</NavLink>)}
          <div className="my-1 border-t border-slate-100" />
          <NavLink to={`${base}/budget`} className={linkCls}><Wallet size={16} />预算分析</NavLink>
          <NavLink to={`${base}/members`} className={linkCls}><MoreHorizontal size={16} />成员与设置</NavLink>
        </nav>
        <button className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-400 hover:bg-slate-100" onClick={() => { void signOut(); nav('/login'); }}>
          <LogOut size={16} />{user?.email?.split('@')[0]}
        </button>
      </aside>

      {/* 内容区 */}
      <main className="min-w-0 flex-1 pb-20 md:pb-6">
        <div className="px-4 pt-4 md:px-8 md:pt-6">
          <Outlet context={{ project }} />
        </div>
      </main>

      {/* 移动底部导航 */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white/95 backdrop-blur md:hidden">
        {NAV.map((n) => (
          <NavLink key={n.to} to={`${base}/${n.to}`} end={n.to === ''}
            className={({ isActive }) => cn('flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]', isActive ? 'font-medium text-primary-600' : 'text-slate-400')}>
            <n.icon size={20} />{n.label}
          </NavLink>
        ))}
        <button className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-slate-400" onClick={() => setMoreOpen(true)}>
          <MoreHorizontal size={20} />更多
        </button>
      </nav>

      {/* 移动端「更多」面板 */}
      {moreOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setMoreOpen(false)}>
          <div className="safe-bottom absolute inset-x-0 bottom-0 rounded-t-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <p className="mb-2 truncate text-sm font-bold">{project?.name}</p>
            {[
              { to: `${base}/budget`, label: '预算分析' },
              { to: `${base}/members`, label: '成员与权限' },
              { to: `${base}/settings`, label: '项目设置' },
              { to: '/projects', label: '切换项目' },
              { to: '/templates', label: '阶段模板' },
            ].map((i) => (
              <button key={i.label} className="block w-full rounded-xl px-3 py-3 text-left text-sm hover:bg-slate-50"
                onClick={() => { setMoreOpen(false); setCurrent(pid); nav(i.to); }}>
                {i.label}
              </button>
            ))}
            <button className="block w-full rounded-xl px-3 py-3 text-left text-sm text-red-500" onClick={() => { void signOut(); nav('/login'); }}>
              退出登录
            </button>
          </div>
        </div>
      )}
    </div>
  );
}