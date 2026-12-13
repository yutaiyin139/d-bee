"""手术式部署「意见反馈」到自建网关（2026-12-13）。

🔴 为什么不用 deploy/deploy-gateway.sh：
   它整体重渲染 /etc/dbee/gateway.env；.secrets.local 缺失时 load_secret 会静默生成
   新 IDENT_PEPPER / JWT_SECRET → 全站 ident_hash 失配、全员登出。不可逆。
   本脚本**完全不碰 env**，只同步 4 个 .mjs + 重启 + 验收。

范围（严格限定）：
  server/lib/{app,config,sms,feedback}.mjs → /opt/dbee-gateway/lib/
  ✗ 不动 index.mjs、不动 env、不动 nginx、不动其它 lib 文件
    （本地 userRefund.mjs 与生产仅差一行注释，本次刻意不部署，保持零扩散）

安全：
  · 逐文件 sha256 对比，只上传真正变化的文件
  · 落盘前备份到 /etc/dbee/.bak-<ts>-feedback/
  · 落盘后回读 sha256 逐字断言
  · 重启后 healthz 必须 ok:true；再打一次 /.cloud/feedback（无 Bearer）必须 401
  · 任一步失败 → 回滚 4 个文件并重启，线上回到部署前

用法：
  python deploy/apply-feedback-gateway.py --dry-run   # 只读对比
  python deploy/apply-feedback-gateway.py             # 正式部署
退出码：0 成功/无需改动 · 1 失败已回滚 · 2 本地前置不满足 · 3 断言失败已回滚
"""
from __future__ import annotations

import hashlib
import os
import re
import sys
import time

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB_DIR = "/opt/dbee-gateway/lib"
TARGET_FILES = ("app.mjs", "config.mjs", "sms.mjs", "feedback.mjs")
DRY_RUN = "--dry-run" in sys.argv

# 本地文件必须含这些锚点，否则不上传（防「拷错版本」）
ANCHORS = {
    "app.mjs": ("createFeedbackHandlers", "/.cloud/feedback"),
    "config.mjs": ("feedbackInbox", "feedbackDailyCap"),
    "sms.mjs": ("export async function sendMail",),
    "feedback.mjs": ("export function createFeedbackHandlers", "INSERT INTO public.feedback"),
}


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
    local: dict[str, bytes] = {}
    for name in TARGET_FILES:
        p = os.path.join(REPO, "server", "lib", name)
        if not os.path.exists(p):
            print(f"[x] 缺少本地文件 {p}")
            return 2
        local[name] = open(p, "rb").read()
        text = local[name].decode("utf-8", "replace")
        for needle in ANCHORS.get(name, ()):
            if needle not in text:
                print(f"[x] {name} 缺少锚点 {needle!r} —— 拒绝上传")
                return 2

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
        _i, o, e = cli.exec_command(cmd, timeout=timeout)
        return (o.channel.recv_exit_status(),
                o.read().decode("utf-8", "replace"),
                e.read().decode("utf-8", "replace"))

    def sha_map() -> dict[str, str]:
        rc, out, _ = sh("sudo -n sha256sum " + " ".join(f"{LIB_DIR}/{n}" for n in TARGET_FILES))
        m = {}
        for line in out.splitlines():
            parts = line.split()
            if len(parts) == 2:
                m[os.path.basename(parts[1])] = parts[0]
        return m

    try:
        print("═══ ① 生产基线 ═══")
        prod = sha_map()
        changed: list[str] = []
        for name in TARGET_FILES:
            lsha = hashlib.sha256(local[name]).hexdigest()
            psha = prod.get(name)
            same = psha == lsha
            if not same:
                changed.append(name)
            print(f"  {name:14s} 生产={(psha or 'MISSING')[:12]} 本地={lsha[:12]} 一致={'YES' if same else 'NO'}")

        if not changed:
            print("\n✅ 生产已与本地一致，无需改动、不重启")
            return 0
        if DRY_RUN:
            print(f"\n[--dry-run] 需要更新 {len(changed)} 个文件：{', '.join(changed)}；未改动任何生产文件")
            return 0

        ts = time.strftime("%Y%m%d-%H%M%S")
        bak = f"/etc/dbee/.bak-{ts}-feedback"
        print(f"\n═══ ② 备份到 {bak}/ ═══")
        cmds = [f"sudo -n install -d -m 0750 -o root -g dbee {bak}"]
        for name in changed:
            if name in prod:  # 已存在的才备份；新增文件无需备份
                cmds.append(f"sudo -n cp -a {LIB_DIR}/{name} {bak}/{name}")
        cmds.append(f"sudo -n ls -1 {bak}")
        rc, out, err = sh(" && ".join(cmds))
        if rc != 0:
            print(f"[x] 备份失败 rc={rc} {err[:160]}")
            return 3
        print("  ✓ 备份：" + ", ".join(out.split()))

        print("\n═══ ③ 上传暂存并落盘 ═══")
        rc, home, _ = sh("echo $HOME")
        home = home.strip()
        if not home.startswith("/"):
            print("[x] 取 HOME 失败")
            return 3
        stage = f"{home}/dbee-feedback-stage"
        sh(f"rm -rf '{stage}' && mkdir -p '{stage}' && chmod 700 '{stage}'")
        sftp = cli.open_sftp()
        for name in changed:
            with sftp.open(f"{stage}/{name}", "w") as f:
                f.write(local[name])
        sftp.close()

        for name in changed:
            rc, _o, err = sh(f"sudo -n cp '{stage}/{name}' {LIB_DIR}/{name}")
            if rc != 0:
                print(f"[x] {name} 落盘失败 {err[:160]} —— 回滚")
                _rollback(sh, bak, changed, prod)
                return 3

        print("\n═══ ④ 回读 sha256 断言 ═══")
        after = sha_map()
        bad = [n for n in TARGET_FILES
               if after.get(n) != hashlib.sha256(local[n]).hexdigest()]
        if bad:
            print(f"[x] 回读不一致：{bad} —— 回滚")
            _rollback(sh, bak, changed, prod)
            return 3
        print("  ✓ 4 个 .mjs 回读 sha256 与本地逐字一致")

        print("\n═══ ⑤ 重启网关 ═══")
        rc, out, err = sh("sudo -n systemctl restart dbee-gateway.service")
        if rc != 0:
            print(f"[x] 重启失败 {err[:160]} —— 回滚")
            _rollback(sh, bak, changed, prod)
            return 1

        ok = False
        body = ""
        for attempt in range(1, 4):
            time.sleep(4)
            rc, body, _ = sh("curl -sS -m 8 http://127.0.0.1:8080/.cloud/healthz")
            print(f"  第 {attempt} 次 healthz：{body.strip()[:160]}")
            if '"ok":true' in body:
                ok = True
                break
        if not ok:
            print("[x] healthz 未通过 —— 回滚")
            _rollback(sh, bak, changed, prod, restart=True)
            return 1

        print("\n═══ ⑥ 端点验收：无 Bearer 必须 401 ═══")
        probe = ("curl -sS -m 8 -o /tmp/fb.json -w '%{http_code}' "
                 "-X POST http://127.0.0.1:8080/.cloud/feedback "
                 "-H 'content-type: application/json' --data '{\"text\":\"probe\"}' "
                 "&& echo ' ' && cat /tmp/fb.json")
        rc, out, _ = sh(probe)
        print("  " + out.strip()[:220].replace("\n", " "))
        code = out.strip()[:3]
        if code != "401":
            print("[x] 端点未按预期返回 401（可能未注册）—— 回滚")
            _rollback(sh, bak, changed, prod, restart=True)
            return 3

        sh(f"rm -rf '{stage}'")
        print("\n✅ 反馈端点已上线：healthz ok / 无 Bearer 返回 401")
        return 0
    finally:
        cli.close()


def _rollback(sh, bak: str, changed: list[str], prod: dict[str, str], restart: bool = True) -> None:
    """把已备份的文件放回去；本次新增的文件（prod 里原本没有）直接删除。"""
    print("  ↺ 回滚中…")
    for name in changed:
        if name in prod:
            sh(f"sudo -n cp -a {bak}/{name} {LIB_DIR}/{name}")
        else:
            sh(f"sudo -n rm -f {LIB_DIR}/{name}")
    if restart:
        sh("sudo -n systemctl restart dbee-gateway.service")
        time.sleep(3)
        _rc, body, _ = sh("curl -sS -m 8 http://127.0.0.1:8080/.cloud/healthz")
        print("  回滚后 healthz：" + body.strip()[:120])


if __name__ == "__main__":
    sys.exit(main())
