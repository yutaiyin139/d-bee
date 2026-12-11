#!/usr/bin/env bash
# 应用 0071。不碰网关、不 restart、不改业务数据行。
set -uo pipefail

SUDO() { sudo -n "$@"; }
PSQL_SU() { SUDO -u postgres psql -d dbee -v ON_ERROR_STOP=1 "$@"; }
Q() { SUDO -u postgres psql -d dbee -tA -c "$1" 2>/dev/null | head -1; }

MIG_DIR=/tmp/dbee-mig
M71=0071-honey-quota-consistency.sql
BACKUP_DIR=/var/backups/dbee
FAIL=0

c() {
  if [ "$2" = "$3" ]; then echo "  OK  $1"; else
    echo "  FAIL  $1（实测=${2:-<空>}，期望=$3）"; FAIL=$((FAIL+1))
  fi
}

echo "================================================================"
echo " 0071 蜜糖与额度口径  $(date '+%F %T %Z')"
echo "================================================================"

[ -s "$MIG_DIR/$M71" ] || { echo "FAIL: 缺 $MIG_DIR/$M71"; exit 1; }
if grep -qU $'\r' "$MIG_DIR/$M71"; then echo "FAIL: $M71 含 CR"; exit 1; fi
echo "OK  迁移文件就绪"

BASE_USERS=$(Q "SELECT count(*)::int FROM public.app_users;")
BASE_LEDGER=$(Q "SELECT count(*)::int FROM public.honey_ledger;")
echo "  基线 users=$BASE_USERS ledger=$BASE_LEDGER"

ALREADY=$(Q "SELECT count(*)::int FROM public.schema_migrations WHERE version='0071' AND status='applied';")

if [ "$ALREADY" = "1" ]; then
  echo "INFO 0071 已登记 → 跳过备份和应用，直接复验"
else
  TS=$(date +%Y%m%d-%H%M%S)
  DEST="$BACKUP_DIR/backup-before-0071-$TS.dump"
  SUDO mkdir -p "$BACKUP_DIR"
  SUDO -u postgres pg_dump -Fc -d dbee -f "$DEST" >/dev/null 2>&1 \
    || { echo "FAIL: pg_dump 失败"; exit 1; }
  TOC=$(SUDO -u postgres pg_restore --list "$DEST" 2>/dev/null | grep -c '^[0-9]*; ' || true)
  if [ "${TOC:-0}" -lt 100 ]; then echo "FAIL: 备份 TOC 仅 ${TOC:-0} 项"; exit 1; fi
  echo "OK  专用备份完成（TOC $TOC 项）"

  PSQL_SU -f "$MIG_DIR/$M71" >/dev/null 2>"$MIG_DIR/0071.err" \
    || { echo "FAIL: 应用 0071 失败"; sed -n '1,20p' "$MIG_DIR/0071.err"; exit 1; }
  echo "OK  0071 已应用"

  PSQL_SU -f "$MIG_DIR/$M71" >/dev/null 2>"$MIG_DIR/0071.err2" \
    || { echo "FAIL: 幂等复跑失败"; sed -n '1,20p' "$MIG_DIR/0071.err2"; exit 1; }
  echo "OK  幂等复跑通过"
fi

echo " 【函数探针】"
c "schema_migrations 登记 0071" \
  "$(Q "SELECT count(*)::int FROM public.schema_migrations WHERE version='0071' AND status='applied';")" "1"
c "60kg 饮水目标 1900" "$(Q "SELECT public.water_target_ml(60);")" "1900"
c "无体重饮水目标 1800" "$(Q "SELECT public.water_target_ml(NULL);")" "1800"
c "拍照先扣免费次数" \
  "$(Q "SELECT (position('先扣当天免费次数' in pg_get_functiondef('public.consume_photo_quota(date,integer)'::regprocedure)) > 0)::int;")" "1"
c "里程碑按连续段补发" \
  "$(Q "SELECT (position('v_streak - v_n' in pg_get_functiondef('public.grant_honey(text,text,integer,integer)'::regprocedure)) > 0)::int;")" "1"
c "过期后蜜糖会员写上来源" \
  "$(Q "SELECT (position('source = ''honey''' in pg_get_functiondef('public.redeem_honey(text)'::regprocedure)) > 0)::int;")" "1"

echo " 【回归守卫】"
c "app_users 行数未变" "$(Q "SELECT count(*)::int FROM public.app_users;")" "$BASE_USERS"
c "honey_ledger 行数未变" "$(Q "SELECT count(*)::int FROM public.honey_ledger;")" "$BASE_LEDGER"
c "四服务 active" "$(systemctl is-active dbee-gateway postgrest nginx postgresql 2>/dev/null | tr '\n' ' ' | sed 's/ $//')" "active active active active"

echo "================================================================"
if [ "$FAIL" -eq 0 ]; then echo "0071 全部断言通过（FAIL=0）"; else echo "0071 有 $FAIL 项失败"; fi
echo "================================================================"
exit "$FAIL"
