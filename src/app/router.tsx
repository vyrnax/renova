import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { AppShell } from '@/components/AppShell';
import { DialogHost } from '@/components/ui/dialog';

const LoginPage = lazy(() => import('@/features/auth/LoginPage'));
const RegisterPage = lazy(() => import('@/features/auth/RegisterPage'));
const ForgotPage = lazy(() => import('@/features/auth/ForgotPage'));
const ProjectsPage = lazy(() => import('@/features/projects/ProjectsPage'));
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'));
const PhasesPage = lazy(() => import('@/features/phases/PhasesPage'));
const PhaseDetailPage = lazy(() => import('@/features/phases/PhaseDetailPage'));
const ExpensesPage = lazy(() => import('@/features/expenses/ExpensesPage'));
const BudgetPage = lazy(() => import('@/features/budget/BudgetPage'));
const TodosPage = lazy(() => import('@/features/todos/TodosPage'));
const RecordsPage = lazy(() => import('@/features/records/RecordsPage'));
const DataPage = lazy(() => import('@/features/data/DataPage'));
const MembersPage = lazy(() => import('@/features/members/MembersPage'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));
const TemplatesPage = lazy(() => import('@/features/templates/TemplatesPage'));

/** 顶层页面（无外壳）的加载占位 */
function Loading() {
  return <div className="flex min-h-dvh items-center justify-center text-sm text-stone-400">加载中…</div>;
}

/** 登录守卫：未登录跳登录页并记住来源 */
function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  return <>{children}</>;
}

/** 应用路由表（计划书 2.1） */
export function Router() {
  return (
    <Suspense fallback={<Loading />}>
      {/* 全局确认/提示弹窗宿主：替代浏览器系统弹窗（需求24） */}
      <DialogHost />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot" element={<ForgotPage />} />
        <Route path="/projects" element={<RequireAuth><ProjectsPage /></RequireAuth>} />
        {/* 项目内页面：外壳常驻，懒加载只替换内容区（修侧栏闪烁/消失） */}
        <Route path="/p/:pid" element={<RequireAuth><AppShell /></RequireAuth>}>
          <Route index element={<DashboardPage />} />
          <Route path="phases" element={<PhasesPage />} />
          <Route path="phases/:phId" element={<PhaseDetailPage />} />
          <Route path="expenses" element={<ExpensesPage />} />
          <Route path="budget" element={<BudgetPage />} />
          <Route path="todos" element={<TodosPage />} />
          <Route path="records" element={<RecordsPage />} />
          <Route path="data" element={<DataPage />} />
          <Route path="members" element={<MembersPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="/templates" element={<RequireAuth><TemplatesPage /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/projects" replace />} />
      </Routes>
    </Suspense>
  );
}