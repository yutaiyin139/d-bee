#!/usr/bin/env bash
# 纯只读探针：2026-12-10 web 部署后生产侧取证（铁律 #13）。
# 🔴 只读：不含任何 systemctl restart/stop、rm、mv、写文件、改 nginx 的动作。
set -u

echo "[nginx]        $(systemctl is-active nginx)"
echo "[gateway]      $(systemctl is-active dbee-gateway)"
echo "[NRestarts]    $(systemctl show dbee-gateway -p NRestarts)"
echo "[postgresql]   $(systemctl is-active postgresql)"

echo "[online-entry] $(grep -o 'assets/index-[^\"]*\.js' /var/www/d-bee/index.html | head -1)"
echo "[entry-mtime]  $(stat -c '%y' /var/www/d-bee/index.html)"
echo "[file-count]   $(find /var/www/d-bee -type f | wc -l)"

echo "[legal-pages]"
for p in terms privacy disclaimer; do
  f="/var/www/d-bee/legal/$p/index.html"
  if [ -f "$f" ]; then
    echo "  $p: OK ($(stat -c%s "$f") B)"
  else
    echo "  $p: MISSING"
  fi
done

echo "[download-apk] 下载页当前 serving 的 APK："
ls -la /var/www/d-bee/download/*.apk 2>/dev/null | head -5 || echo "  (无 apk 文件)"

echo "[bak-dirs] 部署脚本生成的回滚备份目录："
ls -d /var/www/d-bee/.bak-* 2>/dev/null | tail -3 || echo "  (无)"

echo "[done]"
