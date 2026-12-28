/**
 * 护栏：蜜糖积分 FEFO 口径（修双扣，2026-11-17）。
 *
 * 生产取证（owner 179325... / 手机 18611114399）实证：
 *   当前 FILTER=0（错） / 朴素 SUM=-66（错） / FEFO=34（正解）。
 * 根因：expire 整笔冲正 + FILTER 排除过期正流水，双重扣减。
 *
 * 本护栏：
 *   1) computeHoneyBalance() 用【真实账户流水】断言 balance=34
 *      —— 若有人改回旧 FILTER 口径会立刻变红（退化验证见文件尾）。
 *   2) 边界：无过期 / 全过期 / 永不过期 / 纯消费 / expire 流水被忽略。
 *   3) 四端一致性：两端 api.ts 回退路径都调用 computeHoneyBalance；
 *      shared 导出；0054 迁移含 FEFO 实现。
 *
 * 断言纪律（护栏四铁律）：一个 it() 一条断言；匹配「实际使用」；
 * 在 stripComments 后做；「两端都包含」用 every()。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  computeHoneyBalance, HONEY_REASON_EXPIRE, honeyExpiryCaption, type HoneyLedgerRow,
  HONEY_RULE_NOTE, HONEY_EXPIRING_WINDOW_DAYS, honeyExpiringSoon, honeyExpiringSoonText,
} from '../packages/shared/src/honeyLedger'
import { weightChangeText } from '../packages/shared/src/healthRecord'

const NOW = new Date('2026-11-17T15:00:00+08:00').getTime()

/** 生产只读取证的真实流水（11 条，owner 179325...）。扣减日在新手分到期之前。 */
const REAL_ROWS: HoneyLedgerRow[] = [
  { id: 283, amount: 150, reason: 'newbie', expires_at: '2026-11-05T13:00:00+08:00', created_at: '2026-10-29T13:00:00+08:00' },
  { id: 287, amount: 2, reason: 'checkin_exercise', expires_at: '2027-11-02T10:00:00+08:00', created_at: '2026-11-02T09:00:00+08:00' },
  { id: 290, amount: 5, reason: 'checkin_meal', expires_at: '2027-11-02T16:00:00+08:00', created_at: '2026-11-02T10:00:00+08:00' },
  { id: 293, amount: -100, reason: 'redeem', expires_at: null, created_at: '2026-11-02T12:00:00+08:00' },
  { id: 370, amount: 5, reason: 'checkin_meal', expires_at: '2027-11-09T08:00:00+08:00', created_at: '2026-11-09T08:00:00+08:00' },
  { id: 371, amount: -150, reason: 'expire', expires_at: null, created_at: '2026-11-09T13:00:00+08:00' },
  { id: 388, amount: 5, reason: 'checkin_meal', expires_at: '2027-11-10T11:00:00+08:00', created_at: '2026-11-10T11:00:00+08:00' },
  { id: 469, amount: 5, reason: 'checkin_meal', expires_at: '2027-11-12T20:00:00+08:00', created_at: '2026-11-12T20:00:00+08:00' },
  { id: 507, amount: 5, reason: 'checkin_meal', expires_at: '2027-11-14T22:00:00+08:00', created_at: '2026-11-14T22:00:00+08:00' },
  { id: 659, amount: 5, reason: 'checkin_meal', expires_at: '2027-11-17T14:00:00+08:00', created_at: '2026-11-17T14:00:00+08:00' },
  { id: 667, amount: 2, reason: 'checkin_exercise', expires_at: '2027-11-17T14:00:00+08:00', created_at: '2026-11-17T14:30:00+08:00' },
]

describe('FEFO 余额：真实账户回归（双扣取证）', () => {
  it('真实账户 balance=34（旧 FILTER 会得 0，此处钉死正解）', () => {
    expect(computeHoneyBalance(REAL_ROWS, NOW).balance).toBe(34)
  })
  it('真实账户 totalEarned=184', () => {
    expect(computeHoneyBalance(REAL_ROWS, NOW).totalEarned).toBe(184)
  })
  it('真实账户 totalSpent=100（排除 expire 冲正，非虚高的 250）', () => {
    expect(computeHoneyBalance(REAL_ROWS, NOW).totalSpent).toBe(100)
  })
})

describe('FEFO 余额：边界语义', () => {
  it('无过期：全部正流水计入（10）', () => {
    const rows: HoneyLedgerRow[] = [
      { amount: 10, reason: 'checkin_meal', expires_at: null },
    ]
    expect(computeHoneyBalance(rows, NOW).balance).toBe(10)
  })
  it('全过期：余额为 0', () => {
    const rows: HoneyLedgerRow[] = [
      { amount: 10, reason: 'newbie', expires_at: '2026-01-01T00:00:00+08:00' },
    ]
    expect(computeHoneyBalance(rows, NOW).balance).toBe(0)
  })
  it('先到期先消费：100 花在最早到期的 150 上，剩 50 过期作废 + 未过期 7 → 7', () => {
    const rows: HoneyLedgerRow[] = [
      { amount: 150, reason: 'newbie', expires_at: '2026-11-05T00:00:00+08:00' },
      { amount: 2, reason: 'checkin_exercise', expires_at: '2027-11-02T00:00:00+08:00' },
      { amount: 5, reason: 'checkin_meal', expires_at: '2027-11-02T00:00:00+08:00' },
      { amount: -100, reason: 'redeem', expires_at: null },
    ]
    expect(computeHoneyBalance(rows, NOW).balance).toBe(7)
  })
  it('expire 冲正流水被忽略（不应二次扣减）', () => {
    const base: HoneyLedgerRow[] = [
      { amount: 150, reason: 'newbie', expires_at: '2027-11-05T00:00:00+08:00' },
    ]
    const withExpire: HoneyLedgerRow[] = [...base, { amount: -150, reason: HONEY_REASON_EXPIRE, expires_at: null }]
    expect(computeHoneyBalance(withExpire, NOW).balance).toBe(computeHoneyBalance(base, NOW).balance)
  })
  it('永不过期（expires_at=null）排在到期批次之后消费', () => {
    const rows: HoneyLedgerRow[] = [
      { amount: 10, reason: 'checkin_meal', expires_at: null },
      { amount: 10, reason: 'newbie', expires_at: '2026-11-20T00:00:00+08:00' },
      { amount: -10, reason: 'redeem', expires_at: null },
    ]
    // 先扣 11-20 到期的 10（最早到期），永不过期的 10 保留 → 10
    expect(computeHoneyBalance(rows, NOW).balance).toBe(10)
  })
  it('负数余额截断为 0', () => {
    const rows: HoneyLedgerRow[] = [
      { amount: 5, reason: 'checkin_meal', expires_at: null },
      { amount: -20, reason: 'redeem', expires_at: null },
    ]
    expect(computeHoneyBalance(rows, NOW).balance).toBe(0)
  })
  it('过期之后的兑换扣未过期批次，余额从 80 降到 30', () => {
    const rows: HoneyLedgerRow[] = [
      { id: 1, amount: 150, reason: 'newbie', expires_at: '2026-11-05T00:00:00+08:00', created_at: '2026-10-29T00:00:00+08:00' },
      { id: 2, amount: -100, reason: 'redeem', expires_at: null, created_at: '2026-11-02T00:00:00+08:00' },
      { id: 3, amount: 80, reason: 'checkin_meal', expires_at: '2027-06-01T00:00:00+08:00', created_at: '2026-11-10T00:00:00+08:00' },
      { id: 4, amount: -50, reason: 'redeem', expires_at: null, created_at: '2026-11-17T12:00:00+08:00' },
    ]
    expect(computeHoneyBalance(rows, NOW).balance).toBe(30)
  })
})

function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
}
const root = resolve(__dirname, '..')
const read = (p: string) => readFileSync(resolve(root, p), 'utf-8')

describe('四端一致性：FEFO 口径落地', () => {
  const webApi = stripComments(read('src/lib/api.ts'))
  const miniApi = stripComments(read('mini/src/lib/api.ts'))
  const sharedIndex = stripComments(read('packages/shared/src/index.ts'))
  const migration = read('db/migrations/0054-honey-balance-fefo.sql')

  it('web api.ts 回退调用 computeHoneyBalance', () => {
    expect(webApi.includes('computeHoneyBalance(rows_')).toBe(true)
  })
  it('mini api.ts 回退调用 computeHoneyBalance', () => {
    expect(miniApi.includes('computeHoneyBalance(rs')).toBe(true)
  })
  it('两端都 select reason 字段（FEFO 需忽略 expire 冲正）', () => {
    expect([webApi, miniApi].every((s) => /select\([^)]*reason/.test(s))).toBe(true)
  })
  it('shared index 导出 honeyLedger', () => {
    expect(sharedIndex.includes("export * from './honeyLedger'")).toBe(true)
  })
  it('0054 迁移重写 honey_balance()', () => {
    expect(migration.includes('CREATE OR REPLACE FUNCTION public.honey_balance()')).toBe(true)
  })
  it('0054 迁移忽略 reason=expire 物理冲正', () => {
    expect(/reason\s*<>\s*'expire'/.test(migration)).toBe(true)
  })
})

function stripSqlComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '')
}

describe('兑换与页面余额同一口径', () => {
  const redeem = stripSqlComments(read('db/migrations/0058-redeem-honey-fefo.sql'))
  const spendTime = stripSqlComments(read('db/migrations/0059-honey-balance-spend-time.sql'))

  it('0058 的 redeem_honey 调用 honey_balance()', () => {
    expect(redeem.includes("public.honey_balance()->>'balance'")).toBe(true)
  })
  it('0058 不再用未过期流水直接求和当余额', () => {
    expect(redeem.includes('SUM(amount)')).toBe(false)
  })
  it('0059 按扣减发生时间跳过已过期批次', () => {
    expect(spendTime.includes('v_lots_expires[v_i] <= v_spend_at')).toBe(true)
  })
})

describe('积分到期展示与体重变化文案', () => {
  it('正数批次写出到期日', () => {
    expect(honeyExpiryCaption(150, '2027-11-08T00:00:00+08:00', Date.parse('2026-12-13T00:00:00+08:00'))).toContain('有效期至')
  })
  it('已过期批次写出到期', () => {
    expect(honeyExpiryCaption(150, '2026-11-15T00:00:00+08:00', Date.parse('2026-12-13T00:00:00+08:00'))).toContain('已于')
  })
  it('扣减行不写有效期', () => {
    expect(honeyExpiryCaption(-50, '2027-11-08T00:00:00+08:00', Date.parse('2026-12-13T00:00:00+08:00'))).toBeNull()
  })
  it('减重达到半公斤才出文案', () => {
    expect(weightChangeText(70, 69.4)).toBe('已减重 0.6 kg')
  })
  it('不足半公斤不写变化', () => {
    expect(weightChangeText(70, 69.8)).toBeNull()
  })
  it('体重回升写出较起始', () => {
    expect(weightChangeText(70, 71)).toBe('较起始 +1 kg')
  })
})


/* ── 2026-12-14：明细回退简洁格式 + 到期前 7 天提示 ───────────────── */
// 用户拍板：第二张截图「· 有效期至 YYYY-MM-DD」逐行堆叠太乱，恢复第一张的三段式；
// 逻辑不变（FEFO / 365 天 / 兑换口径全不动），新增到期前一周提示与规则显著告知。
// 本组断言覆盖：临期窗口 = 7 天、临期只算 FEFO 摊销后剩余、双端同构、法律条款同源。

describe('临期提示：7 天窗口与 FEFO 同源', () => {
  const N = Date.parse('2026-12-14T12:00:00+08:00')
  const D = 24 * 60 * 60 * 1000
  const iso = (ms: number) => new Date(ms).toISOString()
  const row = (amount: number, daysFromNow: number, reason = 'checkin_meal', createdAt = iso(N)): HoneyLedgerRow => ({
    amount, reason, expires_at: iso(N + daysFromNow * D), created_at: createdAt,
  })

  it('临期窗口真源固定为 7 天', () => {
    expect(HONEY_EXPIRING_WINDOW_DAYS).toBe(7)
  })

  it('窗口内的批次给出分数与最近到期日', () => {
    expect(honeyExpiringSoon([row(50, 3)], N)).toEqual({ amount: 50, date: '2026-12-17' })
  })

  it('窗口外（第 8 天）不提示', () => {
    expect(honeyExpiringSoon([row(50, 8)], N)).toBeNull()
  })

  it('已过期批次不提示', () => {
    expect(honeyExpiringSoon([row(50, -1)], N)).toBeNull()
  })

  it('长期有效批次不提示', () => {
    expect(honeyExpiringSoon([{ amount: 50, reason: 'checkin_meal', expires_at: null }], N)).toBeNull()
  })

  it('临期只算 FEFO 摊销后的剩余（已兑换 100 不算进 150）', () => {
    const rows = [row(150, 3), { amount: -100, reason: 'redeem', expires_at: null, created_at: iso(N + D) }]
    expect(honeyExpiringSoon(rows, N)).toEqual({ amount: 50, date: '2026-12-17' })
  })

  it('expire 物理冲正流水不参与临期（防双扣翻版）', () => {
    const rows = [row(150, 3), { amount: -150, reason: 'expire', expires_at: null, created_at: iso(N + D) }]
    expect(honeyExpiringSoon(rows, N)).toEqual({ amount: 150, date: '2026-12-17' })
  })

  it('窗口内多批累加剩余并取最近到期日', () => {
    expect(honeyExpiringSoon([row(20, 5), row(30, 2)], N)).toEqual({ amount: 50, date: '2026-12-16' })
  })

  it('无临期批次时文案为空串', () => {
    expect(honeyExpiringSoonText(null)).toBe('')
  })

  it('临期文案点明分数与到期日', () => {
    expect(honeyExpiringSoonText({ amount: 34, date: '2026-12-21' })).toBe('有 34 分将在 2026-12-21 到期，记得先用掉。')
  })

  it('真实账户流水余额 34 且无临期批次', () => {
    expect(honeyExpiringSoon(REAL_ROWS, NOW)).toBeNull()
  })

  it('规则告知写明 365 天与到期作废', () => {
    expect(HONEY_RULE_NOTE.includes('365 天内有效') && HONEY_RULE_NOTE.includes('自动作废')).toBe(true)
  })

  it('余额与临期共用 replayLots 同一摊销真源', () => {
    const src = stripComments(read('packages/shared/src/honeyLedger.ts'))
    expect((src.match(/replayLots\(rows\)/g) ?? []).length).toBe(2)
  })
})

describe('双端积分明细简洁格式与临期提示同构', () => {
  const WEB = () => stripComments(read('src/pages/InviteCenter.tsx'))
  const MINI = () => stripComments(read('mini/src/pages/invite/invite.tsx'))

  it('两端明细行零「有效期至」逐笔后缀（恢复第一张格式）', () => {
    expect([WEB(), MINI()].every((s) => !s.includes('honeyExpiryCaption('))).toBe(true)
  })

  it('两端明细区不再堆 HONEY_BALANCE_NOTE / HONEY_STREAK_NOTE', () => {
    expect([WEB(), MINI()].every((s) => !s.includes('HONEY_BALANCE_NOTE') && !s.includes('HONEY_STREAK_NOTE'))).toBe(true)
  })

  it('两端都渲染 shared 的 HONEY_RULE_NOTE 规则告知', () => {
    expect([WEB(), MINI()].every((s) => s.includes('{HONEY_RULE_NOTE}'))).toBe(true)
  })

  it('两端都调用 shared 的 honeyExpiringSoon', () => {
    expect([WEB(), MINI()].every((s) => s.includes('honeyExpiringSoon(ledger)'))).toBe(true)
  })

  it('两端都调用 shared 的 honeyExpiringSoonText', () => {
    expect([WEB(), MINI()].every((s) => s.includes('honeyExpiringSoonText('))).toBe(true)
  })

  it('两端都按 expiringText 条件渲染提示条', () => {
    expect([WEB(), MINI()].every((s) => s.includes('expiringText') && s.includes('notice'))).toBe(true)
  })

  it('两端明细仍保留三段式（时间 / 原因 / 分值）', () => {
    expect([WEB(), MINI()].every((s) => s.includes('formatHoneyTime(l.created_at)') && s.includes('REASON_LABEL[l.reason]'))).toBe(true)
  })

  // 🔴 三段式第二段的「内容」真源：主端 REASON_LABEL 在组件内、mini 在 lib 内，
  //   是两份手工副本（shared 未收编）。任一端改标签文案都会静默漂移成两端不同的
  //   明细文案，而上面那条「调用存在」断言完全抓不到 —— 必须逐项逐字比对。
  it('两端 REASON_LABEL 标签表逐项逐字一致（三段式第二段不漂移）', () => {
    const pick = (p: string) => {
      const s = stripComments(read(p)).replace(/\r\n/g, '\n')
      const anchor = 'REASON_LABEL: Record<string, string> = {'
      const i = s.indexOf(anchor)
      expect(i).toBeGreaterThan(-1)
      const body = s.slice(i, s.indexOf('\n}', i))
      return (body.match(/^\s*\w+:\s*'[^']*',?$/gm) ?? []).map((l) => l.trim()).join('\n')
    }
    expect(pick('src/pages/InviteCenter.tsx')).toBe(pick('mini/src/lib/invite.ts'))
  })

  // 第一段（时间格式）同样是两份副本：ISO → `YYYY-MM-DD HH:mm`。
  it('两端 formatHoneyTime 实现逐字一致（三段式第一段不漂移）', () => {
    const pick = (p: string) => {
      const s = stripComments(read(p)).replace(/\r\n/g, '\n')
      const anchor = 'export function formatHoneyTime('
      const i = s.indexOf(anchor)
      expect(i).toBeGreaterThan(-1)
      return s.slice(i, s.indexOf('\n}', i)).trim()
    }
    expect(pick('src/lib/invite.ts')).toBe(pick('mini/src/lib/invite.ts'))
  })

  it('mini 样式含临期提示专用类', () => {
    expect(read('mini/src/pages/invite/invite.scss').includes('.notice.expiring')).toBe(true)
  })

  it('两端法律条款都写明 365 天与到期前 7 天', () => {
    expect([read('src/content/legal.ts'), read('mini/src/content/legal.ts')].every((s) =>
      s.includes('365 天内有效') && s.includes('到期前 7 天'))).toBe(true)
  })

  it('两端法律条款都写明先到期先使用与不可提现', () => {
    expect([read('src/content/legal.ts'), read('mini/src/content/legal.ts')].every((s) =>
      s.includes('先到期先使用') && s.includes('不可提现'))).toBe(true)
  })

  it('两端法律条款逐字一致（单一口径）', () => {
    const pick = (p: string) => (read(p).match(/'蜜糖积分规则：[^']*'/u) ?? [''])[0]
    expect(pick('src/content/legal.ts')).toBe(pick('mini/src/content/legal.ts'))
  })

  it('未因蜜糖积分规则刷新 LEGAL_UPDATED（2026-12-27 因 vc45 隐私政策实质修订才刷新，与蜜糖无关）', () => {
    // 🔴 2026-12-27 vc45：Android 健康权限裁剪 + 隐私政策 Android 段改写（小米上架隐私违规整改），
    //   属处理范围/告知内容的实质变化，用户明确同意刷新 LEGAL_UPDATED → 2026 年 11 月 2 日 → 12 月 27 日。
    //   本断言只负责防止「蜜糖积分规则」类文案改动顺带刷新本值；日期变动须与 legal.ts 同步改此期望值。
    expect(read('src/content/legal.ts').includes("const UPDATED = '2026 年 12 月 27 日'")).toBe(true)
  })
})
