-- =====================================================================
-- Renova · 0007_post_fixes.sql
-- 端到端验证暴露的问题修复：
-- ① storage_admin 缺 public 权限 -> Storage 策略无法创建
-- ② 被邀请成员若早已注册，user_id 不会回填（原逻辑只挂在 auth 插入上）
-- ③ 老用户缺 profiles 行（重置/早期未建触发器时）
-- ④ 清单项活动日志摘要过泛、金额带多余 .00
-- =====================================================================

-- ① 允许 storage 策略表达式调用 public 的权限函数
grant usage on schema public to supabase_storage_admin;
grant execute on function public.can_view(uuid)               to supabase_storage_admin;
grant execute on function public.can_edit(uuid)              to supabase_storage_admin;
grant execute on function public.bucket_project_id(text)     to supabase_storage_admin;

-- ② 插入成员时立即按邮箱解析 user_id（覆盖"对方早已注册"的情况）
create or replace function public.resolve_member_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.user_id is null and new.user_email is not null then
    select id into new.user_id from auth.users
     where lower(email) = new.user_email
     limit 1;
    if new.user_id is not null then
      new.joined_at = coalesce(new.joined_at, now());
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists trg_resolve_member_user on public.project_members;
create trigger trg_resolve_member_user
  before insert or update of user_email on public.project_members
  for each row execute function public.resolve_member_user();

-- ③ 为已存在但缺档案的用户补建 profiles（幂等）
insert into public.profiles (id, display_name)
select u.id, coalesce(nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''),
                      split_part(coalesce(u.email, ''), '@', 1))
  from auth.users u
 where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- 同时回填所有仍未解析的成员
update public.project_members pm
   set user_id = u.id,
       joined_at = coalesce(pm.joined_at, now())
  from auth.users u
 where pm.user_id is null
   and pm.user_email = lower(u.email);

-- ④ 活动日志：清单项摘要具体化 + 金额去掉多余小数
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
        when 'expenses'   then v_sum := v_name || ' 记录支出「' || new.title || '」¥' || trim_scale(new.amount);
        when 'phases'     then v_sum := v_name || ' 新增阶段「' || new.name || '」';
        when 'project_files' then v_sum := v_name || ' 上传文件「' || new.file_name || '」';
        when 'project_members' then v_sum := v_name || ' 邀请成员 ' || new.user_email || '（' || new.role || '）';
        when 'phase_checklist_items' then
          v_sum := v_name || ' 在「' || (select p.name from public.phases p where p.id = new.phase_id)
                   || '」新增' || case new.type
                       when 'acceptance' then '验收项' when 'precondition' then '前置条件'
                       when 'key_point' then '方案要点' when 'risk' then '风险提醒'
                       else '注意事项' end || '「' || new.title || '」';
        else v_sum := v_name || ' 新增了一条记录';
      end case;
    when 'UPDATE' then
      case v_ent
        when 'materials' then
          if new.procurement_status is distinct from old.procurement_status then
            v_sum := v_name || ' 将明细「' || new.name || '」的采购状态改为 '
                     || public.procurement_status_cn(new.procurement_status);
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
            v_sum := v_name || ' 将「' || new.title || '」标记为 ' ||
                     case new.status when 'done' then '已完成'
                                     when 'skipped' then '已跳过' else '未完成' end;
          else v_sum := v_name || ' 更新清单项「' || new.title || '」';
          end if;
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

-- ⑤ projects.owner_id 不可变更（转移所有权属二期功能）
create or replace function public.protect_project_owner()
returns trigger
language plpgsql
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'RENOVA_OWNER_IMMUTABLE';
  end if;
  return new;
end; $$;

drop trigger if exists trg_protect_project_owner on public.projects;
create trigger trg_protect_project_owner
  before update on public.projects
  for each row execute function public.protect_project_owner();
