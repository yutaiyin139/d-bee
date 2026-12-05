"""只读：年卡退款后本地订单、权益日期、推送留痕。不打印用户、单号全文、报文。"""
from __future__ import annotations

import os
import re

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL = r"""
SELECT 'order|' || COALESCE(po.product_id,'-')
    || '|' || COALESCE(po.status,'-')
    || '|m=' || COALESCE(po.months::text,'-')
    || '|cents=' || COALESCE(po.amount_cents::text,'-')
    || '|tail' || right(po.order_no, 4)
    || '|ent=' || COALESCE(e.plan,'-')
    || '|src=' || COALESCE(e.source,'-')
    || '|until=' || COALESCE(to_char(e.pro_until AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI'), '-')
    || '|revoked=' || COALESCE(xt.revoked::text, '-')
    || '|ch=' || COALESCE(xt.channel, '-')
    || '|qty=' || COALESCE(xt.quantity::text, '-')
FROM payment_orders po
JOIN entitlements e ON e.owner_id = po.owner_id
LEFT JOIN xpay_transactions xt ON xt.out_trade_no = po.order_no
WHERE po.provider = 'wechat_xpay'
  AND po.product_id = 'dbee_pro_yearly'
  AND po.amount_cents = 12800
  AND po.created_at > now() - interval '1 day'
  AND po.status = 'paid'
ORDER BY po.created_at DESC
LIMIT 3;

SELECT 'sib|' || COALESCE(po2.product_id,'-')
    || '|' || COALESCE(po2.status,'-')
    || '|m=' || COALESCE(po2.months::text,'-')
    || '|cents=' || COALESCE(po2.amount_cents::text,'-')
    || '|day=' || to_char(po2.created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD')
    || '|tail' || right(po2.order_no, 4)
FROM payment_orders po
JOIN payment_orders po2 ON po2.owner_id = po.owner_id
WHERE po.provider = 'wechat_xpay'
  AND po.product_id = 'dbee_pro_yearly'
  AND po.amount_cents = 12800
  AND po.status = 'paid'
  AND po.created_at > now() - interval '1 day'
ORDER BY po2.created_at;

SELECT 'note|' || to_char(created_at AT TIME ZONE 'Asia/Shanghai', 'HH24:MI:SS')
    || '|' || COALESCE(event,'-')
    || '|ok=' || COALESCE(processed::text,'-')
    || '|err=' || left(COALESCE(error,''), 60)
FROM xpay_notifications
WHERE created_at > now() - interval '8 hours'
ORDER BY created_at DESC
LIMIT 15;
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
        _j, lo, _le = cli.exec_command(
            "sudo -n journalctl -u dbee-gateway --since '3 hours ago' --no-pager "
            "| grep -E 'refund|解密|revoke' | grep -v -E 'paySig|signature|signData|session' | tail -n 30",
            timeout=40,
        )
        logs = lo.read().decode("utf-8", "replace")
    finally:
        cli.close()
    print(text.strip() or "(empty)")
    if err.strip():
        print("sqlerr=" + re.sub(r"\d{1,3}(?:\.\d{1,3}){3}", "<host>", err.strip())[:240])
    redacted = re.sub(r"out_trade_no=\S+", "out_trade_no=<no>", logs)
    redacted = re.sub(r"owner=\S+", "owner=<id>", redacted)
    print("--- logs ---")
    print(redacted.strip() or "(no refund/decrypt lines)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
