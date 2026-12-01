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
