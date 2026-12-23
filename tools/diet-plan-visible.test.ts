/**
 * #31 / C2 第五轮 · 膳食计划「用户可见字段」护栏（iOS 拒审 2.3.14 / 2.3.10 / 1.4.1 整改）
 *
 * 背景：前四轮只核实修订了 evidence（依据段），但 title / desc / tag / cat 同样用户可见，
 *      且是审核员打开计划页第一眼看到的内容。整改方案 §205 早已点名「计划名直指病症」，
 *      属 C2 范围执行不完整。产物级扫描（铁律 #13）在 iOS bundle 的分类筛选条里抓到「丰胸」
 *      才暴露此盲区——因为筛选条 DIET_PLAN_FILTERS 是常量、会被打进 bundle，
 *      而 84 份目录数据不进 bundle（iOS 端走远端库）。
 *
 * 🔴 与 evidence 护栏的关键差异：本护栏**不做句级语境豁免**。
 *    evidence 是长文本，可以写「"排毒"不是医学概念」（否定语境，须放行）；
 *    但 title/desc/tag/cat 是短文案，里面出现「排毒」就是声称本身，不存在否定语境。
 *    所以这里用零豁免的严格词表，比 diet-plan-evidence.test.ts 更严。
 *
 * 本护栏钉住六件事：
 *   1. 可见字段不回退——84 份的 title/desc/tag/cat 必须与基线逐字一致；
 *   2. 短文案零风险词——疗效声称、伪科学、绝对化承诺、身材羞辱、医疗急救暗示；
 *   3. 分类筛选可用——筛选项全部非空、cat 全覆盖、无子串交叉误匹配；
 *   4. 精选位安全——首屏「为你推荐」不含风险导向计划；
 *   5. 数据库同步——0061 迁移里的四个可见字段必须与共享目录逐字一致；
 *   6. UI 硬编码文案哨兵——两端 src/ 里用户可见的字符串字面量同样零风险词
 *      （Onboarding「稳步掉秤」盲区补记：目录哨兵扫不到 UI 源码硬编码文案）。
 *
 * 🔴 改动这四个字段必须同步改 tools/diet-plan-visible.baseline.json，且要能说明整改理由。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DIET_PLAN_FILTERS, DIET_PLAN_FEATURED_IDS,
  dietPlanTemplates, dietPlanMatches, dietPlanGallery, dietDayTotals,
} from '@dbee/shared'

/** 项目根（tools/ 的上一级）。UI 源码哨兵按绝对路径遍历，不依赖 vitest 的 cwd。 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

type VisibleEntry = { title: string; desc: string; tag: string; cat: string; reason: string; revised: boolean }
type VisibleBaseline = Record<string, VisibleEntry> & { _meta?: { filters?: string[]; featured_ids?: string[]; [k: string]: unknown } }

const raw = JSON.parse(
  readFileSync(new URL('./diet-plan-visible.baseline.json', import.meta.url), 'utf8'),
) as VisibleBaseline
const meta = raw._meta
delete raw._meta
const baseline = raw
const entries = Object.entries(baseline) as [string, VisibleEntry][]

const plans = dietPlanTemplates()
const byId = new Map(plans.map((p) => [p.id, p]))
const migration = readFileSync(new URL('../db/migrations/0061-diet-plans.sql', import.meta.url), 'utf8')
const catalogSrc = readFileSync(new URL('../packages/shared/src/dietPlanCatalog.ts', import.meta.url), 'utf8')
const dietPlansSrc = readFileSync(new URL('../packages/shared/src/dietPlans.ts', import.meta.url), 'utf8')
const genSrc = readFileSync(new URL('../tools/gen-0061-diet-plans.mjs', import.meta.url), 'utf8')

/** 把一份计划的四个可见字段拼成待扫描文本（tag/cat 是分类词，单独判） */
const visibleText = (p: { title: string; desc: string; tag: string; cat: string }) =>
  [p.title, p.desc, p.tag, p.cat].filter(Boolean).join(' ')

/** 逐字段的原始映射，便于报错时指出是哪个字段命中 */
const visibleFields = (p: { title: string; desc: string; tag: string; cat: string }) =>
  ({ title: p.title, desc: p.desc, tag: p.tag, cat: p.cat }) as Record<string, string>

/**
 * 疗效与医疗声称。短文案里出现即为声称（无否定语境可豁免）。
 * 与 diet-plan-evidence.test.ts 的 EFFICACY/TRADITIONAL/PSEUDOSCIENCE 同源，但去掉了
 * 「降压药」「医学营养治疗」这类正当术语豁免——标题里不存在这种用法。
 */
const EFFICACY = /丰胸|丰乳|美白|焕肤|透亮|养颜|祛痘|淡斑|生发|防脱|治疗|治愈|降糖|降压|降脂|抗癌|提高免疫|增强免疫|补血气|养卵|暖宫|利水|祛湿|去湿|排毒|清肠|宿便|刮油|稳糖|控糖|缓解痛经|拯救脱发|排水/

/** 伪科学与民俗概念 */
const PSEUDO = /宿便|刮油|清肠|排毒|神奇|特效|秘方|偏方/

/** 绝对化承诺与时限压迫 */
const ABSOLUTE = /暴瘦|速瘦|急速瘦|极速|秒杀|秒瘦|躺瘦|包瘦|保证瘦|必然瘦|一定能瘦|零反弹|永久|无副作用|百分百|立竿见影|掉秤|瘦出|骨感|冲刺|突击|速成|急救/

/** 身材羞辱与身材指向的贬义表述 */
const SHAMING = /飞机场|胖妞|水桶腰|大象腿|赘肉|油腻|腰腹肉多|大基数/

/**
 * 疾病与症状指向：标题里直指病症＝把 App 摆在诊疗建议位置（1.4.1 + 2.3.14）。
 * 🔴 不含「备孕」「孕期」「经期」——这些是人生阶段/生理周期的人群标签，不是疾病症状，
 *    《中国居民膳食指南（2022）》设有「备孕和孕期妇女」专章，正当人群指向应保留。
 *    要禁的是「缓解痛经」「糖友稳糖」这类**对病症承诺效果**的表述。
 */
const DISEASE_TITLE = /糖友|痛经|脱发|水肿|便秘|失眠|胃病|多囊|肾病|脂肪肝|贫血|进食障碍|痤疮|长痘|高血压|低血糖/

/**
 * 修订前的旧可见文案（哨兵）。每一条都核验过：旧值命中、新值 0 命中。
 * 🔴 用字符串比对而非正则，避免 `+` `“”` 等元字符转义出错导致断言静默失效。
 */
const STALE_VISIBLE = [
  '拒绝“飞机场” · 丰胸食谱',
  '缓解痛经 · 7天',
  '拯救脱发 · 7天',
  '控糖美白 · 春夏焕肤7天',
  '祛湿祛痘 · 养颜7天',
  '糖友必备 · 稳糖5天',
  '糖友 · 稳糖7天进阶',
  '营养备孕 · 养卵5天',
  '姨妈期 · 补血气7天',
  '三伏天 · 祛湿10天',
  '节后清肠 · 7天',
  '液断清肠 · 3日',
  '3天清肠 · 拯救油腻',
  '郭敬明 · 16天急速瘦身',
  '一只白 · 10天速瘦计划',
  '北舞同款 · 10天暴瘦食谱',
  '9月暴瘦 · 28天跟吃',
  '一只白 · 3天极速版',
  '韩国女团 · 3天短期急救',
  '碳循环 · 双周冲刺',
  '达美乐 · 3天 pizza 急救',
  '快速掉秤 · 3天液断法',
  '瘦出骨感 · 7天急救',
  '苹果型身材 · 7天掉秤',
  '梨型身材 · 7天掉秤',
  '窦月同款 · 一周冲刺食谱',
  '高钾排水 · 3日',
  '目标两周 10 斤',
  '蛋白质不断，扛饿不头晕',
  '视觉立瘦一圈',
  '披萨也能瘦',
  '吃出透亮感',
  '吃出强韧发质',
  '降压与减脂兼顾',
  '一年祛湿黄金期',
  '快速清空肠胃负担',
  '三阶段剧组餐：清肠→高蛋白→恢复主食',
  '四周四阶段：适应→加速→巩固→维持',
  '10 天双阶段：前 5 天严格 + 后 5 天过渡',
  '16 天四个小周期',
  '短期急救',
]

/** 按句切分：desc 可能含分句，语境判定落在句级 */
const sentences = (text: string) => text.split(/(?<=[。；;])/).map((s) => s.trim()).filter(Boolean)

/** meals 的结构循环长度：n < days 说明食谱是 n 天一组重复，各「阶段」之间无差别 */
function cycleLength(id: string) {
  const meals = byId.get(id)!.meals
  for (let n = 1; n <= Math.floor(meals.length / 2); n++) {
    if (JSON.stringify(meals.slice(0, n)) === JSON.stringify(meals.slice(n, 2 * n))) return n
  }
  return meals.length
}

describe('膳食计划可见字段 · 基线一致（防回退）', () => {
  it('可见字段基线覆盖全部 84 份计划，一份不多一份不少', () => {
    expect(entries.map(([id]) => id).sort()).toEqual(plans.map((p) => p.id).sort())
  })

  it('每份计划的 title/desc/tag/cat 与基线逐字一致', () => {
    const drifted: string[] = []
    for (const p of plans) {
      const b = baseline[p.id]
      for (const f of ['title', 'desc', 'tag', 'cat'] as const) {
        if (b[f] !== p[f]) drifted.push(`${p.id}.${f} 基线「${b[f]}」≠ 目录「${p[f]}」`)
      }
    }
    expect(drifted).toEqual([])
  })

  it('基线每条都写了理由，不允许无理由改可见文案', () => {
    expect(entries.every(([, e]) => e.reason.trim().length >= 6)).toBe(true)
  })

  it('本轮改动的计划都被标记 revised，且数量与整改记录相符', () => {
    const revised = entries.filter(([, e]) => e.revised).map(([id]) => id)
    expect(revised.length).toBe(32)
    expect(revised).toContain('breast')
    expect(revised).toContain('emergency7')
  })

  it('基线 _meta 记录了筛选条与精选位，且与代码常量一致', () => {
    expect(meta?.filters).toEqual([...DIET_PLAN_FILTERS])
    expect(meta?.featured_ids).toEqual([...DIET_PLAN_FEATURED_IDS])
  })
})

describe('膳食计划可见字段 · 短文案零风险词（2.3.14 / 2.3.10 / 1.4.1）', () => {
  it('title/desc/tag/cat 不含疗效与医疗声称', () => {
    const bad: string[] = []
    for (const p of plans) {
      for (const [f, v] of Object.entries(visibleFields(p))) {
        const m = v.match(new RegExp(EFFICACY.source, 'g'))
        if (m) bad.push(`${p.id}.${f}「${v}」→ ${[...new Set(m)].join('、')}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('title/desc/tag/cat 不含伪科学与民俗概念', () => {
    const bad: string[] = []
    for (const p of plans) {
      for (const [f, v] of Object.entries(visibleFields(p))) {
        const m = v.match(new RegExp(PSEUDO.source, 'g'))
        if (m) bad.push(`${p.id}.${f}「${v}」→ ${[...new Set(m)].join('、')}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('title/desc/tag/cat 不含绝对化承诺与时限压迫词', () => {
    const bad: string[] = []
    for (const p of plans) {
      for (const [f, v] of Object.entries(visibleFields(p))) {
        const m = v.match(new RegExp(ABSOLUTE.source, 'g'))
        if (m) bad.push(`${p.id}.${f}「${v}」→ ${[...new Set(m)].join('、')}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('title/desc/tag/cat 不含身材羞辱或贬义身材指向', () => {
    const bad: string[] = []
    for (const p of plans) {
      for (const [f, v] of Object.entries(visibleFields(p))) {
        const m = v.match(new RegExp(SHAMING.source, 'g'))
        if (m) bad.push(`${p.id}.${f}「${v}」→ ${[...new Set(m)].join('、')}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('title 不直指疾病或症状（App 不摆诊疗建议位置）', () => {
    const bad = plans
      .filter((p) => DISEASE_TITLE.test(p.title))
      .map((p) => `${p.id}「${p.title}」`)
    expect(bad).toEqual([])
  })

  it('desc 不作量化减重承诺（不与 expected_label 抢口径）', () => {
    // 「目标两周 10 斤」这类量化承诺属 2.3.14 无法验证的产品声明，
    // 且会与 expected_label（如「-1.2 公斤」）直接矛盾。
    const bad = plans
      .filter((p) => /\d+\s*斤|\d+\s*公斤|每周瘦|一周瘦|瘦\s*\d+/.test(p.desc))
      .map((p) => `${p.id}「${p.desc}」`)
    expect(bad).toEqual([])
  })

  it('旧可见文案的哨兵串全部清零（含分类名「短期急救」）', () => {
    const hit: string[] = []
    for (const s of STALE_VISIBLE) {
      for (const p of plans) if (visibleText(p).includes(s)) hit.push(`目录 ${p.id} 含「${s}」`)
      if (catalogSrc.includes(s)) hit.push(`目录源码含「${s}」`)
      if (migration.includes(s)) hit.push(`迁移含「${s}」`)
      if (dietPlansSrc.includes(s)) hit.push(`dietPlans.ts 含「${s}」`)
    }
    expect(hit).toEqual([])
  })
})

describe('膳食计划可见字段 · desc 与实测数据不矛盾（2.3.10）', () => {
  it('desc 里的「日均约 X kcal」与实测一致', () => {
    const bad: string[] = []
    for (const p of plans) {
      for (const m of p.desc.matchAll(/日均约\s*(\d{3,4})\s*kcal/g)) {
        const claimed = Number(m[1])
        const actual = Math.round(p.meals.reduce((s, d) => s + dietDayTotals(d).kcal, 0) / p.meals.length)
        if (Math.abs(claimed - actual) > Math.max(30, actual * 0.12)) {
          bad.push(`${p.id} desc「${m[0]}」但实测日均=${actual}`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('desc 里的「蛋白约 X g」与实测一致', () => {
    const bad: string[] = []
    for (const p of plans) {
      for (const m of p.desc.matchAll(/蛋白(?:质)?约\s*(\d{1,3})\s*g/g)) {
        const claimed = Number(m[1])
        const vals = p.meals.map((d) => Math.round(dietDayTotals(d).protein))
        const lo = Math.min(...vals)
        const hi = Math.max(...vals)
        if (claimed < lo * 0.85 || claimed > hi * 1.15) {
          bad.push(`${p.id} desc「${m[0]}」但实测蛋白=${lo}–${hi}g`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('desc 声称阶段/周期的，meals 确有该结构或已如实说明循环', () => {
    // 🔴 这是 evidence 护栏 STAGE_CLAIM 的同类盲区：desc 也会声称「三阶段」「四周四阶段」，
    //    而实测 meals 常是 n 天一组循环（前后半段日均差仅十几 kcal）→ 结构性虚假陈述（2.3.10）。
    //
    // 🔴 两类声称必须分开判，否则会误伤如实描述：
    //   ① 时间轴递进（PROGRESSION）：「前 5 天严格＋后 5 天过渡」「四周四阶段：适应→加速→巩固→维持」
    //      —— 声称随时间变化。若 meals 是重复循环，即虚假。
    //   ② 循环内交替（ALTERNATION）：「高碳→中碳→低碳交替」—— 描述的就是一组之内的顺序，
    //      carb7 实测正是 3 天一组、组内 1733→1305→826 kcal 真实递降，属如实描述，必须放行。
    const PROGRESSION = /阶段|双周期|四周|前\s*\d+\s*天|后\s*\d+\s*天|中间\s*\d+\s*天|最后\s*\d+\s*天|递进|渐进/
    const ALTERNATION = /交替|轮换|循环|一组/
    const bad: string[] = []
    for (const p of plans) {
      const claimsProgression = PROGRESSION.test(p.desc)
      if (!claimsProgression && !ALTERNATION.test(p.desc)) continue
      const cyc = cycleLength(p.id)
      const repeating = cyc < p.meals.length
      if (!repeating) continue // 各日不同，时间轴递进可能真实存在
      // meals 是重复循环 → 时间轴上不存在递进。desc 若声称递进且未如实说明，即虚假陈述
      const disclosed = /一组循环|内容相同|并非前紧后松|以\s*\d+\s*天为一?组/.test(p.desc)
      if (claimsProgression && !disclosed) {
        const vals = p.meals.map((d) => Math.round(dietDayTotals(d).kcal))
        const half = Math.floor(vals.length / 2)
        const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
        const diff = Math.abs(mean(vals.slice(0, half)) - mean(vals.slice(half)))
        bad.push(`${p.id} desc「${p.desc}」但 meals 为 ${cyc} 天循环×${Math.round(p.meals.length / cyc)}，前后半段日均仅差 ${Math.round(diff)} kcal`)
      }
    }
    expect(bad).toEqual([])
  })
})

describe('膳食计划可见字段 · 分类筛选与精选位', () => {
  it('筛选条不含疗效或急救暗示词', () => {
    const bad = DIET_PLAN_FILTERS.filter((f) => /丰胸|急救|暴瘦|速瘦|排毒|清肠|美白|祛湿/.test(f))
    expect(bad).toEqual([])
  })

  it('每个筛选项都能点出计划（不存在空列表）', () => {
    const empty = DIET_PLAN_FILTERS
      .filter((f) => f !== '全部')
      .filter((f) => !plans.some((p) => dietPlanMatches(p, f)))
    expect(empty).toEqual([])
  })

  it('每个分类都被某个筛选项覆盖（不会有点不出来的计划）', () => {
    const cats = [...new Set(plans.map((p) => p.cat))]
    const uncovered = cats.filter((c) => !DIET_PLAN_FILTERS.some((f) => f !== '全部' && c.includes(f)))
    expect(uncovered).toEqual([])
  })

  it('筛选条是子串匹配，不存在一份计划被多个筛选项同时选中', () => {
    const multi = plans
      .filter((p) => DIET_PLAN_FILTERS.filter((f) => f !== '全部' && p.cat.includes(f)).length > 1)
      .map((p) => `${p.id}(cat=${p.cat})`)
    expect(multi).toEqual([])
  })

  it('精选位（首屏「为你推荐」）不含风险导向计划，且不含 breast', () => {
    const RISKY = new RegExp([EFFICACY.source, ABSOLUTE.source, SHAMING.source, DISEASE_TITLE.source].join('|'))
    const bad = DIET_PLAN_FEATURED_IDS
      .map((id) => byId.get(id))
      .filter((p) => p && RISKY.test(visibleText(p)))
      .map((p) => `${p!.id}「${p!.title}」cat=${p!.cat}`)
    expect(bad).toEqual([])
    expect(DIET_PLAN_FEATURED_IDS).not.toContain('breast')
  })

  it('精选常量与 gen-0061 的 featured Set 同源（否则库里精选位与代码不一致）', () => {
    const genSet = [...genSrc.match(/const featured = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
    expect(genSet.sort()).toEqual([...DIET_PLAN_FEATURED_IDS].sort())
  })

  it('gallery 的「全部」视图里精选与更多互斥且合计等于总数', () => {
    const all = dietPlanGallery(plans, DIET_PLAN_FEATURED_IDS, '全部')
    expect(all.featured.length + all.more.length).toBe(plans.length)
    expect(all.more.some((p) => DIET_PLAN_FEATURED_IDS.includes(p.id as typeof DIET_PLAN_FEATURED_IDS[number]))).toBe(false)
  })
})

/**
 * 从迁移里切出某份计划的「可见字段段」（id, title, description, days, kcal, expected, tag, cat），
 * 即 evidence 之前的部分。
 *
 * 🔴 必须按字段定位而不是整文件 includes：evidence 里刻意写着辟谣文案
 *    （如「"暴瘦"不是健康目标」「本计划不提供祛湿效果」「"清肠"并非医学概念」），
 *    那是前四轮整改的正确产物，整文件扫描会把它误判成缺陷。
 * 切点用已知的 tag 与 cat 精确锚定：`', '<tag>', '<cat>', '` 之后就是 evidence。
 */
function migrationVisibleSlice(p: { id: string; tag: string; cat: string }): string {
  const start = migration.indexOf(`('${p.id}',`)
  if (start < 0) throw new Error(`迁移里找不到计划 ${p.id} 的行`)
  const cut = migration.indexOf(`', '${p.tag}', '${p.cat}', '`, start)
  if (cut < 0) throw new Error(`迁移里 ${p.id} 的 tag/cat 锚点不匹配（字段可能被改动或顺序变化）`)
  return migration.slice(start, cut + 2 + p.tag.length + p.cat.length + 8)
}

describe('膳食计划可见字段 · 数据库与目录同步', () => {
  it('0061 迁移里的 title/desc/tag/cat 与共享目录逐字一致（用户读的是数据库）', () => {
    // 迁移行形态：('id', 'title', 'description', days, kcal, 'expected', 'tag', 'cat', 'evidence', …)
    const bad: string[] = []
    for (const p of plans) {
      for (const value of [p.title, p.desc, p.tag, p.cat]) {
        const token = `'${value.replace(/'/g, "''")}'`
        if (!migration.includes(token)) bad.push(`${p.id} 的「${value}」未出现在迁移里`)
      }
    }
    expect(bad).toEqual([])
  })

  it('迁移里 featured=true 的行数与精选常量一致', () => {
    const n = (migration.match(/,\s*true\s*,\s*\d+\s*\)/g) || []).length
    expect(n).toBe(DIET_PLAN_FEATURED_IDS.length)
  })

  it('迁移的可见字段段不含旧分类名与旧标题（evidence 里的辟谣文案不在此列）', () => {
    // 🔴 只扫「id/title/description/…/tag/cat」这一段。evidence 段里含「暴瘦」「清肠」「祛湿」
    //    是刻意的辟谣表述（「"暴瘦"不是健康目标」），属前四轮整改的正确产物，不得误判。
    const STALE_IN_VISIBLE = ['丰胸', '短期急救', '飞机场', '暴瘦', '速瘦', '掉秤', '瘦出骨感', '清肠', '祛湿',
      '控糖美白', '急救', '极速', '冲刺', '刮油', '补血气', '美白', '痛经', '脱发', '糖友', '稳糖']
    const bad: string[] = []
    for (const p of plans) {
      const slice = migrationVisibleSlice(p)
      for (const s of STALE_IN_VISIBLE) {
        if (slice.includes(s)) bad.push(`${p.id} 迁移可见字段段含「${s}」`)
      }
    }
    expect(bad).toEqual([])
  })

  it('目录源码的可见字段不含旧分类名与旧标题', () => {
    // 源码是单行 JSON，同样按字段切片：每份计划从 `"id":"x"` 到 `"evidence"` 之前即四个可见字段
    const STALE_IN_VISIBLE = ['丰胸', '短期急救', '飞机场', '暴瘦', '速瘦', '掉秤', '瘦出骨感', '清肠', '祛湿', '控糖美白']
    const bad: string[] = []
    for (const p of plans) {
      const start = catalogSrc.indexOf(`{"id":"${p.id}"`)
      if (start < 0) throw new Error(`目录源码里找不到 ${p.id} 的条目起点`)
      const evAt = catalogSrc.indexOf('"evidence"', start)
      if (evAt < 0) throw new Error(`目录源码里 ${p.id} 缺少 evidence 锚点`)
      const slice = catalogSrc.slice(start, evAt)
      for (const s of STALE_IN_VISIBLE) if (slice.includes(s)) bad.push(`${p.id} 源码可见字段段含「${s}」`)
    }
    expect(bad).toEqual([])
  })

  it('dietPlans.ts 的筛选条与精选常量不含旧分类名与 breast 精选位', () => {
    expect(dietPlansSrc.includes("'丰胸'")).toBe(false)
    expect(dietPlansSrc.includes("'短期急救'")).toBe(false)
    expect(dietPlansSrc.match(/export const DIET_PLAN_FEATURED_IDS = \[([\s\S]*?)\] as const/)![1]).not.toContain('breast')
  })

  it('两端计划页都渲染这四个字段（改动对用户真实可见）', () => {
    const pages = [
      readFileSync(new URL('../src/pages/PlanScreen.tsx', import.meta.url), 'utf8'),
      readFileSync(new URL('../mini/src/pages/plan/plan.tsx', import.meta.url), 'utf8'),
    ]
    expect(pages.every((t) => t.includes('DIET_PLAN_FILTERS'))).toBe(true)
    expect(pages.every((t) => t.includes('.tag'))).toBe(true)
  })

  it('desc 里的句子都不为空壳（短文案也须有实质内容）', () => {
    const bad = plans.filter((p) => {
      const s = sentences(p.desc)
      return s.length === 0 || s.every((x) => x.length < 4)
    }).map((p) => `${p.id}「${p.desc}」`)
    expect(bad).toEqual([])
  })
})

describe('膳食计划可见字段 · UI 硬编码文案哨兵（2.3.14 / 2.3.10）', () => {
  /**
   * 🔴 盲区补记（2026-12-22 第六轮收尾）：Onboarding 的「制造热量缺口，稳步掉秤」
   *    不在目录/迁移/dietPlans.ts 里，STALE_VISIBLE 哨兵扫不到它——当初是靠产物级扫描
   *    （铁律 #13）才抓到，源码级护栏存在盲区。本断言把同类检查前移到源码级：
   *    两端 UI 源码的硬编码中文文案（字符串字面量与 JSX 文本）不得出现风险词。
   *
   * 词表来源：74 个候选词逐词探查（_wbtmp/probe-ui-wordlist.mjs，2026-12-22），
   *    73 个在 src/ + mini/src/ 零命中，直接纳入；唯一命中「水肿」是
   *    foodInsight.ts 基于实测钠值的低钠营养陈述（正当用法），
   *    故词表收录复合词「排水肿」而非裸「水肿」。
   *
   * 排除面：仅 preview-diet.ts——由 tools/gen-preview-diet.mjs 从共享目录生成的
   *    本地预览数据（已实证不进 dist/ 与 iOS 随包副本），其内容含 evidence
   *    辟谣语境长文本（「"排毒"不是医学概念」），属长文本否定语境，不适用短文案零豁免口径。
   *    注释行/import/类型声明行跳过——哨兵只针对用户可见的硬编码文案。
   *
   * 🔴 未来若有正当新增（如免责声明里必须出现的疾病词），须在本断言内显式登记
   *    豁免行与理由，不允许静默放宽词表（词表放宽＝护栏失效）。
   */
  const UI_RISK_WORDS = [
    // 疗效声称
    '丰胸', '丰乳', '美白', '焕肤', '透亮', '养颜', '祛痘', '淡斑', '生发', '防脱',
    '治愈', '抗癌', '增强免疫', '提高免疫', '祛湿', '去湿', '暖宫', '利水', '排毒', '清肠',
    '宿便', '刮油', '稳糖', '控糖', '降糖', '降压', '降脂', '排水肿',
    // 绝对化承诺
    '暴瘦', '速瘦', '急速瘦', '极速', '秒瘦', '躺瘦', '包瘦', '保证瘦', '必然瘦', '一定能瘦',
    '零反弹', '永久不反弹', '无副作用', '百分百', '立竿见影', '掉秤', '瘦出', '骨感', '甩肉', '榨油',
    // 时限压迫
    '急救', '冲刺', '突击', '速成', '紧急减重',
    // 身材羞辱
    '飞机场', '胖妞', '水桶腰', '大象腿', '赘肉', '油腻', '腰腹肉多', '大基数',
    // 疾病症状指向（正当人群标签「备孕/孕期/经期」不在此列，口径同 DISEASE_TITLE）
    '痛经', '脱发', '糖友', '便秘', '失眠', '多囊', '脂肪肝', '贫血', '进食障碍', '痤疮', '高血压', '低血糖',
  ]

  const walkUiSources = (dir: string, out: string[] = []): string[] => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) { if (!/node_modules|dist|\.git/.test(p)) walkUiSources(p, out) }
      else if (/\.(tsx?|jsx?)$/.test(e.name) && !/preview-diet\.ts$/.test(e.name)) out.push(p)
    }
    return out
  }

  it('两端 UI 源码的硬编码中文文案零风险词（堵「稳步掉秤」同类盲区）', () => {
    const files = [...walkUiSources(join(ROOT, 'src')), ...walkUiSources(join(ROOT, 'mini/src'))]
    // 哨兵自检：确实扫到了两端源码（防 ROOT 路径错误导致静默空转、断言假绿）
    expect(files.length).toBeGreaterThan(100)
    expect(files.some((f) => f.includes('Onboarding'))).toBe(true)
    expect(files.some((f) => f.includes('onboarding'))).toBe(true)

    const bad: string[] = []
    for (const f of files) {
      const lines = readFileSync(f, 'utf8').split('\n')
      lines.forEach((line, i) => {
        if (!/[\u4e00-\u9fa5]/.test(line)) return
        const t = line.trim()
        if (/^import |^\/\/|^\/\*|^\*|^export (type|interface) |^type /.test(t)) return
        for (const w of UI_RISK_WORDS) {
          if (line.includes(w)) bad.push(`${f.slice(ROOT.length + 1)}:L${i + 1}「${w}」`)
        }
      })
    }
    expect(bad).toEqual([])
  })
})
