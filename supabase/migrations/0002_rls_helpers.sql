-- =====================================================================
-- Renova · 0002_rls_helpers.sql
-- RLS 策略专用的辅助函数（必须 SECURITY DEFINER + STABLE，否则子表策略
-- 查询 project_members 会触发自身策略 -> 无限递归）
-- 注意：表启用 RLS 但不启用 FORCE，DEFINER 函数以属主(postgres)身份
--       查询内部表，天然绕过 RLS，从根上杜绝递归。
-- =====================================================================

-- 当前登录用户邮箱（统一小写;未登录返回空串）
create or replace function public.current_email()
returns text
language sql stable security definer
set search_path = ''
as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;
comment on function public.current_email() is '当前用户邮箱（小写），供成员表按邮箱预授权匹配';

-- 仅查 project_members（不读 projects 自身）。
-- 供 projects 表策略内联使用：INSERT/UPDATE ... RETURNING（PostgREST representation 模式）
-- 在同一语句快照里看不到本语句刚写入的行，若策略回读同表会误判为无权限（42501）。
create or replace function public.member_role(p_project uuid)
returns public.member_role
language sql stable security definer
set search_path = ''
as $$
  select pm.role
  from public.project_members pm
  where pm.project_id = p_project
    and ( pm.user_id = (select auth.uid())
          or pm.user_email = public.current_email() )
  order by pm.joined_at nulls last
  limit 1;
$$;
comment on function public.member_role(uuid) is '纯成员表查询的项目角色（不含 owner 判定）';

-- 当前用户在项目中的角色：owner 视同 admin;非成员返回 null
create or replace function public.project_role(p_project uuid)
returns public.member_role
language sql stable security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.projects pr
      where pr.id = p_project
        and pr.owner_id = (select auth.uid())
    ) then 'admin'::public.member_role
    else public.member_role(p_project)
  end;
$$;
comment on function public.project_role(uuid) is '当前用户在指定项目中的角色（owner→admin，非成员→null）';

-- 可见性：有任何角色即可见
create or replace function public.can_view(p_project uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.project_role(p_project) is not null;
$$;

-- 可编辑：admin / editor
create or replace function public.can_edit(p_project uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.project_role(p_project) in ('admin','editor');
$$;

-- 可管理（项目设置/成员）：仅 admin（owner 已在 project_role 中映射为 admin）
create or replace function public.can_admin(p_project uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.project_role(p_project) = 'admin';
$$;

-- 两人是否同处一个我可见的项目（供 profiles 策略使用，避免直接查成员表递归）
create or replace function public.shares_project(p_user uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.projects pr
    where pr.owner_id = p_user and public.can_view(pr.id)
  ) or exists (
    select 1 from public.project_members pm
    where pm.user_id = p_user and public.can_view(pm.project_id)
  );
$$;

-- 阶段进度计算（口径见计划书 6.1，示例：11-01 开工工期 10 天，
-- 含开始当天 11-05 = 50%，不含开始当天 11-05 = 40%）
create or replace function public.calc_phase_progress(
  p_status   public.phase_status,
  p_source   public.progress_source,
  p_manual   integer,
  p_start    date,
  p_duration integer,
  p_mode     public.progress_mode,
  p_today    date
)
returns integer
language sql immutable
set search_path = ''
as $$
  select case
    when p_status = 'completed'   then 100
    when p_status = 'not_started' then 0
    when p_source = 'manual'      then greatest(0, least(100, coalesce(p_manual, 0)))
    when p_start is null          then 0
    when p_duration is null or p_duration <= 0 then 0
    else greatest(0, least(100, round(
      ( (p_today - p_start)
        + case when p_mode = 'include_start_day' then 1 else 0 end
      )::numeric * 100 / p_duration)))
  end;
$$;
comment on function public.calc_phase_progress is '阶段进度 0-100，纯日期口径计算';

-- 计划完工日（基准日 = coalesce(实际开始, 计划开始)）
create or replace function public.calc_planned_end(
  p_base_date date,
  p_duration  integer,
  p_mode      public.progress_mode
)
returns date
language sql immutable
set search_path = ''
as $$
  select case
    when p_base_date is null or p_duration is null or p_duration <= 0 then null
    else (p_base_date + case when p_mode = 'include_start_day' then p_duration - 1 else p_duration end)::date
  end;
$$;

-- 权限授予：策略在 authenticated / anon / service_role 身份下都会被调用
grant execute on function public.current_email()                          to anon, authenticated, service_role;
grant execute on function public.project_role(uuid)                       to anon, authenticated, service_role;
grant execute on function public.can_view(uuid)                           to anon, authenticated, service_role;
grant execute on function public.can_edit(uuid)                           to anon, authenticated, service_role;
grant execute on function public.can_admin(uuid)                          to anon, authenticated, service_role;
grant execute on function public.shares_project(uuid)                     to anon, authenticated, service_role;
grant execute on function public.calc_phase_progress(public.phase_status, public.progress_source, integer, date, integer, public.progress_mode, date) to anon, authenticated, service_role;
grant execute on function public.calc_planned_end(date, integer, public.progress_mode) to anon, authenticated, service_role;


grant execute on function public.member_role(uuid) to anon, authenticated, service_role, supabase_storage_admin;
