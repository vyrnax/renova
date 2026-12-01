-- =====================================================================
-- Renova · 0006_storage.sql
-- 私有桶 project-files + 基于对象路径首段（project_id）的 RLS
-- 路径约定：{project_id}/{phase_id|general}/{uuid}.{ext}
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

alter table storage.objects enable row level security;

drop policy if exists "renova_files_select" on storage.objects;
create policy "renova_files_select" on storage.objects for select
  to authenticated
  using ( bucket_id = 'project-files'
          and (storage.foldername(name))[1] is not null
          and public.can_view(((storage.foldername(name))[1])::uuid) );

drop policy if exists "renova_files_insert" on storage.objects;
create policy "renova_files_insert" on storage.objects for insert
  to authenticated
  with check ( bucket_id = 'project-files'
          and public.can_edit(((storage.foldername(name))[1])::uuid) );

drop policy if exists "renova_files_update" on storage.objects;
create policy "renova_files_update" on storage.objects for update
  to authenticated
  using  ( bucket_id = 'project-files'
          and public.can_edit(((storage.foldername(name))[1])::uuid) )
  with check ( bucket_id = 'project-files'
          and public.can_edit(((storage.foldername(name))[1])::uuid) );

drop policy if exists "renova_files_delete" on storage.objects;
create policy "renova_files_delete" on storage.objects for delete
  to authenticated
  using ( bucket_id = 'project-files'
          and public.can_edit(((storage.foldername(name))[1])::uuid) );

