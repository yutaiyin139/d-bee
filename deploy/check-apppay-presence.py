"""只打印安卓支付凭据是否已配置，不打印值，不改服务器。"""
from __future__ import annotations

import os
import re

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEYS = [
    "WECHAT_PAY_APPID",
    "WECHAT_PAY_MCHID",
    "WECHAT_PAY_SERIAL_NO",
    "WECHAT_PAY_PRIVATE_KEY",
    "WECHAT_PAY_APIV3_KEY",
    "WECHAT_PAY_PLATFORM_CERT",
    "ALIPAY_APP_ID",
    "ALIPAY_PRIVATE_KEY",
    "ALIPAY_PUBLIC_KEY",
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
        pattern = "|".join(KEYS)
        _i, o, e = cli.exec_command(
            f"sudo -n grep -E '^({pattern})=' /etc/dbee/gateway.env || true",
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
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
