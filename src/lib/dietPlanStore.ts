import { parseDietPlanRun, serializeDietPlanRun, type DietPlanRun } from '@dbee/shared'

const KEY = 'dbee.dietPlan.v1'

export function loadDietPlanRun(): DietPlanRun | null {
  try {
    return parseDietPlanRun(localStorage.getItem(KEY))
  } catch {
    return null
  }
}

export function saveDietPlanRun(run: DietPlanRun): void {
  localStorage.setItem(KEY, serializeDietPlanRun(run))
}

export function clearDietPlanRun(): void {
  localStorage.removeItem(KEY)
}
