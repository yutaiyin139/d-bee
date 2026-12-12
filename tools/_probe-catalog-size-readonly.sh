#!/usr/bin/env bash
set -uo pipefail
# 【纯只读】查 diet_plan_templates / diet_foods 行数与 meals 体积，定位计划页加载慢根因。零写入。
SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
Q() { SUDO -u postgres psql -d dbee -tA -c "$1"; }

echo "【1】行数"
Q "SELECT 'foods='||(SELECT count(*) FROM diet_foods)||' templates='||(SELECT count(*) FROM diet_plan_templates);" 2>&1 | sed 's/^/  /'

echo ""
echo "【2】meals 字段体积 Top5（按 meals::text 长度降序）"
Q "SELECT id||' | '||title||' | days='||days||' | meals_text_len='||length(meals::text)
   FROM diet_plan_templates ORDER BY length(meals::text) DESC LIMIT 5;" 2>&1 | sed 's/^/  /'

echo ""
echo "【3】meals 总文本体积（近似，单位字节）"
Q "SELECT 'meals_sum_text_bytes='||sum(length(meals::text)) FROM diet_plan_templates;" 2>&1 | sed 's/^/  /'

echo ""
echo "【4】templates 全表体积（含索引）"
Q "SELECT 'templates_total_bytes='||pg_total_relation_size('diet_plan_templates')||' foods_total_bytes='||pg_total_relation_size('diet_foods');" 2>&1 | sed 's/^/  /'

echo ""
echo "【只读核实完成 · 零写入】"
