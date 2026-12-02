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