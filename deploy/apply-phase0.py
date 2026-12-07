"""阶段 0：改正记录函数 + 退款通知。

只做两件事：
  1. 执行 db/migrations/0068-update-meal-entry.sql
  2. 只替换网关里的 apppay.mjs 并重启

不改 gateway.env，不跑 deploy-gateway.sh，不上传其他网关文件。

用法：
  python deploy/apply-phase0.py
  python deploy/apply-phase0.py --apply
"""
from __future__ import annotations

import os
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0068-update-meal-entry.sql"
APPLY = "--apply" in sys.argv
REMOTE_LIB = "/opt/dbee-gateway/lib"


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
    apppay = open(os.path.join(REPO, "server", "lib", "apppay.mjs"), encoding="utf-8").read()
    if "update_meal_entry" not in sql or "auth.uid()" not in sql:
        print("[x] 迁移不完整")
        return 2
    if "refund_status" not in apppay or "TRADE_CLOSED" not in apppay:
        print("[x] apppay.mjs 没有退款通知处理")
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

    remote = "/tmp/dbee-phase0"
    try:
        print("=== 前置 ===")
        rc, out, err = sh(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n"
            "SELECT 'UPDATED_AT=' || EXISTS (SELECT 1 FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'meal_entries' AND column_name = 'updated_at');\n"
            "SQL"
        )
        print(out.strip() or (err or "").strip()[:200])
        if rc != 0 or "UPDATED_AT=t" not in out and "UPDATED_AT=true" not in out:
            print("[x] meal_entries.updated_at 不在，未执行迁移")
            return 3

        sh(f"rm -rf '{remote}' && mkdir -p '{remote}' && chmod 700 '{remote}'")
        sftp = cli.open_sftp()
        sftp.put(os.path.join(REPO, "db", "migrations", SQL_NAME), f"{remote}/{SQL_NAME}")
        sftp.put(os.path.join(REPO, "server", "lib", "apppay.mjs"), f"{remote}/apppay.mjs")
        sftp.close()

        print("=== 迁移 ===")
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
            "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0068';\n"
            "SELECT 'FN=' || (to_regprocedure('public.update_meal_entry(bigint,text,text,numeric,numeric,numeric,numeric,numeric,numeric,numeric,numeric)') IS NOT NULL);\n"
            "SQL"
        )
        print(out.strip())
        if "MIG=1" not in out or ("FN=t" not in out and "FN=true" not in out):
            print("[x] 迁移验收未通过")
            return 3

        print("=== 网关 ===")
        rc, out, err = sh(f"node --check '{remote}/apppay.mjs'")
        if rc != 0:
            print("[x] 语法检查失败，未替换网关")
            tail = (err or out).strip().splitlines()
            if tail:
                print(tail[-1][:200])
            return 3
        rc, out, err = sh(
            f"sudo -n cp -a '{REMOTE_LIB}/apppay.mjs' '{REMOTE_LIB}/apppay.mjs.bak-phase0'"
        )
        if rc != 0:
            print("[x] 备份失败，未替换文件")
            return 3
        rc, out, err = sh(
            f"sudo -n cp '{remote}/apppay.mjs' '{REMOTE_LIB}/apppay.mjs' && "
            f"sudo -n chown --reference='{REMOTE_LIB}/apppay.mjs.bak-phase0' '{REMOTE_LIB}/apppay.mjs' && "
            f"sudo -n chmod --reference='{REMOTE_LIB}/apppay.mjs.bak-phase0' '{REMOTE_LIB}/apppay.mjs'"
        )
        if rc != 0:
            print("[x] 替换失败，正在回滚")
            sh(f"sudo -n cp -a '{REMOTE_LIB}/apppay.mjs.bak-phase0' '{REMOTE_LIB}/apppay.mjs'")
            return 3
        rc, out, err = sh("sudo -n systemctl restart dbee-gateway")
        if rc != 0:
            print("[x] 重启失败，正在回滚")
            sh(
                f"sudo -n cp -a '{REMOTE_LIB}/apppay.mjs.bak-phase0' '{REMOTE_LIB}/apppay.mjs' && "
                "sudo -n systemctl restart dbee-gateway"
            )
            return 3

        code = ""
        for _ in range(5):
            rc, out, err = sh(
                "sleep 4; curl -s -o /dev/null -w '%{http_code}' -m 10 http://127.0.0.1:8080/.cloud/healthz; echo"
            )
            code = out.strip().splitlines()[-1] if out.strip() else ""
            if code == "200":
                break
        print("healthz=" + code)
        if code != "200":
            print("[x] 健康检查失败，正在回滚")
            sh(
                f"sudo -n cp -a '{REMOTE_LIB}/apppay.mjs.bak-phase0' '{REMOTE_LIB}/apppay.mjs' && "
                "sudo -n systemctl restart dbee-gateway"
            )
            return 3
        rc, out, err = sh(f"sudo -n grep -c 'refund_status' '{REMOTE_LIB}/apppay.mjs'")
        print("refund_marker=" + out.strip())
        if out.strip() == "0":
            print("[x] 新文件未就位，正在回滚")
            sh(
                f"sudo -n cp -a '{REMOTE_LIB}/apppay.mjs.bak-phase0' '{REMOTE_LIB}/apppay.mjs' && "
                "sudo -n systemctl restart dbee-gateway"
            )
            return 3
        rc, out, err = sh(
            "curl -s -o /dev/null -w '%{http_code}' -m 10 -X POST "
            "http://127.0.0.1:8080/.cloud/payment/alipay/notify "
            "-H 'content-type: application/x-www-form-urlencoded' --data 'out_trade_no=phase0'; echo"
        )
        print("alipay_notify=" + out.strip())
        print("阶段 0 生产替换完成")
        return 0
    finally:
        try:
            sh(f"rm -rf '{remote}'", timeout=20)
        except Exception:
            pass
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
