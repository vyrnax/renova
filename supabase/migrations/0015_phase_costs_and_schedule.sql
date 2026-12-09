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
