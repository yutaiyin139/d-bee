"""上传只读探针到生产机并执行。不打印密钥。"""
from __future__ import annotations

import os
import re

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCAL = os.path.join(REPO, "deploy", "xpay-yearly-probe.cjs")
REMOTE = "/tmp/dbee-xpay-yearly-probe.cjs"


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
        sftp = cli.open_sftp()
        sftp.put(LOCAL, REMOTE)
        sftp.close()
        _i, o, e = cli.exec_command(
            "sudo -n grep -n 'buyQuantity\\|goodsPrice' /opt/dbee-gateway/lib/xpay.mjs | head -n 20; "
            f"sudo -n node {REMOTE}; rm -f {REMOTE}",
            timeout=60,
        )
        text = o.read().decode("utf-8", "replace")
        err = e.read().decode("utf-8", "replace")
    finally:
        cli.close()
    print(text.strip())
    if err.strip():
        print("stderr=" + re.sub(r"\d{1,3}(?:\.\d{1,3}){3}", "<host>", err.strip())[:300])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
