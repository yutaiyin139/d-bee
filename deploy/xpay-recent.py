"""只读：最近虚拟支付订单的档位、金额、单号长度。不打印单号全文、用户或签名。"""
from __future__ import annotations

import os
import re

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL = r"""
SELECT to_char(created_at AT TIME ZONE 'Asia/Shanghai', 'MM-DD HH24:MI')
       || '|' || COALESCE(product_id, '-')
       || '|' || COALESCE(amount_cents::text, '-')
       || '|' || COALESCE(status, '-')
       || '|' || COALESCE(provider, '-')
       || '|' || length(order_no)::text
       || '|tail' || right(order_no, 4)
FROM payment_orders
WHERE created_at > now() - interval '2 days'
  AND provider IN ('wechat', 'wechat_xpay')
ORDER BY created_at DESC
LIMIT 12;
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
    if not host or not pwd:
        print("[x] 凭据文件缺主机或 SSH_PWD")
        return 2
    cli = paramiko.SSHClient()
    cli.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    cli.connect(host, username=user, password=pwd, timeout=30, banner_timeout=30, auth_timeout=30)
    try:
        remote = "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n" + SQL + "SQL"
        _i, o, e = cli.exec_command(remote, timeout=40)
        text = o.read().decode("utf-8", "replace")
        err = e.read().decode("utf-8", "replace")
        rc = o.channel.recv_exit_status()
        _j, lo, le = cli.exec_command(
            "sudo -n journalctl -u dbee-gateway --since '6 hours ago' --no-pager "
            "| grep -E '\\[xpay\\]' | grep -v -E 'paySig|signature|signData|session' | tail -n 20",
            timeout=40,
        )
        logs = lo.read().decode("utf-8", "replace")
        logerr = le.read().decode("utf-8", "replace")
    finally:
        cli.close()
    print(text.strip() or "(no wechat orders in 2 days)")
    if err.strip():
        print("sqlerr=" + re.sub(r"\d{1,3}(?:\.\d{1,3}){3}", "<host>", err.strip())[:240])
    redacted = re.sub(r"owner=\S+", "owner=<id>", logs)
    redacted = re.sub(r"appid=\S+", "appid=<id>", redacted)
    redacted = re.sub(r"out_trade_no=\S+", "out_trade_no=<no>", redacted)
    print("--- logs ---")
    print(redacted.strip() or "(no xpay log lines)")
    if logerr.strip():
        print("logerr=" + re.sub(r"\d{1,3}(?:\.\d{1,3}){3}", "<host>", logerr.strip())[:180])
    return 0 if rc == 0 else 3


if __name__ == "__main__":
    raise SystemExit(main())
