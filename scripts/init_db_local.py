# -*- coding: utf-8 -*-
"""
本地 Supabase 自托管栈数据库初始化
用法: python scripts/init_db_local.py [--reset]
连接 127.0.0.1:54322，按序执行 supabase/migrations/*.sql + seed.sql + 自检。

凭据策略：优先 supabase_admin（超级用户，才能在 storage.objects 上建策略），
连不上再回退 postgres。云端托管版请改用 init_db.py（pooler）或 Dashboard SQL Editor。
"""
import sys
import pathlib
import psycopg

CANDS = [("supabase_admin", "postgres"), ("postgres", "postgres")]
ROOT = pathlib.Path(__file__).resolve().parent.parent
MIG_DIR = ROOT / "supabase" / "migrations"

CHECKS = {
    "tables(public)": "select count(*) from information_schema.tables where table_schema='public'",
    "views": "select count(*) from information_schema.views where table_schema='public'",
    "policies(public)": "select count(*) from pg_policies where schemaname='public'",
    "policies(storage)": "select count(*) from pg_policies where schemaname='storage' and policyname like 'renova%'",
    "functions": "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'",
    "triggers(public)": ("select count(distinct trigger_name) from information_schema.triggers "
                         "where event_object_schema='public'"),
    "system_templates": "select count(*) from public.phase_templates where is_system",
    "template_items": "select count(*) from public.phase_template_items",
    "system_categories": "select count(*) from public.categories where project_id is null",
    "buckets": "select count(*) from storage.buckets where id='project-files'",
}


def connect():
    last = None
    for user, pw in CANDS:
        try:
            c = psycopg.connect(host="127.0.0.1", port=54322, dbname="postgres",
                                user=user, password=pw, connect_timeout=6)
            print(f"== 以 {user} 连接成功 ==")
            return c
        except Exception as e:
            last = e
            print(f"   {user} 连接失败: {str(e).splitlines()[0][:80]}")
    raise SystemExit(f"无法连接本地 Supabase 数据库: {last}")


def main() -> int:
    reset = "--reset" in sys.argv
    files = sorted(MIG_DIR.glob("*.sql")) + [ROOT / "supabase" / "seed.sql"]

    conn = connect()
    with conn:
        with conn.cursor() as cur:
            if reset:
                print("== 重置 public schema ==")
                cur.execute("drop schema if exists public cascade")
                cur.execute("create schema public")
                cur.execute("grant usage on schema public to anon, authenticated, service_role, supabase_storage_admin")
                cur.execute("alter default privileges in schema public grant all on tables "
                            "to postgres, anon, authenticated, service_role")
                conn.commit()

            cur.execute("select to_regclass('public.projects')")
            if cur.fetchone()[0] is not None and not reset:
                print("public.projects 已存在；如要重建请加 --reset")
                return 2

            for f in files:
                sql = f.read_text(encoding="utf-8")
                print(f"== {f.name} ({len(sql)} 字符) ==", flush=True)
                try:
                    cur.execute(sql)
                    conn.commit()
                    print("   OK")
                except Exception as e:
                    conn.rollback()
                    print(f"   FAIL: {str(e).splitlines()[0][:220]}")
                    return 1

            print("== 自检 ==")
            bad = 0
            for name, q in CHECKS.items():
                try:
                    n = cur.execute(q).fetchone()[0]
                except Exception as e:
                    conn.rollback()
                    n = f"ERR {str(e)[:60]}"
                    bad += 1
                print(f"   {name:20} {n}")
            if bad:
                print(f"== 有 {bad} 项异常 ==")
                return 1
            print("== 初始化完成 ==")
    return 0


if __name__ == "__main__":
    sys.exit(main())