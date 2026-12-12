#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# server-probe-refund-loss-readonly.sh
# 【纯只读】判定「退款后权益是否真回收」= 有无资损，并定位推送解密失败来源。
#
# 为什么需要第三轮：第二轮的脱敏太粗（left(owner_id,6) 对 wx:openid 形式
#   全部显示成 wx:osq****），无法区分 3 个不同用户 → 看不出退款那笔的
#   owner 当前权益到底是 free 还是 pro。本轮改用 md5 短哈希区分用户，
#   并只对「退款订单的 owner」做完整时间线还原。
#
# 🔴 PIPL：owner_id/openid 只输出 md5 前 8 位，绝不回显原值。
# 🔴 零写入：只 SELECT / journalctl 只读 / nginx 日志只读。遵守 W8。
# ═══════════════════════════════════════════════════════════════════════
set -uo pipefail
SUDO() { echo "__SUDO_PWD__" | sudo -S -p '' "$@"; }
PSQL() { SUDO -u postgres psql -d dbee "$@"; }
Q() { PSQL -tA -c "$1" 2>/dev/null; }

echo "═══════════════════════════════════════════════════════════════════"
echo " 退款资损判定·只读   $(date '+%F %T %Z')"
echo "═══════════════════════════════════════════════════════════════════"

echo
echo "── A) 全部 entitlements 行（用 md5 短哈希区分用户）──"
PSQL -c "SELECT left(md5(owner_id),8) AS owner_hash,
       plan, to_char(pro_until,'YYYY-MM-DD HH24:MI') AS 到期,
       coalesce(source,'<NULL>') AS 来源,
       coalesce(redeemed_code,'-') AS 兑换码,
       to_char(updated_at,'MM-DD HH24:MI:SS') AS 更新时间
  FROM public.entitlements ORDER BY updated_at;" 2>/dev/null | sed 's/^/  /'

echo
echo "── B) 🔴 退款订单的 owner 完整时间线（核心判定）──"
echo "  B1. 退款订单本身："
PSQL -c "SELECT order_no, left(md5(owner_id),8) AS owner_hash, product_id, plan,
       amount_cents AS 金额分, status,
       to_char(created_at,'MM-DD HH24:MI:SS') AS 下单,
       to_char(updated_at,'MM-DD HH24:MI:SS') AS 状态变更
  FROM public.payment_orders WHERE status='refunded' AND provider='wechat_xpay';" 2>/dev/null | sed 's/^/  /'

echo "  B2. 该 owner 当前权益（应为 free/NULL 才算回收成功）："
PSQL -c "SELECT left(md5(e.owner_id),8) AS owner_hash, e.plan, 
       to_char(e.pro_until,'YYYY-MM-DD HH24:MI') AS 到期,
       coalesce(e.source,'<NULL>') AS 来源,
       to_char(e.updated_at,'MM-DD HH24:MI:SS') AS 更新时间,
       CASE WHEN e.plan='free' AND e.source IS NULL THEN '✓ 已回收（无资损）'
            ELSE '✗ 🔴 仍持有付费权益（退款未回收 = 资损）' END AS 判定
  FROM public.entitlements e
 WHERE e.owner_id = (SELECT owner_id FROM public.payment_orders
                      WHERE status='refunded' AND provider='wechat_xpay' LIMIT 1);" 2>/dev/null | sed 's/^/  /'

echo "  B3. 该 owner 的全部订单（看退款前后有无新订单把权益又发回去）："
PSQL -c "SELECT to_char(created_at,'MM-DD HH24:MI:SS') AS 下单, order_no,
       product_id, plan, amount_cents AS 金额分, status,
       to_char(updated_at,'MM-DD HH24:MI:SS') AS 更新
  FROM public.payment_orders
 WHERE owner_id = (SELECT owner_id FROM public.payment_orders
                    WHERE status='refunded' AND provider='wechat_xpay' LIMIT 1)
 ORDER BY created_at;" 2>/dev/null | sed 's/^/  /'

echo "  B4. 该 owner 的 xpay_transactions 核销/回收记录："
PSQL -c "SELECT id, order_no, product_id, actual_price_cents AS 实付分,
       revoked AS 已回收, coalesce(revoked_reason,'-') AS 原因,
       to_char(settled_at,'MM-DD HH24:MI:SS') AS 核销,
       to_char(revoked_at,'MM-DD HH24:MI:SS') AS 回收
  FROM public.xpay_transactions
 WHERE owner_id = (SELECT owner_id FROM public.payment_orders
                    WHERE status='refunded' AND provider='wechat_xpay' LIMIT 1)
 ORDER BY id;" 2>/dev/null | sed 's/^/  /'

echo
echo "── C) settle_xpay_purchase 的时长叠加逻辑（判断 2027-01-28 怎么来的）──"
Q "SELECT '    '||line FROM (SELECT unnest(string_to_array(pg_get_functiondef(p.oid), E'\n')) AS line FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='settle_xpay_purchase') t WHERE line ~* 'pro_until|make_interval|GREATEST|months|source|plan' LIMIT 30;" 2>/dev/null

echo
echo "── D) 推送解密失败定位（183 次，需判断是否含退款推送）──"
echo "  D1. 失败与成功的时间分布对比（近 24h，按分钟聚合）："
SUDO journalctl -u dbee-gateway --since '2026-12-05 00:00' --no-pager 2>/dev/null \
  | grep -E '推送解密失败|deliver_notify|refund_notify|推送 event=' \
  | sed -E 's/^([A-Za-z]+ [0-9]+ [0-9]+:[0-9]+).*(推送解密失败|deliver_notify 核销成功|refund_notify|推送 event=[a-z_]+).*/\1 | \2/' \
  | sort | uniq -c | sed 's/^/    /'
echo "  D2. 解密失败的总次数 / 最早 / 最晚："
SUDO journalctl -u dbee-gateway --no-pager 2>/dev/null | grep -c '推送解密失败' | sed 's/^/    总次数: /'
SUDO journalctl -u dbee-gateway --no-pager 2>/dev/null | grep '推送解密失败' | head -1 | cut -c1-60 | sed 's/^/    最早: /'
SUDO journalctl -u dbee-gateway --no-pager 2>/dev/null | grep '推送解密失败' | tail -1 | cut -c1-60 | sed 's/^/    最晚: /'
echo "  D3. 成功验签的推送 event 类型统计（能解密成功的都是什么）："
SUDO journalctl -u dbee-gateway --no-pager 2>/dev/null | grep -oE '推送 event=[a-z_]+' | sort | uniq -c | sed 's/^/    /'
echo "  D4. nginx 侧 notify 端点访问记录（看是谁在打、频率）："
SUDO bash -c "grep -h 'payment/wechat/notify' /var/log/nginx/access.log 2>/dev/null | tail -20" | sed 's/^/    /'
echo "    notify 命中总数（access.log）："
SUDO bash -c "grep -hc 'payment/wechat/notify' /var/log/nginx/access.log 2>/dev/null" | sed 's/^/      /'
echo "    notify 命中总数（access.log.1 若有）："
SUDO bash -c "grep -hc 'payment/wechat/notify' /var/log/nginx/access.log.1 2>/dev/null" | sed 's/^/      /'

echo
echo "── E) 消息推送配置：小程序「消息推送」与虚拟支付推送是否共用一个 AESKey ──"
echo "  gateway.env 中所有含 PUSH/TOKEN/AES/ENCRYPT 的键名（只报键名+长度）："
SUDO bash -c 'while IFS="=" read -r k v; do case "$k" in *PUSH*|*AES*|*TOKEN*|*ENC*) [ -n "$v" ] && echo "    $k = <len=${#v}>" || echo "    $k = <空>";; esac; done < /etc/dbee/gateway.env' 2>/dev/null
echo "  解密失败分支的上下文（服务器上跑的 xpay.mjs 是哪一版）："
if [ -r /opt/dbee-gateway/lib/xpay.mjs ]; then
  echo "    mtime=$(stat -c '%y' /opt/dbee-gateway/lib/xpay.mjs) size=$(stat -c '%s' /opt/dbee-gateway/lib/xpay.mjs)B"
  grep -n -B10 '推送解密失败' /opt/dbee-gateway/lib/xpay.mjs 2>/dev/null | head -26 | sed 's/^/    /'
else
  echo "    · /opt/dbee-gateway/lib/xpay.mjs 读不到"
fi

echo
echo "═══════════════════════════════════════════════════════════════════"
echo " 判定完成【零写入】"
echo "═══════════════════════════════════════════════════════════════════"
