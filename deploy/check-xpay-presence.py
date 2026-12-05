"""只打印虚拟支付五项是否已配置，不打印值，不改服务器。"""
from __future__ import annotations

import os
import re

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEYS = [
    "XPAY_OFFER_ID",
    "XPAY_APP_KEY",
    "XPAY_PUSH_TOKEN",
    "XPAY_PUSH_AES_KEY",
    "WECHAT_SESSION_ENC_KEY",
    "XPAY_SANDBOX",
]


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
        _i, o, e = cli.exec_command(
            "sudo -n grep -E '^(XPAY_OFFER_ID|XPAY_APP_KEY|XPAY_PUSH_TOKEN|XPAY_PUSH_AES_KEY|WECHAT_SESSION_ENC_KEY|XPAY_SANDBOX)=' /etc/dbee/gateway.env || true",
            timeout=30,
        )
        text = o.read().decode("utf-8", "replace")
        err = e.read().decode("utf-8", "replace")
    finally:
        cli.close()
    found: dict[str, str] = {}
    for line in text.splitlines():
        if "=" not in line:
            continue
        k, v = line.split("=", 1)
        found[k.strip()] = "set" if v.strip() else "empty"
    for k in KEYS:
        print(f"{k}={found.get(k, 'missing')}")
    if err.strip():
        print("stderr=" + re.sub(r"\d{1,3}(?:\.\d{1,3}){3}", "<host>", err.strip())[:180])
    required = KEYS[:-1]
    if any(found.get(k) != "set" for k in required) or found.get("XPAY_SANDBOX") == "set":
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
