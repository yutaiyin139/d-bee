/**
 * 断网时留在本机的待上传记录。
 * 待上传期间不算连续打卡，也不发蜜糖。上传成功后由各端按现有规则补发。
 * 拍照识别不进队列。
 */

export const OUTBOX_PENDING_LABEL = '待上传'
export const OUTBOX_KEPT_NOTE = '已留在这台设备上，联网后自动上传。'
export const OUTBOX_STALE_NOTE = '有记录超过一天还没上传，联网后会自动再试。'
export const OUTBOX_PHOTO_NOTE = '没有网络，照片请稍后再拍。'
export const OUTBOX_REMIND_MS = 24 * 60 * 60 * 1000

export type OutboxKind = 'meal' | 'water' | 'exercise' | 'weight'

interface OutboxBase {
  clientKey: string
  createdAt: number
  reminded: boolean
  logDate: string
}

export interface OutboxMeal extends OutboxBase {
  kind: 'meal'
  mealType: string
  foodName: string
  quantityText: string | null
  grams: number | null
  calories: number
  proteinG: number
  carbG: number
  fatG: number
  sodiumMg: number | null
  fiberG: number | null
  addedSugarG: number | null
  source: string
  aiNote: string | null
}

export interface OutboxWater extends OutboxBase {
  kind: 'water'
  amountMl: number
}

export interface OutboxExercise extends OutboxBase {
  kind: 'exercise'
  name: string
  minutes: number
  calories: number
}

export interface OutboxWeight extends OutboxBase {
  kind: 'weight'
  weightKg: number
  note: string | null
}

export type OutboxItem = OutboxMeal | OutboxWater | OutboxExercise | OutboxWeight

export function createClientKey(): string {
  const cryptoRef = globalThis.crypto
  if (cryptoRef && typeof cryptoRef.randomUUID === 'function') return cryptoRef.randomUUID()
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** 拍照识别不进待上传。没有网时直接告诉用户稍后再拍。 */
export function outboxAcceptsSource(source: string | null | undefined): boolean {
  return source !== 'photo'
}

export function shouldKeepLocally(message: string): boolean {
  return /failed to fetch|network|timeout|timed out|load failed|econn|offline|连接失败|网络|超时/i.test(message)
}

export function outboxColumnMissing(message: string): boolean {
  return /client_key/i.test(message) && /schema cache|column|could not find/i.test(message)
}

export function outboxDuplicate(message: string): boolean {
  return /duplicate key|23505|unique constraint/i.test(message)
}

function isBase(value: unknown): value is OutboxBase & { kind: string } {
  if (!value || typeof value !== 'object') return false
  const row = value as Record<string, unknown>
  return typeof row.clientKey === 'string'
    && row.clientKey.length > 0
    && typeof row.createdAt === 'number'
    && typeof row.logDate === 'string'
    && typeof row.kind === 'string'
}

export function readOutboxItems(raw: unknown): OutboxItem[] {
  if (!Array.isArray(raw)) return []
  const out: OutboxItem[] = []
  for (const item of raw) {
    if (!isBase(item)) continue
    const row = item as OutboxItem
    if (row.kind === 'meal' || row.kind === 'water' || row.kind === 'exercise' || row.kind === 'weight') {
      out.push({ ...row, reminded: row.reminded === true })
    }
  }
  return out
}

export function enqueueOutbox(list: OutboxItem[], item: OutboxItem): OutboxItem[] {
  if (item.kind === 'weight') {
    return [...list.filter((row) => !(row.kind === 'weight' && row.logDate === item.logDate)), item]
  }
  if (list.some((row) => row.clientKey === item.clientKey)) return list
  return [...list, item]
}

export function dropOutbox(list: OutboxItem[], clientKey: string): OutboxItem[] {
  return list.filter((row) => row.clientKey !== clientKey)
}

export function pendingMeals(list: OutboxItem[], logDate: string): OutboxMeal[] {
  return list.filter((row): row is OutboxMeal => row.kind === 'meal' && row.logDate === logDate)
}

export function pendingWaterMl(list: OutboxItem[], logDate: string): number {
  return list.reduce((sum, row) => (row.kind === 'water' && row.logDate === logDate ? sum + (Number(row.amountMl) || 0) : sum), 0)
}

export function pendingExercise(list: OutboxItem[], logDate: string): OutboxExercise[] {
  return list.filter((row): row is OutboxExercise => row.kind === 'exercise' && row.logDate === logDate)
}

export function latestPendingWeight(list: OutboxItem[], logDate: string): OutboxWeight | null {
  const rows = list.filter((row): row is OutboxWeight => row.kind === 'weight' && row.logDate === logDate)
  const ordered = rows.sort((a, b) => a.createdAt - b.createdAt)
  return ordered[ordered.length - 1] ?? null
}

/** 超过一天仍未上传时返回一句提醒。已经提醒过的不再返回。 */
export function staleOutboxNote(list: OutboxItem[], now: number): string | null {
  const due = list.some((row) => !row.reminded && now - row.createdAt >= OUTBOX_REMIND_MS)
  return due ? OUTBOX_STALE_NOTE : null
}

export function markOutboxReminded(list: OutboxItem[], now: number): OutboxItem[] {
  return list.map((row) => (
    !row.reminded && now - row.createdAt >= OUTBOX_REMIND_MS ? { ...row, reminded: true } : row
  ))
}
