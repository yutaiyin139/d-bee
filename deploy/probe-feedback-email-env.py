"""【纯只读】勘察生产网关 /etc/dbee/gateway.env 的邮件通道配置。

为什么需要：
  意见反馈「直发 dbeeSupport@163.com」复用现成 SMTP 发信器（server/lib/sms.mjs），
  但 2026-11-27 的记录写着「EMAIL_PROVIDER 默认 log，待注入 163 授权码」。
  不确认生产实际值，就无法判断本次是「纯代码改动」还是「需要一次性授权码」。

安全口径（沿用 probe-vision-env.py）：
  · env 文件 0640 root:dbee，ubuntu 无直读权限 → sudo -S，密码走 stdin
  · PASS 类键只输出 sha256 前 8 位 + 长度，**绝不打印明文**
  · 本脚本不写任何本地/远端文件

用法：python deploy/probe-feedback-email-env.py
"""
from __future__ import annotations

import hashlib
import os
import re
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _load_dotenv(path: str) -> dict[str, str]:
    out: dict[str, str] = {}
    if not os.path.exists(path):
        return out
    with open(path, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


_DOT = _load_dotenv(os.path.join(REPO, ".env"))
HOST = _DOT.get("DBEE_HOST") or ""
USER = os.environ.get("DBEE_SSH_USER") or _DOT.get("USER", "ubuntu")
PWD = os.environ.get("DBEE_SSH_PWD") or _DOT.get("SSH_PWD", "")
if not HOST or not PWD:
    print("[x] .env 缺 DBEE_HOST 或 SSH_PWD")
    sys.exit(2)

ENV_FILE = "/etc/dbee/gateway.env"

NON_SECRET = [
    "EMAIL_PROVIDER",
    "EMAIL_SMTP_HOST",
    "EMAIL_SMTP_PORT",
    "EMAIL_SMTP_SECURE",
    "EMAIL_SMTP_USER",
    "EMAIL_SMTP_FROM",
    "EMAIL_SMTP_FROM_NAME",
]
SECRET = ["EMAIL_SMTP_PASS"]
# 老命名（模板注释里提过 SMTP_* 简写）一并看，确认没走另一套键
LEGACY = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS"]


def fp(v: str) -> str:
    if not v:
        return "<空>"
    return f"sha256:{hashlib.sha256(v.encode()).hexdigest()[:8]} len={len(v)}"


def main() -> int:
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, username=USER, password=PWD, timeout=30,
              banner_timeout=30, auth_timeout=30)
    try:
        _in, out, err = c.exec_command(f"sudo -S -p '' cat {ENV_FILE}", timeout=30)
        _in.write(PWD + "\n")
        _in.flush()
        body = out.read().decode("utf-8", "replace")
        code = out.channel.recv_exit_status()
        if code != 0:
            print(f"[x] 远端读取失败 exit={code}: {err.read().decode('utf-8','replace')[:200]}")
            return 1
    finally:
        c.close()

    kv: dict[str, str] = {}
    for line in body.splitlines():
        m = re.match(r"^([A-Z_]+)=(.*)$", line.strip())
        if m:
            kv[m.group(1)] = m.group(2).strip()

    print(f"═══ 生产 {ENV_FILE}（{len(kv)} 键 / {len(body)} 字节）═══")
    print("── 邮件通道（非机密，直接显示）──")
    for k in NON_SECRET:
        print(f"  {k:24s} = " + (kv[k] or "<空>" if k in kv else "<键不存在>"))
    print("── 机密（只给指纹）──")
    for k in SECRET:
        print(f"  {k:24s} = " + (fp(kv[k]) if k in kv else "<键不存在>"))
    print("── 老命名的 SMTP_* 简写（确认未使用）──")
    for k in LEGACY:
        if k in kv:
            print(f"  {k:24s} = " + (fp(kv[k]) if "PASS" in k else (kv[k] or "<空>")))
        else:
            print(f"  {k:24s} = <键不存在>")

    ok = (kv.get("EMAIL_PROVIDER") == "smtp"
          and kv.get("EMAIL_SMTP_HOST") and kv.get("EMAIL_SMTP_USER")
          and kv.get("EMAIL_SMTP_PASS"))
    print("\n判定：" + ("✅ 已是 smtp 且凭据齐全 → 本次纯代码改动"
                       if ok else "⚠️ 未就绪（provider=log 或缺凭据）→ 需一次性授权码"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
