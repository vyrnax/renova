# -*- coding: utf-8 -*-
"""
线上 Supabase 数据库初始化（走 Management API，不需要 5432 直连）

背景：本机与 WSL 均无全局 IPv6，db.<ref>.supabase.co 只有 AAAA 记录，
      因此 Postgres wire(5432) 与 session pooler 都连不上；
      而 api.supabase.com 同时有 A/AAAA 记录，IPv4 可达，
      故改用 Dashboard 背后的 SQL API 执行迁移。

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
        raw = out.stdout.decode("utf-16-le", errors="ignore").strip().strip("\x00")
        if not raw:
            raw = out.stdout.decode("utf-8", errors="ignore").strip()
        return raw or None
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