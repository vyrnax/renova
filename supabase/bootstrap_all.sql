-- =====================================================================
-- Renova 装修进度管理 · 一次性初始化脚本（0001~0019 + seed 合并版）
-- 本文件由 scripts/gen_bootstrap_all.py 自动生成，请勿手工编辑；
-- 要改结构请改 supabase/migrations/*.sql 后重新生成。
--
-- 用法：Supabase Dashboard -> SQL Editor -> 全选粘贴运行
-- 本地自托管栈：python scripts/init_db_local.py --reset
-- 注意：'failed' 等枚举值由 0008_absorb_schema.sql 新增，若整段被包成单事务可能报
--       unsafe use of new value；此时把该文件与其后继文件分两次执行即可
--       （本地/远程脚本已按文件分事务提交，无此问题）
-- =====================================================================

-- 第 0 步 · 安全重置（清掉上次报错残留；会删除全部业务数据）
drop schema if exists public cascade;
create schema public;
grant usage on schema public to anon, authenticated, service_role, supabase_storage_admin;
alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;

-- =====================================================================
-- Renova 装修进度管理 · 0001_init_schema.sql
-- 枚举类型 / 表结构 / 约束 / 索引
-- 前提：全新空数据库，按 0001 -> 0006 顺序执行，勿在 Studio 手改结构
-- =====================================================================

-- ---------- 枚举类型（英文 code，中文文案在前端 dict.ts 映射） ----------
create type public.project_status as enum ('planning','in_progress','paused','completed','archived');
create type public.phase_status as enum ('not_started','in_progress','paused','completed','delayed');
create type public.progress_source as enum ('auto','manual');
create type public.progress_mode as enum ('include_start_day','exclude_start_day');
create type public.weight_mode as enum ('weighted','average');
create type public.member_role as enum ('admin','editor','viewer');
create type public.procurement_type as enum ('contractor','self','pending');
create type public.procurement_status as enum ('to_select','selected','ordered','arrived','installed','cancelled');
create type public.checklist_item_type as enum ('key_point','precondition','notice','risk','acceptance');
create type public.checklist_status as enum ('pending','done','skipped');
create type public.file_type as enum ('design','render','construction','site_photo','contract','quote','receipt','other');
create type public.payment_method as enum ('cash','wechat','alipay','card','loan','other');
create type public.category_kind as enum ('material','expense','both');

-- ---------- 用户档案 ----------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  avatar_url   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
comment on table public.profiles is '用户档案，注册时由触发器自动创建';

-- ---------- 装修项目 ----------
create table public.projects (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null references auth.users (id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 100),
  address           text,
  total_budget      numeric(12,2) not null default 0 check (total_budget >= 0),
  start_date        date,
  expected_end_date date,
  status            public.project_status not null default 'planning',
  progress_mode     public.progress_mode  not null default 'include_start_day',
  weight_mode       public.weight_mode    not null default 'weighted',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
comment on table public.projects is '装修项目（一套房/一个工程）';

-- ---------- 项目成员（邮箱预授权 + 注册后触发器回填 user_id） ----------
create table public.project_members (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_email text not null check (user_email = lower(user_email)),
  user_id    uuid references auth.users (id) on delete set null,
  role       public.member_role not null default 'viewer',
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  joined_at  timestamptz,
  constraint project_members_unique_email unique (project_id, user_email)
);
comment on table public.project_members is '项目成员;user_id 为空表示"待注册"';

-- ---------- 阶段模板（系统内置 + 用户自建） ----------
create table public.phase_templates (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null,
  description           text,
  is_system             boolean not null default false,
  owner_id              uuid references auth.users (id) on delete cascade,
  default_duration_days integer check (default_duration_days > 0),
  default_weight        numeric(5,2) check (default_weight >= 0),
  sort_order            integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
comment on table public.phase_templates is '阶段模板：is_system=true 为系统模板（只读），owner_id 为用户自建模板';

create table public.phase_template_items (
  id          uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.phase_templates (id) on delete cascade,
  type        public.checklist_item_type not null,
  title       text not null,
  detail      text,
  required    boolean not null default true,
  sort_order  integer not null default 0
);
comment on table public.phase_template_items is '模板附带的方案要点/前置条件/注意事项/验收项';

-- ---------- 类别（project_id 为空 = 系统类别） ----------
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects (id) on delete cascade,
  name       text not null,
  kind       public.category_kind not null default 'both',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
comment on table public.categories is '预算/支出类别;project_id 为空表示全局系统类别';

-- ---------- 装修阶段 ----------
create table public.phases (
  id                    uuid primary key default gen_random_uuid(),
  project_id            uuid not null references public.projects (id) on delete cascade,
  name                  text not null check (char_length(name) between 1 and 100),
  description           text,
  scope                 text,
  status                public.phase_status   not null default 'not_started',
  planned_start_date    date,
  actual_start_date     date,
  planned_duration_days integer check (planned_duration_days > 0),
  weight                numeric(5,2) not null default 0 check (weight >= 0),
  progress_source       public.progress_source not null default 'auto',
  manual_progress       integer check (manual_progress between 0 and 100),
  sort_order            integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references auth.users (id) on delete set null
);
comment on table public.phases is '装修阶段（拆改/水电/泥瓦…）;scope 存"工作范围"自由文本';

-- ---------- 阶段清单项（方案要点/前置条件/注意事项/风险/验收项） ----------
create table public.phase_checklist_items (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  phase_id   uuid not null references public.phases (id) on delete cascade,
  title      text not null,
  detail     text,
  type       public.checklist_item_type not null default 'notice',
  required   boolean not null default true,
  status     public.checklist_status not null default 'pending',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- 材料/家具/家电明细（含采购视图，唯一一张物品表） ----------
create table public.materials (
  id                 uuid primary key default gen_random_uuid(),
  project_id         uuid not null references public.projects (id) on delete cascade,
  phase_id           uuid not null references public.phases (id) on delete cascade,
  name               text not null check (char_length(name) between 1 and 200),
  category_id        uuid references public.categories (id) on delete set null,
  brand_model        text,
  spec               text,
  quantity           numeric(10,2) check (quantity >= 0),
  unit               text,
  unit_price         numeric(12,2) check (unit_price >= 0),
  budget_amount      numeric(12,2) not null default 0 check (budget_amount >= 0),
  procurement_type   public.procurement_type   not null default 'pending',
  procurement_status public.procurement_status not null default 'to_select',
  supplier           text,
  supplier_url       text,
  order_date         date,
  arrival_date       date,
  install_date       date,
  counts_in_budget   boolean not null default true,
  notes              text,
  sort_order         integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  created_by         uuid references auth.users (id) on delete set null
);
comment on table public.materials is '明细/采购合一表;实际金额不入库，由 expenses 派生（见 v_materials）';

-- ---------- 项目文件（图纸/照片，文件本体在 Storage） ----------
create table public.project_files (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  phase_id    uuid references public.phases (id) on delete cascade,
  file_type   public.file_type not null default 'other',
  storage_path text not null,
  file_name   text not null,
  mime_type   text,
  size_bytes  bigint check (size_bytes >= 0),
  notes       text,
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
comment on table public.project_files is 'Storage 文件元信息;本体存私有桶 project-files';

-- ---------- 协作活动日志 ----------
-- ---------- 支出流水（实际支出的唯一口径） ----------
create table public.expenses (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id) on delete cascade,
  phase_id        uuid references public.phases (id) on delete set null,
  material_id     uuid references public.materials (id) on delete set null,
  title           text not null check (char_length(title) between 1 and 200),
  category_id     uuid references public.categories (id) on delete set null,
  amount          numeric(12,2) not null check (amount > 0),
  paid_date       date not null default current_date,
  payment_method  public.payment_method not null default 'other',
  supplier        text,
  receipt_file_id uuid references public.project_files (id) on delete set null,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references auth.users (id) on delete set null
);
comment on table public.expenses is '支出流水：人工费/设计费/材料费等一切真实花费';

create table public.activity_logs (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  actor_id    uuid references auth.users (id) on delete set null,
  action      text not null,
  entity_type text not null,
  entity_id   uuid,
  summary     text not null,
  created_at  timestamptz not null default now()
);

-- ---------- 索引（附录 B） ----------
create index idx_projects_owner        on public.projects (owner_id);
create index idx_projects_status       on public.projects (status);
create index idx_members_project       on public.project_members (project_id);
create index idx_members_user          on public.project_members (user_id);
create index idx_members_email         on public.project_members (lower(user_email));
create index idx_phases_project        on public.phases (project_id, sort_order);
create index idx_phases_status         on public.phases (project_id, status);
create index idx_checklist_project     on public.phase_checklist_items (project_id, type, status);
create index idx_checklist_phase       on public.phase_checklist_items (phase_id);
create index idx_materials_phase       on public.materials (project_id, phase_id, sort_order);
create index idx_materials_proc        on public.materials (project_id, procurement_type, procurement_status);
create index idx_materials_category    on public.materials (project_id, category_id);
create index idx_expenses_date         on public.expenses (project_id, paid_date desc);
create index idx_expenses_category     on public.expenses (project_id, category_id);
create index idx_expenses_material     on public.expenses (material_id);
create index idx_files_phase           on public.project_files (project_id, phase_id);
create index idx_files_type            on public.project_files (project_id, file_type);
create index idx_logs_project          on public.activity_logs (project_id, created_at desc);
create index idx_templates_system      on public.phase_templates (is_system);
create index idx_templates_owner       on public.phase_templates (owner_id);
create index idx_categories_project    on public.categories (project_id, sort_order);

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

-- =====================================================================
-- Renova · 0004_views_rpc.sql
-- 视图（security_invoker，继承 RLS，前端只读）+ 业务 RPC
-- 约定：读视图、写基表
-- =====================================================================

-- ---------- v_phases：阶段 + 实时进度 + 延期 + 角标计数 ----------
create or replace view public.v_phases
with (security_invoker = on) as
select
  ph.*,
  public.calc_phase_progress(
    ph.status, ph.progress_source, ph.manual_progress,
    ph.actual_start_date, ph.planned_duration_days,
    pr.progress_mode, (current_date at time zone 'Asia/Shanghai')::date
  ) as progress,
  public.calc_planned_end(
    coalesce(ph.actual_start_date, ph.planned_start_date),
    ph.planned_duration_days, pr.progress_mode
  ) as planned_end_date,
  ( ph.status <> 'completed'
    and public.calc_planned_end(
          coalesce(ph.actual_start_date, ph.planned_start_date),
          ph.planned_duration_days, pr.progress_mode)
        < (current_date at time zone 'Asia/Shanghai')::date
  ) as is_delayed,
  ( public.calc_planned_end(
      coalesce(ph.actual_start_date, ph.planned_start_date),
      ph.planned_duration_days, pr.progress_mode)
    - (current_date at time zone 'Asia/Shanghai')::date
  ) as days_left,
  ( select count(*) from public.materials m
    where m.phase_id = ph.id
      and m.procurement_type in ('self','pending')
      and m.procurement_status in ('to_select','selected')
  ) as self_purchase_pending_count,
  ( select count(*) from public.phase_checklist_items c
    where c.phase_id = ph.id
      and c.type in ('acceptance','precondition')
      and c.status = 'pending'
  ) as acceptance_pending_count
from public.phases ph
join public.projects pr on pr.id = ph.project_id;

-- ---------- v_materials：明细 + 派生实际金额（唯一口径 = expenses 汇总） ----------
create or replace view public.v_materials
with (security_invoker = on) as
select
  m.*,
  coalesce(e.actual_amount, 0) as actual_amount,
  (m.budget_amount - coalesce(e.actual_amount, 0)) as budget_diff,
  (m.counts_in_budget and coalesce(e.actual_amount, 0) > m.budget_amount) as is_over_budget,
  c.name as category_name,
  ph.name as phase_name
from public.materials m
left join lateral (
  select sum(x.amount) as actual_amount
  from public.expenses x
  where x.material_id = m.id
) e on true
left join public.categories c on c.id = m.category_id
join public.phases ph on ph.id = m.phase_id;

-- ---------- v_costs：按类别的预算 vs 实际（含"只有支出没有预算"的类别） ----------
create or replace view public.v_costs
with (security_invoker = on) as
with mp as (
  select project_id, category_id, sum(budget_amount) as planned
  from public.materials
  where counts_in_budget
  group by 1, 2
),
ep as (
  select project_id, category_id, sum(amount) as actual
  from public.expenses
  group by 1, 2
),
j as (
  select coalesce(mp.project_id, ep.project_id) as project_id,
         coalesce(mp.category_id, ep.category_id) as category_id,
         coalesce(mp.planned, 0) as planned,
         coalesce(ep.actual, 0) as actual
  from mp
  full join ep
    on ep.project_id = mp.project_id
   and ep.category_id is not distinct from mp.category_id
)
select j.project_id, j.category_id, j.planned, j.actual,
       j.planned - j.actual as diff,
       case when j.planned > 0
            then round(j.actual * 100.0 / j.planned, 1)
            else null end as usage_rate
from j
join public.projects p on p.id = j.project_id;
-- ---------- 总进度：单一算法入口，供 v_projects 与 get_dashboard 共用 ----------
create or replace function public.calc_project_progress(p_project uuid)
returns integer
language sql stable security invoker
set search_path = ''
as $$
  with vp as (
    select coalesce(sum(weight * progress), 0) as wsum,
           coalesce(sum(weight), 0)            as wtotal,
           count(*)                            as phase_count,
           coalesce(round(avg(progress)), 0)   as avg_progress
    from public.v_phases
    where project_id = p_project
  )
  select case
    when vp.phase_count = 0 then 0
    when pr.weight_mode = 'weighted' and vp.wtotal > 0
      then round(vp.wsum / vp.wtotal)::int
    else vp.avg_progress::int
  end
  from vp, public.projects pr
  where pr.id = p_project;
$$;
comment on function public.calc_project_progress(uuid) is '项目总进度：按 projects.weight_mode 选择加权或平均，全站唯一口径';
grant execute on function public.calc_project_progress(uuid) to anon, authenticated;

-- ---------- v_projects：项目 + 我的角色 + 汇总 ----------
create or replace view public.v_projects
with (security_invoker = on) as
with vp as (
  select v.project_id,
         sum(v.weight * v.progress) filter (where true) as wsum,
         sum(v.weight) as wtotal,
         count(*) as phase_count,
         bool_or(v.is_delayed) as any_delayed,
         min(v.planned_end_date) as first_end,
         max(v.planned_end_date) as last_end
  from public.v_phases v group by 1
),
cost as (
  select x.project_id, sum(x.amount) as actual_total from public.expenses x group by 1
),
mat as (
  select m.project_id, sum(m.budget_amount) filter (where m.counts_in_budget) as planned_total
  from public.materials m group by 1
)
select
  p.*,
  public.project_role(p.id) as my_role,
  ( select count(*) from public.project_members pm where pm.project_id = p.id ) as member_count,
  public.calc_project_progress(p.id) as total_progress,
  coalesce(mat.planned_total, 0) as planned_total,
  coalesce(cost.actual_total, 0) as actual_total,
  coalesce(vp.any_delayed, false) as is_delayed
from public.projects p
left join vp   on vp.project_id = p.id
left join cost on cost.project_id = p.id
left join mat  on mat.project_id = p.id;

-- ---------- my_projects()：我能访问的项目列表 ----------
create or replace function public.my_projects()
returns setof public.v_projects
language sql stable security invoker
set search_path = ''
as $$
  select * from public.v_projects
  where owner_id = (select auth.uid())
     or exists (
        select 1 from public.project_members pm
        where pm.project_id = v_projects.id
          and ( pm.user_id = (select auth.uid())
                or pm.user_email = public.current_email() ) )
  order by created_at desc;
$$;
grant execute on function public.my_projects() to anon, authenticated;

-- ---------- instantiate_templates：从模板一键生成阶段（单事务） ----------
create or replace function public.instantiate_templates(
  p_project uuid,
  p_template_ids uuid[]
)
returns setof public.phases
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_max_sort integer;
  v_next     integer;
  v_proj     public.projects%rowtype;
  v_tpl      record;
  v_phase_id uuid;
  v_row      public.phases%rowtype;
begin
  select * into v_proj from public.projects where id = p_project;
  if v_proj.id is null then
    raise exception 'RENOVA_PROJECT_NOT_FOUND';
  end if;
  if not public.can_edit(p_project) then
    raise exception 'RENOVA_FORBIDDEN' using errcode = '42501';
  end if;

  select coalesce(max(sort_order), 0) + 1 into v_max_sort
  from public.phases where project_id = p_project;
  v_next := v_max_sort;

  for v_tpl in
    select * from public.phase_templates
    where id = any (p_template_ids)
    order by sort_order
  loop
    insert into public.phases (project_id, name, description,
                               planned_duration_days, weight, sort_order, created_by)
    values (p_project, v_tpl.name, v_tpl.description,
            v_tpl.default_duration_days,
            coalesce(v_tpl.default_weight, 0), v_next, (select auth.uid()))
    returning id into v_phase_id;

    insert into public.phase_checklist_items
      (project_id, phase_id, type, title, detail, required, sort_order)
    select p_project, v_phase_id, i.type, i.title, i.detail, i.required, i.sort_order
    from public.phase_template_items i
    where i.template_id = v_tpl.id;

    v_next := v_next + 1;
    select * into v_row from public.phases where id = v_phase_id;
    return next v_row;
  end loop;
end;
$$;
grant execute on function public.instantiate_templates(uuid, uuid[]) to anon, authenticated;

-- ---------- get_dashboard：仪表盘一次性聚合（计划书 4.6） ----------
create or replace function public.get_dashboard(p_project uuid)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_proj      public.projects%rowtype;
  v_result    jsonb;
  v_total     jsonb;
  v_phases    jsonb;
  v_budget    jsonb;
  v_risks     jsonb;
  v_todos     jsonb;
  v_acts      jsonb;
  v_today     date := (current_date at time zone 'Asia/Shanghai')::date;
begin
  select * into v_proj from public.projects where id = p_project;
  if v_proj.id is null then return '{}'::jsonb; end if;

  select jsonb_build_object(
    'total', public.calc_project_progress(p_project),
    'mode',  v_proj.weight_mode,
    'phase_count', (select count(*) from public.v_phases where project_id = p_project)
  ) into v_total;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'name', v.name, 'status', v.status,
    'progress', v.progress, 'weight', v.weight,
    'sort_order', v.sort_order,
    'is_delayed', v.is_delayed, 'days_left', v.days_left,
    'planned_end_date', v.planned_end_date,
    'self_purchase_pending_count', v.self_purchase_pending_count,
    'acceptance_pending_count', v.acceptance_pending_count
  ) order by v.sort_order), '[]'::jsonb)
  into v_phases
  from public.v_phases v where v.project_id = p_project;

  select jsonb_build_object(
    'total_budget', v_proj.total_budget,
    'planned', coalesce((select sum(m.budget_amount) from public.materials m
                         where m.project_id = p_project and m.counts_in_budget), 0),
    'actual',  coalesce((select sum(x.amount) from public.expenses x
                         where x.project_id = p_project), 0),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object(
        'category_id', c.category_id,
        'category_name', coalesce(cat.name, '未分类'),
        'planned', c.planned, 'actual', c.actual, 'diff', c.diff, 'usage_rate', c.usage_rate
      ) order by c.actual desc)
      from public.v_costs c
      left join public.categories cat on cat.id = c.category_id
      where c.project_id = p_project), '[]'::jsonb)
  ) into v_budget;

  -- 风险：延期阶段 / 工期临近 / 超支类别 / 长期暂停
  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_risks
  from (
    select jsonb_build_object('kind','delayed_phase','level','high',
             'title', v.name, 'phase_id', v.id,
             'detail', '计划完工 ' || v.planned_end_date || '，已超期 ' || (v_today - v.planned_end_date) || ' 天') as r
    from public.v_phases v
    where v.project_id = p_project and v.is_delayed
    union all
    select jsonb_build_object('kind','due_soon','level','warn',
             'title', v.name, 'phase_id', v.id,
             'detail', '距计划完工仅剩 ' || v.days_left || ' 天')
    from public.v_phases v
    where v.project_id = p_project and v.status = 'in_progress'
      and v.days_left between 0 and 7
    union all
    select jsonb_build_object('kind','over_budget','level','high',
             'title', coalesce(cat.name, '未分类'), 'category_id', c.category_id,
             'detail', '实际 ' || c.actual || ' 已超预算 ' || (c.actual - c.planned))
    from public.v_costs c
    left join public.categories cat on cat.id = c.category_id
    where c.project_id = p_project and c.planned > 0 and c.actual > c.planned
    union all
    select jsonb_build_object('kind','paused_long','level','info',
             'title', v.name, 'phase_id', v.id,
             'detail', '该阶段已暂停，请确认是否恢复')
    from public.v_phases v
    where v.project_id = p_project and v.status = 'paused'
  ) s;

  -- 待办：验收/前置未完成、自购未下单、归属待定
  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_todos
  from (
    select jsonb_build_object('kind','acceptance','id', c.id, 'phase_id', c.phase_id,
             'phase_name', ph.name, 'title', c.title, 'type', c.type) as t
    from public.phase_checklist_items c
    join public.phases ph on ph.id = c.phase_id
    where c.project_id = p_project
      and c.type in ('acceptance','precondition') and c.status = 'pending'
    union all
    select jsonb_build_object('kind','purchase','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name, 'procurement_status', m.procurement_status)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project
      and m.procurement_type = 'self'
      and m.procurement_status in ('to_select','selected')
    union all
    select jsonb_build_object('kind','pending_owner','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project and m.procurement_type = 'pending'
  ) s;

  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_acts
  from (
    select jsonb_build_object(
      'id', l.id, 'summary', l.summary, 'created_at', l.created_at,
      'actor_name', coalesce(nullif(pf.display_name, ''), '成员')
    ) as a
    from public.activity_logs l
    left join public.profiles pf on pf.id = l.actor_id
    where l.project_id = p_project
    order by l.created_at desc limit 20
  ) s;

  select jsonb_build_object(
    'project', jsonb_build_object(
      'id', v_proj.id, 'name', v_proj.name, 'status', v_proj.status,
      'progress_mode', v_proj.progress_mode, 'weight_mode', v_proj.weight_mode,
      'expected_end_date', v_proj.expected_end_date),
    'total', coalesce(v_total, '{}'::jsonb),
    'phases', coalesce(v_phases, '[]'::jsonb),
    'budget', coalesce(v_budget, '{}'::jsonb),
    'risks', coalesce(v_risks, '[]'::jsonb),
    'todos', coalesce(v_todos, '[]'::jsonb),
    'activities', coalesce(v_acts, '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;
grant execute on function public.get_dashboard(uuid) to anon, authenticated;

-- ---------- save_phase_as_template：从现有阶段另存为我的模板 ----------
create or replace function public.save_phase_as_template(
  p_phase uuid,
  p_name  text
)
returns uuid
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_phase public.phases%rowtype;
  v_tid   uuid;
begin
  select * into v_phase from public.phases where id = p_phase;
  if v_phase.id is null then raise exception 'RENOVA_PHASE_NOT_FOUND'; end if;
  if not public.can_edit(v_phase.project_id) then
    raise exception 'RENOVA_FORBIDDEN' using errcode = '42501';
  end if;

  insert into public.phase_templates
    (name, description, is_system, owner_id, default_duration_days, default_weight)
  values (p_name, v_phase.description, false, (select auth.uid()),
          v_phase.planned_duration_days, v_phase.weight)
  returning id into v_tid;

  insert into public.phase_template_items (template_id, type, title, detail, required, sort_order)
  select v_tid, c.type, c.title, c.detail, c.required, c.sort_order
  from public.phase_checklist_items c
  where c.phase_id = p_phase;

  return v_tid;
end;
$$;
grant execute on function public.save_phase_as_template(uuid, text) to anon, authenticated;

-- =====================================================================
-- Renova · 0005_triggers.sql
-- ① 注册后建 profiles + 回填 project_members.user_id
-- ② updated_at 自动维护
-- ③ activity_logs 中文摘要
-- ④ 子表 project_id 与父行一致性校验
-- =====================================================================

-- ---------- ① auth.users INSERT ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
             split_part(coalesce(new.email, ''), '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;

  -- 邮箱预授权回填：此前被邀请但未注册的成员行，现在"落地"
  update public.project_members
     set user_id = new.id,
         joined_at = coalesce(joined_at, now())
   where user_id is null
     and lower(user_email) = lower(coalesce(new.email, ''));

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 邮箱变更时同样回填（用户可能先注册后改邮箱）
create or replace function public.handle_user_email_updated()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.project_members
       set user_id = new.id,
           joined_at = coalesce(joined_at, now())
     where user_id is null
       and lower(user_email) = lower(new.email);
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.handle_user_email_updated();

-- ---------- ② updated_at ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','projects','phases','phase_checklist_items',
    'materials','expenses','phase_templates']
  loop
    execute format('drop trigger if exists trg_touch_%1$s on public.%1$I', t);
    execute format(
      'create trigger trg_touch_%1$s before update on public.%1$I
         for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ---------- ④ 子表 project_id 一致性 ----------
create or replace function public.ensure_phase_project_match()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare v_pid uuid;
begin
  select project_id into v_pid from public.phases where id = new.phase_id;
  if v_pid is null then
    raise exception 'RENOVA_PHASE_NOT_FOUND';
  end if;
  if new.project_id is null then new.project_id := v_pid;
  elsif new.project_id <> v_pid then
    raise exception 'RENOVA_PROJECT_MISMATCH';
  end if;
  return new;
end; $$;

drop trigger if exists trg_ensure_phase_project on public.materials;
create trigger trg_ensure_phase_project
  before insert or update on public.materials
  for each row execute function public.ensure_phase_project_match();

drop trigger if exists trg_ensure_phase_project_ck on public.phase_checklist_items;
create trigger trg_ensure_phase_project_ck
  before insert or update on public.phase_checklist_items
  for each row execute function public.ensure_phase_project_match();

-- expenses：project_id 由 phase / material 推导或校验（两者至多其一）
create or replace function public.ensure_expense_project_match()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare v_pid uuid;
begin
  if new.material_id is not null then
    select project_id into v_pid from public.materials where id = new.material_id;
    if new.project_id is null then new.project_id := v_pid;
    elsif new.project_id <> v_pid then raise exception 'RENOVA_PROJECT_MISMATCH'; end if;
    if new.phase_id is null then
      select phase_id into new.phase_id from public.materials where id = new.material_id;
    end if;
  elsif new.phase_id is not null then
    select project_id into v_pid from public.phases where id = new.phase_id;
    if new.project_id is null then new.project_id := v_pid;
    elsif new.project_id <> v_pid then raise exception 'RENOVA_PROJECT_MISMATCH'; end if;
  end if;
  if new.project_id is null then
    raise exception 'RENOVA_PROJECT_REQUIRED';
  end if;
  return new;
end; $$;

drop trigger if exists trg_ensure_expense_project on public.expenses;
create trigger trg_ensure_expense_project
  before insert or update on public.expenses
  for each row execute function public.ensure_expense_project_match();

-- project_files：同理
create or replace function public.ensure_file_project_match()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare v_pid uuid;
begin
  if new.phase_id is not null then
    select project_id into v_pid from public.phases where id = new.phase_id;
    if new.project_id is null then new.project_id := v_pid;
    elsif new.project_id <> v_pid then raise exception 'RENOVA_PROJECT_MISMATCH'; end if;
  end if;
  if new.project_id is null then raise exception 'RENOVA_PROJECT_REQUIRED'; end if;
  return new;
end; $$;

drop trigger if exists trg_ensure_file_project on public.project_files;
create trigger trg_ensure_file_project
  before insert or update on public.project_files
  for each row execute function public.ensure_file_project_match();

-- 枚举 code -> 中文（日志摘要用）
create or replace function public.phase_status_cn(public.phase_status)
returns text language sql immutable as $$
  select case $1
    when 'not_started' then '未开始' when 'in_progress' then '进行中'
    when 'paused' then '暂停' when 'completed' then '已完成'
    when 'delayed' then '延期' end;
$$;
create or replace function public.procurement_status_cn(public.procurement_status)
returns text language sql immutable as $$
  select case $1
    when 'to_select' then '待选' when 'selected' then '已选' when 'ordered' then '已下单'
    when 'arrived' then '已到货' when 'installed' then '已安装' when 'cancelled' then '已取消' end;
$$;

-- ---------- ③ activity_logs（中文摘要） ----------
create or replace function public.log_activity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_pid   uuid;
  v_sum   text;
  v_name  text;
  v_ent   text := tg_table_name;
begin
  -- 无操作者（迁移/种子/触发器内部）不记日志
  if v_actor is null then return coalesce(new, old); end if;

  v_pid := coalesce(new.project_id, old.project_id);

  select display_name into v_name from public.profiles where id = v_actor;
  v_name := coalesce(nullif(v_name, ''), '成员');

  case tg_op
    when 'INSERT' then
      case v_ent
        when 'materials'  then v_sum := v_name || ' 新增明细「' || new.name || '」';
        when 'expenses'   then v_sum := v_name || ' 记录支出「' || new.title || '」¥' || new.amount;
        when 'phases'     then v_sum := v_name || ' 新增阶段「' || new.name || '」';
        when 'project_files' then v_sum := v_name || ' 上传文件「' || new.file_name || '」';
        when 'project_members' then v_sum := v_name || ' 邀请成员 ' || new.user_email || '（' || new.role || '）';
        else v_sum := v_name || ' 新增了一条记录';
      end case;
    when 'UPDATE' then
      case v_ent
        when 'materials' then
          if new.procurement_status is distinct from old.procurement_status then
            v_sum := v_name || ' 将明细「' || new.name || '」的采购状态改为 ' || public.procurement_status_cn(new.procurement_status);
          elsif new.name is distinct from old.name then
            v_sum := v_name || ' 更新明细「' || coalesce(nullif(old.name,''),'') || '」为「' || new.name || '」';
          else v_sum := v_name || ' 更新明细「' || new.name || '」';
          end if;
        when 'expenses' then
          v_sum := v_name || ' 修改支出「' || new.title || '」为 ¥' || new.amount;
        when 'phases' then
          if new.status is distinct from old.status then
            v_sum := v_name || ' 将阶段「' || new.name || '」状态改为 ' || public.phase_status_cn(new.status);
          else v_sum := v_name || ' 更新阶段「' || new.name || '」';
          end if;
        when 'phase_checklist_items' then
          if new.status is distinct from old.status then
            v_sum := v_name || ' 将「' || new.title || '」标记为 ' ||
                     case new.status when 'done' then '已完成'
                                     when 'skipped' then '已跳过' else '未完成' end;
          else v_sum := v_name || ' 更新清单项「' || new.title || '」';
          end if;
        when 'project_members' then
          if new.role is distinct from old.role then
            v_sum := v_name || ' 将 ' || new.user_email || ' 的角色改为 ' || new.role;
          end if;
        else v_sum := v_name || ' 更新了一条记录';
      end case;
    when 'DELETE' then
      case v_ent
        when 'materials'  then v_sum := v_name || ' 删除明细「' || old.name || '」';
        when 'expenses'   then v_sum := v_name || ' 删除支出「' || old.title || '」';
        when 'phases'     then v_sum := v_name || ' 删除阶段「' || old.name || '」';
        when 'project_members' then v_sum := v_name || ' 移除成员 ' || old.user_email;
        else v_sum := v_name || ' 删除了一条记录';
      end case;
  end case;

  if v_sum is not null and v_pid is not null then
    insert into public.activity_logs (project_id, actor_id, action, entity_type, entity_id, summary)
    values (v_pid, v_actor, lower(tg_op), v_ent,
            coalesce(new.id, old.id), v_sum);
  end if;

  return coalesce(new, old);
end; $$;

-- 活动日志表自身不能再挂此触发器（防递归）;且 owner 变更不记敏感日志
do $$
declare t text;
begin
  foreach t in array array[
    'phases','materials','expenses','phase_checklist_items',
    'project_files','project_members']
  loop
    execute format('drop trigger if exists trg_log_%1$s on public.%1$I', t);
    execute format(
      'create trigger trg_log_%1$s
         after insert or update or delete on public.%1$I
         for each row execute function public.log_activity()', t);
  end loop;
end $$;

-- =====================================================================
-- Renova · 0006_storage.sql
-- 私有桶 project-files + 基于对象路径首段（project_id）的 RLS
-- 路径约定：{project_id}/{phase_id|general}/{uuid}.{ext}
-- 关键：策略直接建在 storage.objects 上（postgres 已被授权），不再 SET ROLE，
--       避免非超户环境下整块被 exception 静默跳过。
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-files', 'project-files', false,
        10485760,  -- 单文件上限 10MB（前端压缩后一般 <800KB）
        array['image/jpeg','image/png','image/webp','image/heic',
              'application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

-- 从对象路径首段解析 project_id;非法 uuid 时 cast 报错 -> 策略按拒绝处理
create or replace function public.bucket_project_id(p_path text)
returns uuid
language sql immutable
set search_path = ''
as $$
  select (storage.foldername(p_path))[1]::uuid;
$$;
comment on function public.bucket_project_id(text) is '从 Storage 对象路径首段解析 project_id';
grant execute on function public.bucket_project_id(text) to anon, authenticated, service_role;

-- 为什么不再 SET ROLE supabase_storage_admin：
--   旧写法把它包在 do $$ ... exception when others ... raise notice $$ 里，
--   一旦 SET ROLE 被拒，异常会连带跳过下面 4 条策略且只发 notice（不报错），
--   表现为 storage_policies=0 却"迁移成功"，极难发现。
-- 执行本文件所需的身份（实测）：
--   云端托管：postgres（非超户，但可在 storage.objects 上建策略）——可直接跑
--   本地自托管：必须 supabase_admin；postgres 虽非超户且对 schema public 无权限，
--              策略表达式引用 public.can_view/can_edit 会报
--              permission denied for schema public（init_db_local.py 已优先 supabase_admin）
-- storage.objects 的 RLS 在 Supabase 默认已启用，无需（也无权）再 ALTER。
drop policy if exists "renova_files_select" on storage.objects;
create policy "renova_files_select" on storage.objects for select
  to authenticated
  using ( bucket_id = 'project-files'
          and public.can_view(public.bucket_project_id(name)) );

drop policy if exists "renova_files_insert" on storage.objects;
create policy "renova_files_insert" on storage.objects for insert
  to authenticated
  with check ( bucket_id = 'project-files'
          and public.can_edit(public.bucket_project_id(name)) );

drop policy if exists "renova_files_update" on storage.objects;
create policy "renova_files_update" on storage.objects for update
  to authenticated
  using  ( bucket_id = 'project-files'
          and public.can_edit(public.bucket_project_id(name)) )
  with check ( bucket_id = 'project-files'
          and public.can_edit(public.bucket_project_id(name)) );

drop policy if exists "renova_files_delete" on storage.objects;
create policy "renova_files_delete" on storage.objects for delete
  to authenticated
  using ( bucket_id = 'project-files'
          and public.can_edit(public.bucket_project_id(name)) );

-- =====================================================================
-- Renova · 0007_post_fixes.sql
-- 端到端验证暴露的问题修复：
-- ① storage_admin 缺 public 权限 -> Storage 策略无法创建
-- ② 被邀请成员若早已注册，user_id 不会回填（原逻辑只挂在 auth 插入上）
-- ③ 老用户缺 profiles 行（重置/早期未建触发器时）
-- ④ 清单项活动日志摘要过泛、金额带多余 .00
-- =====================================================================

-- ① 允许 storage 策略表达式调用 public 的权限函数
grant usage on schema public to supabase_storage_admin;
grant execute on function public.can_view(uuid)               to supabase_storage_admin;
grant execute on function public.can_edit(uuid)              to supabase_storage_admin;
grant execute on function public.bucket_project_id(text)     to supabase_storage_admin;

-- ② 插入成员时立即按邮箱解析 user_id（覆盖"对方早已注册"的情况）
create or replace function public.resolve_member_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.user_id is null and new.user_email is not null then
    select id into new.user_id from auth.users
     where lower(email) = new.user_email
     limit 1;
    if new.user_id is not null then
      new.joined_at = coalesce(new.joined_at, now());
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists trg_resolve_member_user on public.project_members;
create trigger trg_resolve_member_user
  before insert or update of user_email on public.project_members
  for each row execute function public.resolve_member_user();

-- ③ 为已存在但缺档案的用户补建 profiles（幂等）
insert into public.profiles (id, display_name)
select u.id, coalesce(nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''),
                      split_part(coalesce(u.email, ''), '@', 1))
  from auth.users u
 where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- 同时回填所有仍未解析的成员
update public.project_members pm
   set user_id = u.id,
       joined_at = coalesce(pm.joined_at, now())
  from auth.users u
 where pm.user_id is null
   and pm.user_email = lower(u.email);

-- ④ 活动日志：清单项摘要具体化 + 金额去掉多余小数
create or replace function public.log_activity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_pid   uuid;
  v_sum   text;
  v_name  text;
  v_ent   text := tg_table_name;
begin
  if v_actor is null then return coalesce(new, old); end if;

  v_pid := coalesce(new.project_id, old.project_id);

  select display_name into v_name from public.profiles where id = v_actor;
  v_name := coalesce(nullif(v_name, ''), '成员');

  case tg_op
    when 'INSERT' then
      case v_ent
        when 'materials'  then v_sum := v_name || ' 新增明细「' || new.name || '」';
        when 'expenses'   then v_sum := v_name || ' 记录支出「' || new.title || '」¥' || trim_scale(new.amount);
        when 'phases'     then v_sum := v_name || ' 新增阶段「' || new.name || '」';
        when 'project_files' then v_sum := v_name || ' 上传文件「' || new.file_name || '」';
        when 'project_members' then v_sum := v_name || ' 邀请成员 ' || new.user_email || '（' || new.role || '）';
        when 'phase_checklist_items' then
          v_sum := v_name || ' 在「' || (select p.name from public.phases p where p.id = new.phase_id)
                   || '」新增' || case new.type
                       when 'acceptance' then '验收项' when 'precondition' then '前置条件'
                       when 'key_point' then '方案要点' when 'risk' then '风险提醒'
                       else '注意事项' end || '「' || new.title || '」';
        else v_sum := v_name || ' 新增了一条记录';
      end case;
    when 'UPDATE' then
      case v_ent
        when 'materials' then
          if new.procurement_status is distinct from old.procurement_status then
            v_sum := v_name || ' 将明细「' || new.name || '」的采购状态改为 '
                     || public.procurement_status_cn(new.procurement_status);
          elsif new.name is distinct from old.name then
            v_sum := v_name || ' 更新明细「' || old.name || '」为「' || new.name || '」';
          else v_sum := v_name || ' 更新明细「' || new.name || '」';
          end if;
        when 'expenses' then
          v_sum := v_name || ' 修改支出「' || new.title || '」为 ¥' || trim_scale(new.amount);
        when 'phases' then
          if new.status is distinct from old.status then
            v_sum := v_name || ' 将阶段「' || new.name || '」状态改为 '
                     || public.phase_status_cn(new.status);
          elsif new.actual_start_date is distinct from old.actual_start_date then
            v_sum := v_name || ' 将阶段「' || new.name || '」的实际开工日改为 '
                     || coalesce(new.actual_start_date::text, '未定');
          else v_sum := v_name || ' 更新阶段「' || new.name || '」';
          end if;
        when 'phase_checklist_items' then
          if new.status is distinct from old.status then
            v_sum := v_name || ' 将「' || new.title || '」标记为 ' ||
                     case new.status when 'done' then '已完成'
                                     when 'skipped' then '已跳过' else '未完成' end;
          else v_sum := v_name || ' 更新清单项「' || new.title || '」';
          end if;
        when 'project_members' then
          if new.role is distinct from old.role then
            v_sum := v_name || ' 将 ' || new.user_email || ' 的角色改为 ' || new.role;
          end if;
        else v_sum := v_name || ' 更新了一条记录';
      end case;
    when 'DELETE' then
      case v_ent
        when 'materials'  then v_sum := v_name || ' 删除明细「' || old.name || '」';
        when 'expenses'   then v_sum := v_name || ' 删除支出「' || old.title || '」';
        when 'phases'     then v_sum := v_name || ' 删除阶段「' || old.name || '」';
        when 'phase_checklist_items' then v_sum := v_name || ' 删除清单项「' || old.title || '」';
        when 'project_members' then v_sum := v_name || ' 移除成员 ' || old.user_email;
        else v_sum := v_name || ' 删除了一条记录';
      end case;
  end case;

  if v_sum is not null and v_pid is not null then
    insert into public.activity_logs (project_id, actor_id, action, entity_type, entity_id, summary)
    values (v_pid, v_actor, lower(tg_op), v_ent, coalesce(new.id, old.id), v_sum);
  end if;

  return coalesce(new, old);
end; $$;

-- ⑤ projects.owner_id 不可变更（转移所有权属二期功能）
create or replace function public.protect_project_owner()
returns trigger
language plpgsql
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'RENOVA_OWNER_IMMUTABLE';
  end if;
  return new;
end; $$;

drop trigger if exists trg_protect_project_owner on public.projects;
create trigger trg_protect_project_owner
  before update on public.projects
  for each row execute function public.protect_project_owner();

-- =====================================================================
-- Renova · 0008_absorb_schema.sql
-- 吸收筑记（renovation-progress-tracker）优点 · 结构层
--
-- 取舍原则：能派生的不新增字段，能用状态表达的不再建一张表，
--          避免"两处改一处忘"和两套并行的类别体系。
--
-- ① 空间维度 space：装修现场沟通天然按房间说（厨房/主卫/全屋）
-- ② 交期 lead_time + 最晚下单日 order_deadline：定制类订晚一天，工期卡死一周
-- ③ 增项标记 is_adjustment：合同外多花的钱，是装修超支的主要来源
-- ④ 验收不合格态 failed + 整改说明/完成时间：用状态表达，不另建 Issue 表
-- ⑤ 现场记录 site_logs：施工留证与时间线，照片复用 project_files
--
-- 注意：ALTER TYPE ADD VALUE 在本事务内不可被后续语句使用，
--      因此依赖 'failed' 的视图/RPC/触发器全部放到 0009。
-- =====================================================================

-- ---------- ① 空间维度 ----------
alter table public.materials            add column space text;
alter table public.expenses             add column space text;
alter table public.phase_checklist_items add column space text;

comment on column public.materials.space is '使用空间，如 全屋/客厅/厨房/主卫；自由填写，前端提供常用候选';

-- ---------- ② 交期与最晚下单日 ----------
alter table public.materials
  add column lead_time text,
  add column order_deadline date;

comment on column public.materials.lead_time is '预计交期，如"45 天""定制 60 天"，自由文本';
comment on column public.materials.order_deadline is '最晚下单日：过了这天仍未下单即为风险，由阶段开工日倒推';

-- ---------- ③ 增项标记 ----------
alter table public.expenses
  add column is_adjustment boolean not null default false;

comment on column public.expenses.is_adjustment is '合同外增项：计入已支出，同时单独汇总，用于判断超支来源';

-- ---------- ④ 验收不合格与整改 ----------
-- ADD VALUE 不可重复执行，包成条件式，便于 bootstrap 反复运行
do $$ begin
  if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                 where t.typname = 'checklist_status' and e.enumlabel = 'failed') then
    alter type public.checklist_status add value 'failed';
  end if;
end $$;

alter table public.phase_checklist_items
  add column fail_note text,
  add column fixed_at timestamptz;

comment on column public.phase_checklist_items.fail_note is '不合格说明：哪里不行、要求怎么改';
comment on column public.phase_checklist_items.fixed_at is '整改完成时间：failed -> done 时自动写入';

-- ---------- ⑤ 现场记录 ----------
create table public.site_logs (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  phase_id    uuid references public.phases (id) on delete set null,
  space       text,
  log_date    date not null default current_date,
  content     text not null check (char_length(content) between 1 and 4000),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.site_logs is '现场记录：今天做了什么、发现什么问题，配照片留证';

-- 照片挂到记录上（复用 project_files 与既有上传/签名/压缩链路）
alter table public.project_files
  add column site_log_id uuid references public.site_logs (id) on delete cascade;

-- site_logs 的 project_id 校验：复用 ensure_file_project_match（允许 phase_id 为空，只挂项目）
drop trigger if exists trg_ensure_site_log_project on public.site_logs;
create trigger trg_ensure_site_log_project
  before insert or update on public.site_logs
  for each row execute function public.ensure_file_project_match();

-- updated_at 自动维护
drop trigger if exists trg_touch_site_logs on public.site_logs;
create trigger trg_touch_site_logs
  before update on public.site_logs
  for each row execute function public.touch_updated_at();

-- ---------- RLS：与 phases 同构（成员读写） ----------
alter table public.site_logs enable row level security;
create policy "site_logs_select" on public.site_logs for select using ( public.can_view(project_id) );
create policy "site_logs_insert" on public.site_logs for insert with check ( public.can_edit(project_id) );
create policy "site_logs_update" on public.site_logs for update using ( public.can_edit(project_id) ) with check ( public.can_edit(project_id) );
create policy "site_logs_delete" on public.site_logs for delete using ( public.can_edit(project_id) );

grant select, insert, update, delete on public.site_logs to anon, authenticated, service_role;

-- ---------- 索引 ----------
create index idx_materials_space      on public.materials (project_id, space);
create index idx_materials_deadline   on public.materials (project_id, order_deadline);
create index idx_expenses_adjustment  on public.expenses (project_id, is_adjustment);
create index idx_site_logs_project    on public.site_logs (project_id, log_date desc);
create index idx_site_logs_phase      on public.site_logs (phase_id);
create index idx_files_site_log       on public.project_files (site_log_id);

-- ---------- 模板支持"选购要点"类型（space 与交期不进模板，属实例数据） ----------
do $$ begin
  if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                 where t.typname = 'checklist_item_type' and e.enumlabel = 'shopping_guide') then
    alter type public.checklist_item_type add value 'shopping_guide';
  end if;
end $$;

-- =====================================================================
-- Renova · 0009_absorb_logic.sql
-- 吸收筑记优点 · 逻辑层（依赖 0008 新增的 'failed' 枚举值，必须分开执行）
--
-- ① v_materials：透出空间/交期/最晚下单日，并派生"该下单了没下单"
-- ② v_costs：按类别拆出增项金额，让超支来源一眼可见
-- ③ get_dashboard：新增交期风险 + 整改待办 + 增项汇总
-- ④ 整改闭环：验收项标记完成时自动记录整改时间
-- ⑤ 活动日志：状态中文映射补全 + 现场记录摘要
-- =====================================================================

drop view if exists public.v_materials;
drop view if exists public.v_costs;

-- ---------- ① v_materials ----------
create or replace view public.v_materials
with (security_invoker = on) as
select
  m.*,
  coalesce(e.actual_amount, 0) as actual_amount,
  (m.budget_amount - coalesce(e.actual_amount, 0)) as budget_diff,
  (m.counts_in_budget and coalesce(e.actual_amount, 0) > m.budget_amount) as is_over_budget,
  -- 最晚下单日已过、却仍未下单 => 需要立刻处理
  ( m.order_deadline is not null
    and m.order_deadline < (current_date at time zone 'Asia/Shanghai')::date
    and m.procurement_status in ('to_select','selected')
  ) as is_order_overdue,
  c.name as category_name,
  ph.name as phase_name
from public.materials m
left join lateral (
  select sum(x.amount) as actual_amount
  from public.expenses x
  where x.material_id = m.id
) e on true
left join public.categories c on c.id = m.category_id
join public.phases ph on ph.id = m.phase_id;

-- ---------- ② v_costs：预算/实际/增项 ----------
create or replace view public.v_costs
with (security_invoker = on) as
with mp as (
  select project_id, category_id, sum(budget_amount) as planned
  from public.materials
  where counts_in_budget
  group by 1, 2
),
ep as (
  select project_id, category_id,
         sum(amount) as actual,
         sum(amount) filter (where is_adjustment) as adjustment
  from public.expenses
  group by 1, 2
),
j as (
  select coalesce(mp.project_id, ep.project_id) as project_id,
         coalesce(mp.category_id, ep.category_id) as category_id,
         coalesce(mp.planned, 0) as planned,
         coalesce(ep.actual, 0) as actual,
         coalesce(ep.adjustment, 0) as adjustment
  from mp
  full join ep
    on ep.project_id = mp.project_id
   and ep.category_id is not distinct from mp.category_id
)
select j.project_id, j.category_id, j.planned, j.actual, j.adjustment,
       j.planned - j.actual as diff,
       case when j.planned > 0
            then round(j.actual * 100.0 / j.planned, 1)
            else null end as usage_rate
from j
join public.projects p on p.id = j.project_id;

-- ---------- ④ 整改闭环：验收项转完成时记录时间 ----------
create or replace function public.stamp_fix_time()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'done' and old.status = 'failed' then
    new.fixed_at = now();
  elsif new.status <> 'failed' then
    new.fail_note = null;
  end if;
  return new;
end; $$;

drop trigger if exists trg_stamp_fix_time on public.phase_checklist_items;
create trigger trg_stamp_fix_time
  before update on public.phase_checklist_items
  for each row execute function public.stamp_fix_time();

-- ---------- ⑤ 状态中文映射补全 ----------
create or replace function public.checklist_status_cn(public.checklist_status)
returns text language sql immutable as $$
  select case $1
    when 'pending' then '未完成' when 'done' then '已完成'
    when 'skipped' then '已跳过' when 'failed' then '不合格' end;
$$;
grant execute on function public.checklist_status_cn(public.checklist_status) to anon, authenticated, service_role;

-- ---------- ⑤ 活动日志：补现场记录 + 整改语义 + 交期字段 ----------
create or replace function public.log_activity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_pid   uuid;
  v_sum   text;
  v_name  text;
  v_ent   text := tg_table_name;
begin
  if v_actor is null then return coalesce(new, old); end if;

  v_pid := coalesce(new.project_id, old.project_id);

  select display_name into v_name from public.profiles where id = v_actor;
  v_name := coalesce(nullif(v_name, ''), '成员');

  case tg_op
    when 'INSERT' then
      case v_ent
        when 'materials'  then v_sum := v_name || ' 新增明细「' || new.name || '」';
        when 'expenses'   then v_sum := v_name || ' 记录支出「' || new.title || '」¥' || trim_scale(new.amount)
                                  || case when new.is_adjustment then '（增项）' else '' end;
        when 'phases'     then v_sum := v_name || ' 新增阶段「' || new.name || '」';
        when 'project_files' then v_sum := v_name || ' 上传文件「' || new.file_name || '」';
        when 'project_members' then v_sum := v_name || ' 邀请成员 ' || new.user_email || '（' || new.role || '）';
        when 'site_logs'  then v_sum := v_name || ' 记录现场'
                                  || coalesce('（' || (select p.name from public.phases p where p.id = new.phase_id) || '）', '')
                                  || '：' || left(new.content, 30);
        when 'phase_checklist_items' then
          v_sum := v_name || ' 在「' || (select p.name from public.phases p where p.id = new.phase_id)
                   || '」新增' || case new.type
                       when 'acceptance' then '验收项' when 'precondition' then '前置条件'
                       when 'key_point' then '方案要点' when 'risk' then '风险提醒'
                       when 'shopping_guide' then '选购要点'
                       else '注意事项' end || '「' || new.title || '」';
        else v_sum := v_name || ' 新增了一条记录';
      end case;
    when 'UPDATE' then
      case v_ent
        when 'materials' then
          if new.procurement_status is distinct from old.procurement_status then
            v_sum := v_name || ' 将明细「' || new.name || '」的采购状态改为 '
                     || public.procurement_status_cn(new.procurement_status);
          elsif new.procurement_type is distinct from old.procurement_type then
            v_sum := v_name || ' 将明细「' || new.name || '」改为'
                     || case new.procurement_type when 'self' then '自购'
                            when 'contractor' then '施工方提供' else '归属待定' end;
          elsif new.name is distinct from old.name then
            v_sum := v_name || ' 更新明细「' || old.name || '」为「' || new.name || '」';
          else v_sum := v_name || ' 更新明细「' || new.name || '」';
          end if;
        when 'expenses' then
          v_sum := v_name || ' 修改支出「' || new.title || '」为 ¥' || trim_scale(new.amount);
        when 'phases' then
          if new.status is distinct from old.status then
            v_sum := v_name || ' 将阶段「' || new.name || '」状态改为 '
                     || public.phase_status_cn(new.status);
          elsif new.actual_start_date is distinct from old.actual_start_date then
            v_sum := v_name || ' 将阶段「' || new.name || '」的实际开工日改为 '
                     || coalesce(new.actual_start_date::text, '未定');
          else v_sum := v_name || ' 更新阶段「' || new.name || '」';
          end if;
        when 'phase_checklist_items' then
          if new.status is distinct from old.status then
            v_sum := v_name || ' 将「' || new.title || '」标记为 ' || public.checklist_status_cn(new.status)
                     || case when new.status = 'failed' and new.fail_note is not null
                             then '：' || left(new.fail_note, 40) else '' end;
          else v_sum := v_name || ' 更新清单项「' || new.title || '」';
          end if;
        when 'site_logs' then
          v_sum := v_name || ' 修改了一条现场记录';
        when 'project_members' then
          if new.role is distinct from old.role then
            v_sum := v_name || ' 将 ' || new.user_email || ' 的角色改为 ' || new.role;
          end if;
        else v_sum := v_name || ' 更新了一条记录';
      end case;
    when 'DELETE' then
      case v_ent
        when 'materials'  then v_sum := v_name || ' 删除明细「' || old.name || '」';
        when 'expenses'   then v_sum := v_name || ' 删除支出「' || old.title || '」';
        when 'phases'     then v_sum := v_name || ' 删除阶段「' || old.name || '」';
        when 'phase_checklist_items' then v_sum := v_name || ' 删除清单项「' || old.title || '」';
        when 'site_logs'  then v_sum := v_name || ' 删除一条现场记录';
        when 'project_members' then v_sum := v_name || ' 移除成员 ' || old.user_email;
        else v_sum := v_name || ' 删除了一条记录';
      end case;
  end case;

  if v_sum is not null and v_pid is not null then
    insert into public.activity_logs (project_id, actor_id, action, entity_type, entity_id, summary)
    values (v_pid, v_actor, lower(tg_op), v_ent, coalesce(new.id, old.id), v_sum);
  end if;

  return coalesce(new, old);
end; $$;

drop trigger if exists trg_log_site_logs on public.site_logs;
create trigger trg_log_site_logs
  after insert or update or delete on public.site_logs
  for each row execute function public.log_activity();

-- ---------- ③ get_dashboard：交期风险 + 整改待办 + 增项汇总 ----------
create or replace function public.get_dashboard(p_project uuid)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_proj    public.projects%rowtype;
  v_result  jsonb;
  v_total   jsonb;
  v_phases  jsonb;
  v_budget  jsonb;
  v_risks   jsonb;
  v_todos   jsonb;
  v_acts    jsonb;
  v_today   date := (current_date at time zone 'Asia/Shanghai')::date;
begin
  select * into v_proj from public.projects where id = p_project;
  if v_proj.id is null then return '{}'::jsonb; end if;

  select jsonb_build_object(
    'total', public.calc_project_progress(p_project),
    'mode',  v_proj.weight_mode,
    'phase_count', (select count(*) from public.v_phases where project_id = p_project)
  ) into v_total;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'name', v.name, 'status', v.status,
    'progress', v.progress, 'weight', v.weight,
    'sort_order', v.sort_order,
    'is_delayed', v.is_delayed, 'days_left', v.days_left,
    'planned_end_date', v.planned_end_date,
    'self_purchase_pending_count', v.self_purchase_pending_count,
    'acceptance_pending_count', v.acceptance_pending_count
  ) order by v.sort_order), '[]'::jsonb)
  into v_phases
  from public.v_phases v where v.project_id = p_project;

  select jsonb_build_object(
    'total_budget', v_proj.total_budget,
    'planned', coalesce((select sum(m.budget_amount) from public.materials m
                         where m.project_id = p_project and m.counts_in_budget), 0),
    'actual',  coalesce((select sum(x.amount) from public.expenses x
                         where x.project_id = p_project), 0),
    -- 已承诺：已下单/已到货/已安装的明细预算合计。
    -- 钱虽未全付出去，但合同已签、退不掉，所以"还能花多少"必须按它算。
    'committed', coalesce((select sum(m.budget_amount) from public.materials m
                         where m.project_id = p_project and m.counts_in_budget
                           and m.procurement_status in ('ordered','arrived','installed')), 0),
    'adjustment', coalesce((select sum(x.amount) from public.expenses x
                         where x.project_id = p_project and x.is_adjustment), 0),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object(
        'category_id', c.category_id,
        'category_name', coalesce(cat.name, '未分类'),
        'planned', c.planned, 'actual', c.actual,
        'adjustment', c.adjustment,
        'diff', c.diff, 'usage_rate', c.usage_rate
      ) order by c.actual desc)
      from public.v_costs c
      left join public.categories cat on cat.id = c.category_id
      where c.project_id = p_project), '[]'::jsonb)
  ) into v_budget;

  -- 风险：延期 / 工期临近 / 超支 / 长期暂停 / 最晚下单日已过
  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_risks
  from (
    select jsonb_build_object('kind','delayed_phase','level','high',
             'title', v.name, 'phase_id', v.id,
             'detail', '计划完工 ' || v.planned_end_date || '，已超期 ' || (v_today - v.planned_end_date) || ' 天') as r
    from public.v_phases v
    where v.project_id = p_project and v.is_delayed
    union all
    select jsonb_build_object('kind','due_soon','level','warn',
             'title', v.name, 'phase_id', v.id,
             'detail', '距计划完工仅剩 ' || v.days_left || ' 天')
    from public.v_phases v
    where v.project_id = p_project and v.status = 'in_progress'
      and v.days_left between 0 and 7
    union all
    select jsonb_build_object('kind','over_budget','level','high',
             'title', coalesce(cat.name, '未分类'), 'category_id', c.category_id,
             'detail', '实际 ' || c.actual || ' 已超预算'
                      || case when c.adjustment > 0 then '，其中增项 ' || c.adjustment else '' end)
    from public.v_costs c
    left join public.categories cat on cat.id = c.category_id
    where c.project_id = p_project and c.planned > 0 and c.actual > c.planned
    union all
    select jsonb_build_object('kind','paused_long','level','info',
             'title', v.name, 'phase_id', v.id,
             'detail', '该阶段已暂停，请确认是否恢复')
    from public.v_phases v
    where v.project_id = p_project and v.status = 'paused'
    union all
    select jsonb_build_object('kind','order_deadline','level','high',
             'title', m.name, 'phase_id', m.phase_id, 'material_id', m.id,
             'detail', '最晚下单日 ' || m.order_deadline || ' 已过'
                      || coalesce('（' || m.space || '）', '')
                      || '，仍未下单会影响工期')
    from public.v_materials m
    where m.project_id = p_project and m.is_order_overdue
  ) s;

  -- 待办：不合格整改 > 验收前置未完成 > 自购未下单 > 归属待定
  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_todos
  from (
    select jsonb_build_object('kind','rework','id', c.id, 'phase_id', c.phase_id,
             'phase_name', ph.name, 'title', c.title, 'type', c.type,
             'fail_note', c.fail_note, 'space', c.space) as t
    from public.phase_checklist_items c
    join public.phases ph on ph.id = c.phase_id
    where c.project_id = p_project and c.status = 'failed'
    union all
    select jsonb_build_object('kind','acceptance','id', c.id, 'phase_id', c.phase_id,
             'phase_name', ph.name, 'title', c.title, 'type', c.type, 'space', c.space)
    from public.phase_checklist_items c
    join public.phases ph on ph.id = c.phase_id
    where c.project_id = p_project
      and c.type in ('acceptance','precondition') and c.status = 'pending'
    union all
    select jsonb_build_object('kind','purchase','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name,
             'procurement_status', m.procurement_status, 'space', m.space)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project
      and m.procurement_type = 'self'
      and m.procurement_status in ('to_select','selected')
    union all
    select jsonb_build_object('kind','pending_owner','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name, 'space', m.space)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project and m.procurement_type = 'pending'
  ) s;

  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_acts
  from (
    select jsonb_build_object(
      'id', l.id, 'summary', l.summary, 'created_at', l.created_at,
      'actor_name', coalesce(nullif(pf.display_name, ''), '成员')
    ) as a
    from public.activity_logs l
    left join public.profiles pf on pf.id = l.actor_id
    where l.project_id = p_project
    order by l.created_at desc limit 20
  ) s;

  select jsonb_build_object(
    'project', jsonb_build_object(
      'id', v_proj.id, 'name', v_proj.name, 'status', v_proj.status,
      'progress_mode', v_proj.progress_mode, 'weight_mode', v_proj.weight_mode,
      'expected_end_date', v_proj.expected_end_date),
    'total', coalesce(v_total, '{}'::jsonb),
    'phases', coalesce(v_phases, '[]'::jsonb),
    'budget', coalesce(v_budget, '{}'::jsonb),
    'risks', coalesce(v_risks, '[]'::jsonb),
    'todos', coalesce(v_todos, '[]'::jsonb),
    'activities', coalesce(v_acts, '[]'::jsonb)
  ) into v_result;

  return v_result;
end; $$;

-- =====================================================================
-- Renova · 0010_category_guidance.sql
-- 品类选购要点：筑记的经验挂在"品类"上（瓷砖看批次色差、橱柜看封边计价），
-- 而不是挂在阶段上。用户选完类别，要点就地出现，符合挑东西时的思维顺序。
-- 本文件只改结构；要点文案属种子数据，写在 seed.sql。
-- =====================================================================

do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='categories' and column_name='guidance') then
    alter table public.categories add column guidance text;
  end if;
end $$;

comment on column public.categories.guidance is '选购要点：这个品类该比什么、注意什么';

-- =====================================================================
-- Renova · 0011_v_materials_guidance.sql
-- v_materials 透出所属品类的选购要点，明细抽屉里就地提示
-- =====================================================================
drop view if exists public.v_materials;

create or replace view public.v_materials
with (security_invoker = on) as
select
  m.*,
  coalesce(e.actual_amount, 0) as actual_amount,
  (m.budget_amount - coalesce(e.actual_amount, 0)) as budget_diff,
  (m.counts_in_budget and coalesce(e.actual_amount, 0) > m.budget_amount) as is_over_budget,
  ( m.order_deadline is not null
    and m.order_deadline < (current_date at time zone 'Asia/Shanghai')::date
    and m.procurement_status in ('to_select','selected')
  ) as is_order_overdue,
  c.name as category_name,
  c.guidance as category_guidance,
  ph.name as phase_name
from public.materials m
left join lateral (
  select sum(x.amount) as actual_amount
  from public.expenses x
  where x.material_id = m.id
) e on true
left join public.categories c on c.id = m.category_id
join public.phases ph on ph.id = m.phase_id;

-- =====================================================================
-- Renova · 0012_owner_email_and_actual_dates.sql
-- 1) 项目级"实际开工 / 实际完工"日期：与"预计开工 / 预计完工"并存，
--    用于事后复盘计划 vs 实际。
-- 2) 项目所有者邮箱：成员页此前把第一行硬编码成"我（项目所有者）"，
--    非所有者登录时也会看到这句话。前端需要知道 owner 究竟是谁；
--    auth.users 对 authenticated 角色不可直读，故用 definer 函数
--    只暴露单个字段，口径与 project_role() 一致。
--
-- 注意 v_projects：原定义用 select p.* ，一旦 projects 新增列，新列会
-- 插在 my_role 等计算列之前，CREATE OR REPLACE VIEW 会报
-- "cannot change name of view column"。这里改成显式列序，并把新列追加在
-- 末尾，保持既有 18 列的名称与位置不变。代价是 projects 以后再加列时
-- 需要同步补进视图——换来的是视图列序稳定、前端类型可对齐。
--
-- 本文件幂等，可重复执行。
-- =====================================================================

do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='projects' and column_name='actual_start_date') then
    alter table public.projects add column actual_start_date date;
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='projects' and column_name='actual_end_date') then
    alter table public.projects add column actual_end_date date;
  end if;
end $$;

comment on column public.projects.actual_start_date is '实际开工日：真正进场施工的日期，可与预计开工不同';
comment on column public.projects.actual_end_date   is '实际完工日：整体验收交付的日期，未交付为空';

create or replace function public.project_owner_email(p_project uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select u.email
  from public.projects pr
  join auth.users u on u.id = pr.owner_id
  where pr.id = p_project;
$$;

comment on function public.project_owner_email(uuid) is '项目所有者邮箱：供成员页正确标识所有者，避免把访客显示成"我"';

alter function public.project_owner_email(uuid) owner to postgres;
revoke all on function public.project_owner_email(uuid) from public;
grant execute on function public.project_owner_email(uuid) to anon, authenticated, service_role;

create or replace view public.v_projects
with (security_invoker = on) as
with vp as (
    select v.project_id,
           sum(v.weight * v.progress) as wsum,
           sum(v.weight) as wtotal,
           count(*) as phase_count,
           bool_or(v.is_delayed) as any_delayed,
           min(v.planned_end_date) as first_end,
           max(v.planned_end_date) as last_end
    from public.v_phases v group by 1
  ),
  cost as (
    select x.project_id, sum(x.amount) as actual_total from public.expenses x group by 1
  ),
  mat as (
    select m.project_id, sum(m.budget_amount) filter (where m.counts_in_budget) as planned_total
    from public.materials m group by 1
  )
  select
    -- 前 18 列的名称与位置必须与旧视图一致
    p.id,
    p.owner_id,
    p.name,
    p.address,
    p.total_budget,
    p.start_date,
    p.expected_end_date,
    p.status,
    p.progress_mode,
    p.weight_mode,
    p.created_at,
    p.updated_at,
    public.project_role(p.id) as my_role,
    ( select count(*) from public.project_members pm where pm.project_id = p.id ) as member_count,
    public.calc_project_progress(p.id) as total_progress,
    coalesce(mat.planned_total, 0) as planned_total,
    coalesce(cost.actual_total, 0) as actual_total,
    coalesce(vp.any_delayed, false) as is_delayed,
    -- 新增列一律追加在末尾
    p.actual_start_date,
    p.actual_end_date,
    public.project_owner_email(p.id) as owner_email
  from public.projects p
  left join vp   on vp.project_id = p.id
  left join cost on cost.project_id = p.id
  left join mat  on mat.project_id = p.id;

-- =====================================================================
-- Renova · 0013_active_flags_and_softdecor.sql
--
-- 1) 阶段 / 明细新增"启用"开关（is_active）。
--    口径：关闭 = 彻底退出统计。预算、进度、待办、风险、支出汇总一律不含，
--    重新开启后数据自动回来。这样"暂时不做的阶段"不会污染总进度和预算对比。
--    级联：阶段关闭时，其下明细即使自身是启用状态也不参与统计
--          —— 因为整个阶段都不做了，留着明细算钱没有意义。
--    注意：关闭不会删除任何数据，只是从统计里摘出去，随时可逆。
--
-- 2) 新增系统阶段模板「软装家电」（家具软装 + 家电进场调试）。
--    权重从主材安装让出 10、收尾让出 5 之外不动，改由 seed 自带默认值。
--
-- 3) v_phases / v_materials 因为 select ph.* 多了一列，必须 DROP 重建；
--    v_projects 列集合不变，只改聚合逻辑，用 CREATE OR REPLACE。
-- =====================================================================

do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='phases' and column_name='is_active') then
    alter table public.phases add column is_active boolean not null default true;
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='materials' and column_name='is_active') then
    alter table public.materials add column is_active boolean not null default true;
  end if;
end $$;

comment on column public.phases.is_active   is '启用开关：关闭后不参与进度/预算/待办/风险/支出统计，数据不删，可重新开启';
comment on column public.materials.is_active is '启用开关：关闭后不参与任何统计；所属阶段关闭时同样视为不参与';

-- 统计口径统一写在下面的视图与 get_dashboard 里（join phases 取 is_active），
-- 不再单独提供 phase_counts()/material_counts() 判定函数：视图内联 join 更快，
-- 而且少一个"两套口径可能不一致"的隐患。

-- ---------- v_phases：透出 is_active，采购待办只数参与统计的明细 ----------
-- 依赖链：my_projects() -> v_projects -> v_phases，且 calc_project_progress 也读 v_phases。
-- 视图新增列后不能 CREATE OR REPLACE（Postgres 要求列名与位置逐一对齐），只能 DROP 重建；
-- 因此必须按"函数 -> 视图 -> 视图"的顺序往下拆，再倒序重建，否则报 2BP01 cannot drop ...。
drop function if exists public.my_projects();
drop view if exists public.v_projects;
drop view if exists public.v_phases;

create or replace view public.v_phases
with (security_invoker = on) as
select
  ph.*,
  public.calc_phase_progress(
    ph.status, ph.progress_source, ph.manual_progress,
    ph.actual_start_date, ph.planned_duration_days,
    pr.progress_mode, (current_date at time zone 'Asia/Shanghai')::date
  ) as progress,
  public.calc_planned_end(
    coalesce(ph.actual_start_date, ph.planned_start_date),
    ph.planned_duration_days, pr.progress_mode
  ) as planned_end_date,
  ( ph.is_active and ph.status <> 'completed'
    and public.calc_planned_end(
          coalesce(ph.actual_start_date, ph.planned_start_date),
          ph.planned_duration_days, pr.progress_mode)
        < (current_date at time zone 'Asia/Shanghai')::date
  ) as is_delayed,
  ( public.calc_planned_end(
      coalesce(ph.actual_start_date, ph.planned_start_date),
      ph.planned_duration_days, pr.progress_mode)
    - (current_date at time zone 'Asia/Shanghai')::date
  ) as days_left,
  ( select count(*) from public.materials m
    join public.phases mp on mp.id = m.phase_id
    where m.phase_id = ph.id
      and m.procurement_type in ('self','pending')
      and m.procurement_status in ('to_select','selected')
      and m.is_active and mp.is_active
  ) as self_purchase_pending_count,
  ( select count(*) from public.phase_checklist_items c
    where c.phase_id = ph.id
      and c.type in ('acceptance','precondition')
      and c.status = 'pending'
  ) as acceptance_pending_count
from public.phases ph
join public.projects pr on pr.id = ph.project_id;

-- ---------- calc_project_progress：只算启用的阶段 ----------
-- 关闭阶段的意义就是"这段暂时不算"，所以它的权重必须整个退出分母，
-- 否则关一个 0% 的阶段会把总进度硬生生拖下来。
create or replace function public.calc_project_progress(p_project uuid)
returns integer
language sql stable security invoker
set search_path = ''
as $$
  with vp as (
    select coalesce(sum(weight * progress), 0) as wsum,
           coalesce(sum(weight), 0)            as wtotal,
           count(*)                            as phase_count,
           coalesce(round(avg(progress)), 0)   as avg_progress
    from public.v_phases
    where project_id = p_project and is_active
  )
  select case
    when vp.phase_count = 0 then 0
    when pr.weight_mode = 'weighted' and vp.wtotal > 0
      then round(vp.wsum / vp.wtotal)::int
    else vp.avg_progress::int
  end
  from vp, public.projects pr
  where pr.id = p_project;
$$;

-- ---------- v_materials：透出 is_active 与"所属阶段是否启用" ----------
-- 前端要区分"我自己关的"和"跟着阶段一起灰掉的"，所以两个字段都透出。
drop view if exists public.v_materials;

create or replace view public.v_materials
with (security_invoker = on) as
select
  m.*,
  ph.is_active as phase_is_active,
  -- 参与统计 = 自身启用 且 阶段启用
  (m.is_active and ph.is_active) as counts,
  coalesce(e.actual_amount, 0) as actual_amount,
  (m.budget_amount - coalesce(e.actual_amount, 0)) as budget_diff,
  (m.counts_in_budget and m.is_active and ph.is_active
    and coalesce(e.actual_amount, 0) > m.budget_amount) as is_over_budget,
  ( m.order_deadline is not null
    and m.order_deadline < (current_date at time zone 'Asia/Shanghai')::date
    and m.procurement_status in ('to_select','selected')
    and m.is_active and ph.is_active
  ) as is_order_overdue,
  c.name as category_name,
  c.guidance as category_guidance,
  ph.name as phase_name
from public.materials m
left join lateral (
  select sum(x.amount) as actual_amount
  from public.expenses x
  where x.material_id = m.id
) e on true
left join public.categories c on c.id = m.category_id
join public.phases ph on ph.id = m.phase_id;

-- ---------- v_costs：预算侧过滤，实际侧不过滤 ----------
-- 关键口径：关闭明细是"这项暂时不买了"，所以它的预算要从计划里摘掉；
-- 但已经付出去的钱是真实发生的，不能因为关掉一条明细就从支出里消失，
-- 否则总账会对不上。因此 planned 走启用过滤、actual/adjustment 保留全量。
--
-- 注意：本视图以 0009 的版本为基准重写（含 adjustment 增项列）。
-- 早期草稿误用了 0004 的版本，会把 adjustment 丢掉，
-- 导致 get_dashboard 的 by_category 引用 c.adjustment 直接报错。
drop view if exists public.v_costs;

create or replace view public.v_costs
with (security_invoker = on) as
with mp as (
  select m.project_id, m.category_id, sum(m.budget_amount) as planned
  from public.materials m
  join public.phases ph on ph.id = m.phase_id
  where m.counts_in_budget and m.is_active and ph.is_active
  group by 1, 2
),
ep as (
  select project_id, category_id,
         sum(amount) as actual,
         sum(amount) filter (where is_adjustment) as adjustment
  from public.expenses
  group by 1, 2
),
j as (
  select coalesce(mp.project_id, ep.project_id) as project_id,
         coalesce(mp.category_id, ep.category_id) as category_id,
         coalesce(mp.planned, 0) as planned,
         coalesce(ep.actual, 0) as actual,
         coalesce(ep.adjustment, 0) as adjustment
  from mp
  full join ep
    on ep.project_id = mp.project_id
   and ep.category_id is not distinct from mp.category_id
)
select j.project_id, j.category_id, j.planned, j.actual, j.adjustment,
       j.planned - j.actual as diff,
       case when j.planned > 0
            then round(j.actual * 100.0 / j.planned, 1)
            else null end as usage_rate
from j
join public.projects p on p.id = j.project_id;

-- ---------- v_projects：预算侧与延期只看启用阶段 ----------
create or replace view public.v_projects
with (security_invoker = on) as
with vp as (
    select v.project_id,
           sum(v.weight * v.progress) filter (where v.is_active) as wsum,
           sum(v.weight) filter (where v.is_active)              as wtotal,
           count(*) filter (where v.is_active)                   as phase_count,
           bool_or(v.is_delayed)                                 as any_delayed,
           min(v.planned_end_date) filter (where v.is_active)    as first_end,
           max(v.planned_end_date) filter (where v.is_active)    as last_end
    from public.v_phases v group by 1
  ),
  cost as (
    select x.project_id, sum(x.amount) as actual_total from public.expenses x group by 1
  ),
  mat as (
    select m.project_id, sum(m.budget_amount) as planned_total
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.counts_in_budget and m.is_active and ph.is_active
    group by 1
  )
  select
    p.id,
    p.owner_id,
    p.name,
    p.address,
    p.total_budget,
    p.start_date,
    p.expected_end_date,
    p.status,
    p.progress_mode,
    p.weight_mode,
    p.created_at,
    p.updated_at,
    public.project_role(p.id) as my_role,
    ( select count(*) from public.project_members pm where pm.project_id = p.id ) as member_count,
    public.calc_project_progress(p.id) as total_progress,
    coalesce(mat.planned_total, 0) as planned_total,
    coalesce(cost.actual_total, 0) as actual_total,
    coalesce(vp.any_delayed, false) as is_delayed,
    p.actual_start_date,
    p.actual_end_date,
    public.project_owner_email(p.id) as owner_email
  from public.projects p
  left join vp   on vp.project_id = p.id
  left join cost on cost.project_id = p.id
  left join mat  on mat.project_id = p.id;

-- ---------- my_projects：恢复被 drop 的入口函数 ----------
-- 它 returns setof v_projects，是 v_projects 的硬依赖，重建 v_projects 前必须
-- 先 drop；视图恢复后再原样建回来，权限同 0004。
create or replace function public.my_projects()
returns setof public.v_projects
language sql stable security invoker
set search_path = ''
as $$
  select * from public.v_projects
  where owner_id = (select auth.uid())
     or exists (
        select 1 from public.project_members pm
        where pm.project_id = v_projects.id
          and ( pm.user_id = (select auth.uid())
                or pm.user_email = public.current_email() ) )
  order by created_at desc;
$$;

grant execute on function public.my_projects() to anon, authenticated;

-- ---------- get_dashboard：统计口径与上面保持一致 ----------
-- 原则：进度/预算/待办/风险 只看启用；已付出去的钱（actual）看全量。
create or replace function public.get_dashboard(p_project uuid)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_proj    public.projects%rowtype;
  v_result  jsonb;
  v_total   jsonb;
  v_phases  jsonb;
  v_budget  jsonb;
  v_risks   jsonb;
  v_todos   jsonb;
  v_acts    jsonb;
  v_today   date := (current_date at time zone 'Asia/Shanghai')::date;
begin
  select * into v_proj from public.projects where id = p_project;
  if v_proj.id is null then return '{}'::jsonb; end if;

  select jsonb_build_object(
    'total', public.calc_project_progress(p_project),
    'mode',  v_proj.weight_mode,
    -- 只数启用的阶段：关掉的阶段不该出现在"共 N 个阶段"里
    'phase_count', (select count(*) from public.v_phases where project_id = p_project and is_active),
    'inactive_phase_count', (select count(*) from public.v_phases where project_id = p_project and not is_active)
  ) into v_total;

  -- 阶段列表：启用的在前、关闭的沉底，各自保持 sort_order
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'name', v.name, 'status', v.status,
    'is_active', v.is_active,
    'progress', v.progress, 'weight', v.weight,
    'sort_order', v.sort_order,
    'is_delayed', v.is_delayed, 'days_left', v.days_left,
    'planned_end_date', v.planned_end_date,
    'self_purchase_pending_count', v.self_purchase_pending_count,
    'acceptance_pending_count', v.acceptance_pending_count
  ) order by v.is_active desc, v.sort_order), '[]'::jsonb)
  into v_phases
  from public.v_phases v where v.project_id = p_project;

  select jsonb_build_object(
    'total_budget', v_proj.total_budget,
    'planned', coalesce((select sum(m.budget_amount) from public.materials m
                         join public.phases ph on ph.id = m.phase_id
                         where m.project_id = p_project and m.counts_in_budget
                           and m.is_active and ph.is_active), 0),
    -- 实际支出保持全量：钱已经花出去了，关掉一条明细不该让账上的支出凭空变少
    'actual',  coalesce((select sum(x.amount) from public.expenses x
                         where x.project_id = p_project), 0),
    'committed', coalesce((select sum(m.budget_amount) from public.materials m
                         join public.phases ph on ph.id = m.phase_id
                         where m.project_id = p_project and m.counts_in_budget
                           and m.procurement_status in ('ordered','arrived','installed')
                           and m.is_active and ph.is_active), 0),
    'adjustment', coalesce((select sum(x.amount) from public.expenses x
                         where x.project_id = p_project and x.is_adjustment), 0),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object(
        'category_id', c.category_id,
        'category_name', coalesce(cat.name, '未分类'),
        'planned', c.planned, 'actual', c.actual,
        'adjustment', c.adjustment,
        'diff', c.diff, 'usage_rate', c.usage_rate
      ) order by c.actual desc)
      from public.v_costs c
      left join public.categories cat on cat.id = c.category_id
      where c.project_id = p_project), '[]'::jsonb)
  ) into v_budget;

  -- 风险：延期 / 工期临近 / 超支 / 长期暂停 / 最晚下单日已过
  -- 关闭的阶段与明细不再提醒（阶段都关了，催它完工没有意义）
  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_risks
  from (
    select jsonb_build_object('kind','delayed_phase','level','high',
             'title', v.name, 'phase_id', v.id,
             'detail', '计划完工 ' || v.planned_end_date || '，已超期 ' || (v_today - v.planned_end_date) || ' 天') as r
    from public.v_phases v
    where v.project_id = p_project and v.is_delayed and v.is_active
    union all
    select jsonb_build_object('kind','due_soon','level','warn',
             'title', v.name, 'phase_id', v.id,
             'detail', '距计划完工仅剩 ' || v.days_left || ' 天')
    from public.v_phases v
    where v.project_id = p_project and v.is_active and v.status = 'in_progress'
      and v.days_left between 0 and 7
    union all
    select jsonb_build_object('kind','over_budget','level','high',
             'title', coalesce(cat.name, '未分类'), 'category_id', c.category_id,
             'detail', '实际 ' || c.actual || ' 已超预算'
                      || case when c.adjustment > 0 then '，其中增项 ' || c.adjustment else '' end)
    from public.v_costs c
    left join public.categories cat on cat.id = c.category_id
    where c.project_id = p_project and c.planned > 0 and c.actual > c.planned
    union all
    select jsonb_build_object('kind','paused_long','level','info',
             'title', v.name, 'phase_id', v.id,
             'detail', '该阶段已暂停，请确认是否恢复')
    from public.v_phases v
    where v.project_id = p_project and v.is_active and v.status = 'paused'
    union all
    select jsonb_build_object('kind','order_deadline','level','high',
             'title', m.name, 'phase_id', m.phase_id, 'material_id', m.id,
             'detail', '最晚下单日 ' || m.order_deadline || ' 已过'
                      || coalesce('（' || m.space || '）', '')
                      || '，仍未下单会影响工期')
    from public.v_materials m
    where m.project_id = p_project and m.is_order_overdue
  ) s;

  -- 待办：不合格整改 > 验收前置未完成 > 自购未下单 > 归属待定
  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_todos
  from (
    select jsonb_build_object('kind','rework','id', c.id, 'phase_id', c.phase_id,
             'phase_name', ph.name, 'title', c.title, 'type', c.type,
             'fail_note', c.fail_note, 'space', c.space) as t
    from public.phase_checklist_items c
    join public.phases ph on ph.id = c.phase_id
    where c.project_id = p_project and c.status = 'failed' and ph.is_active
    union all
    select jsonb_build_object('kind','acceptance','id', c.id, 'phase_id', c.phase_id,
             'phase_name', ph.name, 'title', c.title, 'type', c.type, 'space', c.space)
    from public.phase_checklist_items c
    join public.phases ph on ph.id = c.phase_id
    where c.project_id = p_project and ph.is_active
      and c.type in ('acceptance','precondition') and c.status = 'pending'
    union all
    select jsonb_build_object('kind','purchase','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name,
             'procurement_status', m.procurement_status, 'space', m.space)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project and m.is_active and ph.is_active
      and m.procurement_type = 'self'
      and m.procurement_status in ('to_select','selected')
    union all
    select jsonb_build_object('kind','pending_owner','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name, 'space', m.space)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project and m.is_active and ph.is_active
      and m.procurement_type = 'pending'
  ) s;

  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_acts
  from (
    select jsonb_build_object(
      'id', l.id, 'summary', l.summary, 'created_at', l.created_at,
      'actor_name', coalesce(nullif(pf.display_name, ''), '成员')
    ) as a
    from public.activity_logs l
    left join public.profiles pf on pf.id = l.actor_id
    where l.project_id = p_project
    order by l.created_at desc limit 20
  ) s;

  select jsonb_build_object(
    'project', jsonb_build_object(
      'id', v_proj.id, 'name', v_proj.name, 'status', v_proj.status,
      'progress_mode', v_proj.progress_mode, 'weight_mode', v_proj.weight_mode,
      'start_date', v_proj.start_date, 'expected_end_date', v_proj.expected_end_date,
      'actual_start_date', v_proj.actual_start_date, 'actual_end_date', v_proj.actual_end_date),
    'total', coalesce(v_total, '{}'::jsonb),
    'phases', coalesce(v_phases, '[]'::jsonb),
    'budget', coalesce(v_budget, '{}'::jsonb),
    'risks', coalesce(v_risks, '[]'::jsonb),
    'todos', coalesce(v_todos, '[]'::jsonb),
    'activities', coalesce(v_acts, '[]'::jsonb)
  ) into v_result;

  return v_result;
end; $$;

-- ---------- 活动日志：让"暂停/启用"在动态里看得懂 ----------
-- 以线上现有定义为基准，只在 materials / phases 的 UPDATE 分支最前面
-- 插入 is_active 判定；其余分支（现场记录、上传文件、清单项类型中文、
-- 增项标注、v_actor 为空早退等）逐字保留，避免重写造成摘要功能回退。
create or replace function public.log_activity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_pid   uuid;
  v_sum   text;
  v_name  text;
  v_ent   text := tg_table_name;
begin
  if v_actor is null then return coalesce(new, old); end if;

  v_pid := coalesce(new.project_id, old.project_id);

  select display_name into v_name from public.profiles where id = v_actor;
  v_name := coalesce(nullif(v_name, ''), '成员');

  case tg_op
    when 'INSERT' then
      case v_ent
        when 'materials'  then v_sum := v_name || ' 新增明细「' || new.name || '」';
        when 'expenses'   then v_sum := v_name || ' 记录支出「' || new.title || '」¥' || trim_scale(new.amount)
                                  || case when new.is_adjustment then '（增项）' else '' end;
        when 'phases'     then v_sum := v_name || ' 新增阶段「' || new.name || '」';
        when 'project_files' then v_sum := v_name || ' 上传文件「' || new.file_name || '」';
        when 'project_members' then v_sum := v_name || ' 邀请成员 ' || new.user_email || '（' || new.role || '）';
        when 'site_logs'  then v_sum := v_name || ' 记录现场'
                                  || coalesce('（' || (select p.name from public.phases p where p.id = new.phase_id) || '）', '')
                                  || '：' || left(new.content, 30);
        when 'phase_checklist_items' then
          v_sum := v_name || ' 在「' || (select p.name from public.phases p where p.id = new.phase_id)
                   || '」新增' || case new.type
                       when 'acceptance' then '验收项' when 'precondition' then '前置条件'
                       when 'key_point' then '方案要点' when 'risk' then '风险提醒'
                       when 'shopping_guide' then '选购要点'
                       else '注意事项' end || '「' || new.title || '」';
        else v_sum := v_name || ' 新增了一条记录';
      end case;
    when 'UPDATE' then
      case v_ent
        when 'materials' then
          if new.is_active is distinct from old.is_active then
            v_sum := v_name || case when new.is_active then ' 重新启用明细「' else ' 停用明细「' end
                       || new.name || '」';
          elsif new.procurement_status is distinct from old.procurement_status then
            v_sum := v_name || ' 将明细「' || new.name || '」的采购状态改为 '
                     || public.procurement_status_cn(new.procurement_status);
          elsif new.procurement_type is distinct from old.procurement_type then
            v_sum := v_name || ' 将明细「' || new.name || '」改为'
                     || case new.procurement_type when 'self' then '自购'
                            when 'contractor' then '施工方提供' else '归属待定' end;
          elsif new.name is distinct from old.name then
            v_sum := v_name || ' 更新明细「' || old.name || '」为「' || new.name || '」';
          else v_sum := v_name || ' 更新明细「' || new.name || '」';
          end if;
        when 'expenses' then
          v_sum := v_name || ' 修改支出「' || new.title || '」为 ¥' || trim_scale(new.amount);
        when 'phases' then
          if new.is_active is distinct from old.is_active then
            v_sum := v_name || case when new.is_active then ' 重新启用阶段「' else ' 停用阶段「' end
                       || new.name || '」';
          elsif new.status is distinct from old.status then
            v_sum := v_name || ' 将阶段「' || new.name || '」状态改为 '
                     || public.phase_status_cn(new.status);
          elsif new.actual_start_date is distinct from old.actual_start_date then
            v_sum := v_name || ' 将阶段「' || new.name || '」的实际开工日改为 '
                     || coalesce(new.actual_start_date::text, '未定');
          else v_sum := v_name || ' 更新阶段「' || new.name || '」';
          end if;
        when 'phase_checklist_items' then
          if new.status is distinct from old.status then
            v_sum := v_name || ' 将「' || new.title || '」标记为 ' || public.checklist_status_cn(new.status)
                     || case when new.status = 'failed' and new.fail_note is not null
                             then '：' || left(new.fail_note, 40) else '' end;
          else v_sum := v_name || ' 更新清单项「' || new.title || '」';
          end if;
        when 'site_logs' then
          v_sum := v_name || ' 修改了一条现场记录';
        when 'project_members' then
          if new.role is distinct from old.role then
            v_sum := v_name || ' 将 ' || new.user_email || ' 的角色改为 ' || new.role;
          end if;
        else v_sum := v_name || ' 更新了一条记录';
      end case;
    when 'DELETE' then
      case v_ent
        when 'materials'  then v_sum := v_name || ' 删除明细「' || old.name || '」';
        when 'expenses'   then v_sum := v_name || ' 删除支出「' || old.title || '」';
        when 'phases'     then v_sum := v_name || ' 删除阶段「' || old.name || '」';
        when 'phase_checklist_items' then v_sum := v_name || ' 删除清单项「' || old.title || '」';
        when 'site_logs'  then v_sum := v_name || ' 删除一条现场记录';
        when 'project_members' then v_sum := v_name || ' 移除成员 ' || old.user_email;
        else v_sum := v_name || ' 删除了一条记录';
      end case;
  end case;

  if v_sum is not null and v_pid is not null then
    insert into public.activity_logs (project_id, actor_id, action, entity_type, entity_id, summary)
    values (v_pid, v_actor, lower(tg_op), v_ent, coalesce(new.id, old.id), v_sum);
  end if;

  return coalesce(new, old);
end; $$;

-- ---------- 模板项唯一约束 ----------
-- seed 靠 on conflict 幂等，但 phase_template_items 原本只有 id 主键，
-- 没有业务唯一约束：重复执行 seed 会把每个模板项再插一遍（实测云端目前
-- 恰好各模板无重复，说明历史上只跑过一次）。补上约束后 seed 才真正可重复执行。
do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'phase_template_items_unique_type_title'
  ) then
    alter table public.phase_template_items
      add constraint phase_template_items_unique_type_title
      unique (template_id, type, title);
  end if;
end $$;

-- =====================================================================
-- Renova · 0014_manual_progress_priority.sql
--
-- 修复 calc_phase_progress 的分支顺序。
-- 原实现把 `status = 'not_started' -> 0` 放在 `progress_source = 'manual'` 之前，
-- 于是"未开始"的阶段无论用户填多少手动进度都恒为 0%：阶段详情的
-- 「手动进度（%）」输入框写了、保存了、页面刷新了，数字却一动不动，
-- 看起来像"前端缓存没更新"，实际是数据库算进度时把这一分支短路了。
--
-- 新顺序：
--   completed -> 100（完成了就是 100，手动值不该覆盖它）
--   manual    -> 用手动值（用户显式设定，优先于状态短路与日期推算）
--   not_started -> 0
--   其余按日期与工期推算
--
-- 只影响 progress_source='manual' 的行；默认值是 'auto'，
-- 所以历史数据与既有行为不变。
-- =====================================================================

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
    when p_status = 'completed' then 100
    when p_source = 'manual'    then greatest(0, least(100, coalesce(p_manual, 0)))
    when p_status = 'not_started' then 0
    when p_start is null then 0
    when p_duration is null or p_duration <= 0 then 0
    else greatest(0, least(100, round(
      ( (p_today - p_start)
        + case when p_mode = 'include_start_day' then 1 else 0 end
      )::numeric * 100 / p_duration)))
  end;
$$;

comment on function public.calc_phase_progress(
  public.phase_status, public.progress_source, integer, date, integer, public.progress_mode, date
) is '阶段进度：completed=100 > 手动值 > 未开始=0 > 按开工日与工期推算';

-- =====================================================================
-- Renova · 0015_phase_costs_and_schedule.sql
--
-- 1) v_phase_costs：按阶段汇总"预算 vs 实际"，供仪表盘 分类/阶段 切换与
--    当前阶段卡片使用。
--    口径与 v_costs 完全一致，只是把 group by 的类别换成阶段：
--      planned 走启用过滤（停用阶段/停用明细的计划预算不计入）
--      actual  走全量（钱已经付出去，不该因为关掉一条记录就从账上消失）
--    特殊桶：expenses.phase_id 是"选填"，所以必须有一个「未关联阶段」行，
--      否则各阶段实际加起来会小于总支出，用户会以为算错。
--
-- 2) phase_schedule：给甘特图用的阶段排期。
--    instantiate_templates 建阶段时不写 planned_start_date（只写工期），
--    于是绝大多数阶段没有日期，甘特图会是一片空白。这里按
--      实际开工 > 计划开工 > 由上一阶段顺延推算
--    三级取值，并用 source 标出这根条子是"真的"还是"推算的"，
--    同时算出与上一阶段之间的断档/交叉天数 —— 这正是甘特图的价值所在。
--    纯 SQL 做不了"链式 + 可被显式日期打断重锚"的推算，所以用 plpgsql 循环；
--    阶段数量级只有 7~10 行，循环完全够用。
-- =====================================================================

-- ---------- 1) 按阶段的预算/实际 ----------
create or replace view public.v_phase_costs
with (security_invoker = on) as
with planned as (
    select m.project_id, m.phase_id, sum(m.budget_amount) as planned
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.counts_in_budget and m.is_active and ph.is_active
    group by 1, 2
  ),
  paid as (
    select x.project_id, x.phase_id,
           sum(x.amount) as actual,
           sum(x.amount) filter (where x.is_adjustment) as adjustment
    from public.expenses x
    group by 1, 2
  ),
  j as (
    select coalesce(planned.project_id, paid.project_id) as project_id,
           coalesce(planned.phase_id, paid.phase_id)     as phase_id,
           coalesce(planned.planned, 0)                  as planned,
           coalesce(paid.actual, 0)                      as actual,
           coalesce(paid.adjustment, 0)                  as adjustment
    from planned
    full join paid
      on paid.project_id = planned.project_id
     and paid.phase_id is not distinct from planned.phase_id
  )
  select
    j.project_id,
    j.phase_id,
    -- phase_id 为空 = 记支出时没选关联阶段，单独成行，保证合计等于总支出
    coalesce(ph.name, '未关联阶段')          as phase_name,
    coalesce(ph.sort_order, 9999)            as sort_order,
    ph.is_active                             as phase_is_active,
    j.planned,
    j.actual,
    j.adjustment,
    j.planned - j.actual                     as diff,
    case when j.planned > 0
         then round(j.actual * 100.0 / j.planned, 1)
         else null end                       as usage_rate
  from j
  left join public.phases ph on ph.id = j.phase_id
  join public.projects p on p.id = j.project_id;

comment on view public.v_phase_costs is '按阶段的预算与实际：planned 只算启用、actual 全量；phase_id 为空即"未关联阶段"';

grant select on public.v_phase_costs to anon, authenticated;

-- ---------- 2) 甘特图排期 ----------
-- 注意：RETURN TABLE 的列名与 v_phases 的列名同名（sort_order/status/is_active/progress），
-- plpgsql 默认会把它们解析成变量而不是列，于是 select 取到 NULL、order by 变成常量排序。
-- 这里用 #variable_conflict use_column 让列优先，并给游标列全部起别名，双保险。
create or replace function public.phase_schedule(p_project uuid)
returns table (
  phase_id       uuid,
  phase_name     text,
  sort_order     integer,
  status         public.phase_status,
  is_active      boolean,
  progress       integer,
  start_date     date,
  end_date       date,
  duration_days  integer,
  start_source   text,
  gap_days       integer
)
language plpgsql stable security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_start      date;
  v_end        date;
  v_dur        integer;
  v_prev_end   date;
  v_first      boolean := true;
  v_proj_start date;
  r            record;
begin
  select start_date into v_proj_start from public.projects where id = p_project;

  for r in
    select v.id          as c_id,
           v.name        as c_name,
           v.sort_order  as c_sort,
           v.status      as c_status,
           v.is_active   as c_active,
           v.progress    as c_progress,
           v.planned_start_date    as c_planned_start,
           v.actual_start_date     as c_actual_start,
           v.planned_duration_days as c_duration
    from public.v_phases v
    where v.project_id = p_project
    order by v.sort_order
  loop
    v_dur := case when r.c_duration > 0 then r.c_duration else null end;

    -- 三级取值：实际开工 > 计划开工 > 由上一阶段顺延推算。
    -- 停用的阶段既不占时间也不推动链条：它已退出计划，留着会让后面的阶段
    -- 看起来被推迟了。
    if r.c_actual_start is not null then
      v_start := r.c_actual_start;
      start_source := 'actual';
    elsif r.c_planned_start is not null then
      v_start := r.c_planned_start;
      start_source := 'planned';
    elsif not r.c_active then
      v_start := null;
      start_source := 'none';
    elsif v_prev_end is not null then
      v_start := v_prev_end + 1;
      start_source := 'derived';
    elsif v_first and v_proj_start is not null then
      v_start := v_proj_start;
      start_source := 'project';
    else
      v_start := null;
      start_source := 'none';
    end if;

    v_end := case when v_start is not null and v_dur is not null
                  then v_start + v_dur - 1 else null end;

    -- 断档/交叉：紧挨着（前段结束的次日开工）记 0，正数是断档、负数是交叉
    gap_days := case when v_start is not null and v_prev_end is not null
                     then v_start - v_prev_end - 1
                     else null end;

    phase_id      := r.c_id;
    phase_name    := r.c_name;
    sort_order    := r.c_sort;
    status        := r.c_status;
    is_active     := r.c_active;
    progress      := r.c_progress;
    start_date    := v_start;
    end_date      := v_end;
    duration_days := v_dur;

    return next;

    v_first := false;
    if r.c_active and v_end is not null then
      v_prev_end := v_end;
    end if;
  end loop;
end; $$;

comment on function public.phase_schedule(uuid) is
  '甘特图排期：实际>计划>顺延三级取值；start_source 标来源，gap_days 正=断档 负=交叉';

grant execute on function public.phase_schedule(uuid) to anon, authenticated;

-- ---------- 3) get_dashboard 输出增加 by_phase 与 schedule ----------
-- 本函数体由 0013 的版本逐字提取后增量修改（不是照旧版重写），
-- 以免重演 0013 里 v_costs 丢 adjustment 列那类问题。
create or replace function public.get_dashboard(p_project uuid)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_proj    public.projects%rowtype;
  v_result  jsonb;
  v_total   jsonb;
  v_phases  jsonb;
  v_budget  jsonb;
  v_risks   jsonb;
  v_todos   jsonb;
  v_acts    jsonb;
  v_pcost   jsonb;
  v_sched   jsonb;
  v_today   date := (current_date at time zone 'Asia/Shanghai')::date;
begin
  select * into v_proj from public.projects where id = p_project;
  if v_proj.id is null then return '{}'::jsonb; end if;

  select jsonb_build_object(
    'total', public.calc_project_progress(p_project),
    'mode',  v_proj.weight_mode,
    -- 只数启用的阶段：关掉的阶段不该出现在"共 N 个阶段"里
    'phase_count', (select count(*) from public.v_phases where project_id = p_project and is_active),
    'inactive_phase_count', (select count(*) from public.v_phases where project_id = p_project and not is_active)
  ) into v_total;

  -- 阶段列表：启用的在前、关闭的沉底，各自保持 sort_order
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'name', v.name, 'status', v.status,
    'is_active', v.is_active,
    'progress', v.progress, 'weight', v.weight,
    'sort_order', v.sort_order,
    'is_delayed', v.is_delayed, 'days_left', v.days_left,
    'planned_end_date', v.planned_end_date,
    'self_purchase_pending_count', v.self_purchase_pending_count,
    'acceptance_pending_count', v.acceptance_pending_count
  ) order by v.is_active desc, v.sort_order), '[]'::jsonb)
  into v_phases
  from public.v_phases v where v.project_id = p_project;

  -- 按阶段的预算/实际（仪表盘「分类 / 阶段」切换用）
  -- 停用阶段照实输出并带 is_active，让前端能解释"为什么合计对不上总预算"，
  -- 而不是悄悄藏掉一行 —— 藏起来用户只会以为算错。
  select coalesce(jsonb_agg(jsonb_build_object(
    'phase_id', pc.phase_id,
    'phase_name', pc.phase_name,
    'sort_order', pc.sort_order,
    'is_active', pc.phase_is_active,
    'planned', pc.planned, 'actual', pc.actual,
    'adjustment', pc.adjustment,
    'diff', pc.diff, 'usage_rate', pc.usage_rate
  ) order by pc.sort_order, pc.actual desc), '[]'::jsonb)
  into v_pcost
  from public.v_phase_costs pc where pc.project_id = p_project;

  -- 甘特图排期
  select coalesce(jsonb_agg(jsonb_build_object(
    'phase_id', sc.phase_id, 'phase_name', sc.phase_name,
    'sort_order', sc.sort_order, 'status', sc.status,
    'is_active', sc.is_active, 'progress', sc.progress,
    'start_date', sc.start_date, 'end_date', sc.end_date,
    'duration_days', sc.duration_days,
    'start_source', sc.start_source, 'gap_days', sc.gap_days
  ) order by sc.sort_order), '[]'::jsonb)
  into v_sched
  from public.phase_schedule(p_project) sc;

  select jsonb_build_object(
    'total_budget', v_proj.total_budget,
    'planned', coalesce((select sum(m.budget_amount) from public.materials m
                         join public.phases ph on ph.id = m.phase_id
                         where m.project_id = p_project and m.counts_in_budget
                           and m.is_active and ph.is_active), 0),
    -- 实际支出保持全量：钱已经花出去了，关掉一条明细不该让账上的支出凭空变少
    'actual',  coalesce((select sum(x.amount) from public.expenses x
                         where x.project_id = p_project), 0),
    'committed', coalesce((select sum(m.budget_amount) from public.materials m
                         join public.phases ph on ph.id = m.phase_id
                         where m.project_id = p_project and m.counts_in_budget
                           and m.procurement_status in ('ordered','arrived','installed')
                           and m.is_active and ph.is_active), 0),
    'adjustment', coalesce((select sum(x.amount) from public.expenses x
                         where x.project_id = p_project and x.is_adjustment), 0),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object(
        'category_id', c.category_id,
        'category_name', coalesce(cat.name, '未分类'),
        'planned', c.planned, 'actual', c.actual,
        'adjustment', c.adjustment,
        'diff', c.diff, 'usage_rate', c.usage_rate
      ) order by c.actual desc)
      from public.v_costs c
      left join public.categories cat on cat.id = c.category_id
      where c.project_id = p_project), '[]'::jsonb),
    -- 按阶段维度与 by_category 对称，供仪表盘「分类 / 阶段」切换使用
    'by_phase', coalesce(v_pcost, '[]'::jsonb)
  ) into v_budget;

  -- 风险：延期 / 工期临近 / 超支 / 长期暂停 / 最晚下单日已过
  -- 关闭的阶段与明细不再提醒（阶段都关了，催它完工没有意义）
  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_risks
  from (
    select jsonb_build_object('kind','delayed_phase','level','high',
             'title', v.name, 'phase_id', v.id,
             'detail', '计划完工 ' || v.planned_end_date || '，已超期 ' || (v_today - v.planned_end_date) || ' 天') as r
    from public.v_phases v
    where v.project_id = p_project and v.is_delayed and v.is_active
    union all
    select jsonb_build_object('kind','due_soon','level','warn',
             'title', v.name, 'phase_id', v.id,
             'detail', '距计划完工仅剩 ' || v.days_left || ' 天')
    from public.v_phases v
    where v.project_id = p_project and v.is_active and v.status = 'in_progress'
      and v.days_left between 0 and 7
    union all
    select jsonb_build_object('kind','over_budget','level','high',
             'title', coalesce(cat.name, '未分类'), 'category_id', c.category_id,
             'detail', '实际 ' || c.actual || ' 已超预算'
                      || case when c.adjustment > 0 then '，其中增项 ' || c.adjustment else '' end)
    from public.v_costs c
    left join public.categories cat on cat.id = c.category_id
    where c.project_id = p_project and c.planned > 0 and c.actual > c.planned
    union all
    select jsonb_build_object('kind','paused_long','level','info',
             'title', v.name, 'phase_id', v.id,
             'detail', '该阶段已暂停，请确认是否恢复')
    from public.v_phases v
    where v.project_id = p_project and v.is_active and v.status = 'paused'
    union all
    select jsonb_build_object('kind','order_deadline','level','high',
             'title', m.name, 'phase_id', m.phase_id, 'material_id', m.id,
             'detail', '最晚下单日 ' || m.order_deadline || ' 已过'
                      || coalesce('（' || m.space || '）', '')
                      || '，仍未下单会影响工期')
    from public.v_materials m
    where m.project_id = p_project and m.is_order_overdue
  ) s;

  -- 待办：不合格整改 > 验收前置未完成 > 自购未下单 > 归属待定
  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_todos
  from (
    select jsonb_build_object('kind','rework','id', c.id, 'phase_id', c.phase_id,
             'phase_name', ph.name, 'title', c.title, 'type', c.type,
             'fail_note', c.fail_note, 'space', c.space) as t
    from public.phase_checklist_items c
    join public.phases ph on ph.id = c.phase_id
    where c.project_id = p_project and c.status = 'failed' and ph.is_active
    union all
    select jsonb_build_object('kind','acceptance','id', c.id, 'phase_id', c.phase_id,
             'phase_name', ph.name, 'title', c.title, 'type', c.type, 'space', c.space)
    from public.phase_checklist_items c
    join public.phases ph on ph.id = c.phase_id
    where c.project_id = p_project and ph.is_active
      and c.type in ('acceptance','precondition') and c.status = 'pending'
    union all
    select jsonb_build_object('kind','purchase','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name,
             'procurement_status', m.procurement_status, 'space', m.space)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project and m.is_active and ph.is_active
      and m.procurement_type = 'self'
      and m.procurement_status in ('to_select','selected')
    union all
    select jsonb_build_object('kind','pending_owner','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name, 'space', m.space)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project and m.is_active and ph.is_active
      and m.procurement_type = 'pending'
  ) s;

  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_acts
  from (
    select jsonb_build_object(
      'id', l.id, 'summary', l.summary, 'created_at', l.created_at,
      'actor_name', coalesce(nullif(pf.display_name, ''), '成员')
    ) as a
    from public.activity_logs l
    left join public.profiles pf on pf.id = l.actor_id
    where l.project_id = p_project
    order by l.created_at desc limit 20
  ) s;

  select jsonb_build_object(
    'project', jsonb_build_object(
      'id', v_proj.id, 'name', v_proj.name, 'status', v_proj.status,
      'progress_mode', v_proj.progress_mode, 'weight_mode', v_proj.weight_mode,
      'start_date', v_proj.start_date, 'expected_end_date', v_proj.expected_end_date,
      'actual_start_date', v_proj.actual_start_date, 'actual_end_date', v_proj.actual_end_date),
    'total', coalesce(v_total, '{}'::jsonb),
    'phases', coalesce(v_phases, '[]'::jsonb),
    'budget', coalesce(v_budget, '{}'::jsonb),
    'risks', coalesce(v_risks, '[]'::jsonb),
    'todos', coalesce(v_todos, '[]'::jsonb),
    'schedule', coalesce(v_sched, '[]'::jsonb),
    'activities', coalesce(v_acts, '[]'::jsonb)
  ) into v_result;

  return v_result;
end; $$;

-- ============================================================
-- Renova 0016：仪表盘总览卡需要「当前阶段」的开工口径
--   get_dashboard.phases 增补 planned_start_date / actual_start_date，
--   前端才能在不额外请求的情况下展示「预计开始 / 实际开始 / 预计完成」。
--   函数体自 0015 逐字提取后增量修改（不照旧版重写，避免丢列）。
-- ============================================================

-- ---------- 3) get_dashboard 输出增加 by_phase 与 schedule ----------
-- 本函数体由 0013 的版本逐字提取后增量修改（不是照旧版重写），
-- 以免重演 0013 里 v_costs 丢 adjustment 列那类问题。
create or replace function public.get_dashboard(p_project uuid)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_proj    public.projects%rowtype;
  v_result  jsonb;
  v_total   jsonb;
  v_phases  jsonb;
  v_budget  jsonb;
  v_risks   jsonb;
  v_todos   jsonb;
  v_acts    jsonb;
  v_pcost   jsonb;
  v_sched   jsonb;
  v_today   date := (current_date at time zone 'Asia/Shanghai')::date;
begin
  select * into v_proj from public.projects where id = p_project;
  if v_proj.id is null then return '{}'::jsonb; end if;

  select jsonb_build_object(
    'total', public.calc_project_progress(p_project),
    'mode',  v_proj.weight_mode,
    -- 只数启用的阶段：关掉的阶段不该出现在"共 N 个阶段"里
    'phase_count', (select count(*) from public.v_phases where project_id = p_project and is_active),
    'inactive_phase_count', (select count(*) from public.v_phases where project_id = p_project and not is_active)
  ) into v_total;

  -- 阶段列表：启用的在前、关闭的沉底，各自保持 sort_order
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'name', v.name, 'status', v.status,
    'is_active', v.is_active,
    'progress', v.progress, 'weight', v.weight,
    'sort_order', v.sort_order,
    'is_delayed', v.is_delayed, 'days_left', v.days_left,
    'planned_end_date', v.planned_end_date,
    'planned_start_date', v.planned_start_date, 'actual_start_date', v.actual_start_date,
    'self_purchase_pending_count', v.self_purchase_pending_count,
    'acceptance_pending_count', v.acceptance_pending_count
  ) order by v.is_active desc, v.sort_order), '[]'::jsonb)
  into v_phases
  from public.v_phases v where v.project_id = p_project;

  -- 按阶段的预算/实际（仪表盘「分类 / 阶段」切换用）
  -- 停用阶段照实输出并带 is_active，让前端能解释"为什么合计对不上总预算"，
  -- 而不是悄悄藏掉一行 —— 藏起来用户只会以为算错。
  select coalesce(jsonb_agg(jsonb_build_object(
    'phase_id', pc.phase_id,
    'phase_name', pc.phase_name,
    'sort_order', pc.sort_order,
    'is_active', pc.phase_is_active,
    'planned', pc.planned, 'actual', pc.actual,
    'adjustment', pc.adjustment,
    'diff', pc.diff, 'usage_rate', pc.usage_rate
  ) order by pc.sort_order, pc.actual desc), '[]'::jsonb)
  into v_pcost
  from public.v_phase_costs pc where pc.project_id = p_project;

  -- 甘特图排期
  select coalesce(jsonb_agg(jsonb_build_object(
    'phase_id', sc.phase_id, 'phase_name', sc.phase_name,
    'sort_order', sc.sort_order, 'status', sc.status,
    'is_active', sc.is_active, 'progress', sc.progress,
    'start_date', sc.start_date, 'end_date', sc.end_date,
    'duration_days', sc.duration_days,
    'start_source', sc.start_source, 'gap_days', sc.gap_days
  ) order by sc.sort_order), '[]'::jsonb)
  into v_sched
  from public.phase_schedule(p_project) sc;

  select jsonb_build_object(
    'total_budget', v_proj.total_budget,
    'planned', coalesce((select sum(m.budget_amount) from public.materials m
                         join public.phases ph on ph.id = m.phase_id
                         where m.project_id = p_project and m.counts_in_budget
                           and m.is_active and ph.is_active), 0),
    -- 实际支出保持全量：钱已经花出去了，关掉一条明细不该让账上的支出凭空变少
    'actual',  coalesce((select sum(x.amount) from public.expenses x
                         where x.project_id = p_project), 0),
    'committed', coalesce((select sum(m.budget_amount) from public.materials m
                         join public.phases ph on ph.id = m.phase_id
                         where m.project_id = p_project and m.counts_in_budget
                           and m.procurement_status in ('ordered','arrived','installed')
                           and m.is_active and ph.is_active), 0),
    'adjustment', coalesce((select sum(x.amount) from public.expenses x
                         where x.project_id = p_project and x.is_adjustment), 0),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object(
        'category_id', c.category_id,
        'category_name', coalesce(cat.name, '未分类'),
        'planned', c.planned, 'actual', c.actual,
        'adjustment', c.adjustment,
        'diff', c.diff, 'usage_rate', c.usage_rate
      ) order by c.actual desc)
      from public.v_costs c
      left join public.categories cat on cat.id = c.category_id
      where c.project_id = p_project), '[]'::jsonb),
    -- 按阶段维度与 by_category 对称，供仪表盘「分类 / 阶段」切换使用
    'by_phase', coalesce(v_pcost, '[]'::jsonb)
  ) into v_budget;

  -- 风险：延期 / 工期临近 / 超支 / 长期暂停 / 最晚下单日已过
  -- 关闭的阶段与明细不再提醒（阶段都关了，催它完工没有意义）
  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_risks
  from (
    select jsonb_build_object('kind','delayed_phase','level','high',
             'title', v.name, 'phase_id', v.id,
             'detail', '计划完工 ' || v.planned_end_date || '，已超期 ' || (v_today - v.planned_end_date) || ' 天') as r
    from public.v_phases v
    where v.project_id = p_project and v.is_delayed and v.is_active
    union all
    select jsonb_build_object('kind','due_soon','level','warn',
             'title', v.name, 'phase_id', v.id,
             'detail', '距计划完工仅剩 ' || v.days_left || ' 天')
    from public.v_phases v
    where v.project_id = p_project and v.is_active and v.status = 'in_progress'
      and v.days_left between 0 and 7
    union all
    select jsonb_build_object('kind','over_budget','level','high',
             'title', coalesce(cat.name, '未分类'), 'category_id', c.category_id,
             'detail', '实际 ' || c.actual || ' 已超预算'
                      || case when c.adjustment > 0 then '，其中增项 ' || c.adjustment else '' end)
    from public.v_costs c
    left join public.categories cat on cat.id = c.category_id
    where c.project_id = p_project and c.planned > 0 and c.actual > c.planned
    union all
    select jsonb_build_object('kind','paused_long','level','info',
             'title', v.name, 'phase_id', v.id,
             'detail', '该阶段已暂停，请确认是否恢复')
    from public.v_phases v
    where v.project_id = p_project and v.is_active and v.status = 'paused'
    union all
    select jsonb_build_object('kind','order_deadline','level','high',
             'title', m.name, 'phase_id', m.phase_id, 'material_id', m.id,
             'detail', '最晚下单日 ' || m.order_deadline || ' 已过'
                      || coalesce('（' || m.space || '）', '')
                      || '，仍未下单会影响工期')
    from public.v_materials m
    where m.project_id = p_project and m.is_order_overdue
  ) s;

  -- 待办：不合格整改 > 验收前置未完成 > 自购未下单 > 归属待定
  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_todos
  from (
    select jsonb_build_object('kind','rework','id', c.id, 'phase_id', c.phase_id,
             'phase_name', ph.name, 'title', c.title, 'type', c.type,
             'fail_note', c.fail_note, 'space', c.space) as t
    from public.phase_checklist_items c
    join public.phases ph on ph.id = c.phase_id
    where c.project_id = p_project and c.status = 'failed' and ph.is_active
    union all
    select jsonb_build_object('kind','acceptance','id', c.id, 'phase_id', c.phase_id,
             'phase_name', ph.name, 'title', c.title, 'type', c.type, 'space', c.space)
    from public.phase_checklist_items c
    join public.phases ph on ph.id = c.phase_id
    where c.project_id = p_project and ph.is_active
      and c.type in ('acceptance','precondition') and c.status = 'pending'
    union all
    select jsonb_build_object('kind','purchase','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name,
             'procurement_status', m.procurement_status, 'space', m.space)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project and m.is_active and ph.is_active
      and m.procurement_type = 'self'
      and m.procurement_status in ('to_select','selected')
    union all
    select jsonb_build_object('kind','pending_owner','id', m.id, 'phase_id', m.phase_id,
             'phase_name', ph.name, 'title', m.name, 'space', m.space)
    from public.materials m
    join public.phases ph on ph.id = m.phase_id
    where m.project_id = p_project and m.is_active and ph.is_active
      and m.procurement_type = 'pending'
  ) s;

  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_acts
  from (
    select jsonb_build_object(
      'id', l.id, 'summary', l.summary, 'created_at', l.created_at,
      'actor_name', coalesce(nullif(pf.display_name, ''), '成员')
    ) as a
    from public.activity_logs l
    left join public.profiles pf on pf.id = l.actor_id
    where l.project_id = p_project
    order by l.created_at desc limit 20
  ) s;

  select jsonb_build_object(
    'project', jsonb_build_object(
      'id', v_proj.id, 'name', v_proj.name, 'status', v_proj.status,
      'progress_mode', v_proj.progress_mode, 'weight_mode', v_proj.weight_mode,
      'start_date', v_proj.start_date, 'expected_end_date', v_proj.expected_end_date,
      'actual_start_date', v_proj.actual_start_date, 'actual_end_date', v_proj.actual_end_date),
    'total', coalesce(v_total, '{}'::jsonb),
    'phases', coalesce(v_phases, '[]'::jsonb),
    'budget', coalesce(v_budget, '{}'::jsonb),
    'risks', coalesce(v_risks, '[]'::jsonb),
    'todos', coalesce(v_todos, '[]'::jsonb),
    'schedule', coalesce(v_sched, '[]'::jsonb),
    'activities', coalesce(v_acts, '[]'::jsonb)
  ) into v_result;

  return v_result;
end; $$;

-- ============================================================
-- Renova 0017：阶段实际工期（需求23）
--   1) phases 增列 actual_end_date（实际完工日）：
--      状态流转到「已完成」时由触发器自动记当天；从已完成改回其他状态时清空。
--      已完成的阶段允许手动修正该日期（补录上周完工的场景）。
--   2) v_phases 增计算列 actual_duration_days = 实际完工 - 实际开工 + 1
--      （含首尾，与计划工期同一口径）。只读，不提供手动修改。
--   3) 手动进度功能下线：所有阶段回置为 auto，manual_progress 清空。
--      列保留（calc_phase_progress 仍兼容），只是 UI 不再暴露。
--   视图定义自云端 pg_get_viewdef 核对后重写，保留全部既有列。
-- ============================================================

alter table public.phases
  add column if not exists actual_end_date date;

comment on column public.phases.actual_end_date is
  '实际完工日：状态进入已完成时自动记当天，离开已完成时清空；已完成状态下可手动修正';

-- ---------- 1) 状态流转联动：自动维护 actual_end_date ----------
create or replace function public.touch_phase_actual_end()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_today date := (current_date at time zone 'Asia/Shanghai')::date;
begin
  if new.status = 'completed'::public.phase_status
     and old.status <> 'completed'::public.phase_status then
    -- 只在刚进入已完成且没有既有记录时写入，避免覆盖用户补录的日期
    if new.actual_end_date is null then
      new.actual_end_date := v_today;
    end if;
  elsif new.status <> 'completed'::public.phase_status
        and old.status = 'completed'::public.phase_status then
    new.actual_end_date := null;
  end if;
  return new;
end; $$;

drop trigger if exists phases_touch_actual_end on public.phases;
create trigger phases_touch_actual_end
  before update on public.phases
  for each row execute function public.touch_phase_actual_end();

-- ---------- 2) 历史数据补记：已完成的阶段按既有口径回填完工日 ----------
--   优先用计划完工日（当时没有记录，这是最接近的估计），其次实际开工日。
update public.phases p
set actual_end_date = coalesce(
  public.calc_planned_end(
    coalesce(p.actual_start_date, p.planned_start_date),
    p.planned_duration_days,
    pr.progress_mode),
  p.actual_start_date
)
from public.projects pr
where pr.id = p.project_id
  and p.status = 'completed'
  and p.actual_end_date is null;

-- ---------- 3) 手动进度下线：回置为自动口径 ----------
update public.phases
set progress_source = 'auto', manual_progress = null
where progress_source <> 'auto' or manual_progress is not null;

-- ---------- 4) v_phases：增 actual_end_date 透传 + 实际工期计算列 ----------
-- 列名集合变了，create or replace view 不允许，只能 drop 重建。
-- 依赖链：v_phases <- v_projects <- my_projects()，所以必须 CASCADE，
-- 并在下面把 v_projects 与 my_projects 逐字重建回来（定义取自云端
-- pg_get_viewdef / pg_get_functiondef，不是照旧迁移抄，避免丢列）。
-- 重建后还要补回授权：原视图 ACL 是 anon/authenticated/service_role 全员读写。
drop view if exists public.v_phases cascade;
create or replace view public.v_phases
with (security_invoker = on) as
select
  ph.*,
  public.calc_phase_progress(
    ph.status, ph.progress_source, ph.manual_progress,
    ph.actual_start_date, ph.planned_duration_days,
    pr.progress_mode, (current_date at time zone 'Asia/Shanghai')::date
  ) as progress,
  public.calc_planned_end(
    coalesce(ph.actual_start_date, ph.planned_start_date),
    ph.planned_duration_days, pr.progress_mode
  ) as planned_end_date,
  ( ph.is_active and ph.status <> 'completed'
    and public.calc_planned_end(
          coalesce(ph.actual_start_date, ph.planned_start_date),
          ph.planned_duration_days, pr.progress_mode)
        < (current_date at time zone 'Asia/Shanghai')::date
  ) as is_delayed,
  ( public.calc_planned_end(
      coalesce(ph.actual_start_date, ph.planned_start_date),
      ph.planned_duration_days, pr.progress_mode)
    - (current_date at time zone 'Asia/Shanghai')::date
  ) as days_left,
  -- 实际工期：含首尾（与计划工期同口径），未完成时为 NULL
  case
    when ph.actual_start_date is not null and ph.actual_end_date is not null
    then (ph.actual_end_date - ph.actual_start_date) + 1
  end as actual_duration_days,
  ( select count(*) from public.materials m
    join public.phases mp on mp.id = m.phase_id
    where m.phase_id = ph.id
      and m.procurement_type in ('self','pending')
      and m.procurement_status in ('to_select','selected')
      and m.is_active and mp.is_active
  ) as self_purchase_pending_count,
  ( select count(*) from public.phase_checklist_items c
    where c.phase_id = ph.id
      and c.type in ('acceptance','precondition')
      and c.status = 'pending'
  ) as acceptance_pending_count
from public.phases ph
join public.projects pr on pr.id = ph.project_id;

-- ---------- 5) 重建被级联删掉的下游对象 ----------
create or replace view public.v_projects
with (security_invoker = on) as
 with vp as (
         SELECT v.project_id,
            sum(v.weight * v.progress::numeric) FILTER (WHERE v.is_active) AS wsum,
            sum(v.weight) FILTER (WHERE v.is_active) AS wtotal,
            count(*) FILTER (WHERE v.is_active) AS phase_count,
            bool_or(v.is_delayed) AS any_delayed,
            min(v.planned_end_date) FILTER (WHERE v.is_active) AS first_end,
            max(v.planned_end_date) FILTER (WHERE v.is_active) AS last_end
           FROM public.v_phases v
          GROUP BY v.project_id
        ), cost as (
         select x.project_id, sum(x.amount) as actual_total
           from public.expenses x
          group by x.project_id
        ), mat as (
         select m.project_id, sum(m.budget_amount) as planned_total
           from public.materials m
           join public.phases ph on ph.id = m.phase_id
          where m.counts_in_budget and m.is_active and ph.is_active
          group by m.project_id
        )
 select p.id,
    p.owner_id,
    p.name,
    p.address,
    p.total_budget,
    p.start_date,
    p.expected_end_date,
    p.status,
    p.progress_mode,
    p.weight_mode,
    p.created_at,
    p.updated_at,
    public.project_role(p.id) as my_role,
    ( select count(*) from public.project_members pm where pm.project_id = p.id) as member_count,
    public.calc_project_progress(p.id) as total_progress,
    coalesce(mat.planned_total, 0) as planned_total,
    coalesce(cost.actual_total, 0) as actual_total,
    coalesce(vp.any_delayed, false) as is_delayed,
    p.actual_start_date,
    p.actual_end_date,
    public.project_owner_email(p.id) as owner_email
   from public.projects p
     left join vp on vp.project_id = p.id
     left join cost on cost.project_id = p.id
     left join mat on mat.project_id = p.id;

create or replace function public.my_projects()
returns setof public.v_projects
language sql stable security invoker
set search_path = ''
as $$
  select * from public.v_projects
  where owner_id = (select auth.uid())
     or exists (
        select 1 from public.project_members pm
        where pm.project_id = v_projects.id
          and ( pm.user_id = (select auth.uid())
                or pm.user_email = public.current_email() ) )
  order by created_at desc;
$$;

-- ---------- 6) 补回授权（与重建前的云端 ACL 一致） ----------
grant select, insert, update, delete, references, trigger on public.v_phases   to anon, authenticated, service_role;
grant select, insert, update, delete, references, trigger on public.v_projects to anon, authenticated, service_role;
grant execute on function public.my_projects() to anon, authenticated;

-- ---------- 7) phase_schedule：已完成的阶段用实际周期画条 ----------
-- 甘特图的意义是"实际发生了什么"：完成过的阶段若还按计划工期推算，
-- 条子长度会和实际不符，断档/交叉判断也跟着失真。
-- 定义取自云端 pg_get_functiondef 后增量修改（不照旧迁移抄）。
create or replace function public.phase_schedule(p_project uuid)
returns table (
  phase_id       uuid,
  phase_name     text,
  sort_order     integer,
  status         public.phase_status,
  is_active      boolean,
  progress       integer,
  start_date     date,
  end_date       date,
  duration_days  integer,
  start_source   text,
  gap_days       integer
)
language plpgsql stable security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_start      date;
  v_end        date;
  v_dur        integer;
  v_prev_end   date;
  v_first      boolean := true;
  v_proj_start date;
  r            record;
begin
  select start_date into v_proj_start from public.projects where id = p_project;

  for r in
    select v.id          as c_id,
           v.name        as c_name,
           v.sort_order  as c_sort,
           v.status      as c_status,
           v.is_active   as c_active,
           v.progress    as c_progress,
           v.planned_start_date    as c_planned_start,
           v.actual_start_date     as c_actual_start,
           v.actual_end_date       as c_actual_end,
           v.planned_duration_days as c_duration
    from public.v_phases v
    where v.project_id = p_project
    order by v.sort_order
  loop
    v_dur := case when r.c_duration > 0 then r.c_duration else null end;

    -- 三级取值：实际开工 > 计划开工 > 由上一阶段顺延推算。
    -- 停用的阶段既不占时间也不推动链条：它已退出计划，留着会让后面的阶段
    -- 看起来被推迟了。
    if r.c_actual_start is not null then
      v_start := r.c_actual_start;
      start_source := 'actual';
    elsif r.c_planned_start is not null then
      v_start := r.c_planned_start;
      start_source := 'planned';
    elsif not r.c_active then
      v_start := null;
      start_source := 'none';
    elsif v_prev_end is not null then
      v_start := v_prev_end + 1;
      start_source := 'derived';
    elsif v_first and v_proj_start is not null then
      v_start := v_proj_start;
      start_source := 'project';
    else
      v_start := null;
      start_source := 'none';
    end if;

    v_end := case when v_start is not null and v_dur is not null
                  then v_start + v_dur - 1 else null end;

    -- 已记录实际完工日：条子按实际周期收口，工期口径同步换成实际值
    if r.c_actual_end is not null and v_start is not null and r.c_actual_end >= v_start then
      v_end   := r.c_actual_end;
      v_dur   := (r.c_actual_end - v_start) + 1;
    end if;

    -- 断档/交叉：紧挨着（前段结束的次日开工）记 0，正数是断档、负数是交叉
    gap_days := case when v_start is not null and v_prev_end is not null
                     then v_start - v_prev_end - 1
                     else null end;

    phase_id      := r.c_id;
    phase_name    := r.c_name;
    sort_order    := r.c_sort;
    status        := r.c_status;
    is_active     := r.c_active;
    progress      := r.c_progress;
    start_date    := v_start;
    end_date      := v_end;
    duration_days := v_dur;

    return next;

    v_first := false;
    if r.c_active and v_end is not null then
      v_prev_end := v_end;
    end if;
  end loop;
end; $$;

grant execute on function public.phase_schedule(uuid) to anon, authenticated;

-- ============================================================
-- Renova 0018：状态口径收敛（需求26 / 24）
--   1) 「暂停」从用户可选状态里移除。
--      枚举值保留（历史数据与函数签名不动，改动面最小），
--      但用触发器禁止新写入，并把存量 paused 归位到
--      in_progress / not_started（看有没有实际开工日）。
--      注意：这与 is_active「停用」是两回事——停用是退出统计，
--      暂停只是挂起施工，之前两个概念挤在一起正是混乱的来源。
--   2) 「延期」变成真正落库的自动状态：sync_phase_delayed 在进入
--      项目时调用，把超期未完成的阶段打成 delayed，把不再超期的
--      （改了工期/完工日）打回 in_progress 或 not_started。
--      前端在渲染任何阶段数据之前先 await 它，避免"眼看着从
--      进行中变成延期"的错觉。
--   3) phase_blockers：标记阶段完成前的拦路项（需求24），
--      验收/前置未完成、待整改、自购未下单、归属待定，一次查全，
--      弹窗内容由它驱动，前后端口径不会各说各话。
-- ============================================================

-- ---------- 1) 存量 paused 归位 ----------
update public.phases
set status = case when actual_start_date is not null
                  then 'in_progress'::public.phase_status
                  else 'not_started'::public.phase_status
             end
where status = 'paused'::public.phase_status;

create or replace function public.reject_phase_paused()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- 「暂停」不再是一种状态：要挂起就用停用（is_active=false），
  -- 否则就让它按工期自然变成延期。新写入一律挡掉。
  if new.status = 'paused'::public.phase_status then
    raise exception 'RENOVA_PHASE_PAUSED_REMOVED'
      using hint = '请改用「停用」开关，或把状态设为进行中/已完成';
  end if;
  return new;
end; $$;

drop trigger if exists phases_reject_paused on public.phases;
create trigger phases_reject_paused
  before insert or update on public.phases
  for each row execute function public.reject_phase_paused();

-- ---------- 2) 延期自动落库 ----------
-- 判据与 v_phases.is_delayed 完全一致：启用 + 未完成 + 计划完工日已过。
-- 撤销方向同样要处理：用户补了工期或改了开工日后不再超期，
-- 状态得从 delayed 回到它本来的样子（有实际开工日=进行中，没有=未开始）。
create or replace function public.sync_phase_delayed(p_project uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_today date := (current_date at time zone 'Asia/Shanghai')::date;
  v_mark  integer;
  v_undo  integer;
begin
  if not public.can_edit(p_project) then
    raise exception 'RENOVA_FORBIDDEN' using errcode = '42501';
  end if;

  with t as (
    update public.phases p
    set status = 'delayed'::public.phase_status
    from public.v_phases v
    where v.id = p.id
      and v.project_id = p_project
      and v.is_active
      and v.status not in ('completed', 'delayed')
      and v.planned_end_date is not null
      and v.planned_end_date < v_today
    returning p.id
  )
  select count(*) into v_mark from t;

  with u as (
    update public.phases p
    set status = case when p.actual_start_date is not null
                      then 'in_progress'::public.phase_status
                      else 'not_started'::public.phase_status
                 end
    from public.v_phases v
    where v.id = p.id
      and v.project_id = p_project
      and v.status = 'delayed'::public.phase_status
      and (
        not v.is_active
        or v.planned_end_date is null
        or v.planned_end_date >= v_today
      )
    returning p.id
  )
  select count(*) into v_undo from u;

  return v_mark + v_undo;
end; $$;

comment on function public.sync_phase_delayed(uuid) is
  '进入项目时调用：把超期未完成阶段自动打成延期，不再超期的打回原态。返回变更行数';

grant execute on function public.sync_phase_delayed(uuid) to anon, authenticated;

-- ---------- 3) 完成前的拦路项 ----------
-- kind 顺序即展示优先级：整改（今天必须处理）> 验收/前置 > 采购 > 归属。
-- 只数启用的明细；停用明细已经退出计划，不该拦完工。
-- blocking=true 硬拦（必做验收/整改），false 可跳过（采购类，可能决定不买了）。
create or replace function public.phase_blockers(p_phase uuid)
returns table (
  kind      text,
  item_id   uuid,
  title     text,
  hint      text,
  blocking  boolean
)
language sql stable security invoker
set search_path = ''
as $$
  -- 外层包一次：union 的 order by 里不能对输出列名写表达式
  select * from (
  select 'rework'::text as kind, c.id as item_id, c.title as title,
         coalesce(nullif(c.fail_note, ''), '验收不合格，待整改')::text as hint,
         true as blocking
  from public.phase_checklist_items c
  where c.phase_id = p_phase and c.status = 'failed'

  union all
  select 'acceptance', c.id, c.title,
         case when c.type = 'precondition' then '前置条件未满足' else '验收项未验' end,
         c.required
  from public.phase_checklist_items c
  where c.phase_id = p_phase
    and c.type in ('acceptance', 'precondition')
    and c.status = 'pending'

  union all
  select 'purchase', m.id, m.name,
         case m.procurement_status when 'to_select' then '还没选定' else '已选定未下单' end,
         false
  from public.materials m
  join public.phases ph on ph.id = m.phase_id
  where m.phase_id = p_phase
    and m.is_active and ph.is_active
    and m.procurement_type = 'self'
    and m.procurement_status in ('to_select', 'selected')

  union all
  select 'pending_owner', m.id, m.name, '还没决定由谁提供', false
  from public.materials m
  join public.phases ph on ph.id = m.phase_id
  where m.phase_id = p_phase
    and m.is_active and ph.is_active
    and m.procurement_type = 'pending'

  ) x
  order by case x.kind
             when 'rework' then 1 when 'acceptance' then 2
             when 'purchase' then 3 else 4 end,
           x.title;
$$;

comment on function public.phase_blockers(uuid) is
  '阶段标记完成前的拦路项：整改 > 验收/前置 > 采购 > 归属待定';

grant execute on function public.phase_blockers(uuid) to anon, authenticated;

-- ============================================================
-- Renova 0019：明细批量导入改为「先清空再导入」（需求29）
--
-- 为什么必须做成一个 RPC：
--   前端分两步（delete + 分批 insert）没有事务保护，插入失败时明细已被清空，
--   用户看到的是"账没了"。收进一个函数 = 单条语句 = 单事务，
--   任何一行写入失败，前面的 delete 自动回滚。
--
-- 两个必须顺手解决的连带问题：
-- 1) expenses.material_id 是 on delete set null。清空明细会把支出流水与明细
--    的关联全部打断，导入后每条明细的"实际支出"都显示 0，用户会以为钱没了。
--    所以导入前按业务键（阶段 + 名称）记下旧关联，导入后自动接回同名新行；
--    只有该键在旧、新两侧都唯一时才接，避免把支出挂到重复项上。
-- 2) log_activity 是逐行触发器。清 300 条 + 写 300 条 = 600 条动态，项目动态
--    会被刷爆。这里不改触发器，而是利用 transaction_timestamp() 在本事务内
--    固定不变这一点，精确删掉本次产生的逐行日志，只留一条汇总。
--    （只删本事务的行，不可能误伤别人的日志。）
-- ============================================================

create or replace function public.import_materials(
  p_project uuid,
  p_rows    jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_links jsonb;
  v_deleted   integer;
  v_inserted  integer;
  v_relinked  integer;
  v_actor     uuid := (select auth.uid());
  v_bad       integer;
  v_bad_name  text;
begin
  -- ---------- 权限：函数是 security definer，必须自己把关 ----------
  if v_actor is null then
    raise exception 'RENOVA_FORBIDDEN' using errcode = '42501';
  end if;
  if not public.can_edit(p_project) then
    raise exception 'RENOVA_FORBIDDEN' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'RENOVA_BAD_ROWS' using hint = '导入数据格式不正确';
  end if;

  -- ---------- 1) 记下"支出 -> 明细"的业务键，供导入后重接 ----------
  -- 只保留 (阶段,名称) 唯一的可安全重接项
  select coalesce(jsonb_agg(jsonb_build_object(
           'eid', e.id, 'pid', m.phase_id, 'nm', m.name)), '[]'::jsonb)
  into v_old_links
  from public.expenses e
  join public.materials m on m.id = e.material_id
  where e.project_id = p_project
    -- 旧库里同名不止一条就不接，避免把支出挂到随机一条上
    and (select count(*) from public.materials m2
         where m2.project_id = p_project
           and m2.phase_id = m.phase_id and m2.name = m.name) = 1;

  -- ---------- 2) 清空本项目明细 ----------
  delete from public.materials where project_id = p_project;
  get diagnostics v_deleted = row_count;

  -- ---------- 3) 写入新明细（阶段名/类别名在库里解析成 id） ----------
  insert into public.materials (
    project_id, phase_id, name, space, category_id, brand_model, spec,
    quantity, unit, unit_price, budget_amount, procurement_type, procurement_status,
    supplier, lead_time, order_deadline, order_date, arrival_date, install_date,
    counts_in_budget, is_active, notes, sort_order
  )
  select
    p_project,
    ph.id,
    x.name,
    nullif(btrim(coalesce(x.space, '')), ''),
    cat.id,
    nullif(btrim(coalesce(x.brand_model, '')), ''),
    nullif(btrim(coalesce(x.spec, '')), ''),
    x.quantity,
    nullif(btrim(coalesce(x.unit, '')), ''),
    x.unit_price,
    coalesce(x.budget_amount, 0),
    coalesce(nullif(x.procurement_type, ''), 'pending')::public.procurement_type,
    coalesce(nullif(x.procurement_status, ''), 'to_select')::public.procurement_status,
    nullif(btrim(coalesce(x.supplier, '')), ''),
    nullif(btrim(coalesce(x.lead_time, '')), ''),
    nullif(x.order_deadline, '')::date,
    nullif(x.order_date, '')::date,
    nullif(x.arrival_date, '')::date,
    nullif(x.install_date, '')::date,
    coalesce(x.counts_in_budget, true),
    coalesce(x.is_active, true),
    nullif(btrim(coalesce(x.notes, '')), ''),
    coalesce(x.sort_order, 0)
  from jsonb_to_recordset(p_rows) as x(
    phase_name            text,
    name                  text,
    space                 text,
    category_name         text,
    brand_model           text,
    spec                  text,
    quantity              numeric,
    unit                  text,
    unit_price            numeric,
    budget_amount         numeric,
    procurement_type      text,
    procurement_status    text,
    supplier              text,
    lead_time             text,
    order_deadline        text,
    order_date            text,
    arrival_date          text,
    install_date          text,
    counts_in_budget      boolean,
    is_active             boolean,
    notes                 text,
    sort_order            integer
  )
  -- inner join：阶段名对不上就整批失败，而不是悄悄写进一条没有阶段的明细
  join public.phases ph on ph.project_id = p_project and ph.name = x.phase_name
  left join public.categories cat on cat.name = x.category_name
    and (cat.project_id is null or cat.project_id = p_project);

  get diagnostics v_inserted = row_count;

  -- 行数对不上 = 有行的阶段名/类别名在库里找不到。回滚并点名是哪一行。
  if v_inserted <> jsonb_array_length(p_rows) then
    select min(q.ord), (select q2.nm from (
        select ordinality as ord, (value->>'name') as nm
        from jsonb_array_elements(p_rows) with ordinality) q2
        where q2.ord = (
          select min(q3.ord) from (
            select ordinality as ord,
                   (value->>'phase_name') as pn,
                   (value->>'category_name') as cn
            from jsonb_array_elements(p_rows) with ordinality) q3
            where not exists (select 1 from public.phases p
                              where p.project_id = p_project and p.name = q3.pn)
               or (q3.cn is not null and q3.cn <> '' and not exists (
                    select 1 from public.categories c
                    where c.name = q3.cn and (c.project_id is null or c.project_id = p_project)))
        ))
    into v_bad, v_bad_name
    from (
      select ordinality as ord,
             (value->>'phase_name') as pn,
             (value->>'category_name') as cn
      from jsonb_array_elements(p_rows) with ordinality
    ) q
    where not exists (select 1 from public.phases p
                      where p.project_id = p_project and p.name = q.pn)
       or (q.cn is not null and q.cn <> '' and not exists (
            select 1 from public.categories c
            where c.name = q.cn and (c.project_id is null or c.project_id = p_project)));

    raise exception 'RENOVA_IMPORT_UNMAPPED:%:%', coalesce(v_bad, 0), coalesce(v_bad_name, '未知')
      using hint = '阶段或类别在项目中不存在，请改用下拉里的现有值，或先创建它';
  end if;

  -- ---------- 4) 重接支出关联 ----------
  with lk as (
    select (l->>'eid')::uuid as expense_id,
           (l->>'pid')::uuid as phase_id,
           l->>'nm'          as mname
    from jsonb_array_elements(v_old_links) l
  ),
  uniq as (
    -- 新库里同名不止一条时同样不接
    select m.id, m.phase_id, m.name
    from public.materials m
    where m.project_id = p_project
      and (select count(*) from public.materials x
           where x.project_id = p_project
             and x.phase_id = m.phase_id and x.name = m.name) = 1
  )
  update public.expenses e
  set material_id = u.id
  from lk
  join uniq u on u.phase_id = lk.phase_id and u.name = lk.mname
  where e.id = lk.expense_id
    and e.project_id = p_project
    and e.material_id is null;

  get diagnostics v_relinked = row_count;

  -- ---------- 5) 逐行日志换成一条汇总 ----------
  -- 本事务内的逐行日志全部作废：一次 RPC = 一个事务，所以这个时间点上的
  -- 日志只可能来自本次导入（含删明细、写明细、重接支出三类），
  -- 其中"修改支出"是重接带出来的，金额没变却会显示成改过钱，留着只会误导。
  delete from public.activity_logs
  where project_id = p_project
    -- transaction_timestamp() 在本事务内固定，不会误删别人的日志
    and created_at = transaction_timestamp();

  insert into public.activity_logs (project_id, actor_id, action, entity_type, entity_id, summary)
  select p_project, v_actor, 'import', 'materials', null,
         coalesce(nullif(pf.display_name, ''), '成员')
         || ' 批量导入明细：清空 ' || v_deleted || ' 条，写入 ' || v_inserted || ' 条'
         || case when v_relinked > 0 then '，重接支出 ' || v_relinked || ' 笔' else '' end
  from public.profiles pf where pf.id = v_actor;

  return jsonb_build_object(
    'deleted', v_deleted, 'inserted', v_inserted, 'relinked', v_relinked);
end; $$;

comment on function public.import_materials(uuid, jsonb) is
  '明细批量导入（替换式）：同一事务内清空本项目明细再写入，失败整体回滚；自动重接支出关联';

-- 表属主是 postgres，函数也是；RLS 由函数内的 can_edit 把关
revoke all on function public.import_materials(uuid, jsonb) from public;
grant execute on function public.import_materials(uuid, jsonb) to authenticated;

-- =====================================================================
-- Renova · seed.sql（系统模板 + 系统类别，幂等可重复执行）
-- =====================================================================
-- =====================================================================
-- Renova · seed.sql（系统模板 + 系统类别，幂等可重复执行）
-- 模板 UUID 固定，on conflict 跳过;本地/云端均可执行
-- =====================================================================

-- ---------- 系统类别（project_id = null） ----------
insert into public.categories (id, project_id, name, kind, sort_order, guidance) values
  ('b0000000-0000-4000-8000-000000000001', null, '建材',     'material',  10, '关注规格、批次色差、吸水率、损耗率和补货周期；同批号一次买足，避免二次补货色差。'),
  ('b0000000-0000-4000-8000-000000000002', null, '主材',     'material',  20, '主材先看环保等级与耐磨性，再问安装辅料是否另算、损耗怎么计。'),
  ('b0000000-0000-4000-8000-000000000003', null, '辅料',     'material',  30, '辅料最容易被动加价：防水、腻子、胶水认准型号和环保认证，用量按面积核。'),
  ('b0000000-0000-4000-8000-000000000004', null, '家具',     'material',  40, '家具先量电梯和门洞尺寸，再问板材等级、五金品牌、送货安装是否另收费。'),
  ('b0000000-0000-4000-8000-000000000005', null, '家电',     'material',  50, '家电先锁定尺寸、功率、散热和水电条件，再比价与售后；嵌入式必须在水电前定型号。'),
  ('b0000000-0000-4000-8000-000000000006', null, '软装',     'material',  60, '软装等硬装完再买，先量实际尺寸；布艺看遮光和缩水，灯具看色温与显色指数。'),
  ('b0000000-0000-4000-8000-000000000007', null, '五金',     'material',  70, '五金别省：合页、滑轨、地漏、角阀决定日常手感，看材质和品牌质保。'),
  ('b0000000-0000-4000-8000-000000000008', null, '智能设备', 'material',  80, '智能设备先确认网络方案（有线回程还是纯无线）和零火/单火，再定品牌生态。'),
  ('b0000000-0000-4000-8000-000000000010', null, '人工费',   'expense',   90, '人工按阶段结算并留 3%-5% 尾款到验收后付；增项必须事前书面确认单价。'),
  ('b0000000-0000-4000-8000-000000000011', null, '设计费',   'expense',  100, '问清含几张施工图、几次现场交底、改图是否另收费。'),
  ('b0000000-0000-4000-8000-000000000012', null, '拆改清运', 'expense',  110, '按车计价要先确认是否含上楼、装袋和小区管理费。'),
  ('b0000000-0000-4000-8000-000000000013', null, '管理费',   'expense',  120, '半包/全包的管理费、杂费比例写进合同，避免后期加项。'),
  ('b0000000-0000-4000-8000-000000000014', null, '其他',     'both',     130, null)
on conflict (id) do nothing;

-- ---------- 系统阶段模板 ----------
insert into public.phase_templates (id, name, description, is_system, default_duration_days, default_weight, sort_order) values
  ('a0000000-0000-4000-8000-000000000001','拆改改造','墙体拆除、新建、铲墙皮、门窗改动与垃圾清运',true,7,5,10),
  ('a0000000-0000-4000-8000-000000000002','水电改造','给排水、强弱电点位改造，是隐蔽工程的重中之重',true,15,20,20),
  ('a0000000-0000-4000-8000-000000000003','泥瓦工程','防水、贴砖、找平，工期最长、最考验手艺',true,25,20,30),
  ('a0000000-0000-4000-8000-000000000004','木工工程','吊顶、现场柜体、背景墙造型',true,15,15,40),
  ('a0000000-0000-4000-8000-000000000005','油漆工程','墙面找平、乳胶漆/壁纸基层',true,15,15,50),
  ('a0000000-0000-4000-8000-000000000006','主材安装','橱柜、门、地板、洁具、灯具、开关面板等集中安装',true,15,20,60),
  ('a0000000-0000-4000-8000-000000000007','收尾验收','开荒保洁、整体验收、整改闭环与尾款交接',true,7,5,80),
  -- 软装家电：新增在第 8 个 id 上，排在主材安装之后、收尾验收之前（sort_order 65）。
  -- 不复用/改动已有 id，否则云端旧行会与新行并存。
  ('a0000000-0000-4000-8000-000000000008','软装家电','家具、窗帘、灯具、床垫与家电进场安装调试',true,10,10,65)
on conflict (id) do update
  set name = excluded.name,
      description = excluded.description,
      default_duration_days = excluded.default_duration_days,
      default_weight = excluded.default_weight,
      sort_order = excluded.sort_order;

-- ---------- 模板明细项 ----------
insert into public.phase_template_items (template_id, type, title, detail, required, sort_order) values
-- 拆改
 ('a0000000-0000-4000-8000-000000000001','precondition','确认承重墙位置','结构图纸与物业确认，承重墙、配重墙、梁柱一律不可拆',true,1),
 ('a0000000-0000-4000-8000-000000000001','precondition','物业办理装修许可','含施工人员登记、电梯使用、垃圾清运点确认',true,2),
 ('a0000000-0000-4000-8000-000000000001','notice','水电气表底数拍照留档','避免后续计费纠纷',true,3),
 ('a0000000-0000-4000-8000-000000000001','risk','下水管/地漏做临时封堵','拆改扬尘大，水泥块掉入极易堵塞',true,4),
 ('a0000000-0000-4000-8000-000000000001','key_point','新建墙体挂钢丝网后抹灰','新旧墙交接处开裂的主要预防手段',false,5),
 ('a0000000-0000-4000-8000-000000000001','acceptance','拆除范围与图纸一致，无结构损伤',null,true,6),
 ('a0000000-0000-4000-8000-000000000001','acceptance','垃圾清运完毕、现场扫净',null,true,7),
-- 水电
 ('a0000000-0000-4000-8000-000000000002','precondition','拆改完成并清运垃圾','水电开槽需在墙体结构确定后进行',true,1),
 ('a0000000-0000-4000-8000-000000000002','key_point','确认大功率电器回路','厨房、卫生间、空调、烤箱独立回路，4 平方线起步',true,2),
 ('a0000000-0000-4000-8000-000000000002','key_point','确认冰箱/洗碗机/净水器/路由器点位','冰箱建议单独回路，出远门不断电',true,3),
 ('a0000000-0000-4000-8000-000000000002','key_point','开关插座高度与家具布局核对','床头、沙发两侧、餐桌边常被家具挡住',true,4),
 ('a0000000-0000-4000-8000-000000000002','notice','全屋水管走顶不走地','漏水易发现、维修成本低',false,5),
 ('a0000000-0000-4000-8000-000000000002','risk','拍照留存水电走向图','贴砖后无法再看到线管位置',true,6),
 ('a0000000-0000-4000-8000-000000000002','acceptance','水管打压测试 0.8MPa 保压 30 分钟无掉压',null,true,7),
 ('a0000000-0000-4000-8000-000000000002','acceptance','电路绝缘摇测合格、回路标识清楚',null,true,8),
-- 泥瓦
 ('a0000000-0000-4000-8000-000000000003','precondition','瓷砖/地漏/挡水条到货','贴砖当天材料必须就位',true,1),
 ('a0000000-0000-4000-8000-000000000003','key_point','卫生间防水：墙刚地柔，淋浴区墙面高 1.8m','两遍涂刷成十字交叉',true,2),
 ('a0000000-0000-4000-8000-000000000003','acceptance','闭水试验 48 小时楼下无渗漏',null,true,3),
 ('a0000000-0000-4000-8000-000000000003','key_point','地漏处为全场最低点，泼水测试排水顺畅',null,true,4),
 ('a0000000-0000-4000-8000-000000000003','notice','瓷砖提前浸泡（吸水率高的）','干砖上墙易空鼓脱落',true,5),
 ('a0000000-0000-4000-8000-000000000003','risk','阳角护角条或 45° 拼角工艺提前约定','影响造价和观感',false,6),
 ('a0000000-0000-4000-8000-000000000003','acceptance','空鼓率单块 <15%、整体 <5%，用空鼓锤逐块检查',null,true,7),
-- 木工
 ('a0000000-0000-4000-8000-000000000004','precondition','吊顶内设备（中央空调/新风/投影仪）确定型号','吊顶层高要留给设备',true,1),
 ('a0000000-0000-4000-8000-000000000004','key_point','石膏板吊顶转角用整板 7 字切割','直拼接缝必然开裂',true,2),
 ('a0000000-0000-4000-8000-000000000004','notice','吊顶内预留检修口','中央空调、管道井必留',true,3),
 ('a0000000-0000-4000-8000-000000000004','risk','现场打柜 vs 定制柜成本对比再决策','板材+人工+五金经常不比定制便宜',false,4),
 ('a0000000-0000-4000-8000-000000000004','acceptance','吊顶水平、造型对称，自攻螺丝防锈处理',null,true,5),
-- 油漆
 ('a0000000-0000-4000-8000-000000000005','precondition','木工完成、门窗套保护到位','成品保护做不好，返工擦不完',true,1),
 ('a0000000-0000-4000-8000-000000000005','key_point','一底两面：腻子干透再打磨，打磨除尘再刷漆','工期赶不得',true,2),
 ('a0000000-0000-4000-8000-000000000005','notice','阴角弹线、阳角护角找直','灯光一打全露馅的地方',true,3),
 ('a0000000-0000-4000-8000-000000000005','acceptance','侧光检查无明显波浪、刷痕、掉粉',null,true,4),
-- 主材安装
 ('a0000000-0000-4000-8000-000000000006','precondition','橱柜复尺在贴砖后进行','初尺和复尺是两个概念',true,1),
 ('a0000000-0000-4000-8000-000000000006','key_point','安装顺序：先脏后净——地板前木门框、洁具灯具最后','顺序错了全是划痕',true,2),
 ('a0000000-0000-4000-8000-000000000006','notice','燃气热水器/壁挂炉需提前留孔位','外墙打孔物业有规定时间',true,3),
 ('a0000000-0000-4000-8000-000000000006','risk','所有主材到货当场开箱验破损','签收后再找商家就难了',true,4),
 ('a0000000-0000-4000-8000-000000000006','acceptance','柜门缝隙均匀、抽屉顺滑、台面无渗色',null,true,5),
-- 收尾验收（007 保持原有内容不动，只把 sort_order 让给软装家电排前面）
 ('a0000000-0000-4000-8000-000000000007','precondition','开荒保洁完成再进家具','否则家具二次污染',true,1),
 ('a0000000-0000-4000-8000-000000000007','key_point','全屋通电试灯、通水试排水、空调试运行',null,true,2),
 ('a0000000-0000-4000-8000-000000000007','notice','门窗密封条、五金件逐一试开关',null,true,3),
 ('a0000000-0000-4000-8000-000000000007','risk','留 3%-5% 尾款验收后支付','整改话语权',true,4),
 ('a0000000-0000-4000-8000-000000000007','acceptance','整改清单全部闭环，合同质保交接',null,true,5),
-- 软装家电（新增 008）
 ('a0000000-0000-4000-8000-000000000008','precondition','硬装完成并初步保洁后再进场','否则家具二次污染、尺寸也量不准',true,1),
 ('a0000000-0000-4000-8000-000000000008','key_point','按水电阶段预留点位复核家电尺寸','嵌入式冰箱/洗碗机/蒸烤箱要看散热、门洞与插座位置',true,2),
 ('a0000000-0000-4000-8000-000000000008','notice','窗帘看遮光与缩水率，沙发量电梯与入户门','大件进不了门是最常见的翻车',true,3),
 ('a0000000-0000-4000-8000-000000000008','risk','家电逐台通电验机后再签收','外观损伤与功能故障当场提出，签收后难追责',true,4),
 ('a0000000-0000-4000-8000-000000000008','key_point','智能设备统一配网并固化场景','网关位置、零火/单火、设备命名一次理清',false,5),
 ('a0000000-0000-4000-8000-000000000008','acceptance','家具无磕碰、家电全部试运行、窗帘开合顺滑',null,true,6)
on conflict (template_id, type, title) do nothing;

-- 模板的工作范围说明存于 description 字段;阶段级 scope 在创建项目实例后可编辑

-- =====================================================================
-- 初始化自检
-- 期望 public_policies=47  storage_policies=4  system_templates=7
--       system_categories=13  category_guidance=8  site_logs_table=1
-- 若 storage_policies=0，说明当前身份无权在 storage.objects 上建策略：
--   云端用 postgres 即可；本地自托管栈必须用 supabase_admin（详见 0006 注释）。
-- =====================================================================
select
  (select count(*) from pg_policies where schemaname='public') as public_policies,
  (select count(*) from pg_policies where schemaname='storage' and policyname like 'renova%') as storage_policies,
  (select count(*) from public.phase_templates where is_system) as system_templates,
  (select count(*) from public.categories where project_id is null) as system_categories,
  (select count(*) from public.categories where guidance is not null) as category_guidance,
  (select count(*) from information_schema.tables where table_name='site_logs') as site_logs_table;
