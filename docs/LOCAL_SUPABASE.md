# 本地 Supabase 自托管栈（当前开发环境）

## 连接信息

| 用途 | 地址 | 凭据 |
|---|---|---|
| 数据库（直连） | `127.0.0.1:54322` / db=`postgres` | `supabase_admin` / `postgres`（**超级用户，初始化必须用它**）<br>`postgres` / `postgres`（**非超户**，建不了 storage 策略） |
| HTTP 网关（前端用） | `http://127.0.0.1:54321` | apikey = 本地 demo anon key（见 `.env`） |
| REST / Auth / Storage | `/rest/v1` `/auth/v1` `/storage/v1` | 同 Kong 网关 |

前端配置在 `.env`；云端托管版配置备份在 `.env.cloud`（已 gitignore），切换时把内容覆盖到 `.env` 并重启 dev server。

## 初始化 / 重建数据库

```powershell
python scripts/init_db_local.py            # 空库首次执行
python scripts/init_db_local.py --reset    # 重置 public schema 后全量重建
```

脚本按序执行 `supabase/migrations/0001~0011` + `seed.sql`，最后跑 10 项自检。
期望结果：

```text
tables(public)=17  views=4  policies(public)=47  policies(storage)=4
functions=28  triggers(public)=23
system_templates=7  template_items=41  system_categories=13  buckets=1
```

> 云端托管版用 `supabase/bootstrap_all.sql`（Dashboard SQL Editor 整段粘贴）。
> 注意：云端与本地的 `postgres` 都**不是**超级用户，但云端 `postgres` 可以在
> `storage.objects` 上建策略、本地不行（对 schema public 无权限），
> 所以本地脚本必须优先用 `supabase_admin` 连接。详见 docs/REMOTE_SUPABASE.md。

## 已踩过的坑（勿重犯）

1. **RLS 策略不能回读自己所在的表**
   PostgREST 的 `Prefer: return=representation`（supabase-js 的 `.insert().select()`）会把 INSERT 包进 CTE。
   若 `projects` 的 SELECT 策略调用 `can_view → project_role` 且其中 `exists(select 1 from projects ...)`，
   同一语句快照看不到刚插入的行 → 新建项目被判无权限（42501）。
   **解法**：owner 判定用列比较 `owner_id = auth.uid()`，角色判定用只查成员表的 `member_role()`。
   同理 `owner_id` 不可变更改由触发器 `protect_project_owner()` 强制。

2. **本地 `postgres` 不是超级用户，0006 必须用 `supabase_admin` 跑**
   `storage.objects` 属主是 `supabase_storage_admin`，`postgres` 不在其成员里，
   且对 `schema public` 无权限，而策略表达式要调用 `public.can_view/can_edit`，
   所以本地用 `postgres` 跑 0006 会报 `permission denied for schema public`。
   旧写法先 `SET ROLE supabase_storage_admin` 再建策略，并把整块包在
   `exception when others then raise notice` 里 —— 一旦 SET ROLE 被拒，4 条策略
   会被连带跳过且只发 notice，表现为"迁移成功但 storage_policies=0"，极难发现。
   现已改为直接建策略（不再 SET ROLE），失败会真的报错中断。

3. **`supabase_storage_admin` 默认没有 public 使用权**
   Storage 策略表达式要调用 `public.can_view/can_edit/bucket_project_id`，
   必须先 `grant usage on schema public to supabase_storage_admin` + 函数 execute 权限（已写入 0007）。

4. **建表顺序**：`expenses.receipt_file_id` 外键指向 `project_files`，故 `project_files` 必须先建（0001 已调整）。

5. **`drop schema public cascade` 会连带删掉 storage 策略**（策略依赖 public 里的函数），
   所以重置后必须重跑 0006/0007 —— `init_db_local.py` 已自动处理。

6. **`do $$ ... exception when others then raise notice ... $$` 会静默吞掉失败**
   迁移里凡是关键 DDL（建策略、建视图）都不要包在这种"失败只发 notice"的块里，
   否则脚本全绿但对象缺失。要容错就显式判断并 `raise warning` + 事后自检。

7. **总进度算法必须单一入口**：`calc_project_progress(project_id)`，
   `v_projects` 与 `get_dashboard` 都调它。曾在 RPC 里重复实现导致它无视 `weight_mode` 设置。

## 预览与验证

- 无数据库预览 UI：`http://localhost:5199/p/<任意id>?mock=1`（仅 DEV 构建生效）
- 真实数据：注册即用（本地 Auth 默认免邮箱验证）
- 云端 Supabase 的 5432 在本机不可达（域名只有 AAAA 记录且本机无 IPv6），
  session pooler 需在 Dashboard 手动开启后才可用；这就是改用本地自托管栈的原因。

8. **PG17 起 `storage.objects` 不允许直接 SQL 删除**
   `storage.protect_delete` 触发器会报
   `Direct deletion from storage tables is not allowed. Use the Storage API instead.`
   清理对象必须走 `DELETE /storage/v1/object/<bucket>`（body 用 `{"prefixes": [...]}`），
   或走 supabase-js 的 `storage.remove([path])`（前端 `useDeleteFile` 已是正确写法）。
