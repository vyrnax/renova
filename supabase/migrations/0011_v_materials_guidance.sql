-- =====================================================================
-- Renova · 0011_v_materials_guidance.sql
-- v_materials 透出所属品类的选购要点，明细抽屉里就地提示
-- =====================================================================
drop view if exists public.v_materials;

create or replace view public.v_materials
with (security_invoker = on) as
select
  m.*,
  coalesce(e.actual_amount, 0) as actual_amount,
  (m.budget_amount - coalesce(e.actual_amount, 0)) as budget_diff,
  (m.counts_in_budget and coalesce(e.actual_amount, 0) > m.budget_amount) as is_over_budget,
  ( m.order_deadline is not null
    and m.order_deadline < (current_date at time zone 'Asia/Shanghai')::date
    and m.procurement_status in ('to_select','selected')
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
