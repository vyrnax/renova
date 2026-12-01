-- =====================================================================
-- Renova · 0003_policies.sql
-- 全部表启用 RLS（默认拒绝），按计划书 5.1 策略矩阵逐表建策略
-- 注意：只 ENABLE 不 FORCE —— 0002 的 helper 为 postgres 属主的
--       SECURITY DEFINER 函数，需要以属主身份跨表查询而不受策略限制
-- =====================================================================

-- ---------- profiles：本人可写;同项目成员可读 ----------
alter table public.profiles enable row level security;

create policy "profiles_select_self_or_teammate" on public.profiles for select
  using ( id = (select auth.uid()) or public.shares_project(id) );

create policy "profiles_update_self" on public.profiles for update
  using ( id = (select auth.uid()) ) with check ( id = (select auth.uid()) );
-- profiles 的 INSERT 由 auth.users 触发器（SECURITY DEFINER）完成，不开放给客户端

-- ---------- projects ----------
alter table public.projects enable row level security;

-- owner 判定用列比较、角色判定只查成员表：策略内不回读 projects 自身，
-- 否则新建项目（representation 模式）会因同语句快照不可见而被误判 42501。
create policy "projects_select_member" on public.projects for select
  using ( owner_id = (select auth.uid()) or public.member_role(id) is not null );

create policy "projects_insert_owner" on public.projects for insert
  with check ( owner_id = (select auth.uid()) );

-- 更新需 admin;且不允许把 owner_id 改给别人（transfer 属二期）
create policy "projects_update_admin" on public.projects for update
  using ( owner_id = (select auth.uid()) or public.member_role(id) = 'admin' )
  with check ( owner_id = (select auth.uid()) or public.member_role(id) = 'admin' );
-- owner_id 不可变更由 0007 的触发器强制（策略里比较新旧值同样会踩同语句快照）

create policy "projects_delete_owner" on public.projects for delete
  using ( owner_id = (select auth.uid()) );

-- ---------- project_members ----------
alter table public.project_members enable row level security;

create policy "members_select_visible" on public.project_members for select
  using ( public.can_view(project_id) );

-- 仅项目管理员可邀请/改角色/移除，杜绝越权插入
create policy "members_insert_admin" on public.project_members for insert
  with check ( public.can_admin(project_id) );

create policy "members_update_admin" on public.project_members for update
  using ( public.can_admin(project_id) )
  with check ( public.can_admin(project_id) );

-- 禁止移除项目所有者
create policy "members_delete_admin" on public.project_members for delete
  using ( public.can_admin(project_id)
          and ( user_id is null or not exists (
            select 1 from public.projects pr
            where pr.id = project_members.project_id
              and pr.owner_id = project_members.user_id ) ) );

-- ---------- phases：成员读写矩阵（下同，四张子表同构） ----------
alter table public.phases enable row level security;
create policy "phases_select" on public.phases for select using ( public.can_view(project_id) );
create policy "phases_insert" on public.phases for insert with check ( public.can_edit(project_id) );
create policy "phases_update" on public.phases for update using ( public.can_edit(project_id) ) with check ( public.can_edit(project_id) );
create policy "phases_delete" on public.phases for delete using ( public.can_edit(project_id) );

alter table public.phase_checklist_items enable row level security;
create policy "checklist_select" on public.phase_checklist_items for select using ( public.can_view(project_id) );
create policy "checklist_insert" on public.phase_checklist_items for insert with check ( public.can_edit(project_id) );
create policy "checklist_update" on public.phase_checklist_items for update using ( public.can_edit(project_id) ) with check ( public.can_edit(project_id) );
create policy "checklist_delete" on public.phase_checklist_items for delete using ( public.can_edit(project_id) );

alter table public.materials enable row level security;
create policy "materials_select" on public.materials for select using ( public.can_view(project_id) );
create policy "materials_insert" on public.materials for insert with check ( public.can_edit(project_id) );
create policy "materials_update" on public.materials for update using ( public.can_edit(project_id) ) with check ( public.can_edit(project_id) );
create policy "materials_delete" on public.materials for delete using ( public.can_edit(project_id) );

alter table public.expenses enable row level security;
create policy "expenses_select" on public.expenses for select using ( public.can_view(project_id) );
create policy "expenses_insert" on public.expenses for insert with check ( public.can_edit(project_id) );
create policy "expenses_update" on public.expenses for update using ( public.can_edit(project_id) ) with check ( public.can_edit(project_id) );
create policy "expenses_delete" on public.expenses for delete using ( public.can_edit(project_id) );

alter table public.project_files enable row level security;
create policy "files_select" on public.project_files for select using ( public.can_view(project_id) );
create policy "files_insert" on public.project_files for insert with check ( public.can_edit(project_id) );
create policy "files_update" on public.project_files for update using ( public.can_edit(project_id) ) with check ( public.can_edit(project_id) );
create policy "files_delete" on public.project_files for delete using ( public.can_edit(project_id) );

-- ---------- categories：系统类别（project_id 为空）全局可读，项目类别按成员权限 ----------
alter table public.categories enable row level security;
create policy "categories_select" on public.categories for select
  using ( project_id is null or public.can_view(project_id) );
create policy "categories_insert" on public.categories for insert
  with check ( project_id is not null and public.can_edit(project_id) );
create policy "categories_update" on public.categories for update
  using ( project_id is not null and public.can_edit(project_id) )
  with check ( project_id is not null and public.can_edit(project_id) );
create policy "categories_delete" on public.categories for delete
  using ( project_id is not null and public.can_edit(project_id) );

-- ---------- phase_templates：系统模板全局只读，自建模板仅属主可写 ----------
alter table public.phase_templates enable row level security;
create policy "templates_select" on public.phase_templates for select
  using ( is_system or owner_id = (select auth.uid()) );
create policy "templates_insert" on public.phase_templates for insert
  with check ( not is_system and owner_id = (select auth.uid()) );
create policy "templates_update" on public.phase_templates for update
  using ( not is_system and owner_id = (select auth.uid()) )
  with check ( not is_system and owner_id = (select auth.uid()) );
create policy "templates_delete" on public.phase_templates for delete
  using ( not is_system and owner_id = (select auth.uid()) );

-- ---------- phase_template_items：跟随父模板可见性 ----------
alter table public.phase_template_items enable row level security;

create policy "template_items_select" on public.phase_template_items for select
  using ( exists (
    select 1 from public.phase_templates t
    where t.id = phase_template_items.template_id
      and ( t.is_system or t.owner_id = (select auth.uid()) ) ) );

create policy "template_items_insert" on public.phase_template_items for insert
  with check ( exists (
    select 1 from public.phase_templates t
    where t.id = phase_template_items.template_id
      and not t.is_system and t.owner_id = (select auth.uid()) ) );

create policy "template_items_update" on public.phase_template_items for update
  using ( exists (
    select 1 from public.phase_templates t
    where t.id = phase_template_items.template_id
      and not t.is_system and t.owner_id = (select auth.uid()) ) )
  with check ( exists (
    select 1 from public.phase_templates t
    where t.id = phase_template_items.template_id
      and not t.is_system and t.owner_id = (select auth.uid()) ) );

create policy "template_items_delete" on public.phase_template_items for delete
  using ( exists (
    select 1 from public.phase_templates t
    where t.id = phase_template_items.template_id
      and not t.is_system and t.owner_id = (select auth.uid()) ) );

-- ---------- activity_logs：只读（写入仅由 0005 触发器完成） ----------
alter table public.activity_logs enable row level security;
create policy "logs_select" on public.activity_logs for select
  using ( public.can_view(project_id) );

