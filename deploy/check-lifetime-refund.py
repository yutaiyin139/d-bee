"""只读：今天这笔终身订单的微信状态和本地会员。不打印用户、单号全文。"""
from __future__ import annotations

import os
import re

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL = r"""
SELECT 'life|' || COALESCE(po.status,'-')
    || '|cents=' || COALESCE(po.amount_cents::text,'-')
    || '|tail' || right(po.order_no, 4)
    || '|ent=' || COALESCE(e.plan,'-')
    || '|src=' || COALESCE(e.source,'-')
    || '|until=' || COALESCE(to_char(e.pro_until AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI'), '-')
    || '|revoked=' || COALESCE(xt.revoked::text,'-')
    || '|xtplan=' || COALESCE(xt.plan,'-')
    || '|upd=' || COALESCE(to_char(e.updated_at AT TIME ZONE 'Asia/Shanghai', 'MM-DD HH24:MI'), '-')
FROM payment_orders po
JOIN entitlements e ON e.owner_id = po.owner_id
LEFT JOIN xpay_transactions xt ON xt.out_trade_no = po.order_no
WHERE po.provider = 'wechat_xpay'
  AND po.product_id = 'dbee_lifetime'
  AND po.created_at > now() - interval '1 day'
ORDER BY po.created_at DESC
LIMIT 5;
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
        text = o.read().decode("utf-8", "replace")
        err = e.read().decode("utf-8", "replace")
    finally:
        cli.close()
    print(text.strip() or "(empty)")
    if err.strip():
        print("sqlerr=" + re.sub(r"\d{1,3}(?:\.\d{1,3}){3}", "<host>", err.strip())[:240])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
