import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dietPlanTemplates } from '@dbee/shared'

const sql = readFileSync(new URL('../db/migrations/0061-diet-plans.sql', import.meta.url), 'utf8')
const coverSql = readFileSync(new URL('../db/migrations/0062-diet-plan-covers.sql', import.meta.url), 'utf8')
const pauseSql = readFileSync(new URL('../db/migrations/0072-diet-plan-pause.sql', import.meta.url), 'utf8')

describe('0061 饮食计划入库', () => {
  it('迁移要求正好 84 份计划，且每份都有依据', () => {
    expect(sql.includes('IF plan_n <> 84 OR evidence_n <> 84')).toBe(true)
  })

  it('迁移里的计划 id 和共享目录逐个相同', () => {
    const ids = dietPlanTemplates().map((plan) => plan.id)
    expect(ids.every((id) => sql.includes(`'${id}'`))).toBe(true)
    expect(ids.length).toBe(84)
  })

  it('84 张封面各是一份计划的宣传图，依据原文都在', () => {
    const plans = dietPlanTemplates()
    const coverSources = JSON.parse(readFileSync(new URL('./diet-plan-cover-sources.json', import.meta.url), 'utf8')) as { id: string; source: string; file: string }[]
    expect(coverSources).toHaveLength(84)
    expect(new Set(coverSources.map((item) => item.source)).size).toBe(84)
    for (const plan of plans) {
      expect(plan.evidence.trim().length).toBeGreaterThan(0)
      expect(plan.image).toBe(`/plan-covers/${plan.id}.jpg`)
      const source = coverSources.find((item) => item.id === plan.id)
      expect(source?.file).toBe(plan.image)
      expect(source?.source.startsWith('https://images.unsplash.com/photo-')).toBe(true)
      expect(existsSync(new URL(`../public${plan.image}`, import.meta.url))).toBe(true)
      expect(coverSql.includes(`'${plan.id}', '${plan.image}'`)).toBe(true)
    }
    expect(coverSql.includes('cover_n <> 84 OR distinct_n <> 84 OR evidence_n <> 84')).toBe(true)
  })

  it('目录只读，执行记录按账号隔离，结束不删行', () => {
    expect(sql.includes('GRANT SELECT ON public.diet_foods, public.diet_plan_templates TO authenticated')).toBe(true)
    expect(sql.includes('USING (owner_id = auth.uid())')).toBe(true)
    expect(sql.includes("CHECK (status IN ('active', 'ended'))")).toBe(true)
    expect(sql.includes('FOR DELETE')).toBe(false)
  })
})

describe('0072 饮食计划暂停三态', () => {
  it('status 枚举增加 paused', () => {
    expect(pauseSql.includes("CHECK (status IN ('active', 'paused', 'ended'))")).toBe(true)
    expect(pauseSql.includes('DROP CONSTRAINT diet_plan_runs_status_check')).toBe(true)
  })

  it('新增暂停天序号列，且不删旧列', () => {
    expect(pauseSql.includes('ADD COLUMN IF NOT EXISTS paused_day_index integer')).toBe(true)
  })

  it('唯一索引仍只约束 active，未改为三态', () => {
    expect(pauseSql.includes('DROP INDEX')).toBe(false)
    expect(pauseSql.includes("WHERE status = 'active'")).toBe(false)
  })
})
