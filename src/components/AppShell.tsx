import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import {
  LayoutDashboard, Layers, ClipboardList, Wallet, PieChart, Settings, Users,
  LogOut, ChevronsUpDown, Check, Camera, Database,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth, signOut } from '@/hooks/useAuth';
import { PullToRefresh } from '@/components/PullToRefresh';
import { useProjectSyncGate } from '@/hooks/useProjectSync';
import { useProjects } from '@/hooks/queries';
import { useAppStore } from '@/hooks/useAppStore';
import { cn } from '@/lib/utils';
import type { ProjectRow } from '@/types';

// 底部只放 4 个高频工作区：看进度 -> 记现场 -> 管钱。
// 待办是仪表盘的衍生视图（首页已有完整卡片），故收进「更多」。
const NAV = [
  { to: '', icon: LayoutDashboard, label: '首页' },
  { to: 'phases', icon: Layers, label: '阶段' },
  { to: 'records', icon: Camera, label: '现场' },
  { to: 'expenses', icon: Wallet, label: '支出' },
  { to: 'todos', icon: ClipboardList, label: '待办与验收' },
  { to: 'budget', icon: PieChart, label: '预算分析' },
  { to: 'members', icon: Users, label: '成员' },
  { to: 'data', icon: Database, label: '导入导出' },
  { to: 'settings', icon: Settings, label: '设置' },
];

/**
 * 项目内布局壳：桌面墨色侧栏（醒目菜单）+ 移动墨色底部导航。
 * 深色导航 + 浅色内容 = 层次分明、一眼锁定当前位置。
 */
export function AppShell() {
  const { pid = '' } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: projects, isLoading } = useProjects();
  const setCurrent = useAppStore((s) => s.setCurrentProject);
  const [moreOpen, setMoreOpen] = useState(false);
  const project = projects?.find((p) => p.id === pid);

  // 需求26：进入项目先同步延期状态。必须放在任何早退 return 之前——hook 顺序不能变。
  // 同步完成前不渲染内容区（子组件不挂载、不发查询），免得先缓存一份「进行中」、
  // 一秒后跳成「延期」，看着像数据自己在动。
  const synced = useProjectSyncGate(pid);

  useEffect(() => {
    if (isLoading) return;
    if (!projects?.length || !project) nav('/projects', { replace: true });
  }, [isLoading, projects, project, nav]);

  // 数据未就绪时渲染同构骨架，侧栏保持可见 —— 修复首次切换闪烁（问题1）
  if (!project) return <ShellSkeleton />;
  const base = `/p/${pid}`;
  const roleText = project.my_role === 'admin' ? '管理员' : project.my_role === 'editor' ? '编辑' : '只读';

  return (
    <div className="flex min-h-dvh w-full">
      {/* 桌面侧栏：墨色，醒目 */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col bg-stone-900 p-4 md:flex">
        <ProjectSwitcher projects={projects ?? []} current={project} onPick={(id) => { setCurrent(id); nav(`/p/${id}`); }} onAll={() => nav('/projects')} />
        <nav className="mt-6 flex flex-1 flex-col gap-0.5">
          {NAV.map((n) => (
            <NavLink key={n.to} to={`${base}/${n.to}`} end={n.to === ''}
              className={({ isActive }) => cn(
                'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] transition-all',
                isActive
                  ? 'bg-white/10 font-semibold text-white'
                  : 'text-stone-400 hover:bg-white/5 hover:text-stone-200',
              )}>
              {({ isActive }) => (
                <>
                  <span className={cn('h-4 w-0.5 rounded-full transition-all', isActive ? 'bg-primary-500' : 'bg-transparent')} />
                  <n.icon size={16} strokeWidth={isActive ? 2.2 : 1.8} />
                  {n.label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2.5 text-xs text-stone-400">
          <span className="truncate">{user?.email?.split('@')[0]} · {roleText}</span>
          <button className="shrink-0 text-stone-500 hover:text-white" title="退出登录" onClick={() => { void signOut(); nav('/login'); }}><LogOut size={14} /></button>
        </div>
      </aside>

      {/* 内容区 */}
      <main className="min-w-0 flex-1 pb-24 md:pb-8">
        {/* 桌面顶条：移动端项目切换 */}
        <div className="page-shell mb-2 flex items-center justify-between pt-4 md:hidden">
          <button className="flex items-center gap-1 rounded-full bg-stone-900 px-3.5 py-1.5 text-[13px] font-semibold text-white active:scale-[0.98]"
            onClick={() => { setCurrent(pid); nav('/projects'); }}>
            <span className="max-w-36 truncate">{project.name}</span>
            <ChevronsUpDown size={13} className="text-stone-400" />
          </button>
        </div>
        {/* 需求18：移动端下拉刷新——把当前用户的全部查询标脏，
            staleTime 0 下标脏即重发请求；桌面端组件不拦截触摸，无副作用 */}
        <PullToRefresh onRefresh={() => qc.invalidateQueries()}>
          {!synced ? <div className="page-shell pt-2 pb-6 md:pt-8 md:pb-10"><ContentSkeleton /></div> : (
          <div className="page-shell pt-2 pb-6 md:pt-8 md:pb-10">
            <Suspense fallback={<ContentSkeleton />}>
              <Outlet context={{ project } satisfies { project: ProjectRow }} />
            </Suspense>
          </div>
          )}
        </PullToRefresh>
      </main>

      {/* 移动底部导航：墨色胶囊浮起 */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 px-3 pb-2 md:hidden">
        <div className="mx-auto flex max-w-md items-stretch rounded-2xl bg-stone-900/95 p-1 shadow-[0_8px_30px_rgba(28,25,23,0.28)] backdrop-blur">
          {NAV.slice(0, 4).map((n) => (
            <NavLink key={n.to} to={base + '/' + n.to} end={n.to === ''} className="flex-1">
              {({ isActive }) => (
                <span className={cn(
                  'flex flex-1 flex-col items-center gap-0.5 rounded-xl py-2 text-[10px]',
                  isActive ? 'bg-white/10 font-semibold text-white' : 'text-stone-400',
                )}>
                  <n.icon size={17} strokeWidth={isActive ? 2.3 : 1.8} />
                  {n.label}
                </span>
              )}
            </NavLink>
          ))}
          <button className={cn('flex flex-1 flex-col items-center gap-0.5 rounded-xl py-2 text-[10px]', moreOpen ? 'bg-white/10 font-semibold text-white' : 'text-stone-400')}
            onClick={() => setMoreOpen(true)}>
            <ChevronsUpDown size={17} />更多
          </button>
        </div>
      </nav>

      {/* 移动端「更多」 */}
      {moreOpen && (
        <div className="fixed inset-0 z-40 bg-stone-900/40 backdrop-blur-[2px] md:hidden" onClick={() => setMoreOpen(false)}>
          <div className="safe-bottom absolute inset-x-3 bottom-3 rounded-2xl bg-stone-900 p-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="px-2 pb-2 pt-1 text-xs text-stone-500">{project.name} · {roleText}</p>
            {NAV.slice(4).map((n) => (
              <button key={n.to} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-3 text-sm text-stone-200 hover:bg-white/10"
                onClick={() => { setMoreOpen(false); nav(`${base}/${n.to}`); }}>
                <n.icon size={16} className="text-stone-400" />{n.label}
              </button>
            ))}
            <button className="flex w-full items-center gap-2.5 rounded-xl px-3 py-3 text-sm text-stone-200 hover:bg-white/10"
              onClick={() => { setMoreOpen(false); nav('/templates'); }}>
              <Layers size={16} className="text-stone-400" />阶段模板
            </button>
            <div className="my-2 border-t border-white/10" />
            <button className="flex w-full items-center gap-2.5 rounded-xl px-3 py-3 text-sm text-stone-400 hover:bg-white/10"
              onClick={() => { void signOut(); nav('/login'); }}>
              <LogOut size={16} />退出登录
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 桌面侧栏顶部：项目切换下拉 */
function ProjectSwitcher({ projects, current, onPick, onAll }: {
  projects: ProjectRow[]; current: ProjectRow; onPick: (id: string) => void; onAll: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button className="flex w-full items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-left hover:bg-white/10" onClick={() => setOpen((v) => !v)}>
        <span className="min-w-0">
          <span className="block text-[10px] uppercase tracking-widest text-stone-500">Renova</span>
          <span className="block truncate text-sm font-semibold text-white">{current.name}</span>
        </span>
        <ChevronsUpDown size={14} className="shrink-0 text-stone-500" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 right-0 top-full z-20 mt-2 overflow-hidden rounded-xl border border-white/10 bg-stone-800 py-1 shadow-2xl">
            {projects.map((p) => (
              <button key={p.id} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] text-stone-300 hover:bg-white/10"
                onClick={() => { setOpen(false); if (p.id !== current.id) onPick(p.id); }}>
                <span className="truncate">{p.name}</span>
                {p.id === current.id && <Check size={14} className="shrink-0 text-primary-500" />}
              </button>
            ))}
            <div className="my-1 border-t border-white/10" />
            <button className="w-full px-3 py-2 text-left text-[13px] text-stone-500 hover:bg-white/10 hover:text-stone-300" onClick={() => { setOpen(false); onAll(); }}>
              管理全部项目…
            </button>
          </div>
        </>
      )}
    </div>
  );
}
/** 内容区骨架：切页时侧栏不动，只有正文换占位 */
function ContentSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-40 animate-pulse rounded-xl bg-stone-200/60" />
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="h-64 animate-pulse rounded-xl bg-stone-200/60 lg:col-span-7" />
        <div className="h-64 animate-pulse rounded-xl bg-stone-200/60 lg:col-span-5" />
      </div>
    </div>
  );
}

/** 外壳骨架：与真实布局同构，避免数据到达前侧栏消失 */
function ShellSkeleton() {
  return (
    <div className="flex min-h-dvh w-full">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-3 bg-stone-900 p-4 md:flex">
        <div className="h-12 rounded-xl bg-white/5" />
        <div className="mt-4 space-y-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-9 rounded-lg bg-white/[0.04]" />
          ))}
        </div>
      </aside>
      <main className="min-w-0 flex-1 pb-24 md:pb-8">
        <div className="page-shell pt-8">
          <div className="h-40 animate-pulse rounded-xl bg-stone-200/60" />
          <div className="mt-4 grid gap-4 lg:grid-cols-12">
            <div className="h-64 animate-pulse rounded-xl bg-stone-200/60 lg:col-span-7" />
            <div className="h-64 animate-pulse rounded-xl bg-stone-200/60 lg:col-span-5" />
          </div>
        </div>
      </main>
    </div>
  );
}
