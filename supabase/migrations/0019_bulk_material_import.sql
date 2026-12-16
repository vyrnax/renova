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
