"""给已入库的 84 份饮食计划补上封面路径。

只执行 db/migrations/0062-diet-plan-covers.sql。
不改网关文件，不改 gateway.env，不跑 deploy-gateway.sh，不上传网页或安装包。

用法：
  python deploy/apply-0062-diet-plan-covers.py --apply
"""
from __future__ import annotations

import os
import re
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0062-diet-plan-covers.sql"
SQL_LOCAL = os.path.join(REPO, "db", "migrations", SQL_NAME)
APPLY = "--apply" in sys.argv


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
    src = os.path.join(REPO, ".env")
    if not os.path.isfile(src) or not os.path.isfile(SQL_LOCAL):
        print("[x] 缺少凭据文件或迁移")
        return 2
    body = open(SQL_LOCAL, encoding="utf-8").read()
    for marker in ("cover_n <> 84", "evidence_n <> 84", "NOTIFY pgrst"):
        if marker not in body:
            print("[x] 迁移缺少自检或 schema 重载")
            return 2

    dot = load_dotenv(src)
    host = (dot.get("IP") or dot.get("DBEE_HOST") or "").strip()
    user = (dot.get("USER") or dot.get("DBEE_SSH_USER") or "ubuntu").strip()
    if user == "dbee_app":
        user = "ubuntu"
    pwd = (dot.get("SSH_PWD") or "").strip()
    if not host or not pwd:
        print("[x] 凭据文件缺主机或 SSH_PWD")
        return 2

    print("═══ ⓪ 本地 ═══")
    print(f"  模式 = {'APPLY' if APPLY else 'DRY-RUN'}")
    print(f"  SQL = {SQL_NAME} bytes={os.path.getsize(SQL_LOCAL)}")
    if not APPLY:
        print("DRY-RUN 结束，生产未改。")
        return 0

    cli = paramiko.SSHClient()
    cli.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        cli.connect(host, username=user, password=pwd, timeout=30, banner_timeout=30, auth_timeout=30)
    except Exception as e:
        detail = re.sub(r"\d{1,3}(?:\.\d{1,3}){3}", "<host>", str(e))
        errno = getattr(e, "errno", None)
        print(f"[x] SSH 连接失败：{type(e).__name__} errno={errno} {detail[:180]}")
        return 1

    def sh(cmd: str, timeout: int = 120) -> tuple[int, str, str]:
        _i, o, e = cli.exec_command(cmd, timeout=timeout)
        return o.channel.recv_exit_status(), o.read().decode("utf-8", "replace"), e.read().decode("utf-8", "replace")

    remote_dir = "/tmp/dbee-mig-0062"
    try:
        sh(f"rm -rf '{remote_dir}' && mkdir -p '{remote_dir}' && chmod 700 '{remote_dir}'")
        sftp = cli.open_sftp()
        sftp.put(SQL_LOCAL, f"{remote_dir}/{SQL_NAME}")
        sftp.close()
        print("═══ ① 迁移 ═══")
        rc, out, err = sh(
            f"sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -f - < '{remote_dir}/{SQL_NAME}'"
        )
        if rc != 0:
            print("[x] 迁移失败")
            tail = (err or out).strip().splitlines()
            if tail:
                print(tail[-1][:240])
            return 3
        rc, out, err = sh(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n"
            "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0062';\n"
            "SELECT 'COVERS=' || count(*) FROM public.diet_plan_templates WHERE image_url = '/plan-covers/' || id || '.jpg';\n"
            "SELECT 'DISTINCT=' || count(DISTINCT image_url) FROM public.diet_plan_templates;\n"
            "SELECT 'EVIDENCE=' || count(*) FROM public.diet_plan_templates WHERE length(btrim(evidence)) > 0;\n"
            "SELECT 'PLANS=' || count(*) FROM public.diet_plan_templates;\n"
            "SQL"
        )
        print(out.strip())
        if err.strip():
            print(err.strip().splitlines()[-1][:200])
        text = out
        ok = all(flag in text for flag in ("MIG=1", "COVERS=84", "DISTINCT=84", "EVIDENCE=84", "PLANS=84"))
        if rc != 0 or not ok:
            print("[x] 迁移验收未通过")
            return 3
        print("验收通过")
        return 0
    finally:
        try:
            sh(f"rm -rf '{remote_dir}'", timeout=20)
        except Exception:
            pass
        cli.close()


if __name__ == "__main__":
    raise SystemExit(main())
