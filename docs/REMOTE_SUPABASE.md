# 线上 Supabase（nmwczpdyesrkzsgnarhp）连接诊断与可行路径

实测时间：2026-12-01。结论：**这台机器无法用 Postgres wire 协议连线上库，唯一可行路径是 Management API（HTTPS/IPv4）**。

## 网络实测

| 目标 | 主机名 | 端口 | 结果 | 原因 |
|---|---|---|---|---|
| 直连数据库 | `db.<ref>.supabase.co` | 5432 | ❌ Windows `getaddrinfo failed`；WSL `Network is unreachable` | 该域名**只有 AAAA 记录**，而 Windows 与 WSL **都没有全局 IPv6 出口**（WSL 仅 link-local） |
| IPv4 直连 | `api.db.<ref>.supabase.co` | 5432 | ❌ DNS 不解析 | 项目未开通 Legacy IPv4 连接 |
| 连接池 | `aws-0-ap-southeast-1.pooler.supabase.com` | 6543/5432 | ⚠️ TCP 通，认证失败：`tenant/user postgres.<ref> not found` | **项目未启用 Connection Pooling**（Supavisor 无该 tenant） |
| REST/Auth | `<ref>.supabase.co` | 443 | ✅ HTTP 200 | 数据面正常 |
| **Management API** | `api.supabase.com` | 443 | ✅ HTTP 200，IPv4 `104.18.42.230` | **唯一可自动化通道** |

补充：WSL 里 `supabase` CLI 3.4.0 已安装，但 `~/.supabase/` 下**没有 access-token**，即 `supabase login` 未完成；`supabase link` 也未成功（`supabase/.temp/project-ref` 不存在，`config.jsonc` 里 `project_id` 仍是 init 默认值 `renova`）。

## 为什么 `supabase login + init + link` 不足以解决问题

`link` 本身走 Management API（能成），但 `supabase db push --remote` **底层仍是 Postgres wire 协议**（所以它才有 `--password` 参数）。在本机网络条件下它会失败，除非先在 Dashboard 开启 Connection Pooling。

## 方案 A（推荐，只需一个 token）：Management API 执行 SQL

```bash
# 1. 二选一获取 access token
#    a) Dashboard 右上角头像 → Account → Access Tokens → 生成
#    b) WSL 里执行 supabase login（会打开浏览器做设备码认证）
export SUPABASE_ACCESS_TOKEN=sbpat_...

# 2. 先看线上状态（只读，不做任何变更）
python scripts/init_db_remote.py --check

# 3. 执行 0001~0007 + seed，并跑自检
python scripts/init_db_remote.py
```

脚本按文件逐个 POST 到 `https://api.supabase.com/v1/projects/<ref>/database/query`，
自动从环境变量或 WSL 的 `~/.supabase/access-token` 读 token，失败即中断并打印 SQL 片段。

## 方案 B：开启连接池后走 wire 协议

Dashboard → Project Settings → **Database → Connection Pooling → Enable**（Session 模式），
然后 `python scripts/init_db.py <数据库密码>` 即可（脚本已写好，走 `postgres.<ref>` + 6543）。
开启后 `supabase db push --remote` 也会可用。

## 方案 C：手动粘贴（零配置，但每次改动都要重来）

Dashboard → SQL Editor 整段粘贴 `supabase/bootstrap_all.sql`。
脚本顶部含安全重置块，可反复执行；末尾自检查询期望值：

```text
public_policies=43  storage_policies=4  system_templates=7  system_categories=13
```

注意：`storage.objects` 属主是 `supabase_storage_admin`，云端 `postgres` 是超户，
所以 0006 里的 `SET ROLE` 在云端能成功；本地自托管栈的 `postgres` **不是**超户，
必须用 `supabase_admin` 连接（`init_db_local.py` 已处理）。

## 本地 vs 线上 的角色差异（易踩坑）

| | 本地自托管（WSL Docker） | 云端托管 |
|---|---|---|
| 数据库端口 | 127.0.0.1:54322 | 5432（仅 IPv6）/ pooler 6543（需开启） |
| 建表用哪个角色 | `supabase_admin`（超户） | `postgres`（超户） |
| `postgres` 角色 | **非超户**，建不了 storage 策略 | 超户 |
| 前端 apikey | demo anon key | `sb_publishable_...` |
| Auth 邮箱验证 | 默认关闭，注册即用 | 需在 Dashboard 手动关 |