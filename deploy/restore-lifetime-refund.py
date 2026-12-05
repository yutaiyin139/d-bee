"""把已退款的终身会员调回退款前的 Pro 到期日。不调用会清空会员的 revoke。

只处理今天这一笔：微信已退款、本地仍是 lifetime、退款前到期日是 2027-01-28 00:04。

用法：
  python deploy/restore-lifetime-refund.py --apply
"""
from __future__ import annotations

import os
import re
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPLY = "--apply" in sys.argv
FIX = r"""
DO $$
DECLARE
  n int;
BEGIN
  SELECT count(*) INTO n
  FROM payment_orders po
  JOIN entitlements e ON e.owner_id = po.owner_id
  JOIN xpay_transactions xt ON xt.out_trade_no = po.order_no
  WHERE po.product_id = 'dbee_lifetime'
    AND po.amount_cents = 29800
    AND po.status = 'paid'
    AND po.provider = 'wechat_xpay'
    AND po.created_at > now() - interval '1 day'
    AND right(po.order_no, 4) = '1616'
    AND e.plan = 'lifetime'
    AND e.pro_until IS NULL
    AND e.source = 'wechat'
    AND xt.plan = 'lifetime'
    AND xt.revoked = false;
  IF n <> 1 THEN
    RAISE EXCEPTION 'lifetime refund target count %', n;
  END IF;

  UPDATE entitlements e
     SET plan = 'pro',
         pro_until = timestamptz '2027-01-28 00:04:00+08',
         source = 'wechat',
         updated_at = now()
    FROM payment_orders po
   WHERE po.owner_id = e.owner_id
     AND po.product_id = 'dbee_lifetime'
     AND po.status = 'paid'
     AND right(po.order_no, 4) = '1616'
     AND po.created_at > now() - interval '1 day'
     AND e.plan = 'lifetime';

  UPDATE xpay_transactions xt
     SET revoked = true, revoked_reason = 'refund', revoked_at = now()
    FROM payment_orders po
   WHERE po.order_no = xt.out_trade_no
     AND po.product_id = 'dbee_lifetime'
     AND right(po.order_no, 4) = '1616'
     AND po.created_at > now() - interval '1 day'
     AND xt.revoked = false;

  UPDATE payment_orders
     SET status = 'refunded', updated_at = now()
   WHERE product_id = 'dbee_lifetime'
     AND status = 'paid'
     AND right(order_no, 4) = '1616'
     AND created_at > now() - interval '1 day';
END $$;
SELECT 'until=' || COALESCE(to_char(e.pro_until AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI'), '-')
    || '|plan=' || COALESCE(e.plan, '-')
    || '|src=' || COALESCE(e.source, '-')
    || '|order=' || COALESCE(po.status, '-')
    || '|revoked=' || COALESCE(xt.revoked::text, '-')
FROM payment_orders po
JOIN entitlements e ON e.owner_id = po.owner_id
LEFT JOIN xpay_transactions xt ON xt.out_trade_no = po.order_no
WHERE po.product_id = 'dbee_lifetime'
  AND right(po.order_no, 4) = '1616'
  AND po.created_at > now() - interval '1 day';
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
    try:
        _i, o, e = cli.exec_command(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n" + FIX + "\nSQL",
            timeout=40,
        )
        text = o.read().decode("utf-8", "replace")
        err = e.read().decode("utf-8", "replace")
        rc = o.channel.recv_exit_status()
    finally:
        cli.close()
    safe = re.sub(r"wx:[A-Za-z0-9_-]+", "wx:<id>", text)
    print(safe.strip())
    if rc != 0:
        tail = (err or text).strip().splitlines()
        print("[x] 回退失败")
        if tail:
            print(re.sub(r"wx:[A-Za-z0-9_-]+", "wx:<id>", tail[-1])[:240])
        return 3
    if "until=2027-01-28 00:04" not in text or "plan=pro" not in text or "order=refunded" not in text or "revoked=true" not in text:
        print("[x] 回退后的会员状态不对")
        return 3
    print("验收通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
