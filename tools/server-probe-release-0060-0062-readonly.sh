#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# server-probe-release-0060-0062-readonly.sh
# 【纯只读】小程序发布前核实：0056~0062 迁移 + 0060 网关 lib + 静态资源
#
# 用途：今晚发布微信小程序（一路走到提交审核）。源码已含饮食计划
#   （pages/plan/plan 是 app.config 第 2 个路由，首页还挂 TodayPlanCard）
#   与微信绑手机号（PhoneBind.tsx）。若生产库缺 0061/0062 或网关缺
#   0060 的 lib，包一发出去点进去就崩 —— 必须先拿事实，不能凭记忆假定。
#
# 🔴 零写入：只 SELECT / 查系统目录 / stat 文件 / curl 本机端口。
#    绝不 restart / reload / deploy / INSERT / UPDATE。
#    遵守 W8 部署冻结（网站两站过审前不得改动）。
# ═══════════════════════════════════════════════════════════════════════
set -uo pipefail   # 刻意不加 -e：探针要「尽量多报」，单项失败不该中断整体

SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
Q() { SUDO -u postgres psql -d dbee -tA -c "$1" 2>/dev/null | head -1; }
FAIL=0
fail() { FAIL=$((FAIL + 1)); }

# chk <描述> <SQL> <期望值>
chk() {
  local desc="$1" sql="$2" want="${3:-1}" got
  got="$(Q "$sql")"
  if [ "$got" = "$want" ]; then
    echo "  ✓ $desc"
  else
    echo "  ✗ $desc  （实测=${got:-<取不到>}，期望=$want）"
    fail
  fi
}

TBL() { echo "SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='$1';"; }
COL() { echo "SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='$1' AND column_name='$2';"; }
FN()  { echo "SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='$1';"; }
POL() { echo "SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND tablename='$1' AND policyname='$2';"; }
IDX() { echo "SELECT count(*)::int FROM pg_indexes WHERE schemaname='public' AND indexname='$1';"; }
BODY() { echo "SELECT (position('$2' in pg_get_functiondef(p.oid)) > 0)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='$1';"; }

echo "═══════════════════════════════════════════════════════════════════"
echo " 小程序发布前只读核实   $(date '+%F %T %Z')"
echo "═══════════════════════════════════════════════════════════════════"

# ─────────────────────────────────────────────────────────────────────
echo
echo "── A) schema_migrations 追踪表：0056~0062 登记状态 ──"
# ─────────────────────────────────────────────────────────────────────
echo "  库内 0050 及以后的全部登记行（version | name | status | applied_by）："
SUDO -u postgres psql -d dbee -tA -F' | ' -c \
  "SELECT version, name, status, coalesce(applied_by,'NULL')
     FROM public.schema_migrations
    WHERE version >= '0050'
    ORDER BY version, name;" 2>/dev/null | sed 's/^/    /'
echo "  库内登记总行数 / 最大 version："
SUDO -u postgres psql -d dbee -tA -F' | ' -c \
  "SELECT count(*), max(version) FROM public.schema_migrations;" 2>/dev/null | sed 's/^/    /'

echo
echo "  逐个判定（登记存在且 status=applied 才算已应用）："
for v in 0056 0057 0058 0059 0060 0061 0062; do
  chk "$v 已登记为 applied" \
    "SELECT count(*)::int FROM public.schema_migrations WHERE version='$v' AND status='applied';" 1
done

# ─────────────────────────────────────────────────────────────────────
echo
echo "── B) 0060 微信绑手机号：库侧对象 ──"
# ─────────────────────────────────────────────────────────────────────
chk "app_users.bound_phone_hash 列"      "$(COL app_users bound_phone_hash)"
chk "app_users.bound_phone_masked 列"    "$(COL app_users bound_phone_masked)"
chk "唯一索引 app_users_bound_phone_hash_key" "$(IDX app_users_bound_phone_hash_key)"
chk "函数 bind_wechat_phone"             "$(FN bind_wechat_phone)"
chk "bind_wechat_phone 对 dbee_app 可执行（预期 1）" \
  "SELECT has_function_privilege('dbee_app','public.bind_wechat_phone(text,text,text)','EXECUTE')::int;" 1
chk "bind_wechat_phone 对 authenticated 不可执行（预期 0）" \
  "SELECT has_function_privilege('authenticated','public.bind_wechat_phone(text,text,text)','EXECUTE')::int;" 0
echo "  已绑定手机号的账号数（脱敏，只报计数）："
Q "SELECT count(*) FROM public.app_users WHERE bound_phone_hash IS NOT NULL;" | sed 's/^/    bound_phone_hash 非空行数 = /'

# ─────────────────────────────────────────────────────────────────────
echo
echo "── C) 0060 网关 lib 侧：三个文件是否已替换（apply-0060 的另一半）──"
# ─────────────────────────────────────────────────────────────────────
GW=/opt/dbee-gateway/lib
for pair in "identity.mjs:findAccountForIdent" "auth.mjs:async bindPhone" "app.mjs:/bind-phone"; do
  f="${pair%%:*}"; marker="${pair#*:}"
  if [ -r "$GW/$f" ]; then
    n=$(grep -cF "$marker" "$GW/$f" 2>/dev/null || echo 0)
    if [ "${n:-0}" -ge 1 ]; then
      echo "  ✓ $GW/$f 含标记「$marker」（$n 处）"
    else
      echo "  ✗ $GW/$f 缺标记「$marker」→ 0060 网关侧未替换"; fail
    fi
    echo "    · mtime=$(stat -c '%y' "$GW/$f" 2>/dev/null) size=$(stat -c '%s' "$GW/$f" 2>/dev/null)B"
  else
    echo "  ✗ $GW/$f 读不到（无权限或不存在）→ 无法判定"; fail
  fi
done
echo "  网关服务状态（只查不重启）："
SUDO systemctl is-active dbee-gateway 2>/dev/null | sed 's/^/    dbee-gateway is-active: /'
SUDO systemctl show dbee-gateway -p ActiveEnterTimestamp 2>/dev/null | sed 's/^/    /'

# ─────────────────────────────────────────────────────────────────────
echo
echo "── D) 0061 饮食计划：三表 + 数据量 + RLS 策略 ──"
# ─────────────────────────────────────────────────────────────────────
chk "diet_foods 表"            "$(TBL diet_foods)"
chk "diet_plan_templates 表"   "$(TBL diet_plan_templates)"
chk "diet_plan_runs 表"        "$(TBL diet_plan_runs)"
echo "  行数（0061 应写入 84 份计划）："
Q "SELECT 'diet_foods='||count(*) FROM public.diet_foods;" 2>/dev/null | sed 's/^/    /'
Q "SELECT 'diet_plan_templates='||count(*) FROM public.diet_plan_templates;" 2>/dev/null | sed 's/^/    /'
Q "SELECT 'diet_plan_runs='||count(*) FROM public.diet_plan_runs;" 2>/dev/null | sed 's/^/    /'
chk "diet_plan_templates 行数 = 84" \
  "SELECT count(*)::int FROM public.diet_plan_templates;" 84
chk "策略 diet_foods_read"            "$(POL diet_foods diet_foods_read)"
chk "策略 diet_plan_templates_read"   "$(POL diet_plan_templates diet_plan_templates_read)"
chk "策略 diet_plan_runs_select_own"  "$(POL diet_plan_runs diet_plan_runs_select_own)"
chk "策略 diet_plan_runs_insert_own"  "$(POL diet_plan_runs diet_plan_runs_insert_own)"
chk "策略 diet_plan_runs_update_own"  "$(POL diet_plan_runs diet_plan_runs_update_own)"
echo "  authenticated 对三表的权限（设计：diet_foods/templates 只读 S，runs 全 CRUD）："
for t in diet_foods diet_plan_templates diet_plan_runs; do
  SUDO -u postgres psql -d dbee -tA -c \
    "SELECT '$t: S'||has_table_privilege('authenticated','public.$t','SELECT')::text||
             ' I'||has_table_privilege('authenticated','public.$t','INSERT')::text||
             ' U'||has_table_privilege('authenticated','public.$t','UPDATE')::text||
             ' D'||has_table_privilege('authenticated','public.$t','DELETE')::text;" 2>/dev/null | sed 's/^/    /'
done

# ─────────────────────────────────────────────────────────────────────
echo
echo "── E) 0062 计划封面：image_url 列 + 84 行齐全 + NOT NULL ──"
# ─────────────────────────────────────────────────────────────────────
chk "diet_plan_templates.image_url 列" "$(COL diet_plan_templates image_url)"
chk "image_url 已设 NOT NULL" \
  "SELECT (is_nullable='NO')::int FROM information_schema.columns WHERE table_schema='public' AND table_name='diet_plan_templates' AND column_name='image_url';" 1
chk "84 行封面路径与 id 一一对应" \
  "SELECT count(*)::int FROM public.diet_plan_templates WHERE image_url='/plan-covers/'||id||'.jpg';" 84
chk "84 行依据(evidence)非空" \
  "SELECT count(*)::int FROM public.diet_plan_templates WHERE length(btrim(coalesce(evidence,'')))>0;" 84

# ─────────────────────────────────────────────────────────────────────
echo
echo "── F) 0057/0058/0059（同批上游拉取，一并核实）──"
# ─────────────────────────────────────────────────────────────────────
chk "0057 策略 payment_orders_gateway_select" "$(POL payment_orders payment_orders_gateway_select)"
chk "0057 dbee_app 对 payment_orders 有 SELECT" \
  "SELECT has_table_privilege('dbee_app','public.payment_orders','SELECT')::int;" 1
chk "0058 redeem_honey(text) 函数存在" "$(FN redeem_honey)"
chk "0058 函数体含 advisory 锁"        "$(BODY redeem_honey pg_advisory_xact_lock)"
chk "0058 函数体含 expires_at 语义"    "$(BODY redeem_honey expires_at)"
chk "0059 honey_balance() 函数存在"    "$(FN honey_balance)"
chk "0059 函数体含 v_born_expired（花费时间语义）" "$(BODY honey_balance v_born_expired)"
chk "0059 函数体含 v_lots_expires"     "$(BODY honey_balance v_lots_expires)"

# ─────────────────────────────────────────────────────────────────────
echo
echo "── G) 静态资源：小程序饮食计划页要取的封面图（本机文件系统 + 本机 HTTP）──"
# ─────────────────────────────────────────────────────────────────────
for d in /opt/dbee-web/plan-covers /opt/dbee-web/food-covers /var/www/dbee/plan-covers; do
  if [ -d "$d" ]; then
    echo "  ✓ $d 存在，文件数=$(ls -1 "$d" 2>/dev/null | wc -l | tr -d ' ')"
  else
    echo "  · $d 不存在"
  fi
done
echo "  web 根目录候选（找 plan-covers 实际落点）："
SUDO find /opt /var/www -maxdepth 3 -type d -name 'plan-covers' 2>/dev/null | sed 's/^/    /'
SUDO find /opt /var/www -maxdepth 3 -type d -name 'food-covers' 2>/dev/null | sed 's/^/    /'
echo "  本机 HTTP 抽样（走 127.0.0.1，不打公网）："
for f in plan-covers/shape7.jpg plan-covers/fat-std.jpg food-covers/apple.jpg; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1/$f" 2>/dev/null)
  echo "    /$f -> ${code:-<无响应>}"
done

# ─────────────────────────────────────────────────────────────────────
echo
echo "── H) 售卖双开关现状（本次发的是免费包，须确认为 false）──"
# ─────────────────────────────────────────────────────────────────────
for k in D_BEE_XPAY_ENABLED D_BEE_APPPAY_ENABLED; do
  v=$(SUDO grep -h "^$k=" /etc/dbee/gateway.env 2>/dev/null | tail -1 | cut -d= -f2-)
  echo "  gateway.env $k = ${v:-<未设置>}"
done

echo
echo "═══════════════════════════════════════════════════════════════════"
if [ "$FAIL" -eq 0 ]; then
  echo " 核实结论：0 项异常 —— 0056~0062 库侧 + 0060 网关侧全部已生效"
else
  echo " 核实结论：发现 $FAIL 项异常 —— 逐条见上方 ✗ 标记（缺项即发布风险）"
fi
echo "═══════════════════════════════════════════════════════════════════"
[ "$FAIL" -eq 0 ]
