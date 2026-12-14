/**
 * 蜜糖积分余额：FEFO（First-Expired-First-Out，先到期先消费）口径的纯函数真源。
 *
 * 背景（2026-11-17 生产取证发现的双扣缺陷）：
 *   旧口径 = GREATEST(0, SUM(amount) FILTER (amount<0 OR expires_at IS NULL OR expires_at>now()))。
 *   它同时做了两件互相打架的事：
 *     ① 把「已过期的正流水」排除（当作没发过）；
 *     ② 又把物理冲正流水 reason='expire'（负）计入余额。
 *   当一笔积分「先被消费、后过期」时（新手 150 分花掉 100、30 天后到期），
 *   expire_stale_honey() 按【整笔】插入 -150 冲正（而非未消费的 50），
 *   于是 ① 排除了 +150、② 又计入了 -150 → 同一笔被扣两次；叠加整笔冲正多扣的 100，
 *   用户实际应有 34 分却显示 0（生产账户 179325... 实证）。
 *
 * FEFO 正解（本函数）：
 *   - 积分是同质池，但「过期」按批次（每笔正流水有自己的 expires_at）。
 *   - 消费时优先冲抵最早到期的批次 → 已花掉的部分不再随整笔过期被重复作废。
 *   - 物理冲正流水 reason='expire' 一律忽略（FEFO 在查询期重算，不依赖它）。
 *   - 0074 起，冲正只记该批尚未花掉的剩余，且同一批只记一次。旧的整笔冲正仍然忽略。
 *   - balance = Σ(未过期批次中尚未被消费的剩余)。
 *
 * 消费按流水时间摊销：一笔扣减只能打在「扣减发生时尚未过期」的批次上，
 * 先到期的优先。已经过期的剩余不能再吸收以后的兑换，否则页面余额不会下降。
 *
 * 2026-12-14：临期提示复用同一份摊销结果（replayLots），绝不另算一套口径 ——
 * 否则会把「已花掉但整笔到期」的批次也算进临期，正是双扣缺陷的翻版。
 *
 * 无环境依赖：纯函数，四端（Web/iOS/Android 共用 src + 独立 mini）与服务端 SQL
 * 必须实现同一口径。服务端镜像见 db/migrations/0059-honey-balance-spend-time.sql。
 * 兑换是否够扣也读这个余额（0058 的 redeem_honey 调用 honey_balance()）。
 */

export interface HoneyLedgerRow {
  amount: number
  reason: string
  expires_at: string | null
  /** 扣减发生的时间。只允许打在这个时刻尚未过期的批次上 */
  created_at?: string
  id?: number
}

export interface HoneyBalanceResult {
  balance: number
  totalEarned: number
  totalSpent: number
}

/** 物理过期冲正的 reason 标记：FEFO 下忽略，避免与重算结果叠加成双扣 */
export const HONEY_REASON_EXPIRE = 'expire'

/** 余额和过期行的关系。明细页展示，避免把过期行再加进余额。 */
export const HONEY_BALANCE_NOTE =
  '余额只算还没花掉、还没到期的部分。过期一行标出作废的剩余，不会在余额里再扣一次。'

/** 连续奖励保留、当日打卡分可退且退过不再发。 */
export const HONEY_STREAK_NOTE =
  '连续打卡奖励达到后会保留。当天打卡积分会随记录删除退回；退回之后再恢复当天的记录，也不会再次发放。'

/** 从回收站恢复当天餐次时的提示。 */
export const CHECKIN_RESTORE_NOTE = '今日打卡积分已退回，不会再次发放。'

/** 积分规则显著告知（2026-12-14）：有效期、清零、临期先扣、余额与退回口径。 */
export const HONEY_RULE_NOTE =
  '每笔积分自获得起 365 天内有效，到期未用自动作废；兑换优先用快到期的积分。余额只算没花掉、没到期的部分；当天打卡积分随记录删除退回，连续奖励保留。'

/** 临期提示窗口：到期前 7 天（用户 2026-12-14 拍板）。 */
export const HONEY_EXPIRING_WINDOW_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

/** 正数批次的到期说明。没有到期日的正数批次视为长期有效。 */
export function honeyExpiryCaption(
  amount: number,
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): string | null {
  if (!(amount > 0)) return null
  if (!expiresAt) return '长期有效'
  const t = new Date(expiresAt).getTime()
  if (Number.isNaN(t)) return null
  const d = new Date(t)
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return t <= nowMs ? `已于 ${date} 到期` : `有效期至 ${date}`
}

/** 流水时间。没有 created_at 时用原下标，保证无日期夹具仍按书写顺序、且早于任何真实到期日。 */
function eventTime(row: HoneyLedgerRow, index: number): number {
  if (row.created_at) {
    const t = new Date(row.created_at).getTime()
    if (!Number.isNaN(t)) return t
  }
  return index
}

interface HoneyLot {
  remain: number
  expiresMs: number | null
}

/**
 * 按流水时间重放，得到每批「尚未被消费」的剩余（FEFO 摊销）。
 * computeHoneyBalance 与 honeyExpiringSoon 共用，保证临期提示与余额同源同口径。
 */
function replayLots(rows: readonly HoneyLedgerRow[]): {
  lots: HoneyLot[]
  totalEarned: number
  totalSpent: number
} {
  const lots: HoneyLot[] = []
  let totalEarned = 0
  let totalSpent = 0
  let debt = 0

  const ordered = rows.map((r, index) => ({ r, index }))
  ordered.sort((a, b) => {
    const ta = eventTime(a.r, a.index)
    const tb = eventTime(b.r, b.index)
    if (ta !== tb) return ta - tb
    return (a.r.id ?? a.index) - (b.r.id ?? b.index)
  })

  for (const { r, index } of ordered) {
    const amt = Number(r.amount) || 0
    if (amt > 0) {
      totalEarned += amt
      const expMs = r.expires_at ? new Date(r.expires_at).getTime() : NaN
      const expiresMs = Number.isNaN(expMs) ? null : expMs
      const bornAt = eventTime(r, index)
      let remain = amt
      const bornExpired = expiresMs !== null && expiresMs <= bornAt
      if (debt > 0 && !bornExpired) {
        const used = Math.min(remain, debt)
        remain -= used
        debt -= used
      }
      lots.push({ remain, expiresMs })
    } else if (amt < 0 && r.reason !== HONEY_REASON_EXPIRE) {
      totalSpent += -amt
      let left = -amt
      const spendAt = eventTime(r, index)
      while (left > 0) {
        let best = -1
        for (let i = 0; i < lots.length; i += 1) {
          const lot = lots[i]
          if (lot.remain <= 0) continue
          if (lot.expiresMs !== null && lot.expiresMs <= spendAt) continue
          if (best < 0) {
            best = i
            continue
          }
          const bestExp = lots[best].expiresMs
          if (bestExp === null) {
            if (lot.expiresMs !== null) best = i
          } else if (lot.expiresMs !== null && lot.expiresMs < bestExp) {
            best = i
          }
        }
        if (best < 0) break
        const used = Math.min(lots[best].remain, left)
        lots[best].remain -= used
        left -= used
      }
      debt += left
    }
  }

  return { lots, totalEarned, totalSpent }
}

/**
 * 按 FEFO 口径从流水重算积分余额。
 *
 * @param rows 该用户全部积分流水（含已过期、含 reason='expire' 冲正）
 * @param nowMs 当前时间（毫秒），注入以便测试确定性
 */
export function computeHoneyBalance(
  rows: readonly HoneyLedgerRow[],
  nowMs: number = Date.now(),
): HoneyBalanceResult {
  const { lots, totalEarned, totalSpent } = replayLots(rows)

  // 已到期批次的剩余一律作废；未到期批次剩余计入可用余额
  let balance = 0
  for (const lot of lots) {
    if (lot.expiresMs === null || lot.expiresMs > nowMs) {
      balance += lot.remain
    }
  }

  return {
    balance: Math.max(0, balance),
    totalEarned,
    totalSpent,
  }
}

export interface HoneyExpiringSoon {
  /** 窗口内即将到期、且尚未被消费掉的分数（FEFO 摊销后的剩余，不是原始入账额） */
  amount: number
  /** 窗口内最近一个到期日 YYYY-MM-DD */
  date: string
}

/**
 * 到期前一周的临期提示数据。
 *
 * 只统计「还没花掉、还没到期、且 expires_at 落在 [now, now+7d]」的批次剩余；
 * 已过期的、长期有效的、已被兑换冲抵的都不算。与 computeHoneyBalance 同源，
 * 不会像整笔冲正那样把已花掉的分数重复计入。
 */
export function honeyExpiringSoon(
  rows: readonly HoneyLedgerRow[],
  nowMs: number = Date.now(),
  withinDays: number = HONEY_EXPIRING_WINDOW_DAYS,
): HoneyExpiringSoon | null {
  const { lots } = replayLots(rows)
  const until = nowMs + Math.max(0, withinDays) * DAY_MS
  let amount = 0
  let soonest = Infinity
  for (const lot of lots) {
    if (lot.remain <= 0 || lot.expiresMs === null) continue
    if (lot.expiresMs <= nowMs || lot.expiresMs > until) continue
    amount += lot.remain
    if (lot.expiresMs < soonest) soonest = lot.expiresMs
  }
  if (amount <= 0 || !Number.isFinite(soonest)) return null
  const d = new Date(soonest)
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { amount, date }
}

/** 临期提示文案：无临期批次时返回空串，调用方据此决定不渲染。 */
export function honeyExpiringSoonText(info: HoneyExpiringSoon | null): string {
  if (!info) return ''
  return `有 ${info.amount} 分将在 ${info.date} 到期，记得先用掉。`
}
