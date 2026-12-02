# -*- coding: utf-8 -*-
"""
Renova 数据库初始化脚本
用法: python scripts/init_db.py <数据库密码>
连接 Supabase 会话池，按顺序执行 supabase/migrations/0001~0006 + seed.sql。
幂等性说明：迁移不可重复执行（create type/table 无 if not exists），
中途失败时可先执行 reset 再重跑：
  python scripts/init_db.py <密码> --reset
"""
import sys
import pathlib
import psycopg

REF = "nmwczpdyesrkzsgnarhp"
# 会话池（Session Pooling）主机：region 与序号都必须以
#   GET https://api.supabase.com/v1/projects/<ref>/config/database/pooler
# 返回的 db_host 为准，不能照抄文档里的 aws-0-ap-southeast-1（本项目实际是
# aws-1-ap-northeast-1，抄错会报 tenant/user not found）。
HOST = "aws-1-ap-northeast-1.pooler.supabase.com"
# 5432 = 会话模式，支持 DDL/事务/SET，跑迁移必须用它；
# 6543 = 事务模式，不支持会话态，只适合应用侧高并发短查询。
PORT = 5432
DB = "postgres"
USER = f"postgres.{REF}"

ROOT = pathlib.Path(__file__).resolve().parent.parent
MIG_DIR = ROOT / "supabase" / "migrations"


def main() -> int:
    if len(sys.argv) < 2:
        print("用法: python scripts/init_db.py <数据库密码> [--reset]")
        return 1
    password = sys.argv[1]
    reset = "--reset" in sys.argv

    files = sorted(MIG_DIR.glob("*.sql")) + [ROOT / "supabase" / "seed.sql"]
    with psycopg.connect(host=HOST, port=PORT, dbname=DB, user=USER,
                         password=password, sslmode="require", autocommit=False) as conn:
        with conn.cursor() as cur:
            if reset:
                print("== 重置 public schema ==")
                cur.execute("drop schema public cascade;")
                cur.execute("create schema public;")
                cur.execute("grant usage on schema public to anon, authenticated, service_role, supabase_storage_admin;")
                cur.execute("grant all on all tables in schema public to postgres, anon, authenticated, service_role;")
                cur.execute("alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;")
                cur.execute("alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;")
                cur.execute("alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;")
                conn.commit()

            # 已初始化检查：存在 projects 表则拒绝（防止重复执行报错半途而废）
            cur.execute("select to_regclass('public.projects')")
            if cur.fetchone()[0] is not None and not reset:
                print("检测到 public.projects 已存在。若确需重建请加 --reset。")
                return 2

            for f in files:
                sql = f.read_text(encoding="utf-8")
                print(f"== 执行 {f.name} ({len(sql)} 字符) ==", flush=True)
                cur.execute(sql)
                conn.commit()
                print(f"   {f.name} OK")

            # 快速自检
            checks = {
                "tables": "select count(*) from information_schema.tables where table_schema='public'",
                "policies": "select count(*) from pg_policies where schemaname='public'",
                "views": "select count(*) from information_schema.views where table_schema='public'",
                "sys_templates": "select count(*) from public.phase_templates where is_system",
                "sys_categories": "select count(*) from public.categories where project_id is null",
                "storage_policy": "select count(*) from pg_policies where schemaname='storage'",
            }
            print("== 初始化自检 ==")
            for name, q in checks.items():
                cur.execute(q)
                print(f"   {name}: {cur.fetchone()[0]}")
    print("初始化完成")
    return 0


if __name__ == "__main__":
    sys.exit(main())