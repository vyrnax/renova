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
