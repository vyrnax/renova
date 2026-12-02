# -*- coding: utf-8 -*-
"""
线上 Supabase 数据库初始化（走 Management API，不需要 5432 直连）

背景：db.<ref>.supabase.co 只有 AAAA 记录（本机与 WSL 都无全局 IPv6），
      直连该主机会失败；但会话池 aws-1-ap-northeast-1.pooler.supabase.com:5432
      有 IPv4、可以直连（见 scripts/init_db.py 与 docs/REMOTE_SUPABASE.md）。

      本脚本走的是另一条路：Dashboard 背后的 Management API（api.supabase.com，
      IPv4 可达），好处是不依赖 5432 出网、也不受 pooler 主机名易错的影响，
      适合网络受限环境或批量重建；日常查库用 init_db.py 直连更顺手。

用法：
  python scripts/init_db_remote.py --check      # 只看线上状态，不做任何变更
  python scripts/init_db_remote.py              # 执行 migrations + seed（线上库须为空）
  python scripts/init_db_remote.py --reset      # 先重置 public schema 再执行（会清数据！）

Access token 来源（按优先级）：
  1) 环境变量 SUPABASE_ACCESS_TOKEN
  2) WSL 内 ~/.supabase/access-token（supabase login 生成）
"""
import json
import os
import pathlib
import subprocess
import sys
import urllib.request
import urllib.error

# Windows 控制台默认 GBK，打印中文/SQL 片段会 UnicodeEncodeError，统一切到 UTF-8
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

REF = "nmwczpdyesrkzsgnarhp"
API = f"https://api.supabase.com/v1/projects/{REF}/database/query"
ROOT = pathlib.Path(__file__).resolve().parent.parent
MIG_DIR = ROOT / "supabase" / "migrations"
SEED = ROOT / "supabase" / "seed.sql"


def read_token() -> str | None:
    tok = os.environ.get("SUPABASE_ACCESS_TOKEN", "").strip()
    if tok:
        return tok
    try:
        out = subprocess.run(
            ["wsl.exe", "-e", "bash", "-lc", "cat ~/.supabase/access-token 2>/dev/null"],
            capture_output=True, timeout=20,
        )
        data = out.stdout
        # wsl.exe 的输出在不同 Windows 版本下可能是 UTF-16LE（含 NUL）或 UTF-8，
        # 按字节特征判断，避免把 ASCII token 误解码成乱码
        if b"\x00" in data:
            text = data.decode("utf-16-le", errors="ignore")
        else:
            text = data.decode("utf-8", errors="ignore")
        text = text.strip().strip("\x00").strip()
        # token 只应是可见 ASCII，出现控制字符/非 ASCII 说明解码方式不对
        if any(ord(c) > 126 or (ord(c) < 32 and c != " ") for c in text):
            return None
        return text or None
    except Exception:
        return None


def sql(query: str, token: str) -> object:
    body = json.dumps({"query": query}).encode()
    req = urllib.request.Request(API, data=body, method="POST", headers={
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
    })
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            txt = r.read().decode("utf-8", errors="replace")
            return json.loads(txt) if txt.strip() else []
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:400]
        raise SystemExit(f"HTTP {e.code} 执行失败:\n{detail}\n--- SQL 开头 ---\n{query[:200]}")


def main() -> int:
    token = read_token()
    if not token:
        print("未找到 access token。请在 WSL 执行：supabase login")
        print("或设置环境变量 SUPABASE_ACCESS_TOKEN=sbpat_...")
        return 1
    print(f"token 长度 {len(token)}，前缀 {token[:6]}…")

    state = sql(
        "select current_database() as db, "
        "(select count(*) from information_schema.tables where table_schema='public') as pub_tables, "
        "(select to_regclass('public.projects') is not null) as has_projects, "
        "(select count(*) from pg_policies where schemaname='public') as pub_policies, "
        "(select count(*) from pg_policies where schemaname='storage' and policyname like 'renova%') as storage_policies",
        token,
    )
    print("线上当前状态:", json.dumps(state, ensure_ascii=False))

    if "--check" in sys.argv:
        return 0

    has_projects = bool(state[0]["has_projects"]) if state else False
    if has_projects and "--reset" not in sys.argv:
        print("线上已存在 public.projects。确认要清空重建请加 --reset")
        return 2

    if "--reset" in sys.argv:
        print("== 重置 public schema ==")
        sql("drop schema if exists public cascade", token)
        sql("create schema public", token)
        sql("grant usage on schema public to anon, authenticated, service_role, supabase_storage_admin", token)
        sql("alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role", token)
        sql("alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role", token)
        sql("alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role", token)

    for f in sorted(MIG_DIR.glob("*.sql")) + [SEED]:
        print(f"== {f.name} ({f.stat().st_size} 字节) ==", flush=True)
        sql(f.read_text(encoding="utf-8"), token)
        print("   OK")

    print("== 自检 ==")
    res = sql(
        "select "
        "(select count(*) from information_schema.tables where table_schema='public') as tables, "
        "(select count(*) from information_schema.views where table_schema='public') as views, "
        "(select count(*) from pg_policies where schemaname='public') as pub_policies, "
        "(select count(*) from pg_policies where schemaname='storage' and policyname like 'renova%') as storage_policies, "
        "(select count(*) from public.phase_templates where is_system) as system_templates, "
        "(select count(*) from public.phase_template_items) as template_items, "
        "(select count(*) from public.categories where project_id is null) as system_categories, "
        "(select count(*) from storage.buckets where id='project-files') as buckets",
        token,
    )
    print(json.dumps(res, ensure_ascii=False, indent=1))
    print("线上初始化完成")
    return 0


if __name__ == "__main__":
    sys.exit(main())