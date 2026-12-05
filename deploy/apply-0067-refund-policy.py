"""按公示规则退款：7 天全额，之后按未使用时长。

只做两件事：
  1. 执行 db/migrations/0067-refund-policy.sql
  2. 替换网关里的退款文件并重启

不改 gateway.env，不跑 deploy-gateway.sh。

用法：
  python deploy/apply-0067-refund-policy.py --apply
"""
from __future__ import annotations

import os
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0067-refund-policy.sql"
FILES = [
    "server/lib/xpay.mjs",
    "server/lib/apppay.mjs",
    "server/lib/userRefund.mjs",
    "server/lib/refundQuote.mjs",
]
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


def ok_flag(text: str, name: str) -> bool:
    return f"{name}=true" in text or f"{name}=t" in text


def main() -> int:
    sql = open(os.path.join(REPO, "db", "migrations", SQL_NAME), encoding="utf-8").read()
    if "finish_user_refund" not in sql or "undo_honey_pro" not in sql:
        print("[x] 迁移不完整")
        return 2
    for rel in FILES:
        text = open(os.path.join(REPO, rel), encoding="utf-8").read()
        if rel.endswith("refundQuote.mjs") and "quotePaidRefund" not in text:
            print("[x] refundQuote.mjs 没有报价函数")
            return 2
        if rel.endswith("userRefund.mjs") and "quotePaidRefund" not in text:
            print("[x] userRefund.mjs 没有按规则报价")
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

    remote = "/tmp/dbee-mig-0067"
    try:
        sh(f"rm -rf '{remote}' && mkdir -p '{remote}' && chmod 700 '{remote}'")
        sftp = cli.open_sftp()
        sftp.put(os.path.join(REPO, "db", "migrations", SQL_NAME), f"{remote}/{SQL_NAME}")
        for rel in FILES:
            sftp.put(os.path.join(REPO, rel), f"{remote}/{os.path.basename(rel)}")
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
            "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0067';\n"
            "SELECT 'COL=' || EXISTS (SELECT 1 FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'payment_orders' AND column_name = 'user_refund_cents');\n"
            "SELECT 'FINISH=' || (to_regprocedure('public.finish_user_refund(text,integer,boolean,integer,integer,integer)') IS NOT NULL);\n"
            "SELECT 'HONEY=' || (to_regprocedure('public.undo_honey_pro(text)') IS NOT NULL);\n"
            "SQL"
        )
        print(out.strip())
        if "MIG=1" not in out or not ok_flag(out, "COL") or not ok_flag(out, "FINISH") or not ok_flag(out, "HONEY"):
            print("[x] 迁移验收未通过")
            return 3

        print("=== 网关 ===")
        for name in ("xpay.mjs", "apppay.mjs", "userRefund.mjs", "refundQuote.mjs"):
            rc, out, err = sh(f"node --check '{remote}/{name}'")
            if rc != 0:
                print(f"[x] 语法检查失败 {name}")
                tail = (err or out).strip().splitlines()
                if tail:
                    print(tail[-1][:200])
                return 3

        backup = " && ".join(
            f"sudo -n cp -a '{REMOTE_LIB}/{name}' '{REMOTE_LIB}/{name}.bak-0067'"
            for name in ("xpay.mjs", "apppay.mjs", "userRefund.mjs")
        )
        rc, out, err = sh(backup)
        if rc != 0:
            print("[x] 备份失败，未替换文件")
            return 3
        copy = " && ".join(
            f"sudo -n cp '{remote}/{name}' '{REMOTE_LIB}/{name}' && "
            f"sudo -n chown --reference='{REMOTE_LIB}/xpay.mjs.bak-0067' '{REMOTE_LIB}/{name}' && "
            f"sudo -n chmod --reference='{REMOTE_LIB}/xpay.mjs.bak-0067' '{REMOTE_LIB}/{name}'"
            for name in ("xpay.mjs", "apppay.mjs", "userRefund.mjs", "refundQuote.mjs")
        )
        rc, out, err = sh(copy)
        if rc != 0:
            print("[x] 替换失败，正在回滚")
            sh(
                f"sudo -n cp -a '{REMOTE_LIB}/xpay.mjs.bak-0067' '{REMOTE_LIB}/xpay.mjs' && "
                f"sudo -n cp -a '{REMOTE_LIB}/apppay.mjs.bak-0067' '{REMOTE_LIB}/apppay.mjs' && "
                f"sudo -n cp -a '{REMOTE_LIB}/userRefund.mjs.bak-0067' '{REMOTE_LIB}/userRefund.mjs'"
            )
            return 3
        rc, out, err = sh("sudo -n systemctl restart dbee-gateway")
        if rc != 0:
            print("[x] 重启失败，正在回滚")
            sh(
                f"sudo -n cp -a '{REMOTE_LIB}/xpay.mjs.bak-0067' '{REMOTE_LIB}/xpay.mjs' && "
                f"sudo -n cp -a '{REMOTE_LIB}/apppay.mjs.bak-0067' '{REMOTE_LIB}/apppay.mjs' && "
                f"sudo -n cp -a '{REMOTE_LIB}/userRefund.mjs.bak-0067' '{REMOTE_LIB}/userRefund.mjs' && "
                "sudo -n systemctl restart dbee-gateway"
            )
            return 3
        rc, out, err = sh(
            "sleep 3; curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/.cloud/healthz; echo"
        )
        code = out.strip()
        print("healthz=" + code)
        if code != "200":
            print("[x] 健康检查失败，正在回滚")
            sh(
                f"sudo -n cp -a '{REMOTE_LIB}/xpay.mjs.bak-0067' '{REMOTE_LIB}/xpay.mjs' && "
                f"sudo -n cp -a '{REMOTE_LIB}/apppay.mjs.bak-0067' '{REMOTE_LIB}/apppay.mjs' && "
                f"sudo -n cp -a '{REMOTE_LIB}/userRefund.mjs.bak-0067' '{REMOTE_LIB}/userRefund.mjs' && "
                "sudo -n systemctl restart dbee-gateway"
            )
            return 3
        rc, out, err = sh(
            "curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:8080/.cloud/payment/refund/preview "
            "-H 'content-type: application/json' --data '{}'; echo"
        )
        preview = out.strip()
        print("preview=" + preview)
        rc, out, err = sh(f"sudo -n grep -c 'quotePaidRefund' '{REMOTE_LIB}/userRefund.mjs'")
        print("quote=" + out.strip())
        if preview != "401" or out.strip() == "0":
            print("[x] 新退款代码未生效")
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
