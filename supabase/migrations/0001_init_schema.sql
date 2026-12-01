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

