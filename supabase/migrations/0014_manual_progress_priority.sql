-- =====================================================================
-- Renova · 0014_manual_progress_priority.sql
--
-- 修复 calc_phase_progress 的分支顺序。
-- 原实现把 `status = 'not_started' -> 0` 放在 `progress_source = 'manual'` 之前，
-- 于是"未开始"的阶段无论用户填多少手动进度都恒为 0%：阶段详情的
-- 「手动进度（%）」输入框写了、保存了、页面刷新了，数字却一动不动，
-- 看起来像"前端缓存没更新"，实际是数据库算进度时把这一分支短路了。
--
-- 新顺序：
--   completed -> 100（完成了就是 100，手动值不该覆盖它）
--   manual    -> 用手动值（用户显式设定，优先于状态短路与日期推算）
--   not_started -> 0
--   其余按日期与工期推算
--
-- 只影响 progress_source='manual' 的行；默认值是 'auto'，
-- 所以历史数据与既有行为不变。
-- =====================================================================

create or replace function public.calc_phase_progress(
  p_status   public.phase_status,
  p_source   public.progress_source,
  p_manual   integer,
  p_start    date,
  p_duration integer,
  p_mode     public.progress_mode,
  p_today    date
)
returns integer
language sql immutable
set search_path = ''
as $$
  select case
    when p_status = 'completed' then 100
    when p_source = 'manual'    then greatest(0, least(100, coalesce(p_manual, 0)))
    when p_status = 'not_started' then 0
    when p_start is null then 0
    when p_duration is null or p_duration <= 0 then 0
    else greatest(0, least(100, round(
      ( (p_today - p_start)
        + case when p_mode = 'include_start_day' then 1 else 0 end
      )::numeric * 100 / p_duration)))
  end;
$$;

comment on function public.calc_phase_progress(
  public.phase_status, public.progress_source, integer, date, integer, public.progress_mode, date
) is '阶段进度：completed=100 > 手动值 > 未开始=0 > 按开工日与工期推算';
