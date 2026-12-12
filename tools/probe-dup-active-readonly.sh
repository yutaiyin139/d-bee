#!/usr/bin/env bash
# 【纯只读】查 diet_plan_runs 的 owner 分布，定位 duplicate key 根因
set -uo pipefail
SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
Q() { SUDO -u postgres psql -d dbee -tA -c "$1"; }

echo "【A】按 owner 分组 status 分布（看谁有多条 active）"
Q "SELECT owner_id||' | active='||count(*) FILTER (WHERE status='active')||' paused='||count(*) FILTER (WHERE status='paused')||' ended='||count(*) FILTER (WHERE status='ended')
   FROM public.diet_plan_runs GROUP BY owner_id ORDER BY owner_id;" 2>&1 | sed 's/^/  /'

echo ""
echo "【B】全部 active 记录详情（id | owner | started_on | paused_day_index | template_id）"
Q "SELECT id||' | '||owner_id||' | '||started_on||' | pdi='||coalesce(paused_day_index::text,'NULL')||' | tpl='||coalesce(template_id,'NULL')
   FROM public.diet_plan_runs WHERE status='active' ORDER BY owner_id, id;" 2>&1 | sed 's/^/  /'

echo ""
echo "【C】paused 记录详情"
Q "SELECT id||' | '||owner_id||' | '||started_on||' | pdi='||coalesce(paused_day_index::text,'NULL')||' | tpl='||coalesce(template_id,'NULL')
   FROM public.diet_plan_runs WHERE status='paused' ORDER BY id;" 2>&1 | sed 's/^/  /'

echo ""
echo "【D】最近 10 条记录（看 updated_at 时序，判断竞态）"
Q "SELECT id||' | '||owner_id||' | '||status||' | started='||started_on||' | updated='||to_char(updated_at,'MM-DD HH24:MI:SS')
   FROM public.diet_plan_runs ORDER BY updated_at DESC LIMIT 10;" 2>&1 | sed 's/^/  /'

echo ""
echo "【只读完成】"
