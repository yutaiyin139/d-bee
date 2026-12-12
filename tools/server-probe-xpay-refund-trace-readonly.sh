#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# server-probe-xpay-refund-trace-readonly.sh
# 【纯只读】追查已发生的那笔微信虚拟支付退款：来源、环境、时间线、权益是否回收。
#
# 背景：用户在小程序「交易订单」里手动发起了退款。第一轮探针实测：
#   · payment_orders：wechat_xpay 共 16 行 = paid 3 / pending 12 / refunded 1
#   · xpay_transactions：4 行
#   · xpay_notifications：**0 行** ← 推送留痕表全空
#   · entitlements：source=wechat plan=pro 有 2 行
#   矛盾点：revoke_xpay_purchase 正常由 xpay_refund_notify 推送触发，
#   而推送留痕为 0 → 这笔 refunded 只能是 /query 对账路径（status 5/8 → revoke）
#   写进去的。必须核实：① 是否沙箱单 ② 权益有没有真回收（资损判定）。
#
# 🔴 PIPL：owner_id / openid 一律脱敏（前 6 + ****），绝不回显完整值。
# 🔴 零写入：只 SELECT / 查系统目录 / journalctl 只读。遵守 W8 部署冻结。
# ═══════════════════════════════════════════════════════════════════════
set -uo pipefail
SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
PSQL() { SUDO -u postgres psql -d dbee "$@"; }
Q() { PSQL -tA -c "$1" 2>/dev/null; }

echo "═══════════════════════════════════════════════════════════════════"
echo " 微信退款溯源·只读   $(date '+%F %T %Z')"
echo "═══════════════════════════════════════════════════════════════════"

echo
echo "── A) xpay_transactions 全 4 行（脱敏；env: 0=现网 1=沙箱）──"
PSQL -c "SELECT id, out_trade_no,
       left(coalesce(provider_txn_id,'<null>'),8)||'****' AS ptxn_masked,
       left(openid,6)||'****' AS openid_masked,
       left(owner_id,6)||'****' AS owner_masked,
       product_id, plan, channel, env,
       actual_price_cents AS 实付分, quantity AS 数量,
       revoked AS 已回收, coalesce(revoked_reason,'-') AS 回收原因,
       to_char(settled_at,'MM-DD HH24:MI') AS 核销时间,
       to_char(revoked_at,'MM-DD HH24:MI') AS 回收时间,
       to_char(paid_at,'MM-DD HH24:MI') AS 支付时间
  FROM public.xpay_transactions ORDER BY id;" 2>/dev/null | sed 's/^/  /'

echo
echo "── B) 那笔 refunded 订单的完整信息 ──"
PSQL -x -c "SELECT order_no, product_id, plan, months, amount_cents AS 金额分,
       status, left(owner_id,6)||'****' AS owner_masked,
       coalesce(left(provider_txn_id,8)||'****','<null>') AS ptxn_masked,
       to_char(created_at,'YYYY-MM-DD HH24:MI:SS') AS 下单时间,
       to_char(updated_at,'YYYY-MM-DD HH24:MI:SS') AS 状态更新时间,
       (updated_at - created_at) AS 间隔,
       left(coalesce(receipt_payload::text,'<null>'), 900) AS 报文头部
  FROM public.payment_orders
 WHERE provider='wechat_xpay' AND status='refunded';" 2>/dev/null | sed 's/^/  /'

echo
echo "── C) 🔴 资损判定：该退款订单的 owner 当前权益状态 ──"
echo "  （revoke_xpay_purchase 应把 source=channel 的行清成 plan=free / source=NULL）"
PSQL -c "SELECT left(o.owner_id,6)||'****' AS owner_masked,
       o.order_no, o.status AS 订单状态, o.plan AS 订单档位,
       e.plan AS 当前权益, to_char(e.pro_until,'YYYY-MM-DD') AS 到期日,
       coalesce(e.source,'<NULL>') AS 权益来源,
       to_char(e.updated_at,'MM-DD HH24:MI') AS 权益更新时间
  FROM public.payment_orders o
  LEFT JOIN public.entitlements e ON e.owner_id = o.owner_id
 WHERE o.provider='wechat_xpay'
 ORDER BY o.created_at;" 2>/dev/null | sed 's/^/  /'

echo
echo "── D) 🔴 交叉核对：source=wechat 的 2 行权益分别属于谁、对应哪笔订单 ──"
PSQL -c "SELECT left(e.owner_id,6)||'****' AS owner_masked,
       e.plan, to_char(e.pro_until,'YYYY-MM-DD') AS 到期日, e.source,
       (SELECT count(*) FROM public.payment_orders o
         WHERE o.owner_id=e.owner_id AND o.provider='wechat_xpay') AS 该用户xpay订单数,
       (SELECT string_agg(o.status, ',' ORDER BY o.created_at) FROM public.payment_orders o
         WHERE o.owner_id=e.owner_id AND o.provider='wechat_xpay') AS 订单状态串
  FROM public.entitlements e
 WHERE e.source='wechat'
 ORDER BY e.updated_at;" 2>/dev/null | sed 's/^/  /'

echo
echo "── E) xpay_transactions 的 revoked 标记 vs entitlements 是否一致 ──"
Q "SELECT '  已核销交易总数 = '||count(*) FROM public.xpay_transactions;"
Q "SELECT '  其中 revoked=true = '||count(*) FROM public.xpay_transactions WHERE revoked;"
Q "SELECT '  其中 revoked=false = '||count(*) FROM public.xpay_transactions WHERE revoked IS NOT TRUE;"
echo "  env 分布（1=沙箱说明是测试单，非真实资损）："
Q "SELECT '    env='||coalesce(env::text,'NULL')||' -> '||count(*)||' 行' FROM public.xpay_transactions GROUP BY env ORDER BY env;" 2>/dev/null
echo "  channel 分布："
Q "SELECT '    channel='||coalesce(channel,'NULL')||' -> '||count(*)||' 行' FROM public.xpay_transactions GROUP BY channel ORDER BY channel;" 2>/dev/null

echo
echo "── F) payment_orders 中 wechat_xpay 全 16 行时间线（脱敏）──"
PSQL -c "SELECT to_char(created_at,'MM-DD HH24:MI') AS 下单,
       left(owner_id,6)||'****' AS owner, order_no, product_id, plan,
       amount_cents AS 金额分, status,
       to_char(updated_at,'MM-DD HH24:MI') AS 更新
  FROM public.payment_orders
 WHERE provider='wechat_xpay'
 ORDER BY created_at;" 2>/dev/null | sed 's/^/  /'

echo
echo "── G) xpay_notifications 为 0 的复核（推送通道是否真的从未收到过）──"
Q "SELECT '  xpay_notifications 行数 = '||count(*) FROM public.xpay_notifications;"
Q "SELECT '  按 event 分布：'||coalesce(string_agg(event||'x'||c, ', '),'<空表>') FROM (SELECT event, count(*) c FROM public.xpay_notifications GROUP BY event) t;"
echo "  apple_notifications 对照（同一张留痕机制，看苹果侧是否有推送）："
Q "SELECT '  apple_notifications 行数 = '||count(*) FROM public.apple_notifications;" 2>/dev/null
Q "SELECT '    '||coalesce(notification_type,'NULL')||' -> '||count(*) FROM public.apple_notifications GROUP BY notification_type ORDER BY 2 DESC LIMIT 10;" 2>/dev/null

echo
echo "── H) 网关日志：xpay / refund / query 痕迹（只读 journalctl）──"
echo "  近 7 天 xpay 相关日志（末 25 行）："
SUDO journalctl -u dbee-gateway --since '2026-11-28' --no-pager 2>/dev/null | grep -iE 'xpay' | tail -25 | sed 's/^/    /'
echo "  计数："
SUDO journalctl -u dbee-gateway --since '2026-11-28' --no-pager 2>/dev/null | grep -icE '\[xpay\]' | sed 's/^/    [xpay] 命中: /'
SUDO journalctl -u dbee-gateway --since '2026-11-28' --no-pager 2>/dev/null | grep -icE 'refund' | sed 's/^/    refund 命中: /'
SUDO journalctl -u dbee-gateway --since '2026-11-28' --no-pager 2>/dev/null | grep -icE 'goods_deliver|deliver_notify' | sed 's/^/    deliver 命中: /'
echo "  refund 相关原文（若有）："
SUDO journalctl -u dbee-gateway --since '2026-11-28' --no-pager 2>/dev/null | grep -iE 'refund|revoke' | tail -15 | sed 's/^/    /'

echo
echo "── I) 推送配置是否就绪（消息推送 URL 配没配，决定退款推送能不能到）──"
echo "  gateway.env 中 XPAY 推送相关键名（只报键名+是否有值，不报值）："
SUDO bash -c 'while IFS="=" read -r k v; do case "$k" in XPAY_PUSH_TOKEN|XPAY_PUSH_AES_KEY|XPAY_OFFER_ID|XPAY_APP_KEY|XPAY_SANDBOX_APP_KEY|WECHAT_SESSION_ENC_KEY) if [ -n "$v" ]; then echo "    $k = <已配置 len=${#v}>"; else echo "    $k = <空>"; fi;; esac; done < /etc/dbee/gateway.env' 2>/dev/null
echo "  注：注释态（#开头）的键上面读不到，下面单独报是否存在该行："
for k in XPAY_PUSH_TOKEN XPAY_PUSH_AES_KEY XPAY_OFFER_ID XPAY_APP_KEY XPAY_SANDBOX_APP_KEY; do
  n=$(SUDO grep -cE "^$k=" /etc/dbee/gateway.env 2>/dev/null || echo 0)
  c=$(SUDO grep -cE "^#.*$k=" /etc/dbee/gateway.env 2>/dev/null || echo 0)
  echo "    $k: 生效行=$n 注释行=$c"
done

echo
echo "═══════════════════════════════════════════════════════════════════"
echo " 溯源完成【零写入】"
echo "═══════════════════════════════════════════════════════════════════"
