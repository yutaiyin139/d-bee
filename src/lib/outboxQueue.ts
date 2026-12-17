/**
 * 本机待上传队列。餐食、饮水、运动、体重保存失败且像是断网时写入这里。
 * 拍照不进队列。待上传不发蜜糖，上传成功后首页按原规则结算。
 */
import {
  OUTBOX_PHOTO_NOTE,
  createClientKey,
  dropOutbox,
  enqueueOutbox,
  outboxAcceptsSource,
  readOutboxItems,
  shouldKeepLocally,
  type OutboxExercise,
  type OutboxItem,
  type OutboxMeal,
  type OutboxWater,
  type OutboxWeight,
} from '@dbee/shared'
import { insertExerciseClient, insertMealClient, insertMeals, insertWaterClient, saveWeight } from './api'
import { kvGetJSON, kvSetJSON } from './kv'
import type { ExerciseLog, MealEntry } from '../types'

const KEY = 'dbee.outbox.v1'

export class OutboxPhotoError extends Error {
  constructor() {
    super(OUTBOX_PHOTO_NOTE)
    this.name = 'OutboxPhotoError'
  }
}

function offline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

function keepable(error: unknown): boolean {
  if (offline()) return true
  const message = error instanceof Error ? error.message : String(error ?? '')
  return shouldKeepLocally(message)
}

export async function readOutbox(): Promise<OutboxItem[]> {
  return readOutboxItems(await kvGetJSON<unknown>(KEY, []))
}

async function writeOutbox(list: OutboxItem[]): Promise<void> {
  await kvSetJSON(KEY, list)
}

async function remember(items: OutboxItem[]): Promise<void> {
  let list = await readOutbox()
  for (const item of items) list = enqueueOutbox(list, item)
  await writeOutbox(list)
}

export async function replaceOutbox(list: OutboxItem[]): Promise<void> {
  await writeOutbox(list)
}

export async function removeOutbox(clientKey: string): Promise<OutboxItem[]> {
  const next = dropOutbox(await readOutbox(), clientKey)
  await writeOutbox(next)
  return next
}

function mealItem(row: Omit<MealEntry, 'id'>): OutboxMeal {
  return {
    kind: 'meal',
    clientKey: createClientKey(),
    createdAt: Date.now(),
    reminded: false,
    logDate: row.log_date,
    mealType: row.meal_type,
    foodName: row.food_name,
    quantityText: row.quantity_text,
    grams: row.grams,
    calories: row.calories,
    proteinG: row.protein_g,
    carbG: row.carb_g,
    fatG: row.fat_g,
    sodiumMg: row.sodium_mg ?? null,
    fiberG: row.fiber_g ?? null,
    addedSugarG: row.added_sugar_g ?? null,
    source: row.source,
    aiNote: row.ai_note ?? null,
  }
}

function mealRow(item: OutboxMeal): Omit<MealEntry, 'id'> {
  return {
    log_date: item.logDate,
    meal_type: item.mealType as MealEntry['meal_type'],
    food_name: item.foodName,
    quantity_text: item.quantityText,
    grams: item.grams,
    calories: item.calories,
    protein_g: item.proteinG,
    carb_g: item.carbG,
    fat_g: item.fatG,
    sodium_mg: item.sodiumMg,
    fiber_g: item.fiberG,
    added_sugar_g: item.addedSugarG,
    source: (item.source || 'manual') as MealEntry['source'],
    ai_note: item.aiNote,
  }
}

async function commit(item: OutboxItem): Promise<void> {
  if (item.kind === 'meal') {
    await insertMealClient(mealRow(item), item.clientKey)
    return
  }
  if (item.kind === 'water') {
    await insertWaterClient(item.logDate, item.amountMl, item.clientKey)
    return
  }
  if (item.kind === 'exercise') {
    const log: Omit<ExerciseLog, 'id'> = {
      log_date: item.logDate,
      name: item.name,
      minutes: item.minutes,
      calories: item.calories,
    }
    await insertExerciseClient(log, item.clientKey)
    return
  }
  await saveWeight(item.logDate, item.weightKg, item.note ?? undefined)
}

export async function flushOutbox(): Promise<void> {
  if (offline()) return
  let list = await readOutbox()
  for (const item of [...list]) {
    try {
      await commit(item)
      list = dropOutbox(list, item.clientKey)
      await writeOutbox(list)
    } catch (error) {
      if (keepable(error)) return
      return
    }
  }
}

export async function saveMealsOrKeep(rows: Omit<MealEntry, 'id'>[]): Promise<'saved' | 'kept'> {
  if (rows.length === 0) return 'saved'
  if (rows.some((row) => !outboxAcceptsSource(row.source))) {
    if (offline()) throw new OutboxPhotoError()
    try {
      await insertMeals(rows)
      return 'saved'
    } catch (error) {
      if (keepable(error)) throw new OutboxPhotoError()
      throw error
    }
  }
  const items = rows.map(mealItem)
  if (offline()) {
    await remember(items)
    return 'kept'
  }
  for (let i = 0; i < items.length; i += 1) {
    try {
      await commit(items[i])
    } catch (error) {
      if (!keepable(error)) throw error
      await remember(items.slice(i))
      return 'kept'
    }
  }
  return 'saved'
}

export async function saveWaterOrKeep(logDate: string, amountMl: number): Promise<'saved' | 'kept'> {
  const item: OutboxWater = {
    kind: 'water',
    clientKey: createClientKey(),
    createdAt: Date.now(),
    reminded: false,
    logDate,
    amountMl: Math.round(amountMl),
  }
  if (offline()) {
    await remember([item])
    return 'kept'
  }
  try {
    await commit(item)
    return 'saved'
  } catch (error) {
    if (!keepable(error)) throw error
    await remember([item])
    return 'kept'
  }
}

export async function saveExerciseOrKeep(log: Omit<ExerciseLog, 'id'>): Promise<'saved' | 'kept'> {
  const item: OutboxExercise = {
    kind: 'exercise',
    clientKey: createClientKey(),
    createdAt: Date.now(),
    reminded: false,
    logDate: log.log_date,
    name: log.name,
    minutes: log.minutes,
    calories: log.calories,
  }
  if (offline()) {
    await remember([item])
    return 'kept'
  }
  try {
    await commit(item)
    return 'saved'
  } catch (error) {
    if (!keepable(error)) throw error
    await remember([item])
    return 'kept'
  }
}

export async function saveWeightOrKeep(logDate: string, weightKg: number, note?: string): Promise<'saved' | 'kept'> {
  const item: OutboxWeight = {
    kind: 'weight',
    clientKey: createClientKey(),
    createdAt: Date.now(),
    reminded: false,
    logDate,
    weightKg,
    note: note ?? null,
  }
  if (offline()) {
    await remember([item])
    return 'kept'
  }
  try {
    await commit(item)
    return 'saved'
  } catch (error) {
    if (!keepable(error)) throw error
    await remember([item])
    return 'kept'
  }
}
