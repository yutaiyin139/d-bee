#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# server-probe-release-followup-readonly.sh
# 【纯只读】发布前核实·第二轮：0063 溯源 + 静态资源落点 + 网关端点
#
# 背景：第一轮探针发现三件事需追查
#   ① 库内 schema_migrations 有 0063 invite-cap-split，但本地 git 全历史
#      与 db/migrations/ 都没有该文件 → 生产比代码多一个迁移，必须查清
#      它改了哪些对象、会不会与小程序要用的邀请码功能冲突。
#   ② 静态资源真实落点是 /var/www/d-bee/{plan-covers,food-covers}
#      （第一轮探针猜的 /opt/dbee-web 与 /var/www/dbee 都不存在），
#      且 127.0.0.1 直连返回 404（应为未带 Host 命中 fallback server 块），
#      需带 Host 头复测并点清文件数。
#   ③ 网关 /bind-phone 端点是否真活着（应返回 401/400 而非 404）。
#
# 🔴 零写入：只 SELECT / 查系统目录 / stat / ls / curl 本机。
#    绝不 restart / reload / deploy / 写文件。遵守 W8 部署冻结。
# ═══════════════════════════════════════════════════════════════════════
set -uo pipefail

SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
Q() { SUDO -u postgres psql -d dbee -tA -c "$1" 2>/dev/null; }
FAIL=0
fail() { FAIL=$((FAIL + 1)); }
chk() {
  local desc="$1" got="$2" want="$3"
  if [ "$got" = "$want" ]; then echo "  ✓ $desc"
  else echo "  ✗ $desc  （实测=${got:-<取不到>}，期望=$want）"; fail; fi
}

echo "═══════════════════════════════════════════════════════════════════"
echo " 发布前核实·第二轮   $(date '+%F %T %Z')"
echo "═══════════════════════════════════════════════════════════════════"

# ─────────────────────────────────────────────────────────────────────
echo
echo "── A) 0063 invite-cap-split 溯源（生产有、本地无）──"
# ─────────────────────────────────────────────────────────────────────
echo "  登记行全字段："
SUDO -u postgres psql -d dbee -x -c \
  "SELECT * FROM public.schema_migrations WHERE version='0063';" 2>/dev/null | sed 's/^/    /'
echo "  登记时间（applied_at / created_at 之类列若存在）："
Q "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations' ORDER BY ordinal_position;" | tr '\n' ' ' | sed 's/^/    列: /'; echo
echo
echo "  与「邀请上限」相关的库内对象现状（invite_attempts / invite_links / 函数体）："
Q "SELECT 'invite_attempts 行数='||count(*) FROM public.invite_attempts;" | sed 's/^/    /'
Q "SELECT 'invite_links 行数='||count(*) FROM public.invite_links;" | sed 's/^/    /'
echo "    invite_attempts 表列："
Q "SELECT '      '||column_name||' '||data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='invite_attempts' ORDER BY ordinal_position;"
echo "    bind_invite 函数体中「上限/拆分」相关片段（daily_limit / cap / split / max_）："
Q "SELECT '      '||line FROM (SELECT unnest(string_to_array(pg_get_functiondef(p.oid), E'\n')) AS line FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='bind_invite') t WHERE line ~* 'daily_limit|cap|split|max_|limit' LIMIT 25;"
echo "    invite_throttled 函数体片段："
Q "SELECT '      '||line FROM (SELECT unnest(string_to_array(pg_get_functiondef(p.oid), E'\n')) AS line FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='invite_throttled') t WHERE line ~* 'daily_limit|cap|split|max_|limit|count' LIMIT 25;"
echo "  是否存在 0063 才引入的新对象（名字含 cap / split 的表、列、函数、约束）："
Q "SELECT '      表: '||relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND (relname ILIKE '%cap%' OR relname ILIKE '%split%');"
Q "SELECT '      列: '||table_name||'.'||column_name FROM information_schema.columns WHERE table_schema='public' AND (column_name ILIKE '%cap%' OR column_name ILIKE '%split%' OR column_name ILIKE '%daily%');"
Q "SELECT '      函数: '||p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname ILIKE '%cap%' OR p.proname ILIKE '%split%');"
Q "SELECT '      约束: '||conname FROM pg_constraint WHERE conname ILIKE '%cap%' OR conname ILIKE '%split%' OR conname ILIKE '%daily%';"

# ─────────────────────────────────────────────────────────────────────
echo
echo "── B) 本地缺失迁移的风险判定：库里有没有小程序会用、但代码不知道的 schema 差异 ──"
# ─────────────────────────────────────────────────────────────────────
echo "  public 表全清单（与本地 db/migrations 逐一对账用）："
Q "SELECT '      '||relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' ORDER BY relname;"
echo "  非 applied 的登记行（superseded / void）："
Q "SELECT '      '||version||' | '||name||' | '||status FROM public.schema_migrations WHERE status<>'applied' ORDER BY version;"

# ─────────────────────────────────────────────────────────────────────
echo
echo "── C) 静态资源真实落点与数量 ──"
# ─────────────────────────────────────────────────────────────────────
for d in /var/www/d-bee/plan-covers /var/www/d-bee/food-covers; do
  if [ -d "$d" ]; then
    n=$(ls -1 "$d" 2>/dev/null | wc -l | tr -d ' ')
    jpg=$(ls -1 "$d"/*.jpg 2>/dev/null | wc -l | tr -d ' ')
    echo "  ✓ $d 存在：总文件=$n，.jpg=$jpg"
    echo "    · 目录 mtime=$(stat -c '%y' "$d" 2>/dev/null)"
    echo "    · 抽样 3 个：$(ls -1 "$d" 2>/dev/null | head -3 | tr '\n' ' ')"
  else
    echo "  ✗ $d 不存在"; fail
  fi
done
echo "  期望：plan-covers 84 张、food-covers 63 张（与本地 public/ 一致）"
chk "plan-covers 数量 = 84" \
  "$(ls -1 /var/www/d-bee/plan-covers/*.jpg 2>/dev/null | wc -l | tr -d ' ')" "84"
chk "food-covers 数量 = 63" \
  "$(ls -1 /var/www/d-bee/food-covers/*.jpg 2>/dev/null | wc -l | tr -d ' ')" "63"
echo "  /var/www/d-bee 顶层（看网站部署形态，确认不动它即可满足 W8）："
ls -1 /var/www/d-bee 2>/dev/null | head -25 | sed 's/^/    /'
echo "  入口 js 文件名（版本漂移核对）："
ls -1 /var/www/d-bee/assets/index-*.js 2>/dev/null | sed 's/^/    /'

echo
echo "  带 Host 头复测本机 HTTP（第一轮 404 疑因未带 Host 命中 fallback）："
for h in d-bee.cn d-bee.com.cn; do
  for f in plan-covers/shape7.jpg food-covers/apple.jpg; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H "Host: $h" "http://127.0.0.1/$f" 2>/dev/null)
    echo "    Host=$h /$f -> ${code:-<无响应>}"
  done
done

# ─────────────────────────────────────────────────────────────────────
echo
echo "── D) 网关 /bind-phone 端点是否活着（404=没部署，401/400=活着）──"
# ─────────────────────────────────────────────────────────────────────
GWPORT=$(SUDO grep -hoE '^(PORT|GATEWAY_PORT)=[0-9]+' /etc/dbee/gateway.env 2>/dev/null | tail -1 | cut -d= -f2)
GWPORT="${GWPORT:-8787}"
echo "  网关端口（从 gateway.env 读到）：$GWPORT"
SUDO grep -nE 'listen|PORT' /etc/dbee/gateway.env 2>/dev/null | sed 's/^/    gateway.env: /'
echo "  nginx 上游指向（只读）："
SUDO grep -rhoE 'proxy_pass +[^;]+;' /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ 2>/dev/null | sort -u | sed 's/^/    /'
for path in /bind-phone /healthz /api/healthz; do
  code=$(curl -s -o /tmp/_b.txt -w '%{http_code}' --max-time 10 "http://127.0.0.1:$GWPORT$path" 2>/dev/null)
  echo "    网关 :$GWPORT$path -> ${code:-<无响应>}  body头=$(head -c 120 /tmp/_b.txt 2>/dev/null | tr -d '\n')"
done
echo "  网关对外（经 nginx，走本机 443 + Host）："
for path in /bind-phone /api/bind-phone /gw/bind-phone; do
  code=$(curl -sk -o /tmp/_b2.txt -w '%{http_code}' --max-time 10 -H 'Host: d-bee.cn' "https://127.0.0.1$path" 2>/dev/null)
  echo "    https://d-bee.cn$path -> ${code:-<无响应>}  body头=$(head -c 120 /tmp/_b2.txt 2>/dev/null | tr -d '\n')"
done
rm -f /tmp/_b.txt /tmp/_b2.txt

# ─────────────────────────────────────────────────────────────────────
echo
echo "── E) 售卖开关真实位置（构建期注入，非 gateway.env）──"
# ─────────────────────────────────────────────────────────────────────
echo "  gateway.env 中所有含 PAY/XPAY/SALE 的键名（只报键名不报值）："
SUDO grep -oE '^[A-Za-z_][A-Za-z0-9_]*' /etc/dbee/gateway.env 2>/dev/null | grep -iE 'pay|xpay|sale|order' | sort -u | sed 's/^/    /'
echo "  注：小程序/App 的售卖开关是**构建期** D_BEE_XPAY_ENABLED / D_BEE_APPPAY_ENABLED"
echo "      （见 mini/src/lib/xpayEnabled.ts、src/lib/payment/wechatPay.ts），"
echo "      未设即为 false。本次发布不注入这两个变量 → 免费包。"

# ─────────────────────────────────────────────────────────────────────
echo
echo "── F) PostgREST schema cache 是否已含新表（0061/0062 的 NOTIFY 是否真生效）──"
# ─────────────────────────────────────────────────────────────────────
SUDO systemctl is-active postgrest 2>/dev/null | sed 's/^/    postgrest is-active: /'
SUDO systemctl show postgrest -p ActiveEnterTimestamp 2>/dev/null | sed 's/^/    /'
echo "    近 400 行日志中 reload/schema cache 命中数："
SUDO journalctl -u postgrest -n 400 --no-pager 2>/dev/null | grep -icE 'reload|schema cache' | sed 's/^/      /'

echo
echo "═══════════════════════════════════════════════════════════════════"
if [ "$FAIL" -eq 0 ]; then echo " 第二轮核实：0 项异常"
else echo " 第二轮核实：发现 $FAIL 项异常 —— 见上方 ✗"; fi
echo "═══════════════════════════════════════════════════════════════════"
[ "$FAIL" -eq 0 ]
