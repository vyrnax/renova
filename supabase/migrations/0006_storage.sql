-- =====================================================================
-- Renova · 0006_storage.sql
-- 私有桶 project-files + 基于对象路径首段（project_id）的 RLS
-- 路径约定：{project_id}/{phase_id|general}/{uuid}.{ext}
-- 关键：策略直接建在 storage.objects 上（postgres 已被授权），不再 SET ROLE，
--       避免非超户环境下整块被 exception 静默跳过。
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-files', 'project-files', false,
        10485760,  -- 单文件上限 10MB（前端压缩后一般 <800KB）
        array['image/jpeg','image/png','image/webp','image/heic',
              'application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

-- 从对象路径首段解析 project_id;非法 uuid 时 cast 报错 -> 策略按拒绝处理
create or replace function public.bucket_project_id(p_path text)
returns uuid
language sql immutable
set search_path = ''
as $$
  select (storage.foldername(p_path))[1]::uuid;
$$;
comment on function public.bucket_project_id(text) is '从 Storage 对象路径首段解析 project_id';
grant execute on function public.bucket_project_id(text) to anon, authenticated, service_role;

-- 为什么不再 SET ROLE supabase_storage_admin：
--   旧写法把它包在 do $$ ... exception when others ... raise notice $$ 里，
--   一旦 SET ROLE 被拒，异常会连带跳过下面 4 条策略且只发 notice（不报错），
--   表现为 storage_policies=0 却"迁移成功"，极难发现。
-- 执行本文件所需的身份（实测）：
--   云端托管：postgres（非超户，但可在 storage.objects 上建策略）——可直接跑
--   本地自托管：必须 supabase_admin；postgres 虽非超户且对 schema public 无权限，
--              策略表达式引用 public.can_view/can_edit 会报
--              permission denied for schema public（init_db_local.py 已优先 supabase_admin）
-- storage.objects 的 RLS 在 Supabase 默认已启用，无需（也无权）再 ALTER。
drop policy if exists "renova_files_select" on storage.objects;
create policy "renova_files_select" on storage.objects for select
  to authenticated
  using ( bucket_id = 'project-files'
          and public.can_view(public.bucket_project_id(name)) );

drop policy if exists "renova_files_insert" on storage.objects;
create policy "renova_files_insert" on storage.objects for insert
  to authenticated
  with check ( bucket_id = 'project-files'
          and public.can_edit(public.bucket_project_id(name)) );

drop policy if exists "renova_files_update" on storage.objects;
create policy "renova_files_update" on storage.objects for update
  to authenticated
  using  ( bucket_id = 'project-files'
          and public.can_edit(public.bucket_project_id(name)) )
  with check ( bucket_id = 'project-files'
          and public.can_edit(public.bucket_project_id(name)) );

drop policy if exists "renova_files_delete" on storage.objects;
create policy "renova_files_delete" on storage.objects for delete
  to authenticated
  using ( bucket_id = 'project-files'
          and public.can_edit(public.bucket_project_id(name)) );
