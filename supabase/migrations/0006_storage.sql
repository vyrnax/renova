-- =====================================================================
-- Renova · 0006_storage.sql
-- 私有桶 project-files + 基于对象路径首段（project_id）的 RLS
-- 路径约定：{project_id}/{phase_id|general}/{uuid}.{ext}
-- 关键：storage.objects 属主是 supabase_storage_admin，SQL Editor 以
--       云端托管用 postgres(超户)、本地自托管栈用 supabase_admin(超户)运行才可 SET ROLE 成功;)r
--       失败仅发 notice 不中断（此时需以超户重跑本文件）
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

-- RLS 在 Supabase 默认已对 storage.objects 启用，无需（也无权）再 ALTER
do $$
begin
  begin
    execute 'set role supabase_storage_admin';
    execute 'alter table storage.objects enable row level security';
    execute $p$ drop policy if exists "renova_files_select" on storage.objects $p$;
    execute $p$
      create policy "renova_files_select" on storage.objects for select
        to authenticated
        using ( bucket_id = 'project-files'
                and public.can_view(public.bucket_project_id(name)) )
    $p$;
    execute $p$ drop policy if exists "renova_files_insert" on storage.objects $p$;
    execute $p$
      create policy "renova_files_insert" on storage.objects for insert
        to authenticated
        with check ( bucket_id = 'project-files'
                and public.can_edit(public.bucket_project_id(name)) )
    $p$;
    execute $p$ drop policy if exists "renova_files_update" on storage.objects $p$;
    execute $p$
      create policy "renova_files_update" on storage.objects for update
        to authenticated
        using  ( bucket_id = 'project-files'
                and public.can_edit(public.bucket_project_id(name)) )
        with check ( bucket_id = 'project-files'
                and public.can_edit(public.bucket_project_id(name)) )
    $p$;
    execute $p$ drop policy if exists "renova_files_delete" on storage.objects $p$;
    execute $p$
      create policy "renova_files_delete" on storage.objects for delete
        to authenticated
        using ( bucket_id = 'project-files'
                and public.can_edit(public.bucket_project_id(name)) )
    $p$;
    execute 'reset role';
  exception when others then
    -- 子事务回滚会自动恢复角色;这里仅提示
    execute 'reset role';
    raise notice 'RENOVA-STORAGE-POLICY-SKIP: %', sqlerrm;
  end;
end $$;
