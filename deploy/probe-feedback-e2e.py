"""端到端验收：真发一条意见反馈，确认「入库 + 邮件发出（SMTP 250）」。

做法（不打印任何密钥）：
  1) 只读取 /etc/dbee/gateway.env 的 JWT_SECRET（本地内存，绝不回显）
  2) 用它对 sub=<测试 owner> 签一个无 ver 的 access token（旧 token 路径，跳过版本校验）
  3) 从本机 POST https://d-bee.cn/.cloud/feedback（走完整 nginx → 网关链路）
  4) 到生产库查这一行的 email_status / client / created_at（只取元数据，不打印正文）
  5) 断言 email_status='sent'（= 163 SMTP 已接受，250）

用法：python deploy/probe-feedback-e2e.py [--apply]
  默认 DRY-RUN：只签 token 并检查链路可达（不提交、不发信）
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import sys
import time
import urllib.request

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPLY = "--apply" in sys.argv
TEST_OWNER = "9999999999999999999"  # 19 位，与真实 owner 同形；无 FK，仅用于验收
TEXT = "【内部验收】意见反馈链路自测：这条来自自动化脚本，确认入库与 163 收信。"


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


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def sign_jwt(payload: dict, secret: str, ttl: int = 600) -> str:
    now = int(time.time())
    header = b64u(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = b64u(json.dumps({**payload, "iat": now, "exp": now + ttl}, separators=(",", ":")).encode())
    data = f"{header}.{body}"
    sig = hmac.new(secret.encode(), data.encode(), hashlib.sha256).digest()
    return f"{data}.{b64u(sig)}"


def main() -> int:
    dot = load_dotenv(os.path.join(REPO, ".env"))
    host = (dot.get("IP") or "").strip()
    user = (dot.get("USER") or "ubuntu").strip()
    pwd = (dot.get("SSH_PWD") or "").strip()
    if not host or not pwd:
        print("[x] 缺凭据")
        return 2

    cli = paramiko.SSHClient()
    cli.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    cli.connect(host, username=user, password=pwd, timeout=30, banner_timeout=30, auth_timeout=30)

    def sh(cmd: str, timeout: int = 60):
        i, o, e = cli.exec_command(cmd, timeout=timeout)
        i.close()
        return (o.channel.recv_exit_status(),
                o.read().decode("utf-8", "replace"),
                e.read().decode("utf-8", "replace"))

    try:
        rc, body, err = sh("sudo -n cat /etc/dbee/gateway.env")
        if rc != 0:
            print(f"[x] 读 env 失败 {err[:120]}")
            return 2
        kv = {}
        for line in body.splitlines():
            m = re.match(r"^([A-Z_]+)=(.*)$", line.strip())
            if m:
                kv[m.group(1)] = m.group(2).strip()
        secret = kv.get("JWT_SECRET", "")
        if not secret:
            print("[x] JWT_SECRET 缺失")
            return 2
        print("① env 读取完成（JWT_SECRET 指纹 sha256:%s len=%d，未回显）"
              % (hashlib.sha256(secret.encode()).hexdigest()[:8], len(secret)))

        token = sign_jwt({"sub": TEST_OWNER}, secret)
        print("② 已签测试 token（sub=%s，no ver → 跳过 token_version 校验）" % TEST_OWNER)

        if not APPLY:
            print("[--dry-run] 不提交、不发信。加 --apply 真发一条。")
            return 0

        req = urllib.request.Request(
            "https://d-bee.cn/.cloud/feedback",
            data=json.dumps({"text": TEXT, "client": "ios"}).encode(),
            headers={"content-type": "application/json",
                     "authorization": f"Bearer {token}"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                code = resp.status
                payload = resp.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            code = e.code
            payload = e.read().decode("utf-8", "replace")
        print(f"③ POST /.cloud/feedback → HTTP {code} {payload[:200]}")
        if code != 200:
            return 3

        time.sleep(2)
        rc, out, _ = sh(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n"
            "SELECT 'ROW|id=' || id || '|client=' || client || '|email=' || email_status"
            " || '|err=' || COALESCE(left(email_error, 40), '-')"
            " || '|sent_at=' || COALESCE(to_char(sent_at AT TIME ZONE 'Asia/Shanghai','MM-DD HH24:MI'), '-')"
            f" FROM public.feedback WHERE owner_id = '{TEST_OWNER}' ORDER BY id DESC LIMIT 1;\n"
            "SQL"
        )
        line = out.strip()
        print("④ 生产库这一行：" + (line or "(没有查到！)"))
        if "email=sent" not in line:
            print("[x] 邮件未确认发出（email_status != sent）")
            return 3
        print("✅ 端到端通过：反馈已入库，163 SMTP 已接受（250）")
        return 0
    finally:
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
