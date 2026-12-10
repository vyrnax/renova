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
