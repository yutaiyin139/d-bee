#!/usr/bin/env bash
# 【纯只读】0072 前置核实：diet_plan_runs 当前 schema + 迁移登记现状
# 零写入：只 SELECT / information_schema / pg_constraint。绝不 restart/reload/deploy。
set -uo pipefail

SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
Q() { SUDO -u postgres psql -d dbee -tA -c "$1"; }

echo "【1】diet_plan_runs 是否存在"
Q "SELECT 'exists='||count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='diet_plan_runs';" 2>&1 | sed 's/^/  /'

echo ""
echo "【2】diet_plan_runs 列（名称 | 类型 | 可空 | 默认）"
Q "SELECT column_name||' | '||data_type||' | nullable='||is_nullable||' | default='||coalesce(column_default,'(none)')
   FROM information_schema.columns
   WHERE table_schema='public' AND table_name='diet_plan_runs'
   ORDER BY ordinal_position;" 2>&1 | sed 's/^/  /'

echo ""
echo "【3】status CHECK 约束（决定 0072 里 DROP CONSTRAINT 的名字对不对）"
Q "SELECT conname||' | '||pg_get_constraintdef(oid)
   FROM pg_constraint
   WHERE conrelid='public.diet_plan_runs'::regclass AND contype='c';" 2>&1 | sed 's/^/  /'

echo ""
echo "【4】diet_plan_runs 全部约束与索引（确认唯一索引 diet_plan_runs_one_active）"
Q "SELECT conname||' | '||pg_get_constraintdef(oid) FROM pg_constraint
   WHERE conrelid='public.diet_plan_runs'::regclass ORDER BY conname;" 2>&1 | sed 's/^/  /'
Q "SELECT indexname||' | '||indexdef FROM pg_indexes
   WHERE schemaname='public' AND tablename='diet_plan_runs' ORDER BY indexname;" 2>&1 | sed 's/^/  /'

echo ""
echo "【5】当前各 status 行数（paused 应为 0，因列/值尚未引入）"
Q "SELECT 'active='||count(*) FILTER (WHERE status='active')||' ended='||count(*) FILTER (WHERE status='ended')||' paused='||count(*) FILTER (WHERE status='paused') FROM public.diet_plan_runs;" 2>&1 | sed 's/^/  /'

echo ""
echo "【6】0071/0072 迁移登记现状"
Q "SELECT '0071='||count(*) FROM public.schema_migrations WHERE version='0071' AND status='applied';" 2>&1 | sed 's/^/  /'
Q "SELECT '0072='||count(*) FROM public.schema_migrations WHERE version='0072' AND status='applied';" 2>&1 | sed 's/^/  /'

echo ""
echo "【7】schema_migrations 列名（写 INSERT 前必核）"
Q "SELECT column_name||' | '||data_type FROM information_schema.columns
   WHERE table_schema='public' AND table_name='schema_migrations' ORDER BY ordinal_position;" 2>&1 | sed 's/^/  /'

echo ""
echo "【8】唯一约束（决定 ON CONFLICT 目标）"
Q "SELECT conname||' | '||pg_get_constraintdef(oid) FROM pg_constraint
   WHERE conrelid='public.schema_migrations'::regclass AND contype='u';" 2>&1 | sed 's/^/  /'

echo ""
echo "【只读核实完成 · 零写入】"
