/**
 * 连续打卡里程碑积分。网页、安卓、iOS、小程序都用这一份。
 * 业务键是「档位 + 这一档那天的日期」。补记把连续天数一次抬过好几档时，
 * 低于当前天数的每一档都补发；已经用同一天领过的档不会再领。
 */
import { shiftDateKey } from './datefmt'

export const STREAK_HONEY: Readonly<Record<number, number>> = {
  3: 15,
  7: 40,
  14: 80,
  21: 120,
  30: 200,
  60: 400,
  100: 800,
}

export const STREAK_HONEY_DAYS = [3, 7, 14, 21, 30, 60, 100] as const

export function streakMilestoneHoney(streakDays: number): number {
  return STREAK_HONEY[streakDays] ?? 0
}

export interface StreakHoneyDue {
  days: number
  amount: number
  /** grant_honey 的 ref_id，形如 3d-2026-12-09 */
  refId: string
}

/**
 * 今天已经有饮食记录时，当前这段连续里每一档应发的积分。
 * 今天没记餐则返回空：里程碑只在包含今天的连续段上发放。
 */
export function streakHoneyDue(loggedDates: readonly string[], today: string): StreakHoneyDue[] {
  const set = new Set(loggedDates)
  if (!set.has(today)) return []
  let current = 0
  let cursor: string | null = today
  while (cursor && set.has(cursor)) {
    current += 1
    cursor = shiftDateKey(cursor, -1)
  }
  if (!cursor) return []
  const start = shiftDateKey(cursor, 1)
  if (!start) return []
  const due: StreakHoneyDue[] = []
  for (const days of STREAK_HONEY_DAYS) {
    if (days > current) break
    const nth = shiftDateKey(start, days - 1)
    const amount = STREAK_HONEY[days]
    if (!nth || amount == null) continue
    due.push({ days, amount, refId: `${days}d-${nth}` })
  }
  return due
}
