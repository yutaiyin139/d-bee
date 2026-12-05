"""退款对账：记下买终身前的到期日，并让网关自己向微信查已退款订单。

只做两件事：
  1. 执行 db/migrations/0065-xpay-refund-reconcile.sql
  2. 替换 /opt/dbee-gateway/lib/xpay.mjs 并重启网关

不改 gateway.env，不跑 deploy-gateway.sh。

用法：
  python deploy/apply-0065-xpay-refund-reconcile.py --apply
"""
from __future__ import annotations

import os
import re
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0065-xpay-refund-reconcile.sql"
SQL_LOCAL = os.path.join(REPO, "db", "migrations", SQL_NAME)
XPAY_LOCAL = os.path.join(REPO, "server", "lib", "xpay.mjs")
APPLY = "--apply" in sys.argv
APP = "/opt/dbee-gateway/lib/xpay.mjs"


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
    sql = open(SQL_LOCAL, encoding="utf-8").read()
    xpay = open(XPAY_LOCAL, encoding="utf-8").read()
    if "prior_pro_until" not in sql or "DO $$" not in sql:
        print("[x] 迁移不完整")
        return 2
    if "退款对账" not in xpay:
        print("[x] 网关文件没有退款对账")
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

    def sh(cmd: str, timeout: int = 60) -> tuple[int, str, str]:
        _i, o, e = cli.exec_command(cmd, timeout=timeout)
        return o.channel.recv_exit_status(), o.read().decode("utf-8", "replace"), e.read().decode("utf-8", "replace")

    remote = "/tmp/dbee-mig-0065"
    try:
        sh(f"rm -rf '{remote}' && mkdir -p '{remote}' && chmod 700 '{remote}'")
        sftp = cli.open_sftp()
        sftp.put(SQL_LOCAL, f"{remote}/{SQL_NAME}")
        sftp.put(XPAY_LOCAL, f"{remote}/xpay.mjs")
        sftp.close()

        print("=== 迁移 ===")
        rc, out, err = sh(
            f"sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -f - < '{remote}/{SQL_NAME}'"
        )
        if rc != 0:
            print("[x] 迁移失败")
            tail = (err or out).strip().splitlines()
            if tail:
                print(tail[-1][:240])
            return 3
        rc, out, err = sh(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n"
            "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0065';\n"
            "SELECT 'PRIOR=' || (position('prior_pro_until' in "
            "pg_get_functiondef('public.revoke_xpay_purchase(text,text,text)'::regprocedure)) > 0);\n"
            "SQL"
        )
        print(out.strip())
        if "MIG=1" not in out or "PRIOR=true" not in out:
            print("[x] 迁移验收未通过")
            return 3

        print("=== 网关 ===")
        rc, out, err = sh(f"node --check '{remote}/xpay.mjs'")
        if rc != 0:
            print("[x] 服务器语法检查失败")
            tail = (err or out).strip().splitlines()
            if tail:
                print(tail[-1][:200])
            return 3
        rc, out, err = sh(
            f"sudo -n cp -a '{APP}' '{APP}.bak-0065' && "
            f"sudo -n cp '{remote}/xpay.mjs' '{APP}' && "
            f"sudo -n chown --reference='{APP}.bak-0065' '{APP}' && "
            f"sudo -n chmod --reference='{APP}.bak-0065' '{APP}'"
        )
        if rc != 0:
            print("[x] 替换网关文件失败，已保留备份")
            tail = (err or out).strip().splitlines()
            if tail:
                print(tail[-1][:200])
            sh(f"sudo -n cp -a '{APP}.bak-0065' '{APP}'")
            return 3
        rc, out, err = sh("sudo -n systemctl restart dbee-gateway")
        if rc != 0:
            print("[x] 重启失败，正在回滚文件")
            sh(f"sudo -n cp -a '{APP}.bak-0065' '{APP}' && sudo -n systemctl restart dbee-gateway")
            return 3
        rc, out, err = sh(
            "sleep 3; curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/.cloud/healthz; echo"
        )
        code = out.strip()
        print("healthz=" + code)
        if code != "200":
            print("[x] 健康检查失败，正在回滚")
            sh(f"sudo -n cp -a '{APP}.bak-0065' '{APP}' && sudo -n systemctl restart dbee-gateway")
            return 3
        rc, out, err = sh(f"sudo -n grep -c '退款对账' '{APP}'")
        print("reconcile=" + out.strip())
        if out.strip() == "0":
            print("[x] 新代码不在运行文件里")
            return 3
        print("验收通过")
        return 0
    finally:
        try:
            sh(f"rm -rf '{remote}'", timeout=20)
        except Exception:
            pass
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
