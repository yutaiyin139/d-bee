#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# server-probe-refund-rootcause-readonly.sh
# 【纯只读】定位「退款已捕获但权益未回收」的确切成因。
#
# 已确证事实（第三轮）：
#   · PO20261205205347916534（¥128 yearly）status=refunded，21:04:05 变更
#   · xpay_transactions id=4：revoked=true / reason=refund / revoked_at=21:04:05
#   · 但同 owner 的 entitlements 仍是 plan=pro / pro_until=2027-01-28 00:04 /
#     source=wechat / updated_at=21:04:05  ← 🔴 权益未回收 = 资损
#   · 三张表的 updated_at 同为 21:04:05，但 plan/pro_until/source 均未变
#   · 两表 owner_id 已确证相等（第三轮 JOIN 命中）；channel='wechat'=source
#   → revoke 的 entitlements UPDATE 理应命中却未生效，必须查线上函数体/触发器/时序
#
# 🔴 PIPL：owner_id/openid 只输出 md5 前 8 位。
# 🔴 零写入：只 SELECT / pg_get_functiondef / journalctl 只读。遵守 W8。
# ═══════════════════════════════════════════════════════════════════════
set -uo pipefail
SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
PSQL() { SUDO -u postgres psql -d dbee "$@"; }
Q() { PSQL -tA -c "$1" 2>/dev/null; }

echo "═══════════════════════════════════════════════════════════════════"
echo " 退款未回收·成因定位（只读）  $(date '+%F %T %Z')"
echo "═══════════════════════════════════════════════════════════════════"

echo
echo "── A) 🔴 线上 revoke_xpay_purchase 真实函数体（不读本地文件，读库里那一版）──"
Q "SELECT pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='revoke_xpay_purchase';" | sed 's/^/  /'

echo
echo "── B) entitlements 触发器（是否有 BEFORE UPDATE 自动改 updated_at）──"
Q "SELECT '  触发器: '||tgname||' | '||CASE tgtype::int & 2 WHEN 2 THEN 'BEFORE' ELSE 'AFTER/其他' END||' | '||pg_get_triggerdef(t.oid)
     FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    WHERE c.relname='entitlements' AND NOT t.tgisinternal;"
Q "SELECT '  entitlements 触发器总数(含内部) = '||count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relname='entitlements';"
echo "  entitlements 表定义（列 + 默认值）："
Q "SELECT '    '||column_name||' '||data_type||' default='||coalesce(column_default,'(none)')||' nullable='||is_nullable
     FROM information_schema.columns WHERE table_schema='public' AND table_name='entitlements' ORDER BY ordinal_position;"

echo
echo "── C) 该 owner 权益行的完整原始值（不脱敏字段名，值仍脱敏）──"
PSQL -x -c "SELECT left(md5(owner_id),8) AS owner_hash, plan, pro_until, source,
       redeemed_code, to_char(created_at,'YYYY-MM-DD HH24:MI:SS') AS created,
       to_char(updated_at,'YYYY-MM-DD HH24:MI:SS') AS updated
  FROM public.entitlements
 WHERE owner_id=(SELECT owner_id FROM public.payment_orders WHERE status='refunded' AND provider='wechat_xpay' LIMIT 1);" 2>/dev/null | sed 's/^/  /'
echo "  该行是否被 RLS 挡住（revoke 是 SECURITY DEFINER，owner 是表属主 postgres？）："
Q "SELECT '  entitlements.relrowsecurity='||relrowsecurity||' relforcerowsecurity='||relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='entitlements';"
Q "SELECT '  entitlements 属主='||pg_get_userbyid(c.relowner) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='entitlements';"
echo "  entitlements 上的 RLS 策略（若有 UPDATE 策略可能拦截）："
Q "SELECT '    '||policyname||' | cmd='||cmd||' | roles='||array_to_string(roles,',')||' | qual='||coalesce(qual,'-')||' | withcheck='||coalesce(with_check,'-')
     FROM pg_policies WHERE schemaname='public' AND tablename='entitlements';"

echo
echo "── D) 🔴 21:00–21:10 网关日志完整时序（不过滤，看 revoke/settle/query 谁先谁后）──"
SUDO journalctl -u dbee-gateway --since '2026-12-05 21:00:00' --until '2026-12-05 21:10:00' --no-pager 2>/dev/null \
  | grep -vE '推送解密失败' | sed 's/^/  /' | head -80

echo
echo "── E) revoke / settle / query 关键动作的历史日志（近 7 天全部命中）──"
for kw in 'revoke' 'settle' 'query_order' 'refund_notify' 'reconcile' 'revoked=true'; do
  n=$(SUDO journalctl -u dbee-gateway --since '2026-11-28' --no-pager 2>/dev/null | grep -icF "$kw")
  echo "  [$kw] 命中 $n 次"
  SUDO journalctl -u dbee-gateway --since '2026-11-28' --no-pager 2>/dev/null | grep -iF "$kw" | tail -6 | sed 's/^/      /'
done

echo
echo "── F) 对账路径（/query）是否会把已 revoke 的权益重新发回 ──"
echo "  线上 xpay.mjs 中 query/reconcile 分支对 status 5/8 的处理："
if [ -r /opt/dbee-gateway/lib/xpay.mjs ]; then
  grep -n -A6 -B3 "status === 5\|status===5\|=== 8\|refunded" /opt/dbee-gateway/lib/xpay.mjs 2>/dev/null | head -60 | sed 's/^/    /'
fi
echo
echo "  线上 settle_xpay_purchase 函数体中 entitlements 的 UPSERT 段（判断幂等是否真幂等）："
Q "SELECT line FROM (SELECT unnest(string_to_array(pg_get_functiondef(p.oid), E'\n')) AS line FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='settle_xpay_purchase') t WHERE line ~* 'ON CONFLICT|DO NOTHING|DO UPDATE|INSERT INTO xpay_transactions|RETURNING|IF NOT FOUND|UPDATE entitlements';" | sed 's/^/    /'

echo
echo "── G) 该 owner 的 xpay_transactions 是否曾被重复 settle（dup 标记）──"
PSQL -c "SELECT id, order_no, to_char(settled_at,'MM-DD HH24:MI:SS') AS 核销,
       revoked, to_char(revoked_at,'MM-DD HH24:MI:SS') AS 回收
  FROM public.xpay_transactions
 WHERE owner_id=(SELECT owner_id FROM public.payment_orders WHERE status='refunded' AND provider='wechat_xpay' LIMIT 1)
 ORDER BY settled_at;" 2>/dev/null | sed 's/^/  /'

echo
echo "── H) 11-28 那笔 paid 订单为何无核销记录（权益叠加来源追溯）──"
PSQL -c "SELECT o.order_no, o.status, o.amount_cents, to_char(o.created_at,'MM-DD HH24:MI:SS') AS 下单,
       to_char(o.updated_at,'MM-DD HH24:MI:SS') AS 更新,
       (SELECT count(*) FROM public.xpay_transactions t WHERE t.out_trade_no=o.order_no) AS 有核销记录
  FROM public.payment_orders o
 WHERE o.owner_id=(SELECT owner_id FROM public.payment_orders WHERE status='refunded' AND provider='wechat_xpay' LIMIT 1)
   AND o.status IN ('paid','refunded')
 ORDER BY o.created_at;" 2>/dev/null | sed 's/^/  /'

echo
echo "═══════════════════════════════════════════════════════════════════"
echo " 成因定位完成【零写入】"
echo "═══════════════════════════════════════════════════════════════════"
