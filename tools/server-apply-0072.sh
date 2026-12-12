#!/usr/bin/env bash
# 应用 0072（饮食计划暂停/恢复三态）。不碰网关、不 restart、不改业务数据行。
# 参照 tools/server-apply-0071.sh 模式：备份 → 应用 → 幂等复跑 → 断言。
set -uo pipefail

SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
PSQL_SU() { SUDO -u postgres psql -d dbee -v ON_ERROR_STOP=1 "$@"; }
Q() { SUDO -u postgres psql -d dbee -tA -c "$1"; }

MIG=/tmp/dbee-mig/0072-diet-plan-pause.sql
BACKUP_DIR=/var/backups/dbee
FAIL=0

c() {
  if [ "$2" = "$3" ]; then echo "  OK  $1"; else
    echo "  FAIL  $1（实测=${2:-<空>}，期望=$3）"; FAIL=$((FAIL+1))
  fi
}

echo "=================================================================="
echo " 0072 饮食计划暂停/恢复三态  $(date '+%F %T %Z')"
echo "=================================================================="

[ -s "$MIG" ] || { echo "FAIL: 缺 $MIG"; exit 1; }
if grep -qU $'\r' "$MIG"; then echo "FAIL: $MIG 含 CR"; exit 1; fi
echo "OK  迁移文件就绪"

BASE_RUNS=$(Q "SELECT count(*)::int FROM public.diet_plan_runs;")
BASE_ACTIVE=$(Q "SELECT count(*)::int FROM public.diet_plan_runs WHERE status='active';")
echo "  基线 diet_plan_runs 总行=$BASE_RUNS active=$BASE_ACTIVE"

ALREADY=$(Q "SELECT count(*)::int FROM public.schema_migrations WHERE version='0072' AND status='applied';")

if [ "$ALREADY" = "1" ]; then
  echo "INFO 0072 已登记 → 跳过备份和应用，直接复验"
else
  TS=$(date +%Y%m%d-%H%M%S)
  DEST="$BACKUP_DIR/backup-before-0072-$TS.dump"
  SUDO mkdir -p "$BACKUP_DIR"
  SUDO -u postgres pg_dump -Fc -d dbee -f "$DEST" \
    || { echo "FAIL: pg_dump 失败"; exit 1; }
  TOC=$(SUDO -u postgres pg_restore --list "$DEST" 2>/dev/null | grep -c '^[0-9]*; ' || true)
  if [ "${TOC:-0}" -lt 100 ]; then echo "FAIL: 备份 TOC 仅 ${TOC:-0} 项"; exit 1; fi
  echo "OK  专用备份完成（TOC $TOC 项）→ $DEST"

  PSQL_SU -f "$MIG" 2>/tmp/dbee-mig/0072.err \
    || { echo "FAIL: 应用 0072 失败"; sed -n '1,20p' /tmp/dbee-mig/0072.err; exit 1; }
  echo "OK  0072 已应用"

  PSQL_SU -f "$MIG" 2>/tmp/dbee-mig/0072.err2 \
    || { echo "FAIL: 幂等复跑失败"; sed -n '1,20p' /tmp/dbee-mig/0072.err2; exit 1; }
  echo "OK  幂等复跑通过"
fi

echo " 【结构断言】"
c "schema_migrations 登记 0072" \
  "$(Q "SELECT count(*)::int FROM public.schema_migrations WHERE version='0072' AND status='applied';")" "1"
c "paused_day_index 列已存在" \
  "$(Q "SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='diet_plan_runs' AND column_name='paused_day_index';")" "1"
c "status CHECK 已含 paused" \
  "$(Q "SELECT (position('paused' in pg_get_constraintdef(oid)) > 0)::int FROM pg_constraint WHERE conrelid='public.diet_plan_runs'::regclass AND conname='diet_plan_runs_status_check';")" "1"
c "唯一索引仍只约束 active" \
  "$(Q "SELECT (indexdef LIKE '%status = ''active''%')::int FROM pg_indexes WHERE schemaname='public' AND tablename='diet_plan_runs' AND indexname='diet_plan_runs_one_active';")" "1"

echo " 【回归守卫】"
c "diet_plan_runs 行数未变" "$(Q "SELECT count(*)::int FROM public.diet_plan_runs;")" "$BASE_RUNS"
c "active 行数未变" "$(Q "SELECT count(*)::int FROM public.diet_plan_runs WHERE status='active';")" "$BASE_ACTIVE"
c "四服务 active" "$(systemctl is-active dbee-gateway postgrest nginx postgresql 2>/dev/null | tr '\n' ' ' | sed 's/ $//')" "active active active active"

echo "=================================================================="
if [ "$FAIL" -eq 0 ]; then echo "0072 全部断言通过（FAIL=0）"; else echo "0072 有 $FAIL 项失败"; fi
echo "=================================================================="
exit "$FAIL"
