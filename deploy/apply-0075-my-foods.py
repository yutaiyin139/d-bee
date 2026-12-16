"""应用 0075 我的食物迁移到生产库（只动库，不碰网关文件、不重启服务）。

前置：本脚本只执行 db/migrations/0075-my_foods.sql，并在执行后断言：
  · schema_migrations 里 0075 已登记
  · public.my_foods 表存在
  · RLS 已开（relrowsecurity = true）
  · 4 条 owner-only 策略存在
  · authenticated 具备 SELECT/INSERT/UPDATE/DELETE；anon / PUBLIC 无任何权限
  · authenticated 对 my_foods_id_seq 有 USAGE
  · recipes 已扩 note / cover / is_public 三列
  · delete_own_account 函数体包含 my_foods（注销同步删）

用法：
  python deploy/apply-0075-my-foods.py           # DRY-RUN（默认，不连生产）
  python deploy/apply-0075-my-foods.py --apply   # 正式应用
退出码：0 成功 / 2 缺凭据或本地迁移不完整 / 3 验收失败
"""
from __future__ import annotations

import os
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0075-my-foods.sql"
APPLY = "--apply" in sys.argv

VERIFY_SQL = (
    "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0075';\n"
    "SELECT 'TABLE=' || (to_regclass('public.my_foods') IS NOT NULL);\n"
    "SELECT 'RLS=' || (SELECT relrowsecurity FROM pg_class"
    " WHERE oid = 'public.my_foods'::regclass);\n"
    "SELECT 'POLICIES=' || count(*) FROM pg_policies"
    " WHERE schemaname = 'public' AND tablename = 'my_foods';\n"
    "SELECT 'GRANT_AUTH=' || (SELECT count(*) FROM information_schema.role_table_grants"
    " WHERE table_name = 'my_foods' AND grantee = 'authenticated'"
    " AND privilege_type IN ('SELECT','INSERT','UPDATE','DELETE'));\n"
    "SELECT 'LEAK=' || (SELECT count(*) FROM information_schema.role_table_grants"
    " WHERE table_name = 'my_foods' AND grantee IN ('anon','PUBLIC'));\n"
    "SELECT 'SEQ=' || has_sequence_privilege('authenticated',"
    " 'public.my_foods_id_seq', 'USAGE');\n"
    "SELECT 'RECIPE_COLS=' || count(*) FROM information_schema.columns"
    " WHERE table_schema = 'public' AND table_name = 'recipes'"
    " AND column_name IN ('note','cover','is_public');\n"
    "SELECT 'DEL_FN=' || (position('my_foods' in pg_get_functiondef("
    " 'public.delete_own_account(text)'::regprocedure)) > 0);\n"
)


def load_dotenv(path: str) -> dict[str, str]:
    out: dict[str, str] = {}
    with open(path, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def main() -> int:
    sql_path = os.path.join(REPO, "db", "migrations", SQL_NAME)
    sql = open(sql_path, encoding="utf-8").read()
    # 前置自检：迁移必须建表 + 开 RLS + 4 策略 + 只授 authenticated + 扩 recipes + 覆盖注销 + 登记
    for needle in (
        "CREATE TABLE IF NOT EXISTS public.my_foods",
        "ALTER TABLE public.recipes ADD COLUMN IF NOT EXISTS note",
        "ALTER TABLE public.recipes ADD COLUMN IF NOT EXISTS cover",
        "ALTER TABLE public.recipes ADD COLUMN IF NOT EXISTS is_public",
        "ALTER TABLE public.my_foods ENABLE ROW LEVEL SECURITY",
        "CREATE POLICY my_foods_select_own",
        "CREATE POLICY my_foods_insert_own",
        "CREATE POLICY my_foods_update_own",
        "CREATE POLICY my_foods_delete_own",
        "GRANT SELECT, INSERT, UPDATE, DELETE ON public.my_foods TO authenticated",
        "REVOKE ALL ON public.my_foods FROM PUBLIC, anon",
        "CREATE OR REPLACE FUNCTION public.delete_own_account(p_confirm text)",
        "'my_foods',",
        "NOTIFY pgrst, 'reload schema'",
    ):
        if needle not in sql:
            print(f"[x] 迁移内容不完整，缺：{needle}")
            return 2

    print("=== 本地 ===")
    print(f"  文件 = {SQL_NAME}（{len(sql)} 字节）")
    print(f"  模式 = {'APPLY' if APPLY else 'DRY-RUN'}")
    if not APPLY:
        print("DRY-RUN 结束，生产未改。加 --apply 执行。")
        return 0

    dot = load_dotenv(os.path.join(REPO, ".env"))
    host = (dot.get("IP") or "").strip()
    user = (dot.get("USER") or "ubuntu").strip()
    if user == "dbee_app":
        user = "ubuntu"
    pwd = (dot.get("SSH_PWD") or "").strip()
    if not host or not pwd:
        print("[x] 凭据文件缺主机或 SSH_PWD")
        return 2

    cli = paramiko.SSHClient()
    cli.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    cli.connect(host, username=user, password=pwd, timeout=30, banner_timeout=30, auth_timeout=30)

    def sh(cmd: str, timeout: int = 90):
        _i, o, e = cli.exec_command(cmd, timeout=timeout)
        return (o.channel.recv_exit_status(),
                o.read().decode("utf-8", "replace"),
                e.read().decode("utf-8", "replace"))

    remote = "/tmp/dbee-mig-0075"
    try:
        sh(f"rm -rf '{remote}' && mkdir -p '{remote}' && chmod 700 '{remote}'")
        sftp = cli.open_sftp()
        sftp.put(sql_path, f"{remote}/{SQL_NAME}")
        sftp.close()

        rc, out, err = sh(
            f"sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -f - < '{remote}/{SQL_NAME}'",
            timeout=120,
        )
        if rc != 0:
            print("[x] 迁移失败")
            tail = (err or out).strip().splitlines()
            if tail:
                print(tail[-1][:240])
            return 3

        rc, out, err = sh(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n"
            + VERIFY_SQL +
            "SQL"
        )
        print("=== 生产验收 ===")
        print(out.strip())
        need = ("MIG=1", "TABLE=true", "RLS=true", "POLICIES=4", "GRANT_AUTH=4",
                "LEAK=0", "SEQ=true", "RECIPE_COLS=3", "DEL_FN=true")
        ok = (
            "MIG=1" in out
            and ("TABLE=t" in out or "TABLE=true" in out)
            and ("RLS=t" in out or "RLS=true" in out)
            and "POLICIES=4" in out
            and "GRANT_AUTH=4" in out
            and "LEAK=0" in out
            and ("SEQ=t" in out or "SEQ=true" in out)
            and "RECIPE_COLS=3" in out
            and ("DEL_FN=t" in out or "DEL_FN=true" in out)
        )
        if not ok:
            print(f"[x] 验收未通过（期望 {need}）")
            return 3
        print("0075 已应用到生产库，RLS 与授权口径符合预期")
        return 0
    finally:
        try:
            sh(f"rm -rf '{remote}'", timeout=20)
        except Exception:
            pass
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
