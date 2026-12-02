# 线上 Supabase（nmwczpdyesrkzsgnarhp）连接方式与踩坑记录

实测时间：2026-12-02（修正 12-01 的错误结论）。结论：**可以直连，走会话池；
初始化也已在线上库完成**。

## 一、可用连接方式（按推荐顺序）

### 1. Postgres 直连（推荐，DDL/DML 都能做）

```text
主机  aws-1-ap-northeast-1.pooler.supabase.com
端口  5432            ← 会话模式（Session），支持 DDL / 事务 / SET
库名  postgres
用户  postgres.nmwczpdyesrkzsgnarhp
密码  <数据库密码>
SSL   require
```

```bash
psql "postgresql://postgres.nmwczpdyesrkzsgnarhp:<密码>@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require"
```

6543 是事务模式（Transaction），不支持会话态，只适合应用侧高并发短查询；
**跑迁移必须用 5432**。

> 主机名不能照抄文档里的 `aws-0-ap-southeast-1`。本项目实际是
> `aws-1-ap-northeast-1`，抄错会报 `tenant/user postgres.<ref> not found`，
> 看起来像"没开连接池"，其实是连到了别人的 Supavisor 集群。
> 权威取值：
> `GET https://api.supabase.com/v1/projects/<ref>/config/database/pooler` → `db_host`。

### 2. Management API 执行 SQL（无需 5432 出网时的兜底）

```bash
python scripts/init_db_remote.py --check   # 只读，看线上状态
python scripts/init_db_remote.py           # 执行 0001~0011 + seed + 自检
python scripts/init_db_remote.py --reset   # 先清空 public 再执行（会删数据）
```

token 来源：环境变量 `SUPABASE_ACCESS_TOKEN`，或 WSL 的 `~/.supabase/access-token`
（`supabase login` 生成）。脚本按文件逐个 POST 到
`https://api.supabase.com/v1/projects/<ref>/database/query`，失败即中断并打印 SQL 片段。

### 3. 手工粘贴

Dashboard → SQL Editor 全选粘贴 `supabase/bootstrap_all.sql`。
该文件由 `python scripts/gen_bootstrap_all.py` 生成（带一致性自检，
`--check` 可检测是否与 migrations 漂移），不要手工编辑。

## 二、12-01 那份诊断错在哪里

| 当时的判断 | 实际 | 错因 |
|---|---|---|
| 本机无法用 wire 协议连线上库 | 可以，会话池 5432 直连成功 | 只测了 `db.<ref>`（IPv6-only）和 `aws-0-ap-southeast-1`，没查项目真实的 pooler 主机 |
| 项目未启用 Connection Pooling | 已启用 | 连的是错误集群，Supavisor 里没有本项目租户 |
| 云端 `postgres` 是超级用户 | **不是**（`rolsuper=false`） | 但它能在 `storage.objects` 上建策略，所以结论侥幸没错 |
| `aws-0-ap-southeast-1.pooler...` 6543 | 应为 `aws-1-ap-northeast-1` | 区域 + 序号都错（项目在 ap-northeast-1） |

另外当时 WSL 里所有域名都解析不了，被误当成 Supabase 的问题：
真正原因是 `/etc/wsl.conf` 设了 `generateResolvConf = false`，而
`/etc/systemd/resolved.conf` 的 `[Resolve]` 段为空，systemd-resolved 没有上游 DNS。
已修复（写入 `DNS=223.5.5.5 119.29.29.29`，重启服务后持久生效）。

## 三、线上初始化结果（2026-12-02 实测）

```text
tables=17  views=4  policies(public)=47  policies(storage)=4
functions=28  triggers=23  enums=13
system_templates=7  template_items=41  system_categories=13  buckets=1
projects=0  users=0（业务数据为空，等待真实使用）
```

与本地自托管栈逐项一致。已端到端验证：注册（autoconfirm）→ 新建项目
（曾踩的 RLS 同表自读 403 不复现）→ 套用 7 个阶段模板 → `v_phases` /
`get_dashboard` / `calc_project_progress` → 插入明细与读 `v_materials` →
Storage 上传/下载 → 越权读取返回空、越权上传被 RLS 拒绝。

## 四、Auth 配置差异（易踩坑）

线上默认 `mailer_autoconfirm = false` 且未配置 SMTP，注册会卡在确认邮件，
前端表现为"注册后无法登录"。本项目无 SMTP，已改为自动确认：

```bash
# PATCH /v1/projects/<ref>/config/auth  {"mailer_autoconfirm": true}
# 或 Dashboard → Authentication → Sign In / Up → 关闭 Confirm email
```

本地自托管栈默认就是自动确认，两边行为现已一致。

## 五、本地 vs 线上 的角色差异

| | 本地自托管（WSL Docker） | 云端托管 |
|---|---|---|
| 连接 | `127.0.0.1:54322` | 会话池 `aws-1-ap-northeast-1...:5432` |
| 跑迁移用哪个角色 | `supabase_admin`（超户） | `postgres.<ref>`（非超户，够用） |
| 本地 `postgres` 角色 | 非超户，且对 schema public 无权限，建不了 storage 策略 | — |
| 0006 的 storage 策略 | 必须 supabase_admin（否则 `permission denied for schema public`） | postgres 可直接建 |
| `storage.objects` 直删 | 被 `protect_delete` 触发器禁止，须走 Storage API | 同左 |
| 前端 apikey | demo anon key | `sb_publishable_...` |
| Auth 邮箱确认 | 默认关闭（注册即用） | 需手动关 autoconfirm（已关） |

## 六、切到云端前端

```bash
cp .env.cloud .env      # 两个文件都已在 .gitignore 内
```

切完重启 dev server（Vite 只在启动时读 env）。
