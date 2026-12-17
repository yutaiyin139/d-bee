"""应用 0076 待上传编号到生产库（只动库，不碰网关文件、不重启服务）。

前置：本脚本只执行 db/migrations/0076-outbox-client-key.sql，并在执行后断言：
  · schema_migrations 里 0076 已登记
  · meal_entries / water_logs / exercise_logs 有 client_key
  · 三张表各有一条「账号 + 编号」部分唯一索引
  · weight_logs 没有 client_key

用法：
  python deploy/apply-0076-outbox-client-key.py           # DRY-RUN（默认，不连生产）
  python deploy/apply-0076-outbox-client-key.py --apply   # 正式应用
退出码：0 成功 / 2 缺凭据或本地迁移不完整 / 3 验收失败
"""
from __future__ import annotations

import os
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0076-outbox-client-key.sql"
APPLY = "--apply" in sys.argv

VERIFY_SQL = (
    "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0076';\n"
    "SELECT 'MEAL=' || count(*) FROM information_schema.columns"
    " WHERE table_schema = 'public' AND table_name = 'meal_entries' AND column_name = 'client_key';\n"
    "SELECT 'WATER=' || count(*) FROM information_schema.columns"
    " WHERE table_schema = 'public' AND table_name = 'water_logs' AND column_name = 'client_key';\n"
    "SELECT 'EX=' || count(*) FROM information_schema.columns"
    " WHERE table_schema = 'public' AND table_name = 'exercise_logs' AND column_name = 'client_key';\n"
    "SELECT 'WEIGHT=' || count(*) FROM information_schema.columns"
    " WHERE table_schema = 'public' AND table_name = 'weight_logs' AND column_name = 'client_key';\n"
    "SELECT 'IDX=' || count(*) FROM pg_indexes WHERE indexname IN ("
    " 'meal_entries_owner_client_key_uidx',"
    " 'water_logs_owner_client_key_uidx',"
    " 'exercise_logs_owner_client_key_uidx');\n"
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
    for needle in (
        "ALTER TABLE public.meal_entries ADD COLUMN IF NOT EXISTS client_key text",
        "ALTER TABLE public.water_logs ADD COLUMN IF NOT EXISTS client_key text",
        "ALTER TABLE public.exercise_logs ADD COLUMN IF NOT EXISTS client_key text",
        "meal_entries_owner_client_key_uidx",
        "water_logs_owner_client_key_uidx",
        "exercise_logs_owner_client_key_uidx",
        "'0076'",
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

    remote = "/tmp/dbee-mig-0076"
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
        ok = (
            "MIG=1" in out
            and "MEAL=1" in out
            and "WATER=1" in out
            and "EX=1" in out
            and "WEIGHT=0" in out
            and "IDX=3" in out
        )
        if not ok:
            print("[x] 验收未通过")
            return 3
        print("0076 已应用到生产库，同一编号不会再插第二行")
        return 0
    finally:
        try:
            sh(f"rm -rf '{remote}'", timeout=20)
        except Exception:
            pass
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
