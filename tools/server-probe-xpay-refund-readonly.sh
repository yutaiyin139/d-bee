#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# server-probe-xpay-refund-readonly.sh
# 【纯只读】核实微信虚拟支付（米大师 xpay）退款相关现状：
#   是否存在可退订单、退款回收函数是否就位、有无已发生的退款留痕。
# 🔴 零写入：只 SELECT / 查系统目录。绝不 restart/reload/deploy/写。
# ═══════════════════════════════════════════════════════════════════════
set -uo pipefail
SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
Q() { SUDO -u postgres psql -d dbee -tA -c "$1" 2>/dev/null; }

echo "═══════════════════════════════════════════════════════════════════"
echo " 微信端退款现状·只读核实   $(date '+%F %T %Z')"
echo "═══════════════════════════════════════════════════════════════════"

echo
echo "── A) 退款回收函数是否就位（0046）──"
Q "SELECT '  revoke_xpay_purchase 存在: '||count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='revoke_xpay_purchase';"
Q "SELECT '  settle_xpay_purchase 存在: '||count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='settle_xpay_purchase';"
Q "SELECT '  log_xpay_notification 存在: '||count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='log_xpay_notification';"
Q "SELECT '  0046 登记状态: '||version||' '||status FROM public.schema_migrations WHERE version='0046';"

echo
echo "── B) 是否存在可退订单（xpay_transactions）──"
Q "SELECT '  xpay_transactions 总行数 = '||count(*) FROM public.xpay_transactions;"
echo "  按状态分布（status 枚举见 xpay.mjs：5=已退款 7=退款失败 8=用户退款完成）："
Q "SELECT '    status='||coalesce(status::text,'NULL')||' -> '||count(*)||' 行' FROM public.xpay_transactions GROUP BY status ORDER BY status;" 2>/dev/null
echo "  （若上面无输出 = 表为空，即零订单）"

echo
echo "── C) payment_orders 中微信虚拟支付渠道的订单 ──"
Q "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='payment_orders' ORDER BY ordinal_position;" | tr '\n' ' ' | sed 's/^/  payment_orders 列: /'; echo
Q "SELECT '  payment_orders 总行数 = '||count(*) FROM public.payment_orders;"
echo "  按 provider/channel 分布："
Q "SELECT '    '||coalesce(provider,'<无provider列>') FROM (SELECT NULL::text AS provider) x WHERE false;" >/dev/null 2>&1
Q "SELECT '    provider='||coalesce(provider,'NULL')||' status='||coalesce(status,'NULL')||' -> '||count(*)||' 行' FROM public.payment_orders GROUP BY provider, status ORDER BY provider, status;" 2>/dev/null
echo "  （若报列不存在，说明该表无 provider 列，以 B 段 xpay_transactions 为准）"

echo
echo "── D) 退款推送留痕（xpay_notifications）──"
Q "SELECT '  xpay_notifications 总行数 = '||count(*) FROM public.xpay_notifications;" 2>/dev/null
echo "  退款类事件计数："
Q "SELECT '    event/notification_type='||coalesce(notification_type,'NULL')||' -> '||count(*) FROM public.xpay_notifications GROUP BY notification_type ORDER BY 1;" 2>/dev/null
echo "  含 refund 字样的留痕行数："
Q "SELECT count(*) FROM public.xpay_notifications WHERE coalesce(notification_type,'') ILIKE '%refund%';" 2>/dev/null | sed 's/^/    /'

echo
echo "── E) 权益来源分布（当前会员都从哪来：apple/honey/redeem/support/wechat_xpay）──"
Q "SELECT '    source='||coalesce(source,'NULL')||' plan='||coalesce(plan,'NULL')||' -> '||count(*)||' 行' FROM public.entitlements GROUP BY source, plan ORDER BY 1;" 2>/dev/null
Q "SELECT '  entitlements 总行数 = '||count(*) FROM public.entitlements;"

echo
echo "── F) 商品配置（道具是否已在平台侧建好：wechatOfferItemId / published）──"
Q "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='payment_products' ORDER BY ordinal_position;" | tr '\n' ' ' | sed 's/^/  payment_products 列: /'; echo
Q "SELECT '    '||coalesce(product_id,id::text)||' | amount_cents='||coalesce(amount_cents::text,'NULL')||' | offer_item='||coalesce(wechat_offer_item_id,'NULL')||' | published='||coalesce(published::text,'NULL') FROM public.payment_products ORDER BY 1;" 2>/dev/null
echo "  （列名若不同则上面无输出，改看下行原始记录）"
SUDO -u postgres psql -d dbee -x -c "SELECT * FROM public.payment_products ORDER BY 1;" 2>/dev/null | sed 's/^/    /'

echo
echo "═══════════════════════════════════════════════════════════════════"
echo " 核实完成【零写入】"
echo "═══════════════════════════════════════════════════════════════════"
