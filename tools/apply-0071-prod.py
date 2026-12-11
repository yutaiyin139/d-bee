"""应用 0071 到生产库。凭据只从 .env 读取，不回显、不进命令行。"""
import re
import sys
from pathlib import Path

import paramiko

ROOT = Path(__file__).resolve().parent.parent
MIG_DIR = "/tmp/dbee-mig"


def load_env():
    kv = {}
    for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        kv[k.strip()] = v.strip().strip('"').strip("'")
    return kv


def main():
    env = load_env()
    host = env.get("IP") or env.get("DBEE_HOST")
    user = env.get("USER")
    pwd = env.get("SSH_PWD")
    if not (host and user and pwd):
        print("FAIL: .env 缺 IP/USER/SSH_PWD")
        return 2
    if user == "dbee_app":
        user = "ubuntu"

    sql_path = ROOT / "db" / "migrations" / "0071-honey-quota-consistency.sql"
    sh_path = ROOT / "tools" / "server-apply-0071.sh"
    payloads = {}
    for name, path in (
        ("0071-honey-quota-consistency.sql", sql_path),
        ("server-apply-0071.sh", sh_path),
    ):
        data = path.read_bytes().replace(b"\r\n", b"\n")
        if b"\r" in data:
            print(f"FAIL: {name} 含 CR")
            return 2
        payloads[name] = data

    cli = paramiko.SSHClient()
    cli.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    cli.connect(host, username=user, password=pwd, timeout=30)
    try:
        _, out, _ = cli.exec_command(
            f"mkdir -p {MIG_DIR} && chmod 755 {MIG_DIR} && echo ok", timeout=30
        )
        if out.read().decode().strip() != "ok":
            print("FAIL: 无法创建迁移目录")
            return 2
        sftp = cli.open_sftp()
        for name, data in payloads.items():
            remote = f"{MIG_DIR}/{name}"
            with sftp.open(remote, "wb") as fh:
                fh.write(data)
            sftp.chmod(remote, 0o644)
        sftp.close()
        print("OK  已上传 0071")

        _, out, err = cli.exec_command(
            f"cd {MIG_DIR} && bash server-apply-0071.sh", timeout=600
        )
        text = out.read().decode("utf-8", errors="replace")
        etext = err.read().decode("utf-8", errors="replace")
        code = out.channel.recv_exit_status()
        text = re.sub(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", "<ip>", text)
        print(text.strip())
        if etext.strip():
            print("\n[stderr]", etext.strip()[:400])
        print(f"\n远端退出码: {code}")
        if code == 0 and "FAIL=0" in text:
            print("OK  0071 已在线上库执行")
            return 0
        print("FAIL: 0071 未通过")
        return 1
    finally:
        cli.close()


if __name__ == "__main__":
    sys.exit(main())
