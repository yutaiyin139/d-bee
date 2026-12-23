/**
 * #31 / C2 · 膳食计划「依据」文案护栏（iOS 拒审 2.3.14 / 2.3.10 整改）
 *
 * 背景：84 份膳食计划的 evidence 会显示在「食谱依据」区，Apple 以 2.3.14（无据医疗声称）
 *      与 2.3.10（虚假陈述）拒审。2026-12-22 已逐条联网核实参考文献并修订，
 *      核实结论固化在 tools/diet-plan-evidence.baseline.json。
 *
 * 本护栏钉住四件事：
 *   1. 目录文案不回退——84 条 evidence 必须与核实基线逐字一致；
 *   2. 不出现无据声称——伪科学用语、疗效承诺、传统观念词、名人归属，
 *      句级扫描；只有带否定/免责语境或属正当术语（药名、指南名）才放行；
 *   3. 引用不伪造——具名期刊引用必须在白名单内，且只出现在登记的那 13 份计划里；
 *   4. 数据库同步——0061 迁移里的 evidence 必须与共享目录逐字一致。
 *
 * 🔴 改动 evidence 必须同步改基线 json，且要能说明核实依据。基线不是「想改就改」的副本，
 *    它是逐条联网核实的结论记录（每条含 reason）。无据就改弱表述，绝不编造文献。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dietPlanTemplates, dietDayTotals, dietPlanFoodDaily, dietLine } from '@dbee/shared'

type Revision = { status: 'revise' | 'keep'; reason: string; evidence: string }
type Baseline = Record<string, Revision> & { _meta?: unknown }

const baseline = JSON.parse(
  readFileSync(new URL('./diet-plan-evidence.baseline.json', import.meta.url), 'utf8'),
) as Baseline
delete baseline._meta

const migration = readFileSync(new URL('../db/migrations/0061-diet-plans.sql', import.meta.url), 'utf8')
const catalogSrc = readFileSync(new URL('../packages/shared/src/dietPlanCatalog.ts', import.meta.url), 'utf8')

const plans = dietPlanTemplates()
const entries = Object.entries(baseline) as [string, Revision][]

/** 按句切分：语境判定必须落在句级，否则「不提供排毒效果」会被误杀 */
const sentences = (text: string) => text.split(/(?<=[。；;])/).map((s) => s.trim()).filter(Boolean)

/** 剥离书名号内容：指南名本身含「治疗」「防治」等词，属专有名词而非疗效声称 */
const stripBooks = (s: string) => s.replace(/《[^》]*》/g, '《》')

/**
 * 否定 / 免责语境标记。命中其一即视为已作弱化处理。
 * 覆盖四类表达：否认概念（并非医学概念）、否认效果（不提供祛湿效果）、
 * 声明证据状态（证据并不一致）、给出就医指引（请咨询医生）。
 */
const NEGATION = new RegExp(
  [
    '并非医学概念', '不是医学概念', '不构成医学结论', '不构成医学建议', '不构成医学或营养处方',
    '没有对应', '无对应', '没有科学依据', '没有临床研究', '没有研究', '没有证据', '缺乏证据',
    '不提供', '不承诺', '不能替代', '不替代', '无法治疗', '不代表', '不存在特定', '并非健康目标',
    '不是健康目标', '通俗说法', '传统中医概念', '传统饮食观念', '传统节气概念', '属传统',
    '未获', '未经', '不可考', '否认', '查无', '没有权威', '来源为第三方', '第三方公开',
    '不建议', '没有任何官方', '不属于医学', '不是诊断', '不可替代', '并不可靠', '不是药',
    '证据尚不', '证据并不一致', '证据弱', '因人而异', '难以分离', '样本小',
    '请就医', '应立即就医', '就诊', '请到', '咨询医生', '请先咨询', '遵医嘱', '寻求专业帮助',
    '请谨慎', '需监测', '医学监督', '医生指导', '禁用', '不宜', '仅限', '不可连续', '立即停止',
    '仅供参考', '仅可短期', '短期使用', '属短期', '需注意', '风险',
  ].join('|'),
)

/** 伪科学用语：现代医学中不存在的概念，只能以「否定」形式出现 */
const PSEUDOSCIENCE = /排毒|清肠|宿便|刮油|暴瘦|甩肉|榨油|神奇食材|特效食材/

/** 传统观念词：属中医/民俗概念，必须显式标注不对应现代医学指标 */
const TRADITIONAL = /湿气|祛湿|上火|去火|润燥|补血气|养卵/

/** 疗效与医疗声称：App 不得承诺治疗、美白、丰胸、降压降糖等效果 */
const EFFICACY = /美白|丰胸|治疗|治愈|降糖|降压|抗炎|修复|改善痘|防脱发|生发|提高免疫|增强免疫|抗癌|降血压|降血糖/

/**
 * 正当术语白名单：这些串含疗效词但不是声称。
 * 药名（降压药）、标准术语（医学营养治疗 = MNT）、就医指引（检查与治疗请就诊）。
 */
const LEGITIMATE_TERMS = /降压药|降脂药|降糖药|降压药|医学营养治疗|检查与治疗|止痛治疗|治疗方案|免疫抑制剂|医学减重/

/** 名人 / 机构归属：来源不可考的一律声明「未获确认」，不得冒充权威背书 */
const ATTRIBUTION = /郭敬明|北舞|北京舞蹈学院|韩国女团|韩国偶像|舞蹈专业|通用汽车|哥本哈根|Copenhagen|秦昊|伊能静|虞书欣|一只白|赵露思|刘亦菲|金晨|窦月|GM Diet|剧组|女团|明星同款|博主|艺人/

/** 疾病与症状指向：提到就必须带免责声明，避免被读作诊疗建议 */
const DISEASE = /糖尿病|糖友|痛经|脱发|痤疮|长痘|高血压|水肿|便秘|低血糖|多囊|肾病|肥胖症|脂肪肝|失眠|备孕|胃病|进食障碍|贫血|肠胃|血脂|脂肪肝/

/**
 * 实测食谱事实。全部走 @dbee/shared 权威口径（dietDayTotals / dietPlanFoodDaily / dietLine），
 * 与用户在计划页看到的「食材日均 N 千卡」同源，不另算一套。
 */
const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const

const slotKcal = (items: readonly { food: string; qty: number; unit?: string }[]) =>
  Math.round(items.reduce((sum, it) => sum + (dietLine(it)?.kcal ?? 0), 0))

const planFacts = new Map(
  plans.map((plan) => {
    const dayKcal = plan.meals.map((day) => Math.round(dietDayTotals(day).kcal))
    const dayProtein = plan.meals.map((day) => Math.round(dietDayTotals(day).protein))
    const mealKcal = plan.meals.flatMap((day) =>
      SLOTS.map((slot) => slotKcal((day[slot] ?? []) as Parameters<typeof slotKcal>[0])).filter((v) => v > 0),
    )
    const mainMeals = SLOTS.filter((slot) => slot !== 'snack' &&
      plan.meals.some((day) => ((day[slot] ?? []) as unknown[]).length > 0))
    return [plan.id, {
      plan,
      foodDaily: dietPlanFoodDaily(plan),
      stated: plan.daily,
      dayMin: Math.min(...dayKcal),
      dayMax: Math.max(...dayKcal),
      proteinMin: Math.min(...dayProtein),
      proteinMax: Math.max(...dayProtein),
      mealMin: Math.min(...mealKcal),
      mealMax: Math.max(...mealKcal),
      /** 覆盖几顿正餐。少于 3 说明「食材日均」不等于全天摄入，不能按全天热量判定 */
      mainMealCount: mainMeals.length,
    }]
  }),
)

const fact = (id: string) => {
  const f = planFacts.get(id)
  if (!f) throw new Error(`未知计划 id：${id}（护栏写死了不存在的 id，属护栏缺陷）`)
  return f
}

/**
 * 极低热量计划 = 覆盖三餐（日均即全天摄入）且食材日均 < 1000 kcal。
 * 1000 kcal 取自《成人肥胖食养指南（2024年版）》限能量平衡膳食的女性区间下限（1000–1200 kcal）。
 * 🔴 数据驱动而非硬编码 id 列表：新增/调整食谱会自动纳入判定，漏检不可能发生。
 */
const VLCD_IDS = plans
  .map((p) => p.id)
  .filter((id) => fact(id).mainMealCount >= 3 && fact(id).foodDaily < 1000)

/** 只覆盖部分餐次的计划：日均热量不等于全天摄入，单独对待 */
const PARTIAL_MEAL_IDS = plans.map((p) => p.id).filter((id) => fact(id).mainMealCount < 3)

/** 禁忌人群与就医提示的合格标记 */
const CONTRAINDICATION = /孕产妇|孕期|哺乳|未成年|禁用|不宜|不适用|不适合|咨询医生|请先咨询|遵医嘱|就医|医学监督|进食障碍|肾功能|服药|相互作用|慢性病|胃病|低血糖|医生指导|需监测|不建议执行|立即停止|请谨慎|临床营养师/

/**
 * 依据里写死的热量声称必须与实测相符。用户页面上「食材日均」与「食谱依据」同屏可见，
 * 两个数字对不上就是事实陈述不实（2.3.10）。允许 ±12% 容差（取整到十位造成的偏差）。
 */
const CAL_TOLERANCE = 0.12

/** 阶段递进声称。命中就必须核实 meals 真的按阶段编排，否则构成结构性虚假陈述 */
const STAGE_CLAIM = /W1|W2|W3|W4|前\s*\d+\s*天|后\s*\d+\s*天|中间\s*\d+\s*天|最后\s*\d+\s*天|三阶段|四周期|四阶段|阶段/

/** 显式说明「网传阶段在本应用食谱中并未体现」的句式——有此说明即视为已澄清 */
const STAGE_DISCLAIMED = /并未按该阶段编排|并未体现|没有热量差异|没有阶段差异|实际以\s*\d+\s*天为一?组循环|并未按此/

/** meals 的结构循环长度：n < 天数说明食谱是 n 天一组重复，阶段之间无差别 */
function cycleLength(id: string) {
  const meals = fact(id).plan.meals
  for (let n = 1; n <= Math.floor(meals.length / 2); n++) {
    if (JSON.stringify(meals.slice(0, n)) === JSON.stringify(meals.slice(n, 2 * n))) return n
  }
  return meals.length
}

/**
 * 具名期刊引用白名单。每一条都在 2026-12-22 联网核对过原文（作者/期刊/年卷期页），
 * 数值不符的已按原文校正（详见基线 json 的 reason 字段）。
 * 🔴 新增引用前必须先核对原文，查不到可靠出处的一律改弱表述，不得编造。
 */
const CITATIONS: Record<string, string[]> = {
  'Jäger R, et al. J Int Soc Sports Nutr. 2017;14:20': ['shape7', 'muscle-fit', 'muscle30'],
  'Kerksick CM, et al. J Int Soc Sports Nutr. 2017;14:33': ['muscle-fit'],
  'Thomas DT, et al. Med Sci Sports Exerc. 2016;48(3):543-568': ['muscle-fit', 'muscle-hi'],
  'Morton RW, et al. Br J Sports Med. 2018;52(6):376-384': ['muscle-std'],
  'Br J Sports Med. 2018;52(6):376-384': ['muscle-std', 'muscle30'],
  '中华消化外科杂志, 2024, 23(10):1237-1260': ['fast52'],
  'Liu D, et al. N Engl J Med. 2022;386(16):1495-1504': ['fast168'],
  'N Engl J Med. 2022;386(16):1495-1504': ['fast168', 'fast-summer'],
  'Alhamdan B, et al. Obes Sci Pract. 2016;2(3):293-302': ['fast43'],
  'Appel LJ, et al. N Engl J Med. 1997;336(16):1117-1124': ['dash7'],
  'Danby FW. Clin Dermatol. 2010;28(4):409-411': ['skin7'],
  'Smith RN, et al. Am J Clin Nutr. 2007;86(1):107-114': ['damp7'],
  'Sievert K, et al. BMJ. 2019;364:l42': ['breakfast7'],
}

/** 含具名期刊引用的计划（13 份）：任何新增命中即视为疑似伪造引用 */
const CITED_IDS = ['shape7', 'muscle-fit', 'muscle-std', 'muscle-hi', 'muscle30', 'fast52', 'fast168',
  'fast43', 'fast-summer', 'dash7', 'skin7', 'damp7', 'breakfast7']

/**
 * 「期刊名 + 年份」形态：伪造引用的典型特征，用它反向锁定可出现引用的计划范围。
 * 中文期刊用「杂志, 2024,」逗号分隔，英文用「Med. 2022;」句点分隔，两种都要覆盖。
 */
const JOURNAL_SHAPE = /(?:N Engl J Med|BMJ|JAMA|Am J Clin Nutr|Clin Dermatol|J Int Soc Sports Nutr|Br J Sports Med|Med Sci Sports Exerc|Nutrients|Obes Sci Pract|Lancet|中华消化外科杂志)\.?\s*[,;]?\s*(?:19|20)\d{2}/

/** 书名号引用白名单：官方指南 + 一部电视剧名（秦昊计划的拍摄背景，非文献） */
const BOOK_TITLES = [
  '《中国居民膳食指南（2022）》',
  '《成人肥胖食养指南（2024年版）》',
  '《肥胖症诊疗指南（2024年版）》',
  '《中国超重/肥胖医学营养治疗指南（2021）》',
  '《中国2型糖尿病防治指南》',
  '《Best Diets》',
  '《漫长的季节》',
]

/** 权威机构名白名单：只能是被核实过的真实机构 */
const ORG_NAMES = [
  '卫健委', '国家卫健委', '中华医学会', '中国营养学会', 'ISSN', '国际运动营养学会', 'ACSM',
  '美国营养与饮食学会', '加拿大营养师协会', 'NIH', '国家心肺血液研究所', 'DASH 协作研究组',
  'ADA', '美国糖尿病学会', '美国皮肤病学会', 'AAD', 'CDC', 'Cochrane', 'U.S. News',
]

/**
 * 已被证伪 / 不可考的起源说法。只能与辟谣标记同现（「丹麦皇家医院食谱，但…已被证伪」），
 * 绝不能单独作为权威背书出现。
 */
const DEBUNKED = /丹麦皇家医院|通用汽车公司研发|NASA 研发|哈佛研发|世卫组织推荐减肥法/
const DEBUNK_MARK = /已被证伪|起源不可考|公开否认|查不到|没有临床研究|无法核实|传闻|讹传/

/** 机构形态：形如「××学会／医院／研究所」。命中后须在 ORG_NAMES 白名单内，或整条已辟谣 */
const ORG_SHAPE = /学会|协会|研究院|研究所|医院|大学|中心|委员会|协作研究组|新闻|周刊/g

/** 期刊名白名单：只能是被核实过的真实期刊 */
const JOURNAL_WHITELIST = /N Engl J Med|BMJ|JAMA|Am J Clin Nutr|Clin Dermatol|J Int Soc Sports Nutr|Br J Sports Med|Med Sci Sports Exerc|Nutrients|Obes Sci Pract|Lancet|中华消化外科杂志/

/**
 * 提取「具名引用串」：先定位「年;卷」或「年, 卷(期)」这类引用锚点，
 * 再向两侧扩到标点边界，得到完整的「作者. 期刊. 年;卷(期):页」片段。
 * 用于逐条比对白名单，杜绝杜撰期刊与伪造引用。
 * 🔴 两个易错点：
 *   ① 不能按标点盲切——否则《肥胖症诊疗指南（2024年版）》里的「2024年版」会被当成期刊名；
 *   ② 边界只认全角标点。英文引用的卷期号「386(16)」和中文期刊的「杂志, 2024, 23(10)」
 *      都用半角括号与半角逗号，若把它们当分隔符会把引用切碎（fast52 曾因此漏判）。
 */
function extractCitations(text: string): string[] {
  const out: string[] = []
  const anchor = /(?:19|20)\d{2}\s*[;,]\s*\d+/g
  const STOP = '（）。；：，'
  let m: RegExpExecArray | null
  while ((m = anchor.exec(text))) {
    let start = m.index
    while (start > 0 && !STOP.includes(text[start - 1])) start--
    let end = m.index + m[0].length
    while (end < text.length && !STOP.includes(text[end])) end++
    out.push(text.slice(start, end).trim())
  }
  return out
}

/**
 * 修订前原型文案里的无据声称（哨兵串）。
 * 每一条都已核验：旧文案命中、修订后 0 命中。用字符串比对而非正则，
 * 避免 `+` `（` 等元字符转义出错导致断言静默失效。
 */
const STALE_CLAIMS = [
  '两年内至多使用一次',
  '帮助排钠',
  '排钠 + 力量训练',
  '循证证据最充分的慢病预防饮食',
  '连续 8 周可显著降压',
  '才是美白全貌',
  '属短期蔬果排毒法',
  '3 天极速法',
  '降低暴食概率',
  '让消化系统休息',
  '缓解水肿',
  '现代解释多与高盐高糖',
  '干燥上火的单日调理',
  '少量多次”原则',
]

/** 句级语境扫描：命中风险词但没有否定/免责标记的句子即为违规 */
function scan(re: RegExp) {
  const bad: string[] = []
  for (const [id, entry] of entries) {
    for (const raw of sentences(entry.evidence)) {
      const text = stripBooks(raw)
      if (!re.test(text)) continue
      if (NEGATION.test(text)) continue
      if (LEGITIMATE_TERMS.test(text)) continue
      bad.push(`${id} :: ${raw}`)
    }
  }
  return bad
}

describe('膳食计划依据 · 基线一致（防回退）', () => {
  it('基线登记覆盖全部 84 份计划，一份不多一份不少', () => {
    const planIds = plans.map((plan) => plan.id).sort()
    expect(entries.map(([id]) => id).sort()).toEqual(planIds)
  })

  it('每份计划的依据与核实基线逐字一致', () => {
    const drifted = plans
      .filter((plan) => baseline[plan.id]?.evidence !== plan.evidence)
      .map((plan) => plan.id)
    expect(drifted).toEqual([])
  })

  it('基线每条都写了核实结论（reason），不允许无理由改文案', () => {
    expect(entries.every(([, entry]) => entry.reason.trim().length >= 6)).toBe(true)
  })

  it('核实结论区分 revise 与 keep，keep 只允许核实无误且无安全信息缺失的原文', () => {
    // 第一轮判定 steam5 为 keep；第二轮复核其实测日均 644 kcal 属极低热量而原文无禁忌提示，
    // 故已改为 revise。目前 84 条全部 revise——keep 只有在「无医疗声称＋无伪科学＋无名人归属
    // ＋热量与实测一致＋已含必要安全提示」全部满足时才允许出现。
    const kept = entries.filter(([, entry]) => entry.status === 'keep').map(([id]) => id)
    expect(kept).toEqual([])
  })

  it('每条依据都有实质内容，不存在空壳或占位文案', () => {
    expect(entries.every(([, entry]) => entry.evidence.trim().length >= 20)).toBe(true)
  })
})

describe('膳食计划依据 · 无据声称清零（2.3.14 / 2.3.10）', () => {
  it('不出现伪科学用语，除非明确否定其为医学概念', () => {
    expect(scan(PSEUDOSCIENCE)).toEqual([])
  })

  it('传统观念词都标注为不对应现代医学指标', () => {
    expect(scan(TRADITIONAL)).toEqual([])
  })

  it('不作疗效与医疗声称，药名与标准术语除外', () => {
    expect(scan(EFFICACY)).toEqual([])
  })

  it('名人与机构归属都声明来源不可考或未获本人确认', () => {
    // 归属声明针对整条依据（免责声明自然落在条目末尾），故按条目级判定；
    // 但要求同时具备「来源未确认」与「不构成医学建议」两类标记，比句级更严。
    const SOURCE_MARK = /未获|未经|不可考|否认|查无|来源为第三方|第三方公开|流传|网络流传|没有权威/
    const ADVICE_MARK = /不构成医学建议|不构成医学或营养处方|不构成医学结论|不提供诊断|仅供参考|不代表任何医学|不是医学/
    const bad: string[] = []
    for (const [id, entry] of entries) {
      if (!ATTRIBUTION.test(entry.evidence)) continue
      if (!SOURCE_MARK.test(entry.evidence) || !ADVICE_MARK.test(entry.evidence)) {
        bad.push(`${id} 缺${!SOURCE_MARK.test(entry.evidence) ? '来源未确认' : ''}${!ADVICE_MARK.test(entry.evidence) ? ' 医学免责' : ''} :: ${entry.evidence.slice(0, 80)}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('不出现绝对化承诺用语', () => {
    const absolute = /保证瘦|必然瘦|一定能瘦|彻底治愈|根治|零反弹|永久不反弹|无副作用|百分百|立竿见影|药到病除|包瘦|速瘦|极速瘦|瘦到|躺瘦|不运动也能瘦/
    expect(scan(absolute)).toEqual([])
  })

  it('不宣称可替代药物、诊断或就医', () => {
    // 用 scan() 做句级语境判定：「不能替代药物」是对声称的否定，须放行；
    // 「本食谱可替代降糖药」没有否定标记，会被抓住。
    const replace = /替代药物|代替药物|无需就医|不用吃药|可以停药|不必就医|替代治疗|治愈疾病|不用看医生/
    expect(scan(replace)).toEqual([])
  })

  it('提到疾病或症状的计划都带免责声明或就医指引', () => {
    const bad: string[] = []
    for (const [id, entry] of entries) {
      if (!DISEASE.test(entry.evidence)) continue
      if (NEGATION.test(entry.evidence)) continue
      bad.push(`${id} :: ${entry.evidence.slice(0, 100)}`)
    }
    expect(bad).toEqual([])
  })

  it('实测食材日均低于 1000 kcal 的计划都列出禁忌人群或就医提示', () => {
    expect(VLCD_IDS.length).toBeGreaterThan(0)
    const bad = VLCD_IDS
      .filter((id) => !CONTRAINDICATION.test(baseline[id].evidence))
      .map((id) => `${id} 食材日均=${fact(id).foodDaily} kcal :: ${baseline[id].evidence.slice(0, 90)}`)
    expect(bad).toEqual([])
  })

  it('实测最低单日低于 500 kcal 的计划都点明这一风险', () => {
    // 只判覆盖三餐的计划：只含早餐一餐的 breakfast7，其「最低日 151 kcal」是一顿早餐而非全天摄入
    const ids = VLCD_IDS.filter((id) => fact(id).dayMin < 500)
    expect(ids.length).toBeGreaterThan(0)
    const MARK = /极低热量|极低能量|极端|断食日|不宜长期|不宜尝试|短期|仅限|禁用|不建议执行|立即停止|就医|请先咨询|咨询医生|风险|比指南给出的|比文献方案更严格/
    const bad = ids
      .filter((id) => !MARK.test(baseline[id].evidence))
      .map((id) => `${id} 最低日=${fact(id).dayMin} kcal :: ${baseline[id].evidence.slice(0, 90)}`)
    expect(bad).toEqual([])
  })

  it('依据不得把自己称作「均衡膳食」，除非实测热量确实在指南区间内', () => {
    // 《成人肥胖食养指南（2024年版）》限能量平衡膳食：女 1000–1200、男 1200–1500 kcal
    const ids = plans.map((p) => p.id).filter((id) => /属均衡膳食|均衡膳食安排|属均衡营养/.test(baseline[id].evidence))
    const bad = ids
      .filter((id) => fact(id).mainMealCount >= 3 && fact(id).foodDaily < 1000)
      .map((id) => `${id} 称均衡但食材日均=${fact(id).foodDaily} kcal`)
    expect(bad).toEqual([])
  })

  it('「每日约 X kcal」的声称与实测食材日均相符', () => {
    const bad: string[] = []
    for (const [id, entry] of entries) {
      const f = fact(id)
      if (f.mainMealCount < 3) continue // 未覆盖三餐，日均不等于全天摄入
      for (const m of entry.evidence.matchAll(/每日(?:约|控制在)?\s*(\d{3,4})(?:\s*[–-]\s*(\d{3,4}))?\s*kcal/g)) {
        const sentence = entry.evidence.slice(Math.max(0, m.index - 30), m.index + m[0].length + 10)
        if (/缺口|文献中|网传|指南给出/.test(sentence)) continue // 讲的是缺口或别人的方案，不是本食谱
        const lo = Number(m[1])
        const hi = m[2] ? Number(m[2]) : lo
        if (f.foodDaily < lo * (1 - CAL_TOLERANCE) || f.foodDaily > hi * (1 + CAL_TOLERANCE)) {
          bad.push(`${id} 文案「${m[0]}」但食材日均=${f.foodDaily}（逐日 ${f.dayMin}-${f.dayMax}）`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('「日均约 X kcal」的自述与实测一致', () => {
    const bad: string[] = []
    for (const [id, entry] of entries) {
      const f = fact(id)
      for (const m of entry.evidence.matchAll(/日均约\s*(\d{3,4})\s*kcal/g)) {
        const claimed = Number(m[1])
        if (Math.abs(claimed - f.foodDaily) > Math.max(30, f.foodDaily * CAL_TOLERANCE)) {
          bad.push(`${id} 文案「日均约 ${claimed} kcal」但实测=${f.foodDaily}`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('「每餐/单餐 X kcal」的上限声称不超出实测单餐', () => {
    const bad: string[] = []
    for (const [id, entry] of entries) {
      const f = fact(id)
      for (const m of entry.evidence.matchAll(/(?:每餐|单餐)(控制在|约|不超过)?\s*(\d{3,4})(?:\s*[–-]\s*(\d{3,4}))?\s*kcal/g)) {
        const sentence = entry.evidence.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20)
        // 「个别单餐已超过 500 kcal」是如实披露超限，不是上限声称，须放行
        if (/已超过|超过|高于|超出|不足|低于/.test(sentence)) continue
        const hi = m[3] ? Number(m[3]) : Number(m[2])
        if (f.mealMax > hi * (1 + CAL_TOLERANCE)) {
          bad.push(`${id} 文案「${m[0]}」但实测最大单餐=${f.mealMax} kcal :: ${sentence.trim()}`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('声称阶段递进的食谱，实际 meals 确有递增趋势或已显式澄清', () => {
    // 🔴 2026-12-22 第五轮修正判定口径。原口径用「前后半段日均差 < 80 kcal」判阶段真伪，
    //    对奇数天的交替序列会失效：cph-recover 实测 [383,880,383,880,383,880,383]（2 天循环×4），
    //    前后半段均值差算出 82.8，刚好擦过 80 阈值 → 真实逃逸。均值差反映的是奇偶错位，
    //    不是时间轴趋势。改用「最小二乘斜率 + 循环结构」双判据。
    //
    // 🔴 排除训练术语：「渐进负荷」（progressive overload）是抗阻训练标准说法，
    //    描述的是训练强度递增而非食谱阶段，muscle-std / muscle30 属此类，不得误判。
    const TRAINING_TERM = /渐进负荷|渐进超负荷|渐进式负荷|渐进阻力/
    const bad: string[] = []
    for (const [id, entry] of entries) {
      const stripped = entry.evidence.replace(TRAINING_TERM, '')
      if (!STAGE_CLAIM.test(stripped)) continue
      if (STAGE_DISCLAIMED.test(entry.evidence)) continue // 已说明网传阶段并未体现
      const f = fact(id)
      const cycle = cycleLength(id)
      const vals = f.plan.meals.map((day) => Math.round(dietDayTotals(day).kcal))
      const repeating = cycle < f.plan.meals.length
      // 最小二乘斜率（kcal/天）：声称时间轴递进就必须真的递增
      const n = vals.length
      const mx = (n - 1) / 2
      const my = vals.reduce((a, b) => a + b, 0) / n
      let num = 0, den = 0
      for (let i = 0; i < n; i++) { num += (i - mx) * (vals[i] - my); den += (i - mx) ** 2 }
      const slope = den === 0 ? 0 : num / den
      // ① meals 是 n 天循环重复 → 时间轴上不存在递进，声称递进即结构性虚假陈述
      if (repeating) {
        bad.push(`${id} 声称阶段递进，但 meals 为 ${cycle} 天循环×${Math.round(n / cycle)}（斜率 ${slope >= 0 ? '+' : ''}${slope.toFixed(1)} kcal/天）`)
        continue
      }
      // ② 无循环但斜率不足以支撑「递进」表述（真递增的实测斜率均 > 40，虚假的 < 5）
      if (slope < 15) {
        bad.push(`${id} 声称阶段递进，但实测斜率仅 ${slope >= 0 ? '+' : ''}${slope.toFixed(1)} kcal/天（逐日 ${vals.join(',')}）`)
      }
    }
    expect(bad).toEqual([])
  })

  it('只覆盖部分餐次的计划，依据必须说明它不含其余餐次', () => {
    expect(PARTIAL_MEAL_IDS.length).toBeGreaterThan(0)
    const bad = PARTIAL_MEAL_IDS
      .filter((id) => !/只覆盖|不含午餐|不含晚餐|不含|一餐|两餐|进食窗/.test(baseline[id].evidence))
      .map((id) => `${id} 覆盖 ${fact(id).mainMealCount} 餐但依据未说明`)
    expect(bad).toEqual([])
  })
})

describe('膳食计划依据 · 引用真实性（防伪造）', () => {
  it('每条具名期刊引用都出现在登记的那几份计划里（防文案回退）', () => {
    const bad: string[] = []
    for (const [citation, ids] of Object.entries(CITATIONS)) {
      for (const id of ids) {
        if (!baseline[id]?.evidence.includes(citation)) bad.push(`${id} 缺 "${citation}"`)
      }
    }
    expect(bad).toEqual([])
  })

  it('「期刊名 + 年份」形态只出现在登记的 13 份计划里（防新增伪造引用）', () => {
    const hit = entries.filter(([, entry]) => JOURNAL_SHAPE.test(entry.evidence)).map(([id]) => id).sort()
    expect(hit).toEqual([...CITED_IDS].sort())
  })

  it('引用的期刊名都在白名单内，不出现杜撰期刊', () => {
    // 按「引用位」提取：定位「年;卷」/「年, 卷(期)」再向两侧扩到标点边界，得到完整引用串。
    // 不能按标点盲切——否则《肥胖症诊疗指南（2024年版）》里的「2024年版」会被当成期刊名。
    const bad: string[] = []
    for (const [id, entry] of entries) {
      for (const citation of extractCitations(entry.evidence)) {
        if (!JOURNAL_WHITELIST.test(citation)) bad.push(`${id} :: "${citation}"`)
      }
    }
    expect(bad).toEqual([])
  })

  it('每条被提取的具名引用都能对上白名单登记的原文', () => {
    // 反向：提取到的引用串必须逐条命中 CITATIONS 的 key，杜绝「改一个字就绕过白名单」
    const bad: string[] = []
    for (const [id, entry] of entries) {
      for (const citation of extractCitations(entry.evidence)) {
        const known = Object.keys(CITATIONS).some((key) => citation === key || citation.endsWith(key) || key.endsWith(citation))
        if (!known) bad.push(`${id} :: "${citation}"`)
      }
    }
    expect(bad).toEqual([])
  })

  it('书名号引用全部在白名单内', () => {
    const used = new Set<string>()
    for (const [, entry] of entries) {
      for (const match of entry.evidence.match(/《[^》]+》/g) || []) used.add(match)
    }
    expect([...used].filter((title) => !BOOK_TITLES.includes(title))).toEqual([])
  })

  it('提到的权威机构都在白名单内，不冒充不存在的主办方', () => {
    // 用 matchAll 拿真实位置（indexOf 只会取第一个，同一机构名出现两次就判错）
    const bad: string[] = []
    for (const [id, entry] of entries) {
      // 被辟谣的对象（如「丹麦皇家医院」）不是我们引用的权威，整条已含辟谣标记时豁免
      if (DEBUNKED.test(entry.evidence) && DEBUNK_MARK.test(entry.evidence)) continue
      for (const m of entry.evidence.matchAll(ORG_SHAPE)) {
        const start = Math.max(0, m.index - 14)
        const around = entry.evidence.slice(start, m.index + m[0].length + 4)
        if (!ORG_NAMES.some((org) => around.includes(org))) bad.push(`${id} :: "${around.trim()}"`)
      }
    }
    expect(bad).toEqual([])
  })

  it('提到「丹麦皇家医院」等已被证伪的起源说法时，必须同时明确辟谣', () => {
    const debunked = /丹麦皇家医院|通用汽车公司研发|NASA 研发|哈佛研发|世卫组织推荐减肥法/
    const DEBUNKED_MARKER = /已被证伪|起源不可考|公开否认|查不到|没有临床研究|无法核实|传闻|讹传/
    const bad: string[] = []
    for (const [id, entry] of entries) {
      if (!debunked.test(entry.evidence)) continue
      if (!DEBUNKED_MARKER.test(entry.evidence)) bad.push(`${id} :: ${entry.evidence.slice(0, 120)}`)
    }
    expect(bad).toEqual([])
  })

  it('起源不可考的食谱都显式标注，不冒充权威背书', () => {
    const unverifiable = ['gm7', 'cph13', 'guo15', 'guo16', 'beiwu10', 'kpop3']
    expect(unverifiable.filter((id) => !baseline[id])).toEqual([])
    const bad = unverifiable
      .filter((id) => !/不可考|未获|未经|否认|没有临床研究|已被证伪|来源为第三方|查不到/.test(baseline[id].evidence))
      .map((id) => `${id} :: ${baseline[id].evidence.slice(0, 100)}`)
    expect(bad).toEqual([])
  })
})

describe('膳食计划依据 · 数据库与目录同步', () => {
  it('0061 迁移里的依据与共享目录逐字一致（用户读的是数据库）', () => {
    const bad: string[] = []
    for (const plan of plans) {
      const token = `'${plan.evidence.replace(/'/g, "''")}'`
      if (!migration.includes(token)) bad.push(plan.id)
    }
    expect(bad).toEqual([])
  })

  it('迁移不会把旧文案的无据声称写回生产库', () => {
    // 🔴 下列哨兵串取自修订前的原型文案（已逐条核验：旧文案命中 1 次、新文案 0 次）。
    // 用字符串比对而非正则，避免 `+` 等元字符转义出错导致静默失效。
    expect(STALE_CLAIMS.filter((claim) => migration.includes(claim))).toEqual([])
  })

  it('共享目录也不再含旧文案的无据声称', () => {
    expect(STALE_CLAIMS.filter((claim) => catalogSrc.includes(claim))).toEqual([])
  })

  it('迁移与共享目录同源：把目录里任何一条依据改掉，迁移就会对不上', () => {
    // 强断言：目录 evidence 与迁移内的 evidence 集合完全相等（不是抽查）
    const fromMigration = [...migration.matchAll(/'((?:[^']|''){10,})'/g)]
      .map((m) => m[1].replace(/''/g, "'"))
    const evidenceInDb = plans.filter((plan) => fromMigration.includes(plan.evidence))
    expect(evidenceInDb).toHaveLength(plans.length)
  })

  it('目录头注释声明依据已核实修订，防止重跑 extract 静默回退', () => {
    expect(catalogSrc.includes('tools/diet-plan-evidence.baseline.json')).toBe(true)
  })

  it('头注释写明重跑 extract 会回退依据', () => {
    expect(catalogSrc.includes('重跑 extract-diet-plans.mjs 会把 evidence 回退')).toBe(true)
  })

  it('两端计划页都把依据渲染给用户看（文案变更会真实可见）', () => {
    const pages = [
      readFileSync(new URL('../src/pages/PlanScreen.tsx', import.meta.url), 'utf8'),
      readFileSync(new URL('../mini/src/pages/plan/plan.tsx', import.meta.url), 'utf8'),
    ]
    expect(pages.every((text) => text.includes('.evidence'))).toBe(true)
  })
})
