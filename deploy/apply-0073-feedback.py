"""应用 0073 意见反馈迁移到生产库（只动库，不碰网关文件、不重启服务）。

前置：本脚本只执行 db/migrations/0073-feedback.sql，并在执行后断言：
  · schema_migrations 里 0073 已登记
  · public.feedback 表存在
  · RLS 已开且强制（relrowsecurity / relforcerowsecurity 均为 true）
  · dbee_app 具备 SELECT/INSERT/UPDATE
  · authenticated / anon **没有**任何权限（防 PostgREST 泄露用户反馈）

用法：
  python deploy/apply-0073-feedback.py           # DRY-RUN（默认，不连生产）
  python deploy/apply-0073-feedback.py --apply   # 正式应用
退出码：0 成功 / 2 缺凭据或本地迁移不完整 / 3 验收失败
"""
from __future__ import annotations

import os
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0073-feedback.sql"
APPLY = "--apply" in sys.argv

VERIFY_SQL = (
    "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0073';\n"
    "SELECT 'TABLE=' || (to_regclass('public.feedback') IS NOT NULL);\n"
    "SELECT 'RLS=' || (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class"
    " WHERE oid = 'public.feedback'::regclass);\n"
    "SELECT 'GRANT_APP=' || (SELECT count(*) FROM information_schema.role_table_grants"
    " WHERE table_name = 'feedback' AND grantee = 'dbee_app'"
    " AND privilege_type IN ('SELECT','INSERT','UPDATE'));\n"
    "SELECT 'LEAK=' || (SELECT count(*) FROM information_schema.role_table_grants"
    " WHERE table_name = 'feedback' AND grantee IN ('authenticated','anon'));\n"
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
    # 前置自检：迁移必须真的建表 + 开 RLS + 只授 dbee_app
    for needle in ("CREATE TABLE IF NOT EXISTS public.feedback",
                   "ENABLE ROW LEVEL SECURITY",
                   "FORCE ROW LEVEL SECURITY",
                   "GRANT SELECT, INSERT, UPDATE ON public.feedback TO dbee_app",
                   "'0073'"):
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

    remote = "/tmp/dbee-mig-0073"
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
        need = ("MIG=1", "TABLE=true", "RLS=true", "GRANT_APP=3", "LEAK=0")
        # RLS 可能以 t 形式返回，统一按包含判断
        ok = ("MIG=1" in out and ("TABLE=t" in out or "TABLE=true" in out)
              and ("RLS=t" in out or "RLS=true" in out)
              and "GRANT_APP=3" in out and "LEAK=0" in out)
        if not ok:
            print(f"[x] 验收未通过（期望 {need}）")
            return 3
        print("0073 已应用到生产库，RLS 与授权口径符合预期")
        return 0
    finally:
        try:
            sh(f"rm -rf '{remote}'", timeout=20)
        except Exception:
            pass
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
