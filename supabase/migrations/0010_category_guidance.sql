-- =====================================================================
-- Renova · 0010_category_guidance.sql
-- 品类选购要点：筑记的经验挂在"品类"上（瓷砖看批次色差、橱柜看封边计价），
-- 而不是挂在阶段上。用户选完类别，要点就地出现，符合挑东西时的思维顺序。
-- 本文件只改结构；要点文案属种子数据，写在 seed.sql。
-- =====================================================================

do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='categories' and column_name='guidance') then
    alter table public.categories add column guidance text;
  end if;
end $$;

comment on column public.categories.guidance is '选购要点：这个品类该比什么、注意什么';
