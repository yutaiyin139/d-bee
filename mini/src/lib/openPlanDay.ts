import Taro from '@tarojs/taro'

/** 今日页「查看计划」带到计划页的执行日下标。读到即删，只打开一次。 */
const OPEN_PLAN_DAY_KEY = 'dbee_open_plan_day'

function readOpenPlanDay(remove: boolean): number | null {
  try {
    const raw = Taro.getStorageSync(OPEN_PLAN_DAY_KEY)
    if (raw === '' || raw == null) return null
    if (remove) Taro.removeStorageSync(OPEN_PLAN_DAY_KEY)
    const index = Number(raw)
    return Number.isInteger(index) && index >= 0 ? index : null
  } catch {
    return null
  }
}

export function stageOpenPlanDay(index: number): void {
  Taro.setStorageSync(OPEN_PLAN_DAY_KEY, String(index))
}

export function peekOpenPlanDay(): number | null {
  return readOpenPlanDay(false)
}

export function takeOpenPlanDay(): number | null {
  return readOpenPlanDay(true)
}
