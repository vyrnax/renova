-- =====================================================================
-- Renova · 0005_triggers.sql
-- ① 注册后建 profiles + 回填 project_members.user_id
-- ② updated_at 自动维护
-- ③ activity_logs 中文摘要
-- ④ 子表 project_id 与父行一致性校验
-- =====================================================================

-- ---------- ① auth.users INSERT ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
             split_part(coalesce(new.email, ''), '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;

  -- 邮箱预授权回填：此前被邀请但未注册的成员行，现在"落地"
  update public.project_members
     set user_id = new.id,
         joined_at = coalesce(joined_at, now())
   where user_id is null
     and lower(user_email) = lower(coalesce(new.email, ''));

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 邮箱变更时同样回填（用户可能先注册后改邮箱）
create or replace function public.handle_user_email_updated()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.project_members
       set user_id = new.id,
           joined_at = coalesce(joined_at, now())
     where user_id is null
       and lower(user_email) = lower(new.email);
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.handle_user_email_updated();

-- ---------- ② updated_at ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','projects','phases','phase_checklist_items',
    'materials','expenses','phase_templates']
  loop
    execute format('drop trigger if exists trg_touch_%1$s on public.%1$I', t);
    execute format(
      'create trigger trg_touch_%1$s before update on public.%1$I
         for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ---------- ④ 子表 project_id 一致性 ----------
create or replace function public.ensure_phase_project_match()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare v_pid uuid;
begin
  select project_id into v_pid from public.phases where id = new.phase_id;
  if v_pid is null then
    raise exception 'RENOVA_PHASE_NOT_FOUND';
  end if;
  if new.project_id is null then new.project_id := v_pid;
  elsif new.project_id <> v_pid then
    raise exception 'RENOVA_PROJECT_MISMATCH';
  end if;
  return new;
end; $$;

drop trigger if exists trg_ensure_phase_project on public.materials;
create trigger trg_ensure_phase_project
  before insert or update on public.materials
  for each row execute function public.ensure_phase_project_match();

drop trigger if exists trg_ensure_phase_project_ck on public.phase_checklist_items;
create trigger trg_ensure_phase_project_ck
  before insert or update on public.phase_checklist_items
  for each row execute function public.ensure_phase_project_match();

-- expenses：project_id 由 phase / material 推导或校验（两者至多其一）
create or replace function public.ensure_expense_project_match()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare v_pid uuid;
begin
  if new.material_id is not null then
    select project_id into v_pid from public.materials where id = new.material_id;
    if new.project_id is null then new.project_id := v_pid;
    elsif new.project_id <> v_pid then raise exception 'RENOVA_PROJECT_MISMATCH'; end if;
    if new.phase_id is null then
      select phase_id into new.phase_id from public.materials where id = new.material_id;
    end if;
  elsif new.phase_id is not null then
    select project_id into v_pid from public.phases where id = new.phase_id;
    if new.project_id is null then new.project_id := v_pid;
    elsif new.project_id <> v_pid then raise exception 'RENOVA_PROJECT_MISMATCH'; end if;
  end if;
  if new.project_id is null then
    raise exception 'RENOVA_PROJECT_REQUIRED';
  end if;
  return new;
end; $$;

drop trigger if exists trg_ensure_expense_project on public.expenses;
create trigger trg_ensure_expense_project
  before insert or update on public.expenses
  for each row execute function public.ensure_expense_project_match();

-- project_files：同理
create or replace function public.ensure_file_project_match()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare v_pid uuid;
begin
  if new.phase_id is not null then
    select project_id into v_pid from public.phases where id = new.phase_id;
    if new.project_id is null then new.project_id := v_pid;
    elsif new.project_id <> v_pid then raise exception 'RENOVA_PROJECT_MISMATCH'; end if;
  end if;
  if new.project_id is null then raise exception 'RENOVA_PROJECT_REQUIRED'; end if;
  return new;
end; $$;

drop trigger if exists trg_ensure_file_project on public.project_files;
create trigger trg_ensure_file_project
  before insert or update on public.project_files
  for each row execute function public.ensure_file_project_match();

-- 枚举 code -> 中文（日志摘要用）
create or replace function public.phase_status_cn(public.phase_status)
returns text language sql immutable as $$
  select case $1
    when 'not_started' then '未开始' when 'in_progress' then '进行中'
    when 'paused' then '暂停' when 'completed' then '已完成'
    when 'delayed' then '延期' end;
$$;
create or replace function public.procurement_status_cn(public.procurement_status)
returns text language sql immutable as $$
  select case $1
    when 'to_select' then '待选' when 'selected' then '已选' when 'ordered' then '已下单'
    when 'arrived' then '已到货' when 'installed' then '已安装' when 'cancelled' then '已取消' end;
$$;

-- ---------- ③ activity_logs（中文摘要） ----------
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
  -- 无操作者（迁移/种子/触发器内部）不记日志
  if v_actor is null then return coalesce(new, old); end if;

  v_pid := coalesce(new.project_id, old.project_id);

  select display_name into v_name from public.profiles where id = v_actor;
  v_name := coalesce(nullif(v_name, ''), '成员');

  case tg_op
    when 'INSERT' then
      case v_ent
        when 'materials'  then v_sum := v_name || ' 新增明细「' || new.name || '」';
        when 'expenses'   then v_sum := v_name || ' 记录支出「' || new.title || '」¥' || new.amount;
        when 'phases'     then v_sum := v_name || ' 新增阶段「' || new.name || '」';
        when 'project_files' then v_sum := v_name || ' 上传文件「' || new.file_name || '」';
        when 'project_members' then v_sum := v_name || ' 邀请成员 ' || new.user_email || '（' || new.role || '）';
        else v_sum := v_name || ' 新增了一条记录';
      end case;
    when 'UPDATE' then
      case v_ent
        when 'materials' then
          if new.procurement_status is distinct from old.procurement_status then
            v_sum := v_name || ' 将明细「' || new.name || '」的采购状态改为 ' || public.procurement_status_cn(new.procurement_status);
          elsif new.name is distinct from old.name then
            v_sum := v_name || ' 更新明细「' || coalesce(nullif(old.name,''),'') || '」为「' || new.name || '」';
          else v_sum := v_name || ' 更新明细「' || new.name || '」';
          end if;
        when 'expenses' then
          v_sum := v_name || ' 修改支出「' || new.title || '」为 ¥' || new.amount;
        when 'phases' then
          if new.status is distinct from old.status then
            v_sum := v_name || ' 将阶段「' || new.name || '」状态改为 ' || public.phase_status_cn(new.status);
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
        when 'project_members' then v_sum := v_name || ' 移除成员 ' || old.user_email;
        else v_sum := v_name || ' 删除了一条记录';
      end case;
  end case;

  if v_sum is not null and v_pid is not null then
    insert into public.activity_logs (project_id, actor_id, action, entity_type, entity_id, summary)
    values (v_pid, v_actor, lower(tg_op), v_ent,
            coalesce(new.id, old.id), v_sum);
  end if;

  return coalesce(new, old);
end; $$;

-- 活动日志表自身不能再挂此触发器（防递归）;且 owner 变更不记敏感日志
do $$
declare t text;
begin
  foreach t in array array[
    'phases','materials','expenses','phase_checklist_items',
    'project_files','project_members']
  loop
    execute format('drop trigger if exists trg_log_%1$s on public.%1$I', t);
    execute format(
      'create trigger trg_log_%1$s
         after insert or update or delete on public.%1$I
         for each row execute function public.log_activity()', t);
  end loop;
end $$;

