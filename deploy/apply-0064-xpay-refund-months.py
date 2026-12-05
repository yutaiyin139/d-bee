"""退款按月数回退，并把今天这笔已退的年卡从 2028-01-28 扣回 12 个月。

只执行 db/migrations/0064-xpay-refund-subtract-months.sql，再对唯一一笔
「已支付、未撤销、有效期 2028-01-28」的年卡调用 revoke。
不改网关文件，不改 gateway.env。

用法：
  python deploy/apply-0064-xpay-refund-months.py --apply
"""
from __future__ import annotations

import os
import re
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0064-xpay-refund-subtract-months.sql"
SQL_LOCAL = os.path.join(REPO, "db", "migrations", SQL_NAME)
APPLY = "--apply" in sys.argv

FIX = r"""
DO $$
DECLARE
  n int;
  v_order text;
BEGIN
  SELECT count(*) INTO n
  FROM payment_orders po
  JOIN entitlements e ON e.owner_id = po.owner_id
  JOIN xpay_transactions xt ON xt.out_trade_no = po.order_no
  WHERE po.product_id = 'dbee_pro_yearly'
    AND po.amount_cents = 12800
    AND po.status = 'paid'
    AND xt.revoked = false
    AND po.created_at > now() - interval '1 day'
    AND e.plan = 'pro'
    AND e.source = 'wechat'
    AND to_char(e.pro_until AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') = '2028-01-28';
  IF n <> 1 THEN
    RAISE EXCEPTION 'yearly refund target count %', n;
  END IF;
  SELECT po.order_no INTO v_order
  FROM payment_orders po
  JOIN entitlements e ON e.owner_id = po.owner_id
  JOIN xpay_transactions xt ON xt.out_trade_no = po.order_no
  WHERE po.product_id = 'dbee_pro_yearly'
    AND po.amount_cents = 12800
    AND po.status = 'paid'
    AND xt.revoked = false
    AND po.created_at > now() - interval '1 day'
    AND e.plan = 'pro'
    AND e.source = 'wechat'
    AND to_char(e.pro_until AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') = '2028-01-28';
  PERFORM public.revoke_xpay_purchase(v_order, NULL, 'refund');
END $$;
SELECT 'until=' || COALESCE(to_char(e.pro_until AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI'), '-')
    || '|plan=' || COALESCE(e.plan, '-')
    || '|src=' || COALESCE(e.source, '-')
    || '|order=' || COALESCE(po.status, '-')
    || '|revoked=' || COALESCE(xt.revoked::text, '-')
FROM payment_orders po
JOIN entitlements e ON e.owner_id = po.owner_id
LEFT JOIN xpay_transactions xt ON xt.out_trade_no = po.order_no
WHERE po.product_id = 'dbee_pro_yearly'
  AND po.amount_cents = 12800
  AND po.created_at > now() - interval '1 day'
  AND right(po.order_no, 4) = '6534';
"""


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
    if not os.path.isfile(SQL_LOCAL):
        print("[x] 缺少迁移")
        return 2
    body = open(SQL_LOCAL, encoding="utf-8").read()
    if "make_interval(months => v_months)" not in body:
        print("[x] 迁移没有按月回退")
        return 2
    print("=== 本地 ===")
    print(f"  模式 = {'APPLY' if APPLY else 'DRY-RUN'}")
    print(f"  SQL = {SQL_NAME} bytes={os.path.getsize(SQL_LOCAL)}")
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
    try:
        cli.connect(host, username=user, password=pwd, timeout=30, banner_timeout=30, auth_timeout=30)
    except Exception as e:
        detail = re.sub(r"\d{1,3}(?:\.\d{1,3}){3}", "<host>", str(e))
        print(f"[x] SSH 连接失败：{type(e).__name__} {detail[:180]}")
        return 1

    def sh(cmd: str, timeout: int = 120) -> tuple[int, str, str]:
        _i, o, e = cli.exec_command(cmd, timeout=timeout)
        return o.channel.recv_exit_status(), o.read().decode("utf-8", "replace"), e.read().decode("utf-8", "replace")

    remote_dir = "/tmp/dbee-mig-0064"
    try:
        sh(f"rm -rf '{remote_dir}' && mkdir -p '{remote_dir}' && chmod 700 '{remote_dir}'")
        sftp = cli.open_sftp()
        sftp.put(SQL_LOCAL, f"{remote_dir}/{SQL_NAME}")
        sftp.close()
        print("=== 迁移 ===")
        rc, out, err = sh(
            f"sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -f - < '{remote_dir}/{SQL_NAME}'"
        )
        if rc != 0:
            print("[x] 迁移失败")
            tail = (err or out).strip().splitlines()
            if tail:
                print(tail[-1][:240])
            return 3
        rc, out, err = sh(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n"
            "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0064';\n"
            "SELECT 'SUB=' || (position('make_interval(months => v_months)' in "
            "pg_get_functiondef('public.revoke_xpay_purchase(text,text,text)'::regprocedure)) > 0);\n"
            "SQL"
        )
        print(out.strip())
        if "MIG=1" not in out or "SUB=true" not in out:
            print("[x] 迁移验收未通过")
            return 3
        print("=== 回退这笔年卡 ===")
        rc, out, err = sh(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n" + FIX + "\nSQL"
        )
        safe = re.sub(r"wx:[A-Za-z0-9_-]+", "wx:<id>", out)
        print(safe.strip())
        if rc != 0:
            tail = (err or out).strip().splitlines()
            print("[x] 回退失败")
            if tail:
                print(re.sub(r"wx:[A-Za-z0-9_-]+", "wx:<id>", tail[-1])[:240])
            return 3
        if "until=2027-01-28" not in out or "order=refunded" not in out or "revoked=true" not in out:
            print("[x] 回退后的日期或订单状态不对")
            return 3
        print("验收通过")
        return 0
    finally:
        try:
            sh(f"rm -rf '{remote_dir}'", timeout=20)
        except Exception:
            pass
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
