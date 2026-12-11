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
