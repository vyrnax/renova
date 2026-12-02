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