"""把 84 份饮食计划写入生产库。

只执行 db/migrations/0061-diet-plans.sql。
不改网关文件，不改 gateway.env，不跑 deploy-gateway.sh，不上传网页或安装包。

用法：
  python deploy/apply-0061-diet-plans.py --from <本地.env> --apply
"""
from __future__ import annotations

import os
import re
import sys

import paramiko

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL_NAME = "0061-diet-plans.sql"
SQL_LOCAL = os.path.join(REPO, "db", "migrations", SQL_NAME)
APPLY = "--apply" in sys.argv


def arg_value(flag: str) -> str:
    if flag not in sys.argv:
        return ""
    i = sys.argv.index(flag)
    if i + 1 >= len(sys.argv):
        return ""
    return sys.argv[i + 1]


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
    src = arg_value("--from") or os.path.join(REPO, ".env")
    if not os.path.isfile(src) or not os.path.isfile(SQL_LOCAL):
        print("[x] 缺少凭据文件或迁移")
        return 2
    body = open(SQL_LOCAL, encoding="utf-8").read()
    for marker in ("IF plan_n <> 84", "IF food_n <> 85", "NOTIFY pgrst"):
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

    def sh(cmd: str, timeout: int = 180) -> tuple[int, str, str]:
        _i, o, e = cli.exec_command(cmd, timeout=timeout)
        return o.channel.recv_exit_status(), o.read().decode("utf-8", "replace"), e.read().decode("utf-8", "replace")

    def verify() -> bool:
        """9 值验收查询 + 判定。返回 True=全部通过。"""
        rc, out, err = sh(
            "sudo -n -u postgres psql -d dbee -v ON_ERROR_STOP=1 -tA <<'SQL'\n"
            "SELECT 'MIG=' || count(*) FROM schema_migrations WHERE version = '0061';\n"
            "SELECT 'FOODS=' || count(*) FROM public.diet_foods;\n"
            "SELECT 'PLANS=' || count(*) FROM public.diet_plan_templates;\n"
            "SELECT 'EVIDENCE=' || count(*) FROM public.diet_plan_templates WHERE length(btrim(evidence)) > 0;\n"
            "SELECT 'AUTH_READ=' || has_table_privilege('authenticated', 'public.diet_plan_templates', 'SELECT');\n"
            "SELECT 'AUTH_WRITE_CATALOG=' || has_table_privilege('authenticated', 'public.diet_plan_templates', 'INSERT');\n"
            "SELECT 'ANON_READ=' || has_table_privilege('anon', 'public.diet_plan_templates', 'SELECT');\n"
            "SELECT 'AUTH_RUN_INSERT=' || has_table_privilege('authenticated', 'public.diet_plan_runs', 'INSERT');\n"
            "SELECT 'AUTH_RUN_DELETE=' || has_table_privilege('authenticated', 'public.diet_plan_runs', 'DELETE');\n"
            "SQL"
        )
        print(out.strip())
        if err.strip():
            print(err.strip().splitlines()[-1][:200])
        text = out
        return rc == 0 and (
            "MIG=1" in text
            and "FOODS=85" in text
            and "PLANS=84" in text
            and "EVIDENCE=84" in text
            and "AUTH_READ=t" in text
            and "AUTH_WRITE_CATALOG=f" in text
            and "ANON_READ=f" in text
            and "AUTH_RUN_INSERT=t" in text
            and "AUTH_RUN_DELETE=f" in text
        )

    remote_dir = "/tmp/dbee-mig-0061"
    try:
        # ── 幂等预检：0061 已部署则跳过迁移，仅复验 9 值 ──
        rc, out, err = sh(
            "sudo -n -u postgres psql -d dbee -tA <<'SQL'\n"
            "SELECT count(*) FROM schema_migrations WHERE version = '0061';\n"
            "SQL"
        )
        already = rc == 0 and out.strip().splitlines()[-1].strip() == "1"
        if already:
            print("═══ ① 已部署（幂等跳过迁移）═══")
            print("schema_migrations 已含 0061，跳过重复写入，直接复验 9 值。")
            if verify():
                print("验收通过（已部署状态，无需再跑迁移）")
                return 0
            print("[x] 已部署但复验未通过（数据可能被改动，人工核查）")
            return 3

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
        if not verify():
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
