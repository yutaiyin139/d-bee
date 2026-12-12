#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════
# 公安备案「新增 APP」填报取数 · 纯只读探针（2026-12-05）
# ═══════════════════════════════════════════════════════════════
# 用途：为「注册用户总量」「月活跃用户数量」两个备案字段取**生产库真实值**。
# 🔴 全程只读：只有 SELECT / 查系统目录，绝不 INSERT/UPDATE/DDL/改配置。
# 🔴 只输出聚合计数，绝不打印任何真实 owner_id / uid / 手机号 / 哈希。
# 🔴 SUDO() 不吞 stderr（铁律：报错必须看得见）。
# 由 deploy/dbee-ssh.py run 调用，SUDO 密码占位符会在上传前被渲染替换。
# ═══════════════════════════════════════════════════════════════
set -uo pipefail   # 刻意不加 -e：取数要「尽量多报」，单项失败不该中断整体

SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
PSQL_SU() { SUDO -u postgres psql -d dbee -tA "$@"; }

echo "── 1) 注册用户总量（app_users 全表计数）──"
PSQL_SU -F' | ' -c "SELECT count(*) AS 注册用户总量 FROM public.app_users;" || echo "  <查询失败>"

echo ""
echo "── 2) 按标识类型拆分（口径核对用）──"
PSQL_SU -F' | ' -c "
  SELECT ident_kind AS 标识类型, count(*) AS 数量
  FROM public.app_users GROUP BY ident_kind ORDER BY 2 DESC;" || echo "  <查询失败>"

echo ""
echo "── 3) 月活跃候选口径（基于 last_login_at，近 30 / 自然月 / 近 90 天）──"
PSQL_SU -F' | ' -c "
  SELECT
    count(*) FILTER (WHERE last_login_at >= now() - interval '30 days')  AS 近30天登录,
    count(*) FILTER (WHERE last_login_at >= date_trunc('month', now()))  AS 本自然月登录,
    count(*) FILTER (WHERE last_login_at >= now() - interval '90 days')  AS 近90天登录,
    count(*) FILTER (WHERE last_login_at IS NOT NULL)                    AS 曾登录过,
    count(*) FILTER (WHERE last_login_at IS NULL)                        AS 从未登录
  FROM public.app_users;" || echo "  <查询失败>"

echo ""
echo "── 4) 登录次数分布（判断活跃度真实性，不打印个人数据）──"
PSQL_SU -F' | ' -c "
  SELECT
    count(*) FILTER (WHERE login_count = 0)  AS 登录0次,
    count(*) FILTER (WHERE login_count = 1)  AS 登录1次,
    count(*) FILTER (WHERE login_count BETWEEN 2 AND 9)   AS 登录2到9次,
    count(*) FILTER (WHERE login_count >= 10)             AS 登录10次以上
  FROM public.app_users;" || echo "  <查询失败>"

echo ""
echo "── 5) 业务行为表活跃度（真实 MAU 应看行为而非登录）──"
PSQL_SU -F' | ' -c "
  SELECT c.relname AS 表名,
         (xpath('/row/cnt/text()',
            query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', n.nspname, c.relname),
                           false, true, '')))[1]::text::bigint AS 总行数
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname IN ('profiles','diet_logs','weight_logs','exercise_logs','ai_usage',
                      'meal_logs','food_logs','redemptions','app_payments','honey_ledger')
  ORDER BY 总行数 DESC NULLS LAST;" || echo "  <查询失败>"

echo ""
echo "── 6) 若存在带 created_at 的行为表，统计近 30 天新增行数 ──"
PSQL_SU -F' | ' -c "
  DO \$\$ DECLARE r record; n bigint; BEGIN
    FOR r IN
      SELECT c.relname FROM pg_class c JOIN pg_namespace n2 ON n2.oid=c.relnamespace
      WHERE n2.nspname='public' AND c.relkind='r'
        AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid
                    AND a.attname='created_at' AND NOT a.attisdropped)
    LOOP
      EXECUTE format('SELECT count(*) FROM %I WHERE created_at >= now() - interval ''30 days''', r.relname) INTO n;
      IF n > 0 THEN RAISE NOTICE '%: % 行', r.relname, n; END IF;
    END LOOP;
  END \$\$;" 2>&1 | grep -vE "^(SET|DO)$" || echo "  <无近30天新增数据>"

echo ""
echo "── 7) 注册时间的运营起点与跨度 ──"
PSQL_SU -F' | ' -c "
  SELECT min(created_at)::date AS 最早注册,
         max(created_at)::date AS 最晚注册,
         floor(EXTRACT(epoch FROM (max(created_at) - min(created_at))) / 86400)::int AS 跨度天数
  FROM public.app_users;" || echo "  <查询失败>"

echo ""
echo "── 8) 近30天有业务行为的去重用户数（真实 MAU 候选口径）──"
PSQL_SU -F' | ' -c "
  SELECT 'meal_entries 饮食记录' AS 行为表, count(DISTINCT owner_id) AS 去重用户数
    FROM public.meal_entries WHERE created_at >= now() - interval '30 days'
  UNION ALL SELECT 'ai_usage AI调用', count(DISTINCT owner_id)
    FROM public.ai_usage WHERE created_at >= now() - interval '30 days'
  UNION ALL SELECT 'water_logs 饮水', count(DISTINCT owner_id)
    FROM public.water_logs WHERE created_at >= now() - interval '30 days'
  UNION ALL SELECT 'exercise_logs 运动', count(DISTINCT owner_id)
    FROM public.exercise_logs WHERE created_at >= now() - interval '30 days'
  UNION ALL SELECT 'weight_logs 体重', count(DISTINCT owner_id)
    FROM public.weight_logs WHERE created_at >= now() - interval '30 days'
  UNION ALL SELECT 'honey_ledger 积分', count(DISTINCT owner_id)
    FROM public.honey_ledger WHERE created_at >= now() - interval '30 days'
  UNION ALL SELECT 'payment_orders 下单', count(DISTINCT owner_id)
    FROM public.payment_orders WHERE created_at >= now() - interval '30 days'
  ORDER BY 去重用户数 DESC;" || echo "  <查询失败>"

echo ""
echo "── 9) 近30天「任一业务行为」的合并去重用户数（推荐 MAU 口径）──"
PSQL_SU -F' | ' -c "
  SELECT count(DISTINCT owner_id) AS 近30天活跃用户数 FROM (
    SELECT owner_id FROM public.meal_entries   WHERE created_at >= now() - interval '30 days'
    UNION SELECT owner_id FROM public.ai_usage       WHERE created_at >= now() - interval '30 days'
    UNION SELECT owner_id FROM public.water_logs     WHERE created_at >= now() - interval '30 days'
    UNION SELECT owner_id FROM public.exercise_logs  WHERE created_at >= now() - interval '30 days'
    UNION SELECT owner_id FROM public.weight_logs    WHERE created_at >= now() - interval '30 days'
    UNION SELECT owner_id FROM public.honey_ledger   WHERE created_at >= now() - interval '30 days'
  ) t;" || echo "  <查询失败>"

echo ""
echo "── 10) 按周注册分布（判断是否集中自测批次）──"
PSQL_SU -F' | ' -c "
  SELECT date_trunc('week', created_at)::date AS 周起始,
         count(*) AS 该周注册数,
         count(*) FILTER (WHERE login_count = 1) AS 其中仅登录1次
  FROM public.app_users GROUP BY 1 ORDER BY 1;" || echo "  <查询失败>"

echo ""
echo "[只读探针结束 · 未做任何写操作 · 未打印任何真实 uid/手机号]"
