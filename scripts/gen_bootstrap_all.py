# -*- coding: utf-8 -*-
"""
生成 supabase/bootstrap_all.sql —— 把 0001~00NN + seed 合并成一份可直接粘贴到
Dashboard SQL Editor 的一次性初始化脚本。

以前这份文件是手工拼接的，改完迁移忘了同步就会漂移（0006 的 storage 策略就是
典型案例：迁移已修，合并版还是旧写法）。现在改为脚本生成，并做一致性自检。

用法：
  python scripts/gen_bootstrap_all.py            # 生成
  python scripts/gen_bootstrap_all.py --check    # 只校验是否已漂移
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MIG_DIR = ROOT / "supabase" / "migrations"
SEED = ROOT / "supabase" / "seed.sql"
OUT = ROOT / "supabase" / "bootstrap_all.sql"

# 合并版独有的前置说明与安全重置块（不属于任何单个迁移，故在此维护）
HEADER = """-- =====================================================================
-- Renova 装修进度管理 · 一次性初始化脚本（{span} + seed 合并版）
-- 本文件由 scripts/gen_bootstrap_all.py 自动生成，请勿手工编辑；
-- 要改结构请改 supabase/migrations/*.sql 后重新生成。
--
-- 用法：Supabase Dashboard -> SQL Editor -> 全选粘贴运行
-- 本地自托管栈：python scripts/init_db_local.py --reset
-- 注意：'failed' 等枚举值由 {first_absorb} 新增，若整段被包成单事务可能报
--       unsafe use of new value；此时把该文件与其后继文件分两次执行即可
--       （本地/远程脚本已按文件分事务提交，无此问题）
-- =====================================================================

-- 第 0 步 · 安全重置（清掉上次报错残留；会删除全部业务数据）
drop schema if exists public cascade;
create schema public;
grant usage on schema public to anon, authenticated, service_role, supabase_storage_admin;
alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;

"""

FOOTER = """-- =====================================================================
-- 初始化自检
-- 期望 public_policies=47  storage_policies=4  system_templates=7
--       system_categories=13  category_guidance=8  site_logs_table=1
-- 若 storage_policies=0，说明当前身份无权在 storage.objects 上建策略：
--   云端用 postgres 即可；本地自托管栈必须用 supabase_admin（详见 0006 注释）。
-- =====================================================================
select
  (select count(*) from pg_policies where schemaname='public') as public_policies,
  (select count(*) from pg_policies where schemaname='storage' and policyname like 'renova%') as storage_policies,
  (select count(*) from public.phase_templates where is_system) as system_templates,
  (select count(*) from public.categories where project_id is null) as system_categories,
  (select count(*) from public.categories where guidance is not null) as category_guidance,
  (select count(*) from information_schema.tables where table_name='site_logs') as site_logs_table;
"""


def build() -> str:
    migs = sorted(MIG_DIR.glob("*.sql"))
    if not migs:
        raise SystemExit(f"未找到迁移文件：{MIG_DIR}")
    span = f"{migs[0].name.split('_')[0]}~{migs[-1].name.split('_')[0]}"
    first_absorb = next((f.name for f in migs if "absorb" in f.name), migs[0].name)
    parts = [HEADER.format(span=span, first_absorb=first_absorb)]
    for f in migs:
        parts.append(f.read_text(encoding="utf-8").rstrip() + "\n\n")
    parts.append("-- =====================================================================\n")
    parts.append("-- Renova · seed.sql（系统模板 + 系统类别，幂等可重复执行）\n")
    parts.append("-- =====================================================================\n")
    parts.append(SEED.read_text(encoding="utf-8").rstrip() + "\n\n")
    parts.append(FOOTER)
    return "".join(parts)


def check_drift(text: str) -> list:
    """合并版必须逐字包含每个迁移与 seed 的正文，否则视为漂移。"""
    problems = []
    for f in sorted(MIG_DIR.glob("*.sql")) + [SEED]:
        body = f.read_text(encoding="utf-8").strip()
        if body not in text:
            problems.append(f"{f.name} 的正文与合并版不一致")
    # 关键断言：合并版里不应再出现会被静默吞掉的 execute 'set role' 写法
    for m in re.finditer(r"^\s*execute\s+'set role", text, re.I | re.M):
        problems.append(f"位置 {m.start()} 仍存在 execute 'set role' 旧写法")
    return problems


def main() -> int:
    text = build()
    if "--check" in sys.argv:
        cur = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
        problems = check_drift(cur)
        if problems:
            print("bootstrap_all.sql 已漂移：")
            for p in problems:
                print("  -", p)
            return 1
        print("bootstrap_all.sql 与迁移源一致")
        return 0

    OUT.write_text(text, encoding="utf-8", newline="\n")
    problems = check_drift(text)
    if problems:
        print("生成后自检失败：", problems)
        return 1
    print(f"已生成 {OUT.name}：{len(text)} 字符，含 {len(list(MIG_DIR.glob('*.sql')))} 个迁移 + seed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
