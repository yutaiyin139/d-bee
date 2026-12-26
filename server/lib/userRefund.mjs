/**
 * 用户在「我的 → 账号管理」申请退款。四端打同一个入口，按订单渠道分流：
 *   · 小程序微信支付 → /xpay/refund_order（用户自己发起，req_from=2）
 *   · 安卓微信 / 支付宝 → 对应平台的退款接口
 *   · 苹果支付 → 不退钱，只告诉用户去 App Store 申请
 *   · 蜜糖兑换 → 没有可退现金时，退回蜜糖并收回对应天数
 *
 * 金额按公示规则计算：7 天内全额，之后按未使用时长，终身满 7 天不退。
 * 不退积分、代金券、蜜糖。现金和蜜糖不会一起退。
 */
import { verifyJwt, bearerFrom } from './jwt.mjs'
import { cloudError } from './http.mjs'
import { getTokenVersion } from './identity.mjs'
import { quotePaidRefund } from './refundQuote.mjs'

const APPLE_MESSAGE = '这笔是苹果支付。请用付款的 Apple ID 打开 App Store，点头像进入购买记录，找到自律蜜蜂后点「报告问题」，再选「请求退款」。也可以打开 reportaproblem.apple.com。'
const PENDING_MESSAGE = '退款已提交，钱会退回原支付方式。会员时长会在几分钟内按这笔订单调整。'

/**
 * @param {object} deps
 * @param {object} deps.cfg
 * @param {object} deps.pool
 * @param {object} deps.gatewayPool
 * @param {object} deps.logger
 * @param {object|null} deps.xpay
 * @param {object|null} deps.apppay
 */
export function createUserRefundHandlers(deps) {
  const { cfg, pool, gatewayPool, logger, xpay, apppay } = deps

  async function authOwnerId(req) {
    const token = bearerFrom(req.headers)
    if (!token) return null
    const v = verifyJwt(token, cfg.jwtSecret)
    if (!v) return null
    const sub = v?.payload?.sub
    if (typeof sub !== 'string' || !sub) return null
    if (gatewayPool && Number.isInteger(v.payload.ver)) {
      try {
        const cur = await getTokenVersion(gatewayPool, sub)
        if (cur == null || cur !== v.payload.ver) return null
      } catch (err) {
        logger.error(`[refund] token_version 查询失败，跳过版本校验: ${err?.message || err}`)
      }
    }
    return sub
  }

  async function loadTarget(ownerId) {
    const { rows } = await pool.query(
      `SELECT public.latest_refundable_order($1) AS r`,
      [ownerId],
    )
    const row = rows[0]?.r
    if (!row || typeof row !== 'object') return null
    return row
  }

  async function honeyOffer(ownerId) {
    const { rows } = await pool.query(
      `SELECT public.honey_pro_refund_offer($1) AS r`,
      [ownerId],
    )
    const offer = rows[0]?.r
    if (!offer || typeof offer !== 'object') return null
    const points = Number(offer.points)
    const days = Number(offer.days)
    if (!Number.isFinite(points) || points <= 0 || !Number.isFinite(days) || days <= 0) return null
    return { points, days }
  }

  function cashQuote(row) {
    return quotePaidRefund({
      paidAt: row.paid_at,
      plan: row.plan,
      months: row.months,
      amountCents: row.amount_cents,
      entPlan: row.ent_plan,
      entUntil: row.ent_until,
    })
  }

  async function describe(ownerId) {
    const row = await loadTarget(ownerId)
    const appleOrder = !!(row && (row.channel === 'apple' || row.provider === 'apple'))
    const quote = row && !appleOrder ? cashQuote(row) : null
    if (row && quote?.refundable) {
      return {
        row,
        quote,
        honey: null,
        view: {
          refundable: true,
          channel: row.channel || row.provider,
          product_id: row.product_id ?? null,
          plan: row.plan ?? null,
          amount_cents: row.amount_cents ?? null,
          refund_cents: quote.refundCents,
          message: quote.message,
        },
      }
    }

    // 当前会员仍是有效的蜜糖兑换时，优先退回蜜糖。
    // 旧的苹果订单即使还挂在账上，也不能挡住这次撤销。
    const honey = await honeyOffer(ownerId)
    if (honey) {
      return {
        row,
        quote,
        honey,
        view: {
          refundable: true,
          channel: 'honey',
          product_id: null,
          plan: 'pro',
          amount_cents: null,
          message: `这次会员是用蜜糖兑换的。撤销后会退回 ${honey.points} 蜜糖，并收回 ${honey.days} 天。蜜糖不能提现。`,
        },
      }
    }

    if (appleOrder) {
      return {
        row,
        quote: null,
        honey: null,
        view: {
          refundable: false,
          channel: 'apple',
          product_id: row.product_id ?? null,
          plan: row.plan ?? null,
          amount_cents: row.amount_cents ?? null,
          message: APPLE_MESSAGE,
        },
      }
    }

    return {
      row,
      quote,
      honey: null,
      view: {
        refundable: false,
        channel: row ? (row.channel || row.provider) : null,
        product_id: row?.product_id ?? null,
        plan: row?.plan ?? null,
        amount_cents: row?.amount_cents ?? null,
        message: quote?.message || '没有可退款的已支付订单',
      },
    }
  }

  function withQuote(row, quote) {
    return {
      ...row,
      refund_cents: quote.refundCents,
      refund_full: quote.full,
      grant_months: quote.grantMonths,
      keep_months: quote.keepMonths,
      keep_days: quote.keepDays,
    }
  }

  return {
    async preview(req, res) {
      const ownerId = await authOwnerId(req)
      if (!ownerId) return cloudError(res, 401, '未登录或登录已过期', 'unauthorized')
      try {
        const described = await describe(ownerId)
        return { status: 200, body: described.view }
      } catch (err) {
        logger.error(`[refund] 查询失败: ${err?.message || err}`)
        return cloudError(res, 500, '暂时无法查询订单，请稍后重试', 'db_error')
      }
    },

    async submit(req, res) {
      const ownerId = await authOwnerId(req)
      if (!ownerId) return cloudError(res, 401, '未登录或登录已过期', 'unauthorized')
      let described
      try {
        described = await describe(ownerId)
      } catch (err) {
        logger.error(`[refund] 查询失败: ${err?.message || err}`)
        return cloudError(res, 500, '暂时无法查询订单，请稍后重试', 'db_error')
      }
      const { row, quote, honey, view } = described
      if (!view.refundable) {
        return {
          status: 409,
          body: { ...view, error: view.channel === 'apple' ? 'apple_refund' : 'nothing_to_refund' },
        }
      }

      if (honey) {
        try {
          const { rows } = await pool.query(
            `SELECT public.undo_honey_pro($1) AS r`,
            [ownerId],
          )
          const result = rows[0]?.r
          if (!result?.ok) {
            return {
              status: 409,
              body: { refundable: false, channel: 'honey', message: '这次蜜糖兑换不能撤销', error: 'nothing_to_refund' },
            }
          }
          const points = Number(result.points) || honey.points
          const days = Number(result.days) || honey.days
          return {
            status: 200,
            body: {
              refunded: true,
              pending: false,
              channel: 'honey',
              message: `已退回 ${points} 蜜糖，并收回 ${days} 天会员。蜜糖不能提现。`,
            },
          }
        } catch (err) {
          logger.error(`[refund] 蜜糖退回失败: ${err?.message || err}`)
          return cloudError(res, 500, '蜜糖退回没有完成，请稍后重试', 'db_error')
        }
      }

      const order = withQuote(row, quote)
      if (row.provider === 'wechat_xpay') {
        if (!xpay?.refundPaidOrder) {
          return { status: 503, body: { message: '微信支付未配置', error: 'xpay_not_configured' } }
        }
        const out = await xpay.refundPaidOrder(ownerId, order)
        if (out?.body?.error === 'apple_refund') {
          return { status: 409, body: { ...view, channel: 'apple', refundable: false, message: APPLE_MESSAGE, error: 'apple_refund' } }
        }
        if (out?.status === 200) {
          return {
            status: 200,
            body: {
              ...out.body,
              refund_cents: quote.refundCents,
              message: out.body.pending ? PENDING_MESSAGE : quote.message,
            },
          }
        }
        return out
      }
      if (row.provider === 'wechat' || row.provider === 'alipay') {
        if (!apppay?.refundPaidOrder) {
          return { status: 503, body: { message: '应用内支付未配置', error: 'apppay_not_configured' } }
        }
        const out = await apppay.refundPaidOrder(ownerId, order)
        if (out?.status === 200) {
          return {
            status: 200,
            body: {
              ...out.body,
              refund_cents: quote.refundCents,
              message: out.body.pending ? PENDING_MESSAGE : quote.message,
            },
          }
        }
        return out
      }
      return { status: 409, body: { ...view, error: 'nothing_to_refund' } }
    },
  }
}
