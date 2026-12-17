import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  dropOutbox,
  enqueueOutbox,
  markOutboxReminded,
  outboxAcceptsSource,
  outboxColumnMissing,
  outboxDuplicate,
  pendingWaterMl,
  shouldKeepLocally,
  staleOutboxNote,
  type OutboxItem,
} from '../packages/shared/src/outbox'

const meal: OutboxItem = {
  kind: 'meal',
  clientKey: 'm1',
  createdAt: 1_000,
  reminded: false,
  logDate: '2026-12-17',
  mealType: 'lunch',
  foodName: '米饭',
  quantityText: '200 克',
  grams: 200,
  calories: 232,
  proteinG: 5,
  carbG: 50,
  fatG: 1,
  sodiumMg: null,
  fiberG: null,
  addedSugarG: null,
  source: 'manual',
  aiNote: null,
}

describe('待上传', () => {
  it('拍照不进队列', () => {
    expect(outboxAcceptsSource('photo')).toBe(false)
  })

  it('断网错误会留下，普通校验错误不会', () => {
    expect(shouldKeepLocally('Failed to fetch')).toBe(true)
    expect(shouldKeepLocally('请填写份量')).toBe(false)
  })

  it('同一天的体重只留最后一次', () => {
    const first: OutboxItem = { kind: 'weight', clientKey: 'w1', createdAt: 1, reminded: false, logDate: '2026-12-17', weightKg: 60, note: null }
    const second: OutboxItem = { ...first, clientKey: 'w2', createdAt: 2, weightKg: 61 }
    expect(enqueueOutbox(enqueueOutbox([], first), second).map((item) => item.clientKey)).toEqual(['w2'])
  })

  it('同一编号不插第二次', () => {
    expect(enqueueOutbox([meal], meal)).toHaveLength(1)
  })

  it('删掉尚未上传的记录只从队列拿走', () => {
    expect(dropOutbox([meal], 'm1')).toHaveLength(0)
  })

  it('待上传的饮水计入当天', () => {
    const water: OutboxItem = { kind: 'water', clientKey: 'c1', createdAt: 1, reminded: false, logDate: '2026-12-17', amountMl: 250 }
    expect(pendingWaterMl([water, meal], '2026-12-17')).toBe(250)
  })

  it('超过一天只提醒一次', () => {
    const now = meal.createdAt + 25 * 60 * 60 * 1000
    expect(staleOutboxNote([meal], now)).toBe('有记录超过一天还没上传，联网后会自动再试。')
    expect(staleOutboxNote(markOutboxReminded([meal], now), now)).toBeNull()
  })

  it('库还没有编号列时能认出来，重复编号也认得出', () => {
    expect(outboxColumnMissing("Could not find the 'client_key' column of 'meal_entries' in the schema cache")).toBe(true)
    expect(outboxDuplicate('duplicate key value violates unique constraint')).toBe(true)
  })

  it('0076 给三张表加上同一编号只记一行，并刷新接口缓存', () => {
    const sql = readFileSync('db/migrations/0076-outbox-client-key.sql', 'utf8')
    expect(sql).toMatch(/meal_entries_owner_client_key_uidx/)
    expect(sql).toMatch(/water_logs_owner_client_key_uidx/)
    expect(sql).toMatch(/exercise_logs_owner_client_key_uidx/)
    expect(sql).toMatch(/NOTIFY pgrst, 'reload schema'/)
    expect(sql).not.toMatch(/weight_logs/)
  })
})
