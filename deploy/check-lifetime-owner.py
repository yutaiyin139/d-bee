"""只读：终身退款账号上还有哪些已支付订单。不打印用户、单号全文。"""
from __future__ import annotations

import os
import re

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL = r"""
SELECT 'cmp|life_vs_apple=' || CASE WHEN a.owner_id = b.owner_id THEN 'same' ELSE 'diff' END
FROM payment_orders a, payment_orders b
WHERE a.product_id = 'dbee_lifetime' AND right(a.order_no, 4) = '1616' AND a.created_at > now() - interval '1 day'
  AND b.product_id = 'dbee_pro_yearly' AND right(b.order_no, 4) = '1927' AND b.created_at > now() - interval '1 day';

SELECT 'cmp|life_vs_android_year=' || CASE WHEN a.owner_id = c.owner_id THEN 'same' ELSE 'diff' END
FROM payment_orders a, payment_orders c
WHERE a.product_id = 'dbee_lifetime' AND right(a.order_no, 4) = '1616' AND a.created_at > now() - interval '1 day'
  AND c.product_id = 'dbee_pro_yearly' AND right(c.order_no, 4) = '6534' AND c.created_at > now() - interval '1 day';

SELECT 'row|' || COALESCE(po.product_id,'-')
    || '|' || COALESCE(po.status,'-')
    || '|cents=' || COALESCE(po.amount_cents::text,'-')
    || '|tail' || right(po.order_no, 4)
    || '|revoked=' || COALESCE(xt.revoked::text,'-')
    || '|day=' || to_char(po.created_at AT TIME ZONE 'Asia/Shanghai', 'MM-DD HH24:MI')
FROM payment_orders po
LEFT JOIN xpay_transactions xt ON xt.out_trade_no = po.order_no
WHERE po.owner_id = (
  SELECT owner_id FROM payment_orders
  WHERE product_id = 'dbee_lifetime' AND right(order_no, 4) = '1616'
    AND created_at > now() - interval '1 day'
  LIMIT 1
)
  AND po.status IN ('paid', 'refunded')
ORDER BY po.created_at;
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
    dot = load_dotenv(os.path.join(REPO, ".env"))
    host = (dot.get("IP") or "").strip()
    user = (dot.get("USER") or "ubuntu").strip()
    if user == "dbee_app":
        user = "ubuntu"
    pwd = (dot.get("SSH_PWD") or "").strip()
    cli = paramiko.SSHClient()
    cli.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    cli.connect(host, username=user, password=pwd, timeout=30, banner_timeout=30, auth_timeout=30)
    try:
        remote = "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n" + SQL + "SQL"
        _i, o, e = cli.exec_command(remote, timeout=40)
        print(o.read().decode("utf-8", "replace").strip() or "(empty)")
        err = e.read().decode("utf-8", "replace")
    finally:
        cli.close()
    if err.strip():
        print("sqlerr=" + re.sub(r"\d{1,3}(?:\.\d{1,3}){3}", "<host>", err.strip())[:240])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
