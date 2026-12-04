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
