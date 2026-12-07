"""阶段 1：只执行 0069 回收站迁移。

不改网关文件，不改 gateway.env，不重启服务。

用法：
  python deploy/apply-0069-meal-trash.py
  python deploy/apply-0069-meal-trash.py --apply
"""
from __future__ import annotations

import os
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0069-meal-trash.sql"
APPLY = "--apply" in sys.argv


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
    sql = open(os.path.join(REPO, "db", "migrations", SQL_NAME), encoding="utf-8").read()
    if "trash_meal_entry" not in sql or "meal_trash" not in sql or "auth.uid()" not in sql:
        print("[x] 迁移不完整")
        return 2
    print("=== 本地 ===")
    print(f"  模式 = {'APPLY' if APPLY else 'DRY-RUN'}")
    if not APPLY:
        print("DRY-RUN 结束，生产未改。")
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

    def sh(cmd: str, timeout: int = 90) -> tuple[int, str, str]:
        _i, o, e = cli.exec_command(cmd, timeout=timeout)
        return o.channel.recv_exit_status(), o.read().decode("utf-8", "replace"), e.read().decode("utf-8", "replace")

    remote = "/tmp/dbee-mig-0069"
    try:
        sh(f"rm -rf '{remote}' && mkdir -p '{remote}' && chmod 700 '{remote}'")
        sftp = cli.open_sftp()
        sftp.put(os.path.join(REPO, "db", "migrations", SQL_NAME), f"{remote}/{SQL_NAME}")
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
            "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0069';\n"
            "SELECT 'TRASH=' || (to_regprocedure('public.trash_meal_entry(bigint)') IS NOT NULL);\n"
            "SELECT 'RESTORE=' || (to_regprocedure('public.restore_meal_entry(bigint)') IS NOT NULL);\n"
            "SELECT 'LIST=' || (to_regprocedure('public.list_meal_trash()') IS NOT NULL);\n"
            "SELECT 'IN_DELETE=' || (pg_get_functiondef('public.delete_own_account(text)'::regprocedure) LIKE '%meal_trash%');\n"
            "SQL"
        )
        print(out.strip())
        if "MIG=1" not in out or "TRASH=t" not in out and "TRASH=true" not in out:
            print("[x] 验收未通过")
            return 3
        if "IN_DELETE=t" not in out and "IN_DELETE=true" not in out:
            print("[x] 注销函数没有带上回收站")
            return 3
        print("0069 已应用到生产库")
        return 0
    finally:
        try:
            sh(f"rm -rf '{remote}'", timeout=20)
        except Exception:
            pass
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
