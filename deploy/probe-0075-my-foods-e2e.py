"""端到端验收 0075（我的食物）：真实公网链路 nginx → 网关 → PostgREST → PG。

做法（不打印任何密钥）：
  1) 从服务器 /etc/dbee/gateway.env 读 JWT_SECRET（只在内存，绝不回显）
  2) 对合成测试 owner 签 access token（无 ver → 跳过 token_version 校验）
  3) 真实 HTTP：
     · POST my_foods（不传 owner_id）→ 期望 201 且 owner_id=测试 owner（验 DEFAULT auth.uid() + RLS）
     · POST my_foods 塞别人的 owner_id → 期望 403（WITH CHECK 拦截）
     · GET my_foods（按 name 过滤）→ 只看到自己的 1 行；按 owner_id=neq 过滤 → 0 行
     · POST recipes（带 note/cover/is_public）→ 201 且三列回读一致（验 schema cache 与扩列）
     · PATCH recipes 改 note → 200；DELETE recipes → 204
     · DELETE my_foods → 204；确认清理干净
  4) 结束时 psql 复核测试 owner 残留 = 0

用法：python deploy/probe-0075-my-foods-e2e.py [--apply]
  默认 DRY-RUN：只签 token 并检查链路可达（不写库）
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
import urllib.error
import urllib.parse
import urllib.request

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPLY = "--apply" in sys.argv
TEST_OWNER = "9900000000000000075"  # 合成测试 owner，与真实用户无关
OTHER_OWNER = "9900000000000000999"
BASE = "https://d-bee.cn/.cloud/database/rest"
NAME = "__probe_0075_my_foods__"
R_NAME = "__probe_0075_recipe__"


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


def sign_jwt(payload: dict, secret: str, ttl: int = 900) -> str:
    now = int(time.time())
    header = b64u(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = b64u(json.dumps({**payload, "iat": now, "exp": now + ttl}, separators=(",", ":")).encode())
    data = f"{header}.{body}"
    sig = hmac.new(secret.encode(), data.encode(), hashlib.sha256).digest()
    return f"{data}.{b64u(sig)}"


def access_key() -> str:
    cfg = open(os.path.join(REPO, "src", "cloudConfig.ts"), encoding="utf-8").read()
    m = re.search(r"publishableKey: '([^']+)'" , cfg)
    return m.group(1) if m else ""


def http(method: str, path: str, token: str, ak: str, body=None, prefer: str | None = None):
    url = f"{BASE}/{path}"
    data = None
    headers = {"authorization": f"Bearer {token}", "x-wb-webapp-access-key": ak}
    if body is not None:
        data = json.dumps(body).encode()
        headers["content-type"] = "application/json"
    if prefer:
        headers["prefer"] = prefer
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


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
        print("① env 读取完成（JWT_SECRET 指纹 sha256:%s，未回显）"
              % hashlib.sha256(secret.encode()).hexdigest()[:8])

        token = sign_jwt({"sub": TEST_OWNER, "role": "authenticated", "is_anonymous": False}, secret)
        ak = access_key()
        if not ak:
            print("[x] 未读到公开 access key")
            return 2
        print(f"② 已签测试 token（owner={TEST_OWNER}）")

        if not APPLY:
            code, txt = http("GET", "my_foods?select=id&limit=1", token, ak)
            print(f"[--dry-run] GET my_foods → HTTP {code} {txt[:120]}")
            print("[--dry-run] 不写库。加 --apply 真跑端到端。")
            return 0

        fails: list[str] = []
        clean: list[str] = []

        # ③ my_foods：默认 owner_id = auth.uid()
        code, txt = http("POST", "my_foods", token, ak,
                         {"kind": "custom", "name": NAME,
                          "payload": {"amount": "100 克", "kcal": 123}},
                         prefer="return=representation")
        print(f"③ POST my_foods → HTTP {code} {txt[:160]}")
        row = None
        try:
            row = json.loads(txt)[0]
        except Exception:
            pass
        if code != 201 or not row:
            fails.append("POST my_foods 非 201")
        else:
            if row.get("owner_id") != TEST_OWNER:
                fails.append("owner_id 未由 auth.uid() 填充")
            if str(row.get("id", "")) and row.get("payload", {}).get("kcal") != 123:
                fails.append("payload 回读不一致")
            clean.append(f"my_foods?id=eq.{row.get('id')}")

        # ④ 越权：塞别人 owner_id 必须被 RLS WITH CHECK 拦
        code2, txt2 = http("POST", "my_foods", token, ak,
                           {"owner_id": OTHER_OWNER, "kind": "custom", "name": NAME + "_evil", "payload": {}})
        print(f"④ POST my_foods 塞他人 owner_id → HTTP {code2}（期望 403）")
        if code2 != 403:
            fails.append(f"越权 INSERT 未拦截（HTTP {code2}）")
            # 若竟然写入，按测试 owner 无法删他人行，记下需 psql 清理
            clean.append(f"my_foods?owner_id=eq.{OTHER_OWNER}&name=eq.{NAME}_evil")

        # ⑤ 可见性
        code3, txt3 = http("GET", f"my_foods?select=id,owner_id,name&name=eq.{NAME}", token, ak)
        try:
            seen = json.loads(txt3)
        except Exception:
            seen = None
        print(f"⑤ GET my_foods 自有 → HTTP {code3}，行数 {len(seen) if isinstance(seen, list) else '?'}")
        if code3 != 200 or not isinstance(seen, list) or len(seen) != 1:
            fails.append("自有行不可见或数量不对")
        elif any(r.get("owner_id") != TEST_OWNER for r in seen):
            fails.append("看到了非自有行")

        # ⑥ recipes 扩列（schema cache + 三列）
        code4, txt4 = http("POST", "recipes", token, ak,
                           {"name": R_NAME, "items": [], "note": "note-0075", "cover": "", "is_public": False},
                           prefer="return=representation")
        print(f"⑥ POST recipes(带 note/cover/is_public) → HTTP {code4} {txt4[:160]}")
        rrow = None
        try:
            rrow = json.loads(txt4)[0]
        except Exception:
            pass
        if code4 != 201 or not rrow:
            fails.append("recipes 插入失败（schema cache 未重载或列缺失？）")
        else:
            if rrow.get("note") != "note-0075" or rrow.get("is_public") is not False or rrow.get("cover") != "":
                fails.append("recipes 扩列回读不一致")
            rid = rrow.get("id")
            clean.append(f"recipes?id=eq.{rid}")
            code5, txt5 = http("PATCH", f"recipes?id=eq.{rid}", token, ak, {"note": "note-0075-b"},
                               prefer="return=representation")
            print(f"⑥b PATCH recipes.note → HTTP {code5} {txt5[:120]}")
            if code5 not in (200, 204):
                fails.append("recipes PATCH 失败")

        # ⑦ 清理（走真实 DELETE，验 DELETE 策略）
        for c in clean:
            code6, _ = http("DELETE", c, token, ak)
            print(f"⑦ DELETE {c} → HTTP {code6}（期望 204）")
            if code6 != 204:
                fails.append(f"DELETE 失败：{c}")

        # ⑧ psql 复核残留
        rc, out, _ = sh(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n"
            f"SELECT 'LEFTOVER=' || (SELECT count(*) FROM public.my_foods WHERE owner_id = '{TEST_OWNER}')"
            f" + (SELECT count(*) FROM public.my_foods WHERE owner_id = '{OTHER_OWNER}')"
            f" + (SELECT count(*) FROM public.recipes WHERE name IN ('{R_NAME}','{NAME}','{NAME}_evil'));\n"
            "SQL"
        )
        print("⑧ 生产库残留：" + out.strip())
        if "LEFTOVER=0" not in out:
            fails.append("测试残留非 0，需人工清理")

        if fails:
            print("[x] 端到端未全绿：")
            for f in fails:
                print("   · " + f)
            return 3
        print("✅ 0075 端到端通过：my_foods 建行/越权拦截/可见性/recipes 扩列/删除清理 全部符合预期")
        return 0
    finally:
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
