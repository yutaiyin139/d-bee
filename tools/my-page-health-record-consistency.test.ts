/**
 * 护栏 28 · 「我的」页 v3 / 健康档案 / 智能设备 四端一致（2026-11-14）
 *
 * ## 为什么需要这道护栏
 * ① 宫格 4 项或列表 4 项在某端漏一项、改名、换成硬编码文案 → 四端长得不一样；
 * ② 三处收敛被回退（积分双入口 / 数据统计独立页 / 4 格现场 calcTarget() 双口径）；
 * ③ 健康档案摆出体脂率、腰臀比、血糖等库里根本不存在的字段或医学结论，
 *    与 legal.ts「不构成医疗诊断」冲突，且会牵动隐私政策与 LEGAL_UPDATED；
 * ④ 智能设备摆出不可点的「绑定」按钮 / 把 planned 设备写成可连接 → 假功能；
 * ⑤ 用户点名保留的会员卡、升级、体重打卡、导出/清空、注销、退出登录被顺手删掉。
 *
 * ## 护栏断言三铁律
 * ① 一个 it() 只一条断言；
 * ② 能动态取真值就不做静态匹配（菜单项 / 锚点 / 设备目录都从 shared 动态取）；
 * ③ 代码断言一律在 stripComments() 之后做，注释里的说明不算数。
 *
 * 运行：npx vitest run tools/my-page-health-record-consistency.test.ts
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MY_PAGE_SECTION_GRID, MY_PAGE_SECTION_LIST, MY_PAGE_SECTION_RECORDS,
  MY_PAGE_GRID_ITEMS, MY_PAGE_GRID_ITEMS_IOS, MY_PAGE_LIST_ITEMS,
  MY_PAGE_INVITE_LABEL, MY_PAGE_REPORT_ARIA,
  MY_PAGE_TODAY_TITLE, MY_PAGE_TODAY_HINT, MY_PAGE_TODAY_ARIA,
  MY_PAGE_TODAY_LABELS, MY_FOOD_HINT,
  HEALTH_APP_CATALOG, HEALTH_APP_CATALOG_IOS, FUTURE_DEVICE_CATALOG, FUTURE_DEVICE_CATALOG_IOS,
  DEVICE_STATUS_LABEL, smartDeviceLine,
  HEALTH_RECORD_ANCHORS, HEALTH_RECORD_COMPLETION,
  HEALTH_RECORD_COMPLETION_NOTE, HEALTH_RECORD_COMPLETION_FIELDS,
  HEALTH_RECORD_DISCLAIMER, HEALTH_RECORD_NO_MEDICAL,
  HEALTH_RECORD_EMPTY_MEAL, HEALTH_RECORD_EMPTY_WEIGHT, HEALTH_RECORD_EMPTY_EXERCISE,
  HEALTH_PLAN_TITLE,
  buildTodayTargetCore, buildCompletionCore, buildWeekRecipeViewCore,
  buildMyFoodViewCore, buildMealSplitCore, buildExerciseWeekCore,
  HEALTH_VENDOR_DB_VALUES, healthVendorToDb, isVendorConnected,
  DEVICE_ICON, DEVICE_CHANNEL_DETAILS, DEVICE_CHANNEL_DETAILS_IOS, DEVICE_LIST_TITLE,
  DEVICE_LIST_TITLE_IOS, DEVICE_SECTION_APPS,
  DEVICE_SECTION_READONLY, DEVICE_SECTION_READONLY_IOS, deviceIcon, deviceChannelDetail, deviceCta, DEVICE_BRAND_HEX,
  DEVICE_READONLY_DETAIL, DEVICE_READONLY_DETAIL_IOS, GLUCOSE_CAUTION,
  DEVICE_ROPE_EXERCISE_NAME, DEVICE_WEIGHT_NOTE, DEVICE_BRAND_MARK, DEVICE_RECORD_LINE,
  // 🔴 2026-12-23 智能过滤：按当前设备收敛健康应用宫格的单一真源（见下方新护栏组）。
  healthAppsVisibleForVendor, SMART_DEVICE_WEB_HINT,
} from '@dbee/shared'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8')
// 新文件在「先红」阶段尚不存在：此时返回空串让断言自然失败，而不是抛错中断整份护栏
const readMaybe = (p: string): string => existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), 'utf8') : ''
const pngHash = (p: string): string => createHash('sha256').update(readFileSync(join(ROOT, p))).digest('hex')

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ')
}

/**
 * 从一段 brand.ts 分支源码里，只提取**用户可见文案**（label / tip 的单引号字符串字面量）。
 *
 * 🔴 为什么不能直接对整段断言「不含品牌字样」（HW-1 首版就是这么写的 → 假红）：
 *   整段里必然含 `vendor: 'huawei'` / `vendor: 'xiaomi'` 这个**内部路由枚举值** ——
 *   它是分派依据、必须保留，与华为资质驳回理由所指的「在入口或提示消息中显示品牌名」
 *   完全不是一回事。合规约束只针对 label / tip 这两个渲染给用户的字段。
 */
function userFacingText(seg: string): string {
  const out: string[] = []
  for (const key of ['label', 'tip']) {
    const m = new RegExp(`${key}:\\s*'((?:[^'\\\\]|\\\\.)*)'`).exec(seg)
    if (m) out.push(m[1])
  }
  return out.join(' ')
}

/**
 * 取出某个 function 声明的**函数体**（含外层大括号），找不到返回空串。
 *
 * 🔴 为什么必须按函数体断言，而不是全文 grep：
 *   werun.ts 里主动路径（ensureWerunAuth）**必须**保留 authorize/openSetting，
 *   静默路径（checkWerunAuthSilent/isPrivacyAlreadyGranted/syncWechatStepsSilent）
 *   **绝不能**出现它们。全文 grep 无法区分两者 → 要么放过违规，要么冤枉合法代码。
 * 实现细节：先配对参数列表括号，再跳过返回类型注解里的泛型（`Promise<{a:b}>`
 * 这种类型字面量的 `{` 不是函数体开头），最后做大括号配对。
 */
function fnBody(src: string, name: string): string {
  const m = new RegExp(`(?:export\\s+)?(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(src)
  if (!m) return ''
  let i = m.index + m[0].length - 1 // 指向参数列表的 '('
  let p = 0
  for (; i < src.length; i++) {
    const ch = src[i]
    if (ch === '(') p++
    else if (ch === ')') { p--; if (p === 0) { i++; break } }
  }
  let g = 0
  let start = -1
  for (; i < src.length; i++) {
    const ch = src[i]
    if (ch === '<') g++
    else if (ch === '>') g = Math.max(0, g - 1)
    else if (ch === '{' && g === 0) { start = i; break }
  }
  if (start < 0) return ''
  let d = 0
  for (let j = start; j < src.length; j++) {
    if (src[j] === '{') d++
    else if (src[j] === '}') { d--; if (d === 0) return src.slice(start, j + 1) }
  }
  return src.slice(start)
}

const WEB_PROFILE = (): string => stripComments(read('src/pages/ProfileScreen.tsx'))
const MINI_PROFILE = (): string => stripComments(read('mini/src/pages/profile/profile.tsx'))
const WEB_LIB = (): string => stripComments(read('src/lib/myPage.ts'))
const MINI_LIB = (): string => stripComments(read('mini/src/lib/myPage.ts'))
const WEB_HR = (): string => stripComments(read('src/components/HealthRecordSheet.tsx'))
const MINI_HR = (): string => stripComments(read('mini/src/components/HealthRecordSheet.tsx'))
const WEB_FOOD = (): string => stripComments(read('src/components/MyFoodSheet.tsx'))
const MINI_FOOD = (): string => stripComments(read('mini/src/components/MyFoodSheet.tsx'))
const WEB_WEEK = (): string => stripComments(read('src/components/WeekRecipeSheet.tsx'))
const MINI_WEEK = (): string => stripComments(read('mini/src/components/WeekRecipeSheet.tsx'))
const WEB_DEVICE = (): string => stripComments(read('src/components/SmartDeviceSheet.tsx'))
const MINI_DEVICE = (): string => stripComments(read('mini/src/components/SmartDeviceSheet.tsx'))
// WX-1~WX-3：微信运动网关端点 / 小程序主动同步 / 门面缓存优先
const WERUN_SERVER = (): string => stripComments(readMaybe('server/lib/werun.mjs'))
const WERUN_MINI = (): string => stripComments(readMaybe('mini/src/lib/werun.ts'))
const MINI_HEALTH_WX = (): string => stripComments(read('mini/src/lib/health/index.ts'))
// WX-3（2026-11-18）：首页刷新时机断言用 —— 实时刷新只在登录/进入，轮询读缓存
const MINI_INDEX_WX = (): string => stripComments(read('mini/src/pages/index/index.tsx'))
const SERVER_APP_WX = (): string => stripComments(read('server/lib/app.mjs'))
const SHARED_MY = (): string => stripComments(read('packages/shared/src/myPage.ts'))
const SHARED_HR = (): string => stripComments(read('packages/shared/src/healthRecord.ts'))
const SHARED_INDEX = (): string => stripComments(read('packages/shared/src/index.ts'))
const MINI_SCSS = (): string => stripComments(read('mini/src/components/MyPageSheets.scss'))
const APP = (): string => stripComments(read('src/App.tsx'))

const BOTH_PROFILES = (): string[] => [WEB_PROFILE(), MINI_PROFILE()]
const BOTH_LIBS = (): string[] => [WEB_LIB(), MINI_LIB()]
const BOTH_HR = (): string[] => [WEB_HR(), MINI_HR()]
const ALL_SHEETS = (): string[] => [
  WEB_HR(), MINI_HR(), WEB_FOOD(), MINI_FOOD(), WEB_WEEK(), MINI_WEEK(), WEB_DEVICE(), MINI_DEVICE(),
]

/* ── 一、菜单结构（动态真值 + every() 防假绿） ─────────────────── */

describe('「我的」页结构 · 四端一致', () => {
  it('宫格恰好 4 项', () => {
    expect(MY_PAGE_GRID_ITEMS.length).toBe(4)
  })

  it('列表恰好 4 项', () => {
    expect(MY_PAGE_LIST_ITEMS.length).toBe(4)
  })

  it('宫格 4 项 key 无重复', () => {
    expect(new Set(MY_PAGE_GRID_ITEMS.map((x) => x.key)).size).toBe(4)
  })

  it('列表 4 项 key 无重复', () => {
    expect(new Set(MY_PAGE_LIST_ITEMS.map((x) => x.key)).size).toBe(4)
  })

  it('两端都渲染 shared 宫格数组', () => {
    // 🔴 主端 2026-12-22 起按平台分叉：`GRID_ITEMS = __TARGET_PLATFORM__ === 'ios'
    //    ? MY_PAGE_GRID_ITEMS_IOS : MY_PAGE_GRID_ITEMS`（iOS 第 4 项为「健康数据源」）。
    //    故主端断言「局部常量 .map + 两个真源都 import 进来」，缺一即红；
    //    直接断言 MY_PAGE_GRID_ITEMS.map 会把合法的平台分叉误判成回退。
    expect(WEB_PROFILE().includes('GRID_ITEMS.map')).toBe(true)
    expect(/const GRID_ITEMS = __TARGET_PLATFORM__ === 'ios' \? MY_PAGE_GRID_ITEMS_IOS : MY_PAGE_GRID_ITEMS/.test(WEB_PROFILE())).toBe(true)
    expect(MINI_PROFILE().includes('MY_PAGE_GRID_ITEMS.map')).toBe(true)
  })

  it('两端都渲染 shared 列表数组', () => {
    expect(BOTH_PROFILES().every((x) => x.includes('MY_PAGE_LIST_ITEMS.map'))).toBe(true)
  })

  it('两端都有 openGrid 分发函数', () => {
    expect(BOTH_PROFILES().every((x) => x.includes('function openGrid'))).toBe(true)
  })

  it('两端都有 openList 分发函数', () => {
    expect(BOTH_PROFILES().every((x) => x.includes('function openList'))).toBe(true)
  })

  MY_PAGE_GRID_ITEMS.forEach((item) => {
    it(`宫格「${item.label}」两端都有分发分支`, () => {
      expect(BOTH_PROFILES().every((x) => x.includes(`'${item.key}'`))).toBe(true)
    })
  })

  MY_PAGE_LIST_ITEMS.forEach((item) => {
    it(`列表「${item.label}」两端都有分发分支`, () => {
      expect(BOTH_PROFILES().every((x) => x.includes(`'${item.key}'`))).toBe(true)
    })
  })

  it('列表第 1 项就是体重管理方案', () => {
    expect(MY_PAGE_LIST_ITEMS[0].label).toBe(HEALTH_PLAN_TITLE)
  })

  it('三个分组标题都来自 shared（两端零硬编码）', () => {
    const titles = [MY_PAGE_SECTION_GRID, MY_PAGE_SECTION_LIST, MY_PAGE_SECTION_RECORDS]
    expect(titles.every((t) => BOTH_PROFILES().every((x) => !x.includes(`'${t}'`)))).toBe(true)
  })

  it('两端都用一个 activeSheet 状态管四个弹层', () => {
    expect(BOTH_PROFILES().every((x) => x.includes('activeSheet'))).toBe(true)
  })
})

/* ── 二、三处收敛（18:35 授权） ───────────────────────────────── */

describe('三处重复收敛 · 不得回退', () => {
  it('收敛 1：账户区标签为「邀请好友」', () => {
    expect(MY_PAGE_INVITE_LABEL).toBe('邀请好友')
  })

  it('收敛 1：两端旧「蜜糖积分 · 邀请好友」零命中', () => {
    expect(BOTH_PROFILES().every((x) => !x.includes('蜜糖积分 · 邀请好友'))).toBe(true)
  })

  it('收敛 1：两端积分入口仍复用同一个既有弹层', () => {
    expect(WEB_PROFILE().includes('setInviteOpen(true)') && MINI_PROFILE().includes('goInvite()')).toBe(true)
  })

  it('收敛 2：列表第 4 项为「查看完整报告」', () => {
    expect(MY_PAGE_LIST_ITEMS[3].label).toBe('查看完整报告')
  })

  it('收敛 2：第 4 项箭头为 ↗（其余三项为 ›）', () => {
    expect(MY_PAGE_LIST_ITEMS[3].arrow === '↗' && MY_PAGE_LIST_ITEMS.slice(0, 3).every((x) => x.arrow === '›')).toBe(true)
  })

  it('收敛 2：两端都带报告深链 aria 文案', () => {
    expect(BOTH_PROFILES().every((x) => x.includes('MY_PAGE_REPORT_ARIA'))).toBe(true)
  })

  it('收敛 2：aria 文案明确「切换到报告页」', () => {
    expect(MY_PAGE_REPORT_ARIA).toContain('切换到报告页')
  })

  it('收敛 2：主端 App 传入切 tab 回调', () => {
    expect(APP().includes("onOpenReport={() => setTab('report')}")).toBe(true)
  })

  it('收敛 2：mini 走既有报告页 navigateTo', () => {
    expect(MINI_PROFILE().includes("navigateTo({ url: '/pages/report/report' })")).toBe(true)
  })

  it('收敛 3：今日目标标题为「今日目标」', () => {
    expect(MY_PAGE_TODAY_TITLE).toBe('今日目标')
  })

  it('收敛 3：摘要提示写明「点按进方案」', () => {
    expect(MY_PAGE_TODAY_HINT).toContain('点按进方案')
  })

  it('收敛 3：两端今日目标块都带 aria 说明', () => {
    expect(BOTH_PROFILES().every((x) => x.includes('MY_PAGE_TODAY_ARIA'))).toBe(true)
  })

  it('收敛 3：两端页面零 target.calories 现场口径', () => {
    expect(BOTH_PROFILES().every((x) => !x.includes('target.calories'))).toBe(true)
  })

  it('收敛 3：两端页面零 target.protein_g 现场口径', () => {
    expect(BOTH_PROFILES().every((x) => !x.includes('target.protein_g'))).toBe(true)
  })

  it('收敛 3：两端页面零 target.carb_g 现场口径', () => {
    expect(BOTH_PROFILES().every((x) => !x.includes('target.carb_g'))).toBe(true)
  })

  it('收敛 3：两端页面零 target.fat_g 现场口径', () => {
    expect(BOTH_PROFILES().every((x) => !x.includes('target.fat_g'))).toBe(true)
  })

  it('收敛 3：两端适配层都调 buildHealthPlanView（落库真源）', () => {
    expect(BOTH_LIBS().every((x) => x.includes('buildHealthPlanView(p)'))).toBe(true)
  })

  it('收敛 3：两端适配层零 calcTarget', () => {
    expect(BOTH_LIBS().every((x) => !x.includes('calcTarget'))).toBe(true)
  })

  it('收敛 3：展示模型由 shared 统一构造', () => {
    expect(SHARED_MY().includes('buildTodayTargetCore')).toBe(true)
  })

  it('收敛 3：空档案兜底展示「—」且不编造 1800', () => {
    expect(buildTodayTargetCore({ calories: null, currentWeightKg: null, protein: null, carb: null, fat: null }).calories).toBe('—')
  })

  it('收敛 3：4 个数值标签仍完整保留', () => {
    expect(Object.keys(MY_PAGE_TODAY_LABELS).length).toBe(4)
  })
})

/* ── 三、用户点名保留模块零删减 ───────────────────────────────── */

describe('保留模块 · 两端零删除', () => {
  const WEB_KEEP = [
    'member-card', '升级', 'stat-grid', '体重打卡', '你在意的问题',
    '健康数据源', '通知提醒', '数据与隐私', '注销账号', '退出登录',
  ]
  WEB_KEEP.forEach((word) => {
    it(`主端保留「${word}」`, () => {
      expect(WEB_PROFILE().includes(word)).toBe(true)
    })
  })

  const MINI_KEEP = [
    'member-card', '升级', 'stat-grid', '体重打卡', '你在意的问题',
    '健康数据源', '通知提醒', '数据与隐私', '注销账号', '退出登录',
  ]
  MINI_KEEP.forEach((word) => {
    it(`mini 保留「${word}」`, () => {
      expect(MINI_PROFILE().includes(word)).toBe(true)
    })
  })

  it('两端会员卡类名完整（防止改名后子串匹配假绿）', () => {
    const exact = "className={`member-card ${pro ? 'is-pro' : ''}`}"
    expect(BOTH_PROFILES().every((x) => x.includes(exact))).toBe(true)
  })

  it('mini 既有独立入口全部保留（会员与订阅 / 我的食谱 / 自律榜单）', () => {
    expect(['会员与订阅', '我的食谱', '自律榜单'].every((w) => MINI_PROFILE().includes(w))).toBe(true)
  })

  it('不新建个人主页跳转入口', () => {
    expect(BOTH_PROFILES().every((x) => !x.includes('个人主页'))).toBe(true)
  })
})

/* ── 四、健康档案合规与真源 ───────────────────────────────────── */

describe('健康档案 · 四段 / 合规 / 零编造', () => {
  it('锚点恰好四段', () => {
    expect(HEALTH_RECORD_ANCHORS.length).toBe(4)
  })

  it('锚点顺序为核心指标 → 健康数据 → 饮食管理 → 运动记录', () => {
    expect([...HEALTH_RECORD_ANCHORS]).toEqual(['核心指标', '健康数据', '饮食管理', '运动记录'])
  })

  it('两端都渲染 shared 四段锚点', () => {
    expect(BOTH_HR().every((x) => x.includes('HEALTH_RECORD_ANCHORS.map'))).toBe(true)
  })

  it('资料填写完整度为 8 项', () => {
    expect(HEALTH_RECORD_COMPLETION_FIELDS.length).toBe(8)
  })

  it('进度条名称不含健康评分语义', () => {
    expect(HEALTH_RECORD_COMPLETION).toBe('资料填写完整度')
  })

  it('进度条免责必带「不代表健康评估」', () => {
    expect(HEALTH_RECORD_COMPLETION_NOTE).toContain('不代表健康评估')
  })

  it('两端档案页都带免责说明常量', () => {
    expect(BOTH_HR().every((x) => x.includes('HEALTH_RECORD_COMPLETION_NOTE') || x.includes('completion.note'))).toBe(true)
  })

  it('8 项全空时完整度为 0', () => {
    expect(buildCompletionCore({}).percent).toBe(0)
  })

  it('8 项全填时完整度为 100', () => {
    expect(buildCompletionCore({
      nickname: 'A', gender: 'male', age: 28, heightCm: 170,
      currentWeightKg: 68, targetWeightKg: 62, activityLevel: 'light', goal: 'lose',
    }).percent).toBe(100)
  })

  it('BMI 免责说明复用体重管理方案真源', () => {
    expect(HEALTH_RECORD_DISCLAIMER).toContain('不构成健康评估或医疗建议')
  })

  it('两端档案页都渲染 BMI 色带（共用 BmiBand 连续游标组件）', () => {
    expect(BOTH_HR().every((x) => x.includes('<BmiBand'))).toBe(true)
  })

  it('两端档案页都带 bmi aria-label 非色彩编码', () => {
    expect(BOTH_HR().every((x) => x.includes('aria-label={bmiAria}') || x.includes("aria-label={bmiAria}"))).toBe(true)
  })

  it('档案底部写明不构成医疗建议', () => {
    expect(HEALTH_RECORD_NO_MEDICAL).toContain('不构成健康评估或医疗建议')
  })

  it('两端档案页都在正文中渲染底部免责常量（不是只留 import）', () => {
    expect(BOTH_HR().every((x) => x.includes('{HEALTH_RECORD_NO_MEDICAL}'))).toBe(true)
  })

  const FORBIDDEN_MEDICAL = ['体脂率', '腰臀比', '腰围', '臀围', '血糖', '用药', '疾病史', '过敏史', '饮酒史', '吸烟史']
  FORBIDDEN_MEDICAL.forEach((word) => {
    it(`库里不存在的字段「${word}」在档案代码与展示模型中零命中`, () => {
      expect([...BOTH_HR(), ...BOTH_LIBS(), SHARED_HR()].every((x) => !x.includes(word))).toBe(true)
    })
  })

  it('设备目录里的「血糖仪应用」只引导读取，不标成现在可连接', () => {
    expect(FUTURE_DEVICE_CATALOG.filter((d) => d.label.includes('血糖')).every((d) => d.status === 'guided')).toBe(true)
  })

  it('零医学结论文案', () => {
    expect([...ALL_SHEETS(), SHARED_HR()].every((x) => !x.includes('没有发现任何异常'))).toBe(true)
  })

  it('零「正常」诊断标签', () => {
    expect([...ALL_SHEETS(), SHARED_HR()].every((x) => !x.includes('正常'))).toBe(true)
  })

  it('零 plan_summary 旧 AI 建议', () => {
    expect([...ALL_SHEETS(), ...BOTH_LIBS(), SHARED_MY(), SHARED_HR()].every((x) => !x.includes('plan_summary'))).toBe(true)
  })

  it('零 forecastGoal 第二套达成日口径', () => {
    expect([...ALL_SHEETS(), ...BOTH_LIBS(), SHARED_MY(), SHARED_HR()].every((x) => !x.includes('forecastGoal'))).toBe(true)
  })

  it('单态渲染：四个新 Sheet 零 segment / 零 selectedGoal', () => {
    expect(ALL_SHEETS().every((x) => !x.includes('segment') && !x.includes('selectedGoal'))).toBe(true)
  })

  it('空态文案不摆 - 单位 占位', () => {
    expect([HEALTH_RECORD_EMPTY_MEAL, HEALTH_RECORD_EMPTY_WEIGHT, HEALTH_RECORD_EMPTY_EXERCISE]
      .every((t) => !t.includes('- '))).toBe(true)
  })

  it('今日餐次四柱由 shared 纯函数产出', () => {
    expect(buildMealSplitCore([{ meal_type: 'breakfast', calories: 300 }])[0].kcal).toBe(300)
  })

  it('本周餐次汇总由 shared 纯函数产出', () => {
    expect(buildWeekRecipeViewCore([{ log_date: '2026-11-14', calories: 200 }], ['2026-11-14'])[0].count).toBe(1)
  })

  it('我的食物展示模型由 shared 纯函数产出', () => {
    expect(buildMyFoodViewCore([{ name: 'A', items: [{ calories: 100 }, { calories: 50 }] }])[0].calories).toBe(150)
  })

  it('运动周汇总由 shared 纯函数产出', () => {
    expect(buildExerciseWeekCore([{ minutes: 30, calories: 200 }]).count).toBe(1)
  })
})

/* ── 五、智能设备诚实降级 ─────────────────────────────────────── */

describe('智能设备 · 零假功能', () => {
  it('健康应用目录 6 项', () => {
    expect(HEALTH_APP_CATALOG.length).toBe(6)
  })

  it('可真同步的仅 Apple（已真机验证）', () => {
    expect(HEALTH_APP_CATALOG.filter((d) => d.status === 'available').map((d) => d.key)).toEqual(['apple'])
  })

  it('华为 / 小米 / Health Connect 为接入中，不得标成现在可连接', () => {
    expect(HEALTH_APP_CATALOG.filter((d) => d.status === 'in_progress').map((d) => d.key)).toEqual(['health_connect', 'huawei', 'xiaomi'])
  })

  // HC-1（2026-11-18）：Health Connect 行必须存在且**不得**标 available。
  // 原生未接 SDK、零真机验收前标 available = 假功能（同 D7 原则）。
  it('HC-1 目录含 Health Connect 行（D1-A 拍板：单独一行，跨品牌统一层）', () => {
    expect(HEALTH_APP_CATALOG.some((d) => d.key === 'health_connect')).toBe(true)
  })

  it('HC-1 Health Connect 行未真机验收前禁止标 available（防假功能）', () => {
    expect(HEALTH_APP_CATALOG.find((d) => d.key === 'health_connect')?.status).toBe('in_progress')
  })

  it('目录不再列出 vivo 健康', () => {
    expect(HEALTH_APP_CATALOG.some((d) => d.key === 'vivo' || d.label.includes('vivo'))).toBe(false)
  })

  it('OPPO 为引导查看，不给绑定', () => {
    expect(HEALTH_APP_CATALOG.find((d) => d.key === 'oppo')?.status).toBe('guided')
  })

  it('更多设备全部为引导读取，不标成现在可连接', () => {
    expect(FUTURE_DEVICE_CATALOG.every((d) => d.status === 'guided')).toBe(true)
  })

  it('后续支持设备 6 项', () => {
    expect(FUTURE_DEVICE_CATALOG.length).toBe(6)
  })

  /* ── 五-A、iOS 平台分叉目录（2026-12-22 · Guideline 2.3.10 / 2.1 整改）──
   * 铁律：iOS 包内不得出现任何安卓厂商字样，且分叉不得悄悄丢功能或漂移口径。
   * 每条断言都针对「分叉正确性」而非重复全量断言；分叉错一处即红。
   */

  it('iOS 健康应用目录仅 1 项且为 apple', () => {
    expect(HEALTH_APP_CATALOG_IOS.map((d) => d.key)).toEqual(['apple'])
  })

  it('iOS 健康应用目录零安卓厂商字样', () => {
    const blob = JSON.stringify(HEALTH_APP_CATALOG_IOS)
    expect(/华为|小米|OPPO|Health Connect|安卓|健康连接/.test(blob)).toBe(false)
  })

  it('iOS 只读目录 key 与全量逐项相同（防 smartDeviceLine/图标/详情三处静默漂移）', () => {
    expect(FUTURE_DEVICE_CATALOG_IOS.map((d) => d.key)).toEqual(FUTURE_DEVICE_CATALOG.map((d) => d.key))
  })

  it('iOS 只读目录 label 零硬件品类词（消除 2.1 designated-hardware 暗示）', () => {
    // 🔴 只拦**硬件名词**（秤/仪/腕带/手环/智能…/设备），不拦「跳绳」：
    // 跳绳是运动名而非硬件名，且必须与 DEVICE_ROPE_EXERCISE_NAME / 两端 EXERCISES
    // MET 表逐字同名，改名会让热量口径静默回落到默认 4.5。
    // 卡片处于「血糖与身体数据 · 只读 Apple 健康」分组下，语义已是数据而非设备。
    const blob = JSON.stringify(FUTURE_DEVICE_CATALOG_IOS.map((d) => d.label))
    expect(/智能|设备|秤|仪|腕带|手环/.test(blob)).toBe(false)
  })

  it('iOS 只读目录 note 统一写明不在本 App 配对硬件（如实描述能力边界）', () => {
    expect(FUTURE_DEVICE_CATALOG_IOS.every((d) => d.note.includes('不在本 App 配对硬件'))).toBe(true)
  })

  it('iOS 只读目录功能保留：每项仍 guided 且 key 可被 smartDeviceLine 处理', () => {
    expect(FUTURE_DEVICE_CATALOG_IOS.every((d) => d.status === 'guided')).toBe(true)
  })

  it('iOS 渠道详情映射零安卓字样', () => {
    const blob = JSON.stringify(DEVICE_CHANNEL_DETAILS_IOS)
    expect(/华为|小米|OPPO|Health Connect|安卓|健康连接|SharedPreferences/.test(blob)).toBe(false)
  })

  it('iOS 只读详情回落项零安卓字样', () => {
    expect(/华为|小米|OPPO|Health Connect|安卓|健康连接/.test(JSON.stringify(DEVICE_READONLY_DETAIL_IOS))).toBe(false)
  })

  it('iOS 列表标题为「健康数据源」、只读分组标题点名 Apple 健康', () => {
    expect(DEVICE_LIST_TITLE_IOS).toBe('健康数据源')
  })

  it('iOS 只读分组标题不再含泛化「系统健康」而是「Apple 健康」', () => {
    expect(DEVICE_SECTION_READONLY_IOS.includes('Apple 健康')).toBe(true)
  })

  it('iOS 宫格第 4 项 label 为「健康数据源」且 key 仍是 device（分发零改动）', () => {
    expect(MY_PAGE_GRID_ITEMS_IOS[3]).toEqual({ key: 'device', label: '健康数据源' })
  })

  it('iOS 宫格前 3 项与非 iOS 完全一致（只动第 4 项 label）', () => {
    expect(MY_PAGE_GRID_ITEMS_IOS.slice(0, 3)).toEqual(MY_PAGE_GRID_ITEMS.slice(0, 3))
  })

  it('体脂秤读到体重后可以记入今天', () => {
    const line = smartDeviceLine('body-fat-scale', {
      weightKg: 62.4, bodyFatPct: 22, nutritionKcal: null, jumpCount: null, jumpMinutes: null, glucoseMmol: null,
      weightGranted: true, ropeGranted: true, nutritionGranted: true, glucoseGranted: true,
    }, null, 'app')
    expect(line.action).toBe('save-weight')
  })

  it('小程序不为体脂秤提供记入按钮', () => {
    const line = smartDeviceLine('body-fat-scale', null, null, 'mini')
    expect(line.action).toBe(null)
  })

  it('已读到 0 步时腕带显示今日 0 步，未读到才提示去连接', () => {
    expect(smartDeviceLine('band', null, 0, 'app').value).toBe('今日 0 步')
    expect(smartDeviceLine('band', null, null, 'app').value).toContain('连接系统健康')
  })

  it('只有体脂、没有体重时不提供记入', () => {
    const line = smartDeviceLine('body-fat-scale', {
      weightKg: null, bodyFatPct: 22, nutritionKcal: null, jumpCount: null, jumpMinutes: null, glucoseMmol: null,
      weightGranted: true, ropeGranted: true, nutritionGranted: true, glucoseGranted: true,
    }, null, 'app')
    expect(line.action).toBe(null)
    expect(line.value).toContain('22')
  })

  it('跳绳不足 1 分钟不提供记入', () => {
    const line = smartDeviceLine('jump-rope', {
      weightKg: null, bodyFatPct: null, nutritionKcal: null, jumpCount: 1, jumpMinutes: 0, glucoseMmol: null,
      weightGranted: true, ropeGranted: true, nutritionGranted: true, glucoseGranted: true,
    }, null, 'app')
    expect(line.action).toBe(null)
  })

  it('血糖只描述今日读数，并写明不上传', () => {
    const line = smartDeviceLine('glucose-app', {
      weightKg: null, bodyFatPct: null, nutritionKcal: null, jumpCount: null, jumpMinutes: null, glucoseMmol: 5.6,
      weightGranted: true, ropeGranted: true, nutritionGranted: true, glucoseGranted: true,
    }, null, 'app')
    expect(line.action).toBe(null)
    expect(line.value).toContain('今日最近')
    expect(line.value).toContain('不上传')
  })

  // ── C4-fix 护栏（Guideline 1.4.1，2026-12-22 用户拍板「保留血糖」）────────────
  // 血糖 mmol/L 是临床指标，Apple 要求健康计算/展示给出易于查找的边界说明与出处。
  // 用户已拍板**保留血糖功能**（不收窄 NSHealthShareUsageDescription），
  // 故整改方式＝在展示处就近写明医疗免责。下面 4 条钉住这句话不被回退。

  it('🔴 C4 血糖读数行必须写明「不判断高低」（临床指标不得由本 App 下结论）', () => {
    const line = smartDeviceLine('glucose-app', {
      weightKg: null, bodyFatPct: null, nutritionKcal: null, jumpCount: null, jumpMinutes: null, glucoseMmol: 5.6,
      weightGranted: true, ropeGranted: true, nutritionGranted: true, glucoseGranted: true,
    }, null, 'app')
    expect(line.value).toContain('不判断高低')
  })

  it('🔴 C4 血糖免责句必须写明「不构成医疗建议」且引导遵医嘱', () => {
    expect(GLUCOSE_CAUTION).toContain('不提供诊断或医疗建议')
  })

  it('🔴 C4 血糖免责句必须把参考区间与异常处理交给医生', () => {
    // 本仓库铁律：禁诊断性色带/阈值/疗效承诺。给出「空腹 3.9-6.1」这类数值＝替用户做医学判断，
    // 故本句只引导遵医嘱；具体数值禁令由下一条正则断言钉住。
    expect(GLUCOSE_CAUTION).toContain('参考区间与异常处理请遵医嘱')
  })

  it('🔴 C4 血糖免责句不得含具体数值区间或诊断结论词（防有人把阈值加回来）', () => {
    const forbidden = GLUCOSE_CAUTION.match(/\d+\.\d+\s*[-~–]\s*\d+\.\d+|正常值|偏高|偏低|糖尿病|高血糖|低血糖/)
    expect(forbidden, `血糖免责句出现了诊断性表述：${forbidden?.[0] ?? ''}`).toBeNull()
  })

  it('🔴 C4 两端只读设备详情必须共用同一份血糖免责句（单一真源，防四端漂移）', () => {
    expect([DEVICE_READONLY_DETAIL.caution, DEVICE_READONLY_DETAIL_IOS.caution]).toEqual([GLUCOSE_CAUTION, GLUCOSE_CAUTION])
  })

  it('状态标签四档齐全', () => {
    expect(Object.keys(DEVICE_STATUS_LABEL).sort()).toEqual(['available', 'guided', 'in_progress', 'planned'])
  })

  it('两端设备页零「绑定」字样', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => !x.includes('绑定'))).toBe(true)
  })

  it('两端设备页都渲染 shared 设备目录（健康应用宫格用设备过滤后的 visibleApps）', () => {
    // 🔴 2026-12-23：健康应用宫格改为按当前设备过滤后的 visibleApps.map
    //   （见 healthAppsVisibleForVendor 真值表护栏组）；只读设备宫格仍全量渲染
    //   （WEB=READONLY_DEVICES 平台分叉常量，MINI=FUTURE_DEVICE_CATALOG）。
    expect(WEB_DEVICE().includes('visibleApps.map') && WEB_DEVICE().includes('READONLY_DEVICES.map')).toBe(true)
    expect(MINI_DEVICE().includes('visibleApps.map') && MINI_DEVICE().includes('FUTURE_DEVICE_CATALOG.map')).toBe(true)
  })

  it('两端设备页「本机型」前缀按当前机型目录项过滤（定义 + 渲染处双钉）', () => {
    // 🔴 2026-12-23：宫格 JSX 由内联 healthCatalogKeyForVendor*(…) 调用改为引用
    //   currentCatalogKey 变量（消除每行重复计算），故此处同时钉「定义来自 vendor 函数」
    //   与「渲染处引用该变量」两段 —— 比原单条内联正则更强（改任一段都红）。
    expect(WEB_DEVICE().includes('const currentCatalogKey = healthCatalogKeyForVendorIn(vendorKey, HEALTH_APPS)')
      && WEB_DEVICE().includes('d.key === currentCatalogKey')).toBe(true)
    expect(MINI_DEVICE().includes('const currentCatalogKey = healthCatalogKeyForVendor(vendorKey)')
      && MINI_DEVICE().includes('d.key === currentCatalogKey')).toBe(true)
  })

  it('两端我的页向设备页传入当前机型', () => {
    expect([WEB_PROFILE(), MINI_PROFILE()].every((x) => x.includes('vendorKey={healthVendor.vendor}'))).toBe(true)
  })

  it('mini 今日目标摘要不再硬写 22 号大字', () => {
    expect(MINI_PROFILE().includes('fontSize: 22')).toBe(false)
  })

  it('mini 今日目标摘要复用 hint 弱化字体', () => {
    expect(/<Text className='hint'>\{MY_PAGE_TODAY_HINT\}<\/Text>/.test(MINI_PROFILE())).toBe(true)
  })
})

/* ── 五-B、健康应用宫格按当前设备智能过滤（2026-12-23 用户拍板）─────────
 *
 * 用户诉求：「android手机 apple健康就应该不显示，苹果手机上 google 的系统健康
 * 就应该没用；华为手机，oppo、小米的运动健康是不是可以不显示；反之依然。」
 * 拍板口径（AskUserQuestion）：① 收敛粒度＝当前厂商+安卓通用层 2 项，华为特判
 * 只显 1 项（无 GMS 装不了通用层）；② Web 隐藏宫格、只留一句说明。
 *
 * 单一真源：shared `healthAppsVisibleForVendor(vendor, catalog)`（纯函数）。
 * 🔴 该函数会被 iOS 构建引用进产物，而 shared 由 tsc 独立编译、读不到
 * __TARGET_PLATFORM__，无法构建期折叠 → 函数体里的字符串字面量**全部**进 iOS 包。
 * 故本组除真值表外，必须钉「函数体（剥注释后）零 android 一词 / 零中文厂商名」
 * —— 这是 Guideline 2.3.10 产物级红线在源码侧的前置闸（铁律 #13）。
 */
describe('智能设备 · 健康应用按当前设备过滤（五-B）', () => {
  const keys = (vendor: string, catalog = HEALTH_APP_CATALOG): string[] =>
    healthAppsVisibleForVendor(vendor, catalog).map((d) => d.key)

  it('过滤真值表：apple → 仅 Apple 健康（安卓手机不列，反之 iPhone 不列安卓项）', () => {
    expect(keys('apple')).toEqual(['apple'])
  })

  it('过滤真值表：微信小程序 → 仅微信运动', () => {
    expect(keys('wechat-miniprogram')).toEqual(['weapp'])
  })

  it('过滤真值表：web（普通浏览器）→ 空数组（组件隐藏宫格只留说明句）', () => {
    expect(keys('web')).toEqual([])
  })

  it('过滤真值表：华为 → 仅自身 1 项（无 GMS 装不了系统健康，列通用层＝假按钮）', () => {
    expect(keys('huawei')).toEqual(['huawei'])
  })

  it('过滤真值表：系统健康（Health Connect）可用 → 仅通用层 1 项（厂商项无意义）', () => {
    expect(keys('health_connect')).toEqual(['health_connect'])
  })

  it('过滤真值表：小米 → 通用层+自身 2 项（目录序：通用层在前）', () => {
    expect(keys('xiaomi')).toEqual(['health_connect', 'xiaomi'])
  })

  it('过滤真值表：OPPO → 通用层+自身 2 项', () => {
    expect(keys('oppo')).toEqual(['health_connect', 'oppo'])
  })

  it('过滤真值表：其它安卓（android-other/vivo）→ 仅通用层（目录无对应厂商项）', () => {
    // 🔴 传值而非字面量断言：源码里不许出现 'android-other' 字符串（见下方产物安全条），
    //   护栏里同样只用变量拼接构造，防止有人以为「源码可以写」。
    const other = ['android', 'other'].join('-')
    expect(keys(other)).toEqual(['health_connect'])
    expect(keys('vivo')).toEqual(['health_connect'])
  })

  it('过滤真值表：未知 vendor → 仅通用层（防御：目录没有的 key 自然收敛）', () => {
    expect(keys('some-future-vendor')).toEqual(['health_connect'])
  })

  it('iOS 目录（仅 apple）过滤恒等：apple → apple，任何其它 vendor → 空', () => {
    // iOS 构建下传入的是 HEALTH_APP_CATALOG_IOS：apple 命中唯一项；
    // 其余 vendor 在 iOS 上运行时不可达（brand.ts 安卓块已折叠），防御性为空。
    expect(keys('apple', HEALTH_APP_CATALOG_IOS)).toEqual(['apple'])
    expect(keys('xiaomi', HEALTH_APP_CATALOG_IOS)).toEqual([])
  })

  it('🔴 过滤函数体（剥注释后）零 android 一词（该字面量会进 iOS 产物 → 2.3.10 命中）', () => {
    const body = fnBody(stripComments(read('packages/shared/src/myPage.ts')), 'healthAppsVisibleForVendor')
    expect(body.length, '找不到 healthAppsVisibleForVendor 函数体 —— 真源被删或改名').toBeGreaterThan(0)
    expect(body.match(/(?<![A-Za-z])android(?![A-Za-z])/gi), '函数体出现 android 一词：其它安卓 vendor 必须走 default 兜底，禁止写该字面量').toBeNull()
  })

  it('🔴 过滤函数体（剥注释后）零中文厂商名与 Health Connect 字样（同为 iOS 产物 BLOCK 项）', () => {
    const body = fnBody(stripComments(read('packages/shared/src/myPage.ts')), 'healthAppsVisibleForVendor')
    expect(body.match(/华为|荣耀|小米|OPPO|vivo|Health\s*Connect|安卓|鸿蒙/gi), '函数体出现扫描器 BLOCK 的厂商字样').toBeNull()
  })

  it('两端组件都调用同一过滤真源（不得各写一份过滤规则）', () => {
    expect(WEB_DEVICE().includes('healthAppsVisibleForVendor(vendorKey, HEALTH_APPS)')).toBe(true)
    expect(MINI_DEVICE().includes('healthAppsVisibleForVendor(vendorKey, HEALTH_APP_CATALOG)')).toBe(true)
  })

  it('两端 Web 空态都渲染 shared 真源说明句（隐藏宫格≠静默消失，须给一句解释）', () => {
    // 拍板口径②：web 隐藏宫格、仅留 SMART_DEVICE_WEB_HINT。两端都钉：
    // 判空分支 + 真源引用（文案本身零裸中文，由第十九组总闸覆盖）。
    expect(WEB_DEVICE().includes('visibleApps.length > 0') && WEB_DEVICE().includes('SMART_DEVICE_WEB_HINT')).toBe(true)
    expect(MINI_DEVICE().includes('visibleApps.length > 0') && MINI_DEVICE().includes('SMART_DEVICE_WEB_HINT')).toBe(true)
  })

  it('shared 真源定义了 Web 空态说明句（与 deviceCta 的 hint 共用，单一口径）', () => {
    expect(read('packages/shared/src/myPage.ts').includes("export const SMART_DEVICE_WEB_HINT = '在 App 中可连接健康应用'")).toBe(true)
  })
})

/* ── 六、shared 真源与数值口径 ────────────────────────────────── */

describe('shared 单一真源 / 数值口径', () => {
  it('index.ts 导出 myPage', () => {
    expect(SHARED_INDEX().includes("export * from './myPage'")).toBe(true)
  })

  it('index.ts 导出 healthRecord', () => {
    expect(SHARED_INDEX().includes("export * from './healthRecord'")).toBe(true)
  })

  it('两端适配层都从 @dbee/shared 取真值', () => {
    expect(BOTH_LIBS().every((x) => x.includes("from '@dbee/shared'"))).toBe(true)
  })

  it('两端适配层形状一致（导出函数集合相同）', () => {
    const names = (s: string) => [...s.matchAll(/export function (\w+)/g)].map((m) => m[1]).sort()
    expect(JSON.stringify(names(WEB_LIB()))).toBe(JSON.stringify(names(MINI_LIB())))
  })

  it('shared 新文件统一走 roundTo，零手写舍入', () => {
    expect([SHARED_MY(), SHARED_HR()].every((x) => !x.includes('Math.round('))).toBe(true)
  })

  it('shared 新文件都 import numfmt.roundTo', () => {
    expect([SHARED_MY(), SHARED_HR()].every((x) => x.includes("import { roundTo } from './numfmt'"))).toBe(true)
  })

  it('mini 样式表独立 mp- 前缀，不依赖页面级 scss', () => {
    expect(MINI_SCSS().includes('.mp-sheet')).toBe(true)
  })

  it('mini 样式表辅助文字用 #757067（WCAG AA）', () => {
    expect(MINI_SCSS().includes('#757067')).toBe(true)
  })

  it('mini 样式表触控目标 ≥88px（designWidth 750 的 2 倍）', () => {
    expect(MINI_SCSS().includes('min-height: 88px')).toBe(true)
  })
})

/* ── 七、我的食物 · 能力对齐（可记一餐 / 可删除）────────────────── */
// 背景：旧「我的食物」只读，但文案写「可一键复记」，用户点进去啥也做不了。
// 与主端食谱能力对齐后，两端须都提供「记一餐」「删除」的真实现。

describe('我的食物 · 能力对齐', () => {
  // 匹配 import 行而非裸串，避免「删了 import、调用残留」的假绿
  const apiImport = (x: string) => x.match(/import \{[^}]*\} from ['"][^'"]*api['"]/)?.[0] ?? ''
  const outboxImport = (x: string) => x.match(/import \{[^}]*\} from ['"][^'"]*outboxQueue['"]/)?.[0] ?? ''

  /* 🔴 2026-12-22 修正：断言对象从「直接 import insertMeals」改为「经 saveMealsOrKeep 落库」。
   * 原因：断网留存（outbox）改造后，两端记一餐都走 `saveMealsOrKeep()` —— 它内部
   * 联网时调 `insertMeals()` 真落库、断网时入队留存，是比「组件直接 insertMeals」
   * **更强**的保证（多了离线不丢数据）。旧断言写死了改造前的实现形状，属过期基线，
   * 不是代码回退。改为分两段钉死真实链路，任一环断裂都红：
   *   ① 组件层：两端都从 outboxQueue import saveMealsOrKeep 并真的调用它；
   *   ② 队列层：outboxQueue 内部确实调用 insertMeals（证明「留存」不是「丢弃」）。
   * 这样既守住「记一餐真落库」的原意，又不会在架构升级后误报回退。
   */
  it('两端记一餐都经 outboxQueue 的 saveMealsOrKeep（联网落库 + 断网留存）', () => {
    expect([WEB_FOOD(), MINI_FOOD()].every((x) => outboxImport(x).includes('saveMealsOrKeep'))).toBe(true)
  })

  it('两端记一餐处理函数真的调用 saveMealsOrKeep（不是只 import 不用）', () => {
    expect([WEB_FOOD(), MINI_FOOD()].every((x) => x.includes('saveMealsOrKeep('))).toBe(true)
  })

  it('两端 outboxQueue 内部确实调 insertMeals（留存≠丢弃，联网即落库）', () => {
    const queues = [read('src/lib/outboxQueue.ts'), read('mini/src/lib/outboxQueue.ts')]
    expect(queues.every((q) => q.includes('await insertMeals('))).toBe(true)
  })

  it('两端都从 api import deleteRecipe（删除食谱）', () => {
    expect([WEB_FOOD(), MINI_FOOD()].every((x) => apiImport(x).includes('deleteRecipe'))).toBe(true)
  })

  it('两端都有二次确认态 pendingDelete', () => {
    expect([WEB_FOOD(), MINI_FOOD()].every((x) => x.includes('pendingDelete'))).toBe(true)
  })

  it('两端都有记一餐处理函数 logMeal', () => {
    expect([WEB_FOOD(), MINI_FOOD()].every((x) => x.includes('logMeal'))).toBe(true)
  })

  it('两端都有删除处理函数 handleDelete', () => {
    expect([WEB_FOOD(), MINI_FOOD()].every((x) => x.includes('handleDelete'))).toBe(true)
  })

  it('两端都从 @dbee/shared 取操作文案常量', () => {
    expect([WEB_FOOD(), MINI_FOOD()].every((x) => x.includes('MY_FOOD_LOGGED') && x.includes('MY_FOOD_ACTION_'))).toBe(true)
  })

  it('我的食物提示文案不再误导为「记录饮食时」', () => {
    expect(MY_FOOD_HINT.includes('记录饮食时')).toBe(false)
  })
})

/* ── 八、智能手表分组已四端全删（2026-12-22 · Guideline 2.1 / 2.3.1(a)）──
 * 反向断言：旧「手表端蜜蜂健康 App 绑定」入口 + 四品牌手表页（OPPO/HUAWEI/Apple/XIAOMI）
 * 承诺了一个**不存在的产品**（无实现、无工程、无发布记录），构成虚假陈述。
 * 已从 shared 常量 + 两端组件 + 图标真源全删。本组钉死「不得复活」。
 * 任一处重新引入 WATCH_* 常量 / watchView 状态 / 手表文案 → 红。
 */

describe('智能手表分组 · 已四端全删（反向断言）', () => {
  it('shared 真源不再导出任何 WATCH_* 手表常量', () => {
    const s = SHARED_MY()
    expect(/WATCH_CATALOG|WATCH_BIND_|WATCH_SECTION_OTHER|WatchCatalogItem/.test(s)).toBe(false)
  })

  it('shared 真源不再导出 DEVICE_SECTION_OTHER / DEVICE_OTHER_HINT（随手表分组删）', () => {
    const s = SHARED_MY()
    expect(/DEVICE_SECTION_OTHER|DEVICE_OTHER_HINT/.test(s)).toBe(false)
  })

  it('两端设备页零手表视图切换状态 watchView', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => !x.includes('watchView'))).toBe(true)
  })

  it('两端设备页零手表目录/绑定常量引用', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => !/WATCH_CATALOG|WATCH_BIND_/.test(x))).toBe(true)
  })

  it('两端设备页零「手表」中文文案（不承诺不存在的产品）', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => !x.includes('手表'))).toBe(true)
  })

  it('两端设备页零假「扫码绑定」按钮', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => !x.includes('扫码绑定'))).toBe(true)
  })

  it('两端设备页零「其他」分组标题（手表入口所在的第三分组已删）', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => !x.includes('DEVICE_SECTION_OTHER'))).toBe(true)
  })

  it('shared 图标真源不再为手表单独建 key（手表复用厂商 key，已无独立手表图标）', () => {
    expect(/watch/i.test(JSON.stringify(Object.keys(DEVICE_ICON)))).toBe(false)
  })
})

/* ══════════════════════════════════════════════════════════════════════
 * 护栏 WX · 微信运动接入 WX-1~WX-3（2026-11-17，WX-0 隐私指引已过）
 * 业务代码只从服务端解密值取步数，客户端不得传 steps；同步必须用户主动触发，
 * 自动轮询只读本地缓存、绝不调 wx.getWeRunData（平台规范 + 零假功能）。
 * ══════════════════════════════════════════════════════════════════════ */
describe('护栏 WX · 微信运动网关端点与小程序主动同步', () => {
  // ── WX-1 网关端点 werun.mjs ────────────────────────────────
  it('WX-1 网关注册 werun/sync 端点（app.mjs）', () => {
    expect(SERVER_APP_WX().includes('werun/sync')).toBe(true)
  })

  it('WX-1 端点只接受 code/appid/encryptedData/iv，绝不读客户端 steps', () => {
    const c = WERUN_SERVER()
    expect(/body\.steps|body\?\.steps|['"]steps['"]\s*:\s*body/.test(c)).toBe(false)
  })

  it('WX-1 端点校验 Bearer 归属（authOwnerId/Strict）', () => {
    expect(/authOwnerId(Strict)?\s*\(/.test(WERUN_SERVER())).toBe(true)
  })

  it('WX-1 端点校验 openid 归属与 token owner 一致（403 防串号）', () => {
    expect(/wx:\$\{|403|forbidden/.test(WERUN_SERVER())).toBe(true)
  })

  it('WX-1 端点 AES-128-CBC 解密（createDecipheriv + aes-128-cbc）', () => {
    const c = WERUN_SERVER()
    expect(c.includes('createDecipheriv') && c.includes('aes-128-cbc')).toBe(true)
  })

  it('WX-1 端点校验 watermark.appid 防串包', () => {
    expect(/watermark/.test(WERUN_SERVER())).toBe(true)
  })

  it('WX-1 端点 session_key 瞬时内存，不落库不下发（无 saveSessionKey/loadSessionKey）', () => {
    const c = WERUN_SERVER()
    expect(!c.includes('saveSessionKey') && !c.includes('loadSessionKey')).toBe(true)
  })

  it('WX-1 端点只返回当天单条步数（无 stepInfoList 全量回传）', () => {
    const c = WERUN_SERVER()
    expect(/stepInfoList/.test(c) && !/body:\s*\{[^}]*stepInfoList/.test(c)).toBe(true)
  })

  // ── WX-2 小程序主动同步 werun.ts ──────────────────────────
  it('WX-2 小程序 werun.ts 存在且暴露主动同步函数', () => {
    expect(/export async function syncWechatStepsActive/.test(WERUN_MINI())).toBe(true)
  })

  it('WX-2 主动同步走隐私授权门禁', () => {
    expect(/ensurePrivacyAuthorized/.test(WERUN_MINI())).toBe(true)
  })

  it('WX-2 主动同步请求 scope.werun 授权', () => {
    expect(/scope\.werun/.test(WERUN_MINI())).toBe(true)
  })

  it('WX-2 主动同步调用 wx.login 取同批次 code', () => {
    expect(/Taro\.login|wx\.login/.test(WERUN_MINI())).toBe(true)
  })

  it('WX-2 主动同步调 getWeRunData 取密文', () => {
    expect(/getWeRunData/.test(WERUN_MINI())).toBe(true)
  })

  it('WX-2 上传网关的 payload 只含密文四元组，绝不含 steps', () => {
    const c = WERUN_MINI()
    // 精准匹配「传给 gatewayPost 的 payload 对象」这一处，而非全文（本地结果体/缓存里的 steps 是合法的）
    const payload = c.match(/const payload\s*=\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(
      /code/.test(payload) && /appid/.test(payload) &&
        /encryptedData/.test(payload) && /\biv\b/.test(payload) && !/steps/.test(payload),
      '上传给网关的 payload 必须只有 code/appid/encryptedData/iv，steps 只能来自服务端解密',
    ).toBe(true)
  })

  it('WX-2 code 失效自动重试一次', () => {
    expect(/retry|重试|attempt|invalid_grant/.test(WERUN_MINI())).toBe(true)
  })

  it('WX-2 同步结果写本地缓存（kvSet 或等价），带 syncedAt', () => {
    expect(/kvSet/.test(WERUN_MINI()) && /syncedAt/.test(WERUN_MINI())).toBe(true)
  })

  // ── WX-3 门面：实时静默同步（已授权）+ 缓存兜底（未授权）──────────
  it('WX-3 mini 门面 syncFromHealth 真调用缓存读取作为兜底（非仅 import 标识符）', () => {
    expect(/readWechatStepsCache\(\)/.test(MINI_HEALTH_WX())).toBe(true)
  })

  it('WX-3 mini 门面 connectHealth 真调用主动同步（非仅 import 标识符）', () => {
    expect(/syncWechatStepsActive\(\)/.test(MINI_HEALTH_WX())).toBe(true)
  })

  /* 🔴 2026-11-18 修订：原「门面文件零 getWeRunData」已失效且变成假绿。
   *   旧断言的**意图**是「自动路径不得凭生命周期弹授权框」，但它用「门面文件里
   *   不出现 getWeRunData 字面量」来代理该意图。用户实测反馈「连接后步数不刷新 /
   *   登录不实时」后，门面改为默认静默实时同步：getWeRunData 仍只写在 werun.ts，
   *   门面经 syncWechatStepsSilent() 间接调用 → 旧断言**字面照样通过，意图已被推翻**。
   *   故改为直接断言真实意图：静默路径零弹框 + 只有明确已授权才读取。 */
  it('WX-3 静默路径 checkWerunAuthSilent 存在且被 syncWechatStepsSilent 真实调用', () => {
    const c = WERUN_MINI()
    expect(
      /export async function syncWechatStepsSilent/.test(c) &&
        fnBody(c, 'syncWechatStepsSilent').includes('checkWerunAuthSilent()'),
    ).toBe(true)
  })

  it('WX-3 静默路径只在 scope.werun 明确为 true 时才读取（false/undefined 一律跳过）', () => {
    expect(fnBody(WERUN_MINI(), 'checkWerunAuthSilent').includes('(await readWerunScope()) !== true')).toBe(true)
  })

  it('WX-3 静默路径零弹框：不出现 authorize / openSetting / requirePrivacyAuthorize', () => {
    const c = WERUN_MINI()
    const silent = ['checkWerunAuthSilent', 'isPrivacyAlreadyGranted', 'syncWechatStepsSilent']
      .map((n) => fnBody(c, n)).join('\n')
    // silent.length>0 防「函数名写错→取到空串→断言恒真」的假绿
    expect(silent.length > 0 && !/\.authorize!?\s*\(|openSetting|requirePrivacyAuthorize/.test(silent)).toBe(true)
  })

  it('WX-3 静默门禁用只读的 getPrivacySetting（needAuthorization 为真即放弃，不弹框）', () => {
    const b = fnBody(WERUN_MINI(), 'isPrivacyAlreadyGranted')
    expect(b.includes('getPrivacySetting') && b.includes('!s.needAuthorization')).toBe(true)
  })

  it('WX-3 主动路径仍会请求授权（ensureWerunAuth 保留 authorize/openSetting，两条路径不混）', () => {
    const b = fnBody(WERUN_MINI(), 'ensureWerunAuth')
    // 🔴 代码形态是 `wx.authorize!({…})`（TS 非空断言），正则必须容忍那个 `!`，
    //   否则写成 /\.authorize\(/ 会漏匹配 → 断言假红（本轮实测踩过）
    expect(/\.authorize!?\s*\(/.test(b) && /openSetting/.test(b)).toBe(true)
  })

  it('WX-3 门面 syncFromHealth 支持 live 开关，且默认走实时（未显式传 false 即实时）', () => {
    expect(/opts\?\.live !== false/.test(MINI_HEALTH_WX())).toBe(true)
  })

  it('WX-3 门面把 connectHealth 当次步数回传给调用方（连接成功即刻刷新，不等缓存）', () => {
    expect(/steps: r\.steps/.test(MINI_HEALTH_WX())).toBe(true)
  })

  it('WX-3 首页 60s 轮询只读缓存（live:false），实时刷新仅用于登录/进入时机', () => {
    expect(/setInterval\(\(\) => \{ void refreshHealth\(false\) \}/.test(MINI_INDEX_WX())).toBe(true)
  })

  it('WX-3 首页在 useDidShow 里实时刷新（tabBar 页不重新 mount，否则跨页返回步数不更新）', () => {
    expect(/void refreshHealth\(true\)/.test(MINI_INDEX_WX())).toBe(true)
  })

  it('WX-3 主端 wechat-miniprogram 分支文案不再说「接入正在准备中」', () => {
    expect(!read('src/lib/health/index.ts').includes('微信运动接入正在准备中')).toBe(true)
  })

  it('WX-3 weapp 目录 status 仍 planned（真机验收前不标 available，零假绿）', () => {
    expect(HEALTH_APP_CATALOG.find((d) => d.key === 'weapp')?.status).toBe('planned')
  })
})

// ── WX-4 连接态串台：health_vendor 来源判定（2026-11-17）──────────
// 验收：iPhone App 连 Apple 健康后，小程序不显示「微信运动已连接」。
describe('护栏 28-WX4 · health_vendor 跨端串台防护', () => {
  // 真源纯函数断言（shared 已实现，应为绿）
  it('WX-4 合法来源值恰好 5 个（apple/health_connect/huawei/xiaomi/werun）', () => {
    expect([...HEALTH_VENDOR_DB_VALUES].sort().join(',')).toBe('apple,health_connect,huawei,werun,xiaomi')
  })

  it('WX-4 品牌→来源映射：apple/huawei/xiaomi/wechat-miniprogram 各有来源，web 无', () => {
    expect(
      healthVendorToDb('apple') === 'apple' && healthVendorToDb('huawei') === 'huawei' &&
        healthVendorToDb('xiaomi') === 'xiaomi' && healthVendorToDb('wechat-miniprogram') === 'werun' &&
        healthVendorToDb('web') === null,
    ).toBe(true)
  })

  it('WX-4 新数据按来源严格判定：apple 来源在微信运动端不算已连接（杜绝串台）', () => {
    expect(isVendorConnected(true, 'apple', 'werun')).toBe(false)
  })

  it('WX-4 新数据同来源算已连接', () => {
    expect(isVendorConnected(true, 'werun', 'werun')).toBe(true)
  })

  it('WX-4 旧数据无来源回退布尔（兼容旧包，不丢连接态）', () => {
    expect(isVendorConnected(true, null, 'werun')).toBe(true)
  })

  it('WX-4 未连接恒 false', () => {
    expect(isVendorConnected(false, 'werun', 'werun')).toBe(false)
  })

  // HC-1（2026-11-18）：Health Connect 来源映射。缺此映射时 HC 连接态会写成
  // 「有 connected、无 vendor」→ isVendorConnected 命中「旧数据回退布尔」→ WX-4 串台复发。
  it('HC-1 healthVendorToDb 映射 health_connect → health_connect（消除串台复发陷阱）', () => {
    expect(healthVendorToDb('health_connect')).toBe('health_connect')
  })

  it('HC-1 health_connect 来源在微信运动端不算已连接（杜绝串台）', () => {
    expect(isVendorConnected(true, 'health_connect', 'werun')).toBe(false)
  })

  // ── HC-1 前端形状（2026-11-18）：第三适配器与门面分派，与 iOS 侧同构 ──

  it('HC-1 适配器接口三方法全可选（旧插件无方法 → 零回归）', () => {
    const src = stripComments(read('src/lib/health/connect.ts'))
    expect(/healthConnectStatus\?:\s*\(\)\s*=>\s*Promise<\{\s*available:\s*boolean/.test(src) &&
      /requestHealthConnectAuthorization\?:\s*\(\)\s*=>\s*Promise</.test(src) &&
      /fetchHealthConnectToday\?:\s*\(\)\s*=>\s*Promise</.test(src)).toBe(true)
  })

  it('HC-1 可用性走「异步 probe + 模块级缓存」，同步读缓存（跨进程查询不打满热路径）', () => {
    const src = stripComments(read('src/lib/health/connect.ts'))
    expect(/let availabilityCache: boolean \| null = null/.test(src) &&
      /export async function probeHealthConnectAvailability\(force = false\): Promise<boolean>/.test(src) &&
      /if \(availabilityCache !== null && !force\) return availabilityCache/.test(src) &&
      /export function isHealthConnectAvailable\(\): boolean \{\s*return isAndroid\(\) && availabilityCache === true/.test(src)).toBe(true)
  })

  it('HC-1 门面 Android 分派 Health Connect 优先于厂商 SDK', () => {
    const body = fnBody(stripComments(read('src/lib/health/index.ts')), 'getHealthVendor')
    expect(/if \(isHealthConnectAvailable\(\)\) return HEALTH_CONNECT_INFO\s*\n\s*if \(healthConnectInstallOffered\(\)\) return HEALTH_CONNECT_INSTALL_INFO\s*\n\s*return detectHealthVendor\(\)/.test(body)).toBe(true)
  })

  it('HC-1 连接/同步/已连接判定在取 vendor 前先 await probe（消除缓存未热的时序误判）', () => {
    const src = stripComments(read('src/lib/health/index.ts'))
    const fns = ['connectHealth', 'syncFromHealth', 'isHealthConnected'].map((n) => fnBody(src, n))
    expect(fns.every((b) => b.includes('await probeHealthConnectAvailability()'))).toBe(true)
  })

  it('HC-1 连接成功写 health_vendor: health_connect（来源落库，防 WX-4 串台）', () => {
    const body = fnBody(stripComments(read('src/lib/health/index.ts')), 'connectHealth')
    expect(/health_vendor:\s*'health_connect'/.test(body)).toBe(true)
  })

  it('HC-1 两端健康页挂载时 probe 并以 hcReady 触发 useMemo 重算（UI 入口时序）', () => {
    const pages = ['src/pages/Dashboard.tsx', 'src/pages/ProfileScreen.tsx'].map((p) => stripComments(read(p)))
    expect(pages.every((x) =>
      /probeHealthConnectAvailability\(true\)/.test(x) &&
      x.includes('const healthVendor = useMemo(() => getHealthVendor(), [hcEpoch])'))).toBe(true)
  })

  it('HC-1 mini 端不引入 Health Connect 适配器（小程序无 HC，形状钉死）', () => {
    // ⚠️ 词边界：health_connected（已连接布尔列）含 health_connect 前缀，须排除
    expect(MINI_PROFILE().includes('probeHealthConnectAvailability') ||
      /\bhealth_connect\b(?!ed)/.test(MINI_HEALTH_WX())).toBe(false)
  })

  // ── HC-3 读数挂起兜底（2026-11-18 小米 15 Ultra 实测「连上但一直没反应」）──
  //
  // 根因两条，缺一不可：
  //  ① `aggregate()` 是跨进程 suspend 调用，厂商 ROM 上可能**永不返回**。原生侧的
  //     CoroutineExceptionHandler 只能兜「抛异常」，兜不住「一直挂起」→ Promise
  //     不 settle → syncFromHealth() 不返回 → UI 永停在「正在读取」。
  //  ② UI 只用 `!hasHealthData` 判「还在读取中」，但「读完且今天真是 0 步 / 超时
  //     降级」**同样**满足该条件 → 文案永驻不消失。
  // 两条都修完，用户才可能看到「读数结论」而不是无限转圈。

  it('HC-3 读数跨进程调用必须套硬超时（挂起不返回时如实降级，绝不用假数据填空）', () => {
    const src = stripComments(read('src/lib/health/connect.ts'))
    expect(
      /const HC_FETCH_TIMEOUT_MS = 8_000/.test(src) &&
        /function withTimeout<T>\(p: Promise<T>, ms: number, onTimeout: \(\) => T\): Promise<T>/.test(src) &&
        fnBody(src, 'fetchHealthConnectToday').includes('withTimeout(plugin.fetchHealthConnectToday(), HC_FETCH_TIMEOUT_MS'),
      'aggregate() 挂起不返回 → Promise 永不 settle → UI 永停「正在读取」',
    ).toBe(true)
  })

  it('HC-3 超时降级为 error 而非「0 步」（零假功能：挂起不等于今天没运动）', () => {
    const body = fnBody(stripComments(read('src/lib/health/connect.ts')), 'fetchHealthConnectToday')
    expect(
      /status: 'error'/.test(body) && /数据超时/.test(body) && !/status: 'ok'/.test(body),
      '超时伪装成 0 步 → 用户以为自己没运动，且永远看不出读数其实失败了',
    ).toBe(true)
  })

  it('HC-3 withTimeout 不用 Promise.race（race 会让迟到的 rejection 逃逸成 unhandledrejection）', () => {
    // 🔴 这条**不能用 fnBody**：withTimeout 是泛型声明 `function withTimeout<T>(…)`，
    //    fnBody 的正则要求名字后紧跟 `(` → 匹配不到，返回空串 → 断言假红。
    //    改为全文件断言，且「不含 Promise.race」在全文口径下反而更严（整份适配器都不许用）。
    const src = stripComments(read('src/lib/health/connect.ts'))
    expect(
      !src.includes('Promise.race') &&
        /function withTimeout<T>\(p: Promise<T>, ms: number, onTimeout: \(\) => T\): Promise<T> \{[\s\S]*?let settled = false[\s\S]*?p\.then\(/.test(src),
      'race 超时后不消费 p 的迟到 rejection → WebView 报 unhandledrejection',
    ).toBe(true)
  })

  it('HC-3 probe 超时不写缓存（一次系统卡顿不得把 HC 永久判死，下次仍可重探）', () => {
    const body = fnBody(stripComments(read('src/lib/health/connect.ts')), 'probeHealthConnectAvailability')
    expect(
      /withTimeout<HealthConnectProbeResult>\(/.test(body) &&
        /if \(res\?\.timedOut === true\) return false/.test(body),
      'probe 超时后缓存 false → 用户重开 App 也永远看不到 HC 入口',
    ).toBe(true)
  })

  it('HC-3 UI 必须区分「读取进行中」与「读取已结束但无数据」（healthSyncSettled）', () => {
    const src = stripComments(read('src/pages/Dashboard.tsx'))
    expect(
      /const \[healthSyncSettled, setHealthSyncSettled\] = useState\(false\)/.test(src) &&
        /healthConnectable && healthConnected && !hasHealthData && \(\s*<div[\s\S]{0,300}healthSyncSettled \?/.test(src),
      '只用 !hasHealthData 判「正在读取」→「今天真 0 步」与「超时降级」也永显正在读取',
    ).toBe(true)
  })

  it('HC-3 三条落状态路径（轮询 / 手动连接 / 重新读取）共用同一纯函数，规则不得各写一份', () => {
    const src = stripComments(read('src/pages/Dashboard.tsx'))
    const sites = [
      fnBody(src, 'applySync'),
      fnBody(src, 'handleConnectHealth'),
      fnBody(src, 'handleRefreshHealth'),
    ]
    expect(
      sites.every((b) => b.length > 0 && b.includes('healthSyncView(data, healthVendor.label, isHealthConnectVendor)') &&
        b.includes('setHealthSyncSettled(true)')),
      '三路各写一份 if/else 必然漂 → 出现「轮询说空、手动连接说正在读取」的自相矛盾',
    ).toBe(true)
  })

  it('HC-3 读数已有结论后不得再声称「正在读取」（顶栏文案受 settled 约束）', () => {
    const src = stripComments(read('src/pages/Dashboard.tsx'))
    expect(
      /healthSyncSettled \? \(\s*<span style=\{\{ color: 'var\(--ink-3\)', fontSize: 13 \}\}>今日 <b>0<\/b> 步<\/span>\s*\) : \(\s*<span style=\{\{ color: 'var\(--ink-3\)', fontSize: 13 \}\}>正在同步步数…<\/span>\s*\)/.test(src),
      '顶栏「正在同步步数…」永驻 → 与卡片文案一起构成「连接成功但一直没反应」',
    ).toBe(true)
  })

  it('HC-3 empty 状态必须有可见说明（今天真 0 步 ≠ 功能坏了，静默会让用户误判）', () => {
    // 🔴 同样不能用 fnBody：healthSyncView 的返回类型是**对象字面量类型**
    //    `): { steps: number; … }`，fnBody 的「跳过泛型尖括号」启发式会把类型体的 `{`
    //    当函数体开头 → 取到的 body 是类型而非实现 → 断言假红。
    //    故按「函数名之后的一段实现」定位，避开该 helper 的盲区（不改 helper：
    //    它被大量既有断言依赖，为两条新断言改共享工具的风险远大于收益）。
    const src = stripComments(read('src/pages/Dashboard.tsx'))
    const at = src.indexOf('function healthSyncView(')
    const body = at >= 0 ? src.slice(at, at + 1200) : ''
    expect(
      body.length > 0 &&
        /data\.status === 'empty'\s*\?\s*healthStatusHint\(data\.status, vendorLabel, isHealthConnectVendor\)\s*:\s*''/.test(body) &&
        /writeValues: true/.test(body) && /writeValues: false/.test(body),
      'empty 静默 → 用户看到步数 0 且无任何提示，以为同步坏了',
    ).toBe(true)
  })

  it('HC-3 读数失败/无数据时必须给「重新读取」出口（不能让用户只能杀进程重开）', () => {
    const src = stripComments(read('src/pages/Dashboard.tsx'))
    expect(
      /async function handleRefreshHealth\(\)/.test(src) &&
        /onClick=\{\(\) => void handleRefreshHealth\(\)\}/.test(src) &&
        /重新读取/.test(src),
      '无重试出口 → 用户体感「功能坏了」，只能杀进程重开 App',
    ).toBe(true)
  })

  it('HC-3 HC 的 empty 文案必须点明「中转层需数据源先写入」（否则用户只会干等）', () => {
    const body = fnBody(stripComments(read('src/lib/health/index.ts')), 'healthStatusHint')
    // 📌 2026-12-22 结构变更：原先是 `return isHealthConnect ? <HC文案> : <非HC文案>`
    //   三元；为满足 Guideline 2.3.10（HC 文案含安卓专名，必须从 iOS 二进制消除）
    //   改成了**构建期门控的 if + return**：
    //     case 'empty':
    //       if (__TARGET_PLATFORM__ !== 'ios' && isHealthConnect) { return `<HC 文案>` }
    //       return `<非 HC 文案>`
    //   故断言随之改钉「empty 分支内、构建期门控之后返回 HC 文案且点明中转层」。
    //   🔴 不得放宽成「全文出现『中转层』即可」——那会让门控被删掉（HC 文案回到
    //   iOS 包）却仍然绿，护栏失去侦测力。
    expect(
      /case 'empty':\s*if \(__TARGET_PLATFORM__ !== 'ios' && isHealthConnect\) \{\s*return `[^`]{0,400}?中转层/.test(body),
      'HC 只是中转层：只说「今天还没有数据」→ 用户不知道要去开数据源共享，永远等不到步数',
    ).toBe(true)
  })

  // ── 🔴 2026-12-22 · Guideline 2.3.10：安卓侧健康文案必须**构建期**消除，不是运行时隐藏 ──
  //
  // Apple 第三次拒审原文：*"Revise the app's binary to remove Android references."*
  // 关键词是 **binary**：`if (isAndroid())` 之类的运行时判断只让界面不显示，
  // 字符串常量照样打进 bundle，产物级静态扫描命中即拒（已因此被拒三次）。
  //
  // 只有构建期常量 `__TARGET_PLATFORM__ === 'ios'` 能让 terser 把整个分支
  // **连同其中的字符串**折叠掉。故本组断言钉的是「每处安卓侧文案都必须处在
  // 构建期门控之内」，而不是「文案存在」。
  //
  // 🔴 写法纪律（src/globals.d.ts）：必须**直接**与字面量比较。
  //   `const p = __TARGET_PLATFORM__; if (p === 'ios')` 会让折叠失效 →
  //   护栏断言里刻意写死「直接与字面量比较」的形态，间接变量写法会变红。
  describe('护栏 30 · 2.3.10 安卓侧健康文案必须构建期消除（不是运行时隐藏）', () => {
    const HEALTH_INDEX = stripComments(read('src/lib/health/index.ts'))
    const BRAND = stripComments(read('src/lib/health/brand.ts'))
    const CONNECT = stripComments(read('src/lib/health/connect.ts'))
    const DASH = stripComments(read('src/pages/Dashboard.tsx'))
    const PROFILE = stripComments(read('src/pages/ProfileScreen.tsx'))

    /**
     * 提取所有「构建期平台门控块」的**块体**（大括号配对，含嵌套）。
     *
     * 🔴 为什么不用「文案前 N 字符内是否出现门控」的窗口启发式：
     *   那种写法会被「门控写在文件前面某处、文案裸露在后面」蒙过去（假绿），
     *   也会因文案距门控超过 N 字符而误报（假红）—— 首版实测两种都踩到了。
     *   大括号配对是**结构性**判定：文案要么在门控块内，要么不在，没有模糊地带。
     *
     * 支持两种门控形态（都算 iOS 构建期可折叠）：
     *   · `if (__TARGET_PLATFORM__ !== 'ios' …) { … }`      → 安卓侧代码块
     *   · `if (__TARGET_PLATFORM__ === 'ios') { return … }` → iOS 提前返回，其后是安卓侧代码
     * 后者取其**门控点之后的全部函数体**作为受保护范围（提前返回语义）。
     */
    function platformGatedRegions(src: string): string[] {
      const regions: string[] = []
      const GATE = /__TARGET_PLATFORM__ (===|!==) 'ios'/g
      const marks: { index: number; op: string }[] = []
      let m: RegExpExecArray | null
      while ((m = GATE.exec(src)) !== null) marks.push({ index: m.index, op: m[1] })

      for (let k = 0; k < marks.length; k++) {
        const { index, op } = marks[k]
        const nextGate = k + 1 < marks.length ? marks[k + 1].index : src.length
        const before = src.slice(Math.max(0, index - 8), index)

        if (op === '===' && /\breturn\b/.test(src.slice(index, nextGate).slice(0, 120))) {
          // iOS 提前返回：门控点到函数末尾都属受保护区（安卓侧代码写在其后）
          regions.push(src.slice(index))
          continue
        }
        if (/if \($/.test(before)) {
          // 块形态 `if (__TARGET_PLATFORM__ !== 'ios' …) { … }` → 大括号配对取块体
          const open = src.indexOf('{', index)
          if (open >= 0 && open < nextGate + 200) {
            let d = 0
            for (let j = open; j < src.length; j++) {
              if (src[j] === '{') d++
              else if (src[j] === '}') { d--; if (d === 0) { regions.push(src.slice(index, j + 1)); break } }
            }
            continue
          }
        }
        // 表达式形态：JSX 三元 / 逻辑与，例如
        //   `__TARGET_PLATFORM__ !== 'ios' && cond ? '安装健康连接' : …`
        // 取「门控点 → 下一个门控点」为受保护区。
        // 🔴 为何不做 brace 匹配：门控本身处在嵌套三元里，其后最近的 `{` 往往属于
        //   无关的模板字面量 `${healthVendor.label}` 或 style 对象 → 会取到错误区域
        //   （首版实测假红）。以「下一个门控」为界既能覆盖三元，又不会跨到别的门控。
        regions.push(src.slice(index, nextGate))
      }
      return regions
    }

    /** 断言「含安卓专名的文案必须落在某个构建期门控区域内」。 */
    function isPlatformGated(src: string, text: string): boolean {
      const at = src.indexOf(text)
      if (at < 0) return false
      return platformGatedRegions(src).some((r) => r.includes(text))
    }

    it('brand.ts 的安卓厂商识别块整块处于构建期门控内（正则与 tip 一起被折叠）', () => {
      expect(
        /if \(__TARGET_PLATFORM__ !== 'ios' && isNative\(\)\) \{/.test(BRAND),
        'brand.ts 的安卓识别块没有构建期门 → 华为/小米/OPPO 正则与 tip 字符串会进 iOS 包',
      ).toBe(true)
      // 门控必须包住**全部**厂商分支：最后一个安卓分支的 vendor 值也要在门控块内
      expect(isPlatformGated(BRAND, 'vendor: \'android-other\''), 'brand.ts 的安卓分支未被门控块包住').toBe(true)
      expect(isPlatformGated(BRAND, 'Google Play 服务'), 'brand.ts 的华为 tip 未被门控块包住').toBe(true)
      expect(isPlatformGated(BRAND, 'OPPO 健康 App'), 'brand.ts 的 OPPO tip 未被门控块包住').toBe(true)
      // 🔴 反向断言：不得退回「只靠 isNative()」的旧写法（那是运行时判断，字符串照留）
      expect(
        /^\s*if \(isNative\(\)\) \{/m.test(BRAND),
        'brand.ts 又出现了裸 `if (isNative())` → 安卓文案会重新进 iOS 二进制',
      ).toBe(false)
    })

    it('index.ts 的 HC 展示常量按平台取值（iOS 侧 tip 为空串）', () => {
      for (const name of ['HEALTH_CONNECT_INFO', 'HEALTH_CONNECT_INSTALL_INFO']) {
        const decl = new RegExp(
          `const ${name}: HealthVendorInfo = __TARGET_PLATFORM__ === 'ios'\\s*\\?\\s*\\{ vendor: 'health_connect', label: '', canSync: false, tip: '' \\}`,
        )
        expect(
          decl.test(HEALTH_INDEX),
          `${name} 没有按平台分叉 → 「健康连接（Health Connect）」文案会进 iOS 包`,
        ).toBe(true)
      }
    })

    it('index.ts 每处含安卓专名的文案都处于构建期门控内', () => {
      const ANDROID_ONLY_TEXTS = [
        '请到应用商店安装「健康连接',
        '已打开「健康连接」的安装页',
        '已连接系统健康（Health Connect）',
        '当前设备不支持 Health Connect',
        '请打开「Health Connect」应用',
        '只是中转层，需要数据源先写入',
        '授权页已打开，但没有允许读取步数或活动能量',
      ]
      const naked = ANDROID_ONLY_TEXTS.filter((t) => !isPlatformGated(HEALTH_INDEX, t))
      expect(
        naked,
        `这些安卓侧文案未被构建期门控块包住 → 会留在 iOS 二进制里：${naked.join(' | ')}`,
      ).toEqual([])
    })

    it('index.ts 的安卓通道分支（HC / 厂商 SDK）都带构建期门', () => {
      expect(
        /if \(__TARGET_PLATFORM__ !== 'ios' && v\.vendor === 'health_connect'\)/.test(HEALTH_INDEX) &&
          /if \(__TARGET_PLATFORM__ !== 'ios' && \(v\.vendor === 'huawei' \|\| v\.vendor === 'xiaomi'\)\)/.test(HEALTH_INDEX) &&
          /if \(__TARGET_PLATFORM__ !== 'ios' && isAndroid\(\)\) \{\s*await probeHealthConnectAvailability\(\)/.test(HEALTH_INDEX),
        'syncFromHealth / fetchSmartDeviceReadings 的安卓分支缺构建期门 → 调用点仍会进 iOS 包',
      ).toBe(true)
    })

    it('connect.ts 每个访问原生桥的函数体首行都是构建期短路（桥属性名无法混淆，只能靠死代码消除）', () => {
      // 🔴 为什么这条是**结构性**的：terser 会混淆模块内函数名（实测
      //   isHealthConnectAvailable 在 iOS 产物里已消失），但**绝不改对象属性名**——
      //   那是与原生插件（Swift/Kotlin @PluginMethod 名）的调用契约。
      //   而扫描器的 `Health\s*Connect` 中 `\s*` 匹配零空白 → `plugin.healthConnectStatus`
      //   这类驼峰属性名**同样命中**。故唯一出路是：函数体第一行构建期 return，
      //   使其后所有属性访问成为不可达代码被 terser 整块删除。
      // 📌 fnBody 返回值**含开头的 `{`**，故用 slice(1) 后再 trim 才是「函数体首条语句」。
      const BRIDGE_FNS = [
        'probeHealthConnectAvailability',
        'openHealthConnect',
        'requestHealthConnectAuthorization',
        'fetchHealthConnectDevices',
        'fetchHealthConnectToday',
      ]
      const missing = BRIDGE_FNS.filter((fn) => {
        const body = fnBody(CONNECT, fn).slice(1).trim()
        return !/^if \(__TARGET_PLATFORM__ === 'ios'\) return /.test(body)
      })
      expect(
        missing,
        `这些函数没有在函数体首行做构建期短路 → 桥属性名会留在 iOS 产物里：${missing.join(', ')}`,
      ).toEqual([])
    })

    it('connect.ts 内不得残留未被短路保护的桥属性访问', () => {
      // 兜底：即使将来新增函数忘了加短路，只要桥属性名出现在门控区之外就红。
      const BRIDGE_PROPS = ['healthConnectStatus', 'openHealthConnect', 'requestHealthConnectAuthorization', 'fetchHealthConnectToday', 'fetchHealthDevices']
      const naked = BRIDGE_PROPS.filter((p) => {
        const asProp = `plugin.${p}`
        return CONNECT.includes(asProp) && !isPlatformGated(CONNECT, asProp)
      })
      expect(
        naked,
        `这些原生桥属性访问不在构建期短路之后 → 属性名会进 iOS 产物：${naked.join(', ')}`,
      ).toEqual([])
    })

    it('Dashboard / ProfileScreen 的「健康连接」入口与按钮文案都带构建期门', () => {
      expect(
        /__TARGET_PLATFORM__ !== 'ios' && isHealthConnectVendor && isHealthConnectAvailable\(\)/.test(DASH),
        'Dashboard 的「打开健康连接」按钮缺构建期门 → 文案会进 iOS 包',
      ).toBe(true)
      expect(
        /__TARGET_PLATFORM__ !== 'ios' && healthVendor\.vendor === 'health_connect' && isHealthConnectAvailable\(\)/.test(PROFILE),
        'ProfileScreen 的「打开健康连接，核对步数共享」入口缺构建期门',
      ).toBe(true)
      expect(
        /__TARGET_PLATFORM__ !== 'ios' && healthConnectInstallOffered\(\)\s*\?\s*'安装健康连接'/.test(DASH) &&
          /__TARGET_PLATFORM__ !== 'ios' && healthConnectInstallOffered\(\) \? '安装健康连接'/.test(PROFILE),
        '「安装健康连接」按钮文案缺构建期门（两端都要）',
      ).toBe(true)
      // 反向：门控之外不得再出现「健康连接」字样（防有人在别处新写一句）
      expect(
        isPlatformGated(DASH, '安装健康连接'),
        'Dashboard 的「安装健康连接」不在构建期门控块内',
      ).toBe(true)
      expect(
        isPlatformGated(DASH, '>打开健康连接<') || isPlatformGated(DASH, '打开健康连接'),
        'Dashboard 的「打开健康连接」不在构建期门控块内',
      ).toBe(true)
      expect(isPlatformGated(PROFILE, '打开健康连接，核对步数共享'), 'ProfileScreen 的入口文案不在门控块内').toBe(true)
      expect(isPlatformGated(PROFILE, '安装健康连接'), 'ProfileScreen 的按钮文案不在门控块内').toBe(true)
    })

    it('ProfileScreen 的厂商排查文案（Health Connect / Google Play）整段处于构建期门内', () => {
      expect(
        /if \(__TARGET_PLATFORM__ === 'ios'\) \{\s*return '步数一直为 0？到 iOS/.test(PROFILE),
        'healthHint 没有 iOS 提前返回 → huawei/xiaomi/health_connect 三条文案会进 iOS 包',
      ).toBe(true)
      expect(
        isPlatformGated(PROFILE, '没有 Health Connect（该系统组件依赖 Google Play 服务）'),
        'ProfileScreen 的厂商排查文案未被构建期门控包住',
      ).toBe(true)
      expect(
        isPlatformGated(PROFILE, '系统「健康连接（Health Connect）」> 应用权限'),
        'ProfileScreen 的 HC 排查文案未被构建期门控包住',
      ).toBe(true)
    })

    it('🔴 禁止用间接变量绕过折叠（const p = __TARGET_PLATFORM__ 会让 terser 失效）', () => {
      // 纪律来源 src/globals.d.ts：必须**直接**与字面量比较。
      // 间接写法在源码里看似等价，产物里安卓文案会全部回来——这是最隐蔽的回归路径，
      // 故五处相关文件一律禁止出现该形态。
      const files = {
        'src/lib/health/brand.ts': BRAND,
        'src/lib/health/index.ts': HEALTH_INDEX,
        'src/lib/health/connect.ts': CONNECT,
        'src/pages/Dashboard.tsx': DASH,
        'src/pages/ProfileScreen.tsx': PROFILE,
      }
      const bad = Object.entries(files)
        .filter(([, src]) => /(?:const|let|var)\s+\w+\s*=\s*__TARGET_PLATFORM__\s*[;\n]/.test(src))
        .map(([p]) => p)
      expect(
        bad,
        `这些文件把 __TARGET_PLATFORM__ 先赋值给变量 → terser 无法折叠，安卓文案会回到产物：${bad.join(', ')}`,
      ).toEqual([])
    })
  })

  // ── HC-3 原生侧：分段超时（真机排查线索的唯一来源）──

  it('HC-3 原生 aggregate / 权限查询必须分段超时（挂起时给出卡在哪个阶段）', () => {
    const src = read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/HealthConnectReader.kt')
    expect(
      /private const val CALL_TIMEOUT_MS = 6_000L/.test(src) &&
        /private suspend fun <T> withStageTimeout\(stage: String, block: suspend \(\) -> T\): T = try \{\s*withTimeout\(CALL_TIMEOUT_MS\) \{ block\(\) \}/.test(src) &&
        /withStageTimeout\("permission_query"\)/.test(src) &&
        /withStageTimeout\("aggregate"\)/.test(src) &&
        /withStageTimeout\("probe_permission_query"\)/.test(src),
      '跨进程调用无超时 → 协程泄漏 + 前端 Promise 永不 settle（且查不出卡在哪一步）',
    ).toBe(true)
  })

  it('HC-3 原生超时必须转自定义异常（TimeoutCancellationException 是 CancellationException 子类，宽泛 catch 会吞掉）', () => {
    const src = read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/HealthConnectReader.kt')
    expect(
      /catch \(e: TimeoutCancellationException\) \{\s*throw HcTimeoutException\(stage\)/.test(src) &&
        /catch \(e: HcTimeoutException\) \{[\s\S]{0,400}?out\["status"\] = "error"[\s\S]{0,200}?reason"\] = "timeout:\$\{e\.stage\}"/.test(src),
      '不转自定义异常 → 超时被当成普通取消/异常吞掉，前端拿不到「卡在哪个阶段」',
    ).toBe(true)
  })

  it('HC-3 原生超时上报 status=error 而非「0 步」（与前端零假功能口径一致）', () => {
    // 🔴 必须从 `fun fetchToday` 起定位：文件里有**两处** catch (e: HcTimeoutException)
    //    （probe 的在前、fetchToday 的在后），直接 indexOf 会取到 probe 那处 →
    //    断言打到错的代码块（本轮实测假红，已修正）。
    const src = read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/HealthConnectReader.kt')
    const from = src.indexOf('fun fetchToday(')
    const at = src.indexOf('catch (e: HcTimeoutException)', from)
    const seg = at >= 0 ? src.slice(at, at + 600) : ''
    expect(
      from > 0 && seg.length > 0 &&
        seg.includes('out["status"] = "error"') &&
        seg.includes('读数超时'),
      '超时若落到默认 steps=0 → 用户看到「今天 0 步」，永远看不出是读数挂了',
    ).toBe(true)
  })

  it('HC-3 probe 超时不得把 HC 判成不可用（SDK 已确认可用，只是权限查询卡住）', () => {
    // 🔴 按代码形态断言，不断言注释文字：probe 的 HcTimeoutException 分支只写 reason，
    //    **不得**写 available=false（那会让 UI 连「连接系统健康」按钮都不显示）。
    const src = read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/HealthConnectReader.kt')
    const at = src.indexOf('catch (e: HcTimeoutException) {', src.indexOf('fun checkAvailability'))
    const seg = at >= 0 ? src.slice(at, src.indexOf('} catch', at + 10)) : ''
    expect(
      seg.length > 0 &&
        /out\["reason"\] = "timeout:\$\{e\.stage\}"/.test(seg) &&
        !seg.includes('out["available"] = false'),
      'probe 超时写 available=false → 用户连「连接系统健康」按钮都看不到，比读数挂起更难排查',
    ).toBe(true)
  })

  it('HC-3 原生分段超时（6s）必须短于前端硬超时（8s），让带阶段的结论先返回', () => {
    const native = read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/HealthConnectReader.kt')
    const fe = stripComments(read('src/lib/health/connect.ts'))
    const n = /private const val CALL_TIMEOUT_MS = (\d+)_000L/.exec(native)
    const f = /const HC_FETCH_TIMEOUT_MS = (\d+)_000/.exec(fe)
    expect(
      n !== null && f !== null && Number(n[1]) < Number(f[1]),
      '前端先超时 → 只能给「读数超时」这种无阶段信息的笼统结论，真机排查失去线索',
    ).toBe(true)
  })

  // ── HW-1 华为机型「点连接没反应」（2026-11-18 华为 P40 实测）──
  //
  // 根因四层，缺一不可（任一层单独修都不能解决用户看到的现象）：
  //  ① Health Connect 在华为上**根本不可用**：需 Google Play services，华为无 GMS；
  //     且华为运动健康不向 HC 写数据（HMS/GMS 生态隔离）。
  //  ② 厂商 Health Kit 恒 not_ready（资质未获批），但 `canSync: true` → 按钮显示「连接」
  //     = 点了必然失败的假按钮（违反铁律 #13）；而 `isAndroidVendorHealthAvailable()`
  //     只检查「插件在不在」，不检查「厂商通道通不通」，所以挡不住。
  //  ③ 反馈不可见：`.notice` 基类无 background/color，裸用渲染成与卡片同底色的透明小字，
  //     插在一条语义雷同的常驻说明上方 → 用户看不出任何变化。
  //  ④ Dashboard 的连接按钮完全不看 canSync，恒显示「连接{label}」，与 ProfileScreen 口径不一致。

  it('HW-1 华为 canSync 必须为 false（厂商通道恒 not_ready，标 true 就是假连接按钮）', () => {
    const src = stripComments(read('src/lib/health/brand.ts'))
    // 取 huawei 分支体：从 vendor: 'huawei' 到该分支结束的 tip 行
    const seg = src.slice(src.indexOf("vendor: 'huawei'"), src.indexOf("if (/HONOR/i.test(ua))"))
    expect(seg.length > 0, '定位华为分支失败').toBe(true)
    expect(/canSync:\s*false/.test(seg), '华为标 canSync:true → 按钮显示「连接」但永远连不上').toBe(true)
    expect(/canSync:\s*true/.test(seg)).toBe(false)
  })

  it('HW-1 华为分支文案不得出现厂商品牌字样（华为将其列为资质申请驳回理由）', () => {
    const src = stripComments(read('src/lib/health/brand.ts'))
    const seg = src.slice(src.indexOf("vendor: 'huawei'"), src.indexOf("if (/HONOR/i.test(ua))"))
    // 🔴 只查**用户可见文案**（label / tip 的字符串字面量），不查整段：
    //   整段里必然含 `vendor: 'huawei'` 这个内部路由枚举值 —— 它是分派依据、必须保留，
    //   与「在入口/提示消息中显示品牌名」不是一回事（直接对整段断言是假红）。
    const visible = userFacingText(seg)
    expect(visible.length > 0, '未提取到 label/tip 文案，断言形同虚设').toBe(true)
    // 🔴 Incorrect Brand Icon Usage：「入口或提示消息中出现 Huawei / 华为运动健康 等字样」
    expect(/华为|HUAWEI|Huawei/i.test(visible), `用户可见文案含品牌字样: ${visible}`).toBe(false)
  })

  it('HW-1 小米厂商分支 canSync 同样为 false，且文案不含品牌字样（与华为同口径）', () => {
    const src = stripComments(read('src/lib/health/brand.ts'))
    const seg = src.slice(src.indexOf("vendor: 'xiaomi'"), src.indexOf("if (/vivo/i.test(ua))"))
    expect(seg.length > 0, '定位小米分支失败').toBe(true)
    expect(/canSync:\s*false/.test(seg)).toBe(true)
    const visible = userFacingText(seg)
    expect(visible.length > 0, '未提取到 label/tip 文案').toBe(true)
    expect(/小米|Xiaomi|Redmi|MIUI|HyperOS/i.test(visible), `用户可见文案含品牌字样: ${visible}`).toBe(false)
  })

  it('HW-1 荣耀（HONOR）不得被识别为华为（已独立厂商、带 GMS，误标会被华为文案连坐）', () => {
    const src = stripComments(read('src/lib/health/brand.ts'))
    // 🔴 华为分支的正则里不得再含 HONOR；且必须存在独立的 HONOR 分支
    const hwRe = /if \(\/([^/]*HUAWEI[^/]*)\/i\.test\(ua\)\)/.exec(src)
    expect(hwRe !== null, '定位华为 UA 正则失败').toBe(true)
    expect(/HONOR/i.test(hwRe![1]), 'HONOR 仍在华为正则里 → 荣耀机型被误标为华为').toBe(false)
    expect(/if \(\/HONOR\/i\.test\(ua\)\)/.test(src), '缺少独立的 HONOR 分支').toBe(true)
  })

  it('HW-1 connectHealth 在 canSync=false 时不得调原生授权（零假功能：不假装尝试连接）', () => {
    const src = stripComments(read('src/lib/health/index.ts'))
    const seg = src.slice(
      src.indexOf("if (v.vendor === 'huawei' || v.vendor === 'xiaomi')"),
      src.indexOf("if (v.vendor === 'wechat-miniprogram')"),
    )
    expect(seg.length > 0, '定位厂商分支失败').toBe(true)
    // 拦截必须在 isAndroidVendorHealthAvailable() 之前，否则那个函数返回 true 会绕过
    const guardAt = seg.indexOf('if (!v.canSync)')
    const bridgeAt = seg.indexOf('isAndroidVendorHealthAvailable()')
    expect(guardAt >= 0, '缺少 canSync 拦截 → 会一路走到恒 not_ready 的原生授权').toBe(true)
    expect(bridgeAt >= 0 && guardAt < bridgeAt, 'canSync 拦截必须在插件可用性检查之前').toBe(true)
  })

  it('HW-1 Dashboard 连接按钮文案必须受 canSync 约束（与 ProfileScreen 口径一致）', () => {
    const src = stripComments(read('src/pages/Dashboard.tsx'))
    // 🔴 原先恒为 `连接${healthVendor.label}`，不看 canSync → 华为上是点了必然失败的假按钮
    expect(/healthVendor\.canSync/.test(src), 'Dashboard 未读 canSync → 不可连机型仍显示「连接」').toBe(true)
    expect(/连接\$\{healthVendor\.label\}/.test(src)).toBe(true) // 可连时仍是原文案（零回归）
  })

  it('HW-1 两端点击反馈都必须带可见修饰类（裸 .notice 无底色 = 用户看不出变化）', () => {
    // 🔴 这是「点了没反应」的直接技术原因，两端都踩过
    expect(
      [read('src/pages/Dashboard.tsx'), read('src/pages/ProfileScreen.tsx')].every((x) =>
        /className="notice warn"[^>]*>\{healthTip\}/.test(x),
      ),
      'healthTip 用了裸 className="notice" → 渲染成透明小字',
    ).toBe(true)
  })

  it('HW-1 .notice 基类必须自带可见底色与文字色（防止任何裸用法再次隐形）', () => {
    const css = read('src/styles.css')
    const seg = css.slice(css.indexOf('.notice {'), css.indexOf('.notice.err'))
    expect(seg.length > 0, '定位 .notice 基类失败').toBe(true)
    expect(/background:\s*var\(--/.test(seg), '基类无 background → 裸用与卡片同底色').toBe(true)
    expect(/color:\s*var\(--/.test(seg), '基类无 color → 文字色不可控').toBe(true)
  })

  it('HW-1 原生授权 Intent 必须异步构造（@PluginMethod 在主线程，同步阻塞 = ANR）', () => {
    const kt = read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/HealthConnectReader.kt')
    const java = read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/DbeeHealthPlugin.java')
    expect(/fun createPermissionIntentAsync\(/.test(kt), '缺少异步版构造入口').toBe(true)
    // 异步版内部必须走超时保护的 sdkStatus/client（阻塞调用不得裸调）
    const asyncSeg = kt.slice(kt.indexOf('fun createPermissionIntentAsync('))
    expect(/sdkStatusWithTimeout\(/.test(asyncSeg) && /clientWithTimeout\(/.test(asyncSeg)).toBe(true)
    // Java 侧必须调异步版，且不得再同步调阻塞版
    expect(/createPermissionIntentAsync\(/.test(java)).toBe(true)
    expect(/Intent intent = HealthConnectReader\.createPermissionIntent\(/.test(java), 'Java 侧仍在主线程同步构造 Intent → ANR').toBe(false)
  })

  it('HW-1 原生 sdkStatus / client 必须有超时保护版，且 fetchToday 内不得裸调', () => {
    const kt = read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/HealthConnectReader.kt')
    expect(/private suspend fun sdkStatusWithTimeout\(/.test(kt)).toBe(true)
    expect(/private suspend fun clientWithTimeout\(/.test(kt)).toBe(true)
    // 🔴 fetchToday 里原先 `val status = sdkStatus(app)` 在 try **之外**：挂起时既不抛异常
    //   也不走 catch → callback 永不触发 → 前端永驻「正在读取」（HC-3 的遗漏项）
    const seg = kt.slice(kt.indexOf('fun fetchToday('))
    expect(/sdkStatusWithTimeout\("sdk_status"/.test(seg), 'fetchToday 仍裸调 sdkStatus').toBe(true)
    expect(/clientWithTimeout\("client_create"/.test(seg), 'fetchToday 仍裸调 client').toBe(true)
  })

  // 文件落地断言（实现前应为红）
  it('WX-4 存在 0053 迁移文件（0052 已占用，编号顺延）', () => {
    expect(existsSync(join(ROOT, 'db/migrations/0053-health-vendor.sql'))).toBe(true)
  })

  it('WX-4 迁移加 health_vendor 列', () => {
    expect(readMaybe('db/migrations/0053-health-vendor.sql')).toMatch(/ADD COLUMN(\s+IF NOT EXISTS)?\s+health_vendor\s+text/i)
  })

  it('WX-4 迁移对来源值加 CHECK 约束（只认合法值）', () => {
    expect(/CHECK[\s\S]*health_vendor|health_vendor[\s\S]*CHECK/i.test(readMaybe('db/migrations/0053-health-vendor.sql'))).toBe(true)
  })

  it('WX-4 两端连接成功都写 health_vendor（来源落库；词边界排除注释/改名）', () => {
    const main = stripComments(read('src/lib/health/index.ts'))
    // 主端 apple 分支必须写死 'apple'，huawei/xiaomi 分支走 dbVendor 变量
    expect(/health_vendor:\s*'apple'/.test(main) && /health_vendor:\s*dbVendor/.test(main) &&
      /health_vendor:\s*'werun'/.test(MINI_HEALTH_WX())).toBe(true)
  })

  it('WX-4 两端断开连接都清 health_vendor（来源复位）', () => {
    expect([MINI_HEALTH_WX(), stripComments(read('src/lib/health/index.ts'))]
      .every((x) => /health_vendor:\s*null/.test(x))).toBe(true)
  })

  it('WX-4 两端 isHealthConnected 都真调用 isVendorConnected（词边界排除 MUT_ 前缀）', () => {
    expect([MINI_HEALTH_WX(), stripComments(read('src/lib/health/index.ts'))]
      .every((x) => /\bisVendorConnected\(/.test(x))).toBe(true)
  })

  it('WX-4 两端 api.ts 都把 health_vendor 列入可写白名单', () => {
    expect([read('src/lib/api.ts'), read('mini/src/lib/api.ts')]
      .every((x) => /'health_vendor'/.test(x))).toBe(true)
  })

  it('WX-4 mini 连接态展示真调用 isVendorConnected（词边界排除改名）', () => {
    const c = MINI_PROFILE()
    expect(/\bisVendorConnected\(profile\?\.health_connected/.test(c)).toBe(true)
  })
})

/**
 * WX-5 · 四端健康绑定一致性审计（2026-11-19 新增）。
 * 用户指令：「再次详细梳理4端，针对运动的健康绑定，确保4端实现逻辑一致，都能连接正常」。
 *
 * 审计结论：Web 无连接入口（vendor='web' 恒不可连，刻意设计）；iOS/Android 主端
 * 三分支（apple / health_connect / 厂商兜底）连接都写 health_connected_at +
 * health_vendor、断开都清；mini 走微信运动主动/静默双路径。本轮修了 3 处 mini
 * 「抄主端抄出来的错误引导」+ 1 处类型漂移：
 *   ① denied 指向 iOS「系统设置 > 健康」—— 微信小程序没有该路径，用户照着找
 *      必然找不到（与小米 15 Ultra「授权成功但一直没反应」同类误导）；
 *   ② empty 称「会自动读取」—— 微信运动只在用户进入小程序时更新（werun.ts
 *      头注④），不存在自动刷新，用户会干等一个永不发生的更新；
 *   ③ connect/disconnect 漏写/漏清 health_connected_at（0022 审计字段）→
 *      werun 来源的行时间戳恒 NULL，「何时连接的」跨端口径不一致；
 *   ④ mini Profile 接口漏声明 health_connected_at（白名单却有）→ tsc TS2561。
 *
 * 🔴 denied/empty 按端分叉是**刻意设计**（主端同样按 isHealthConnect 参数分叉），
 *   护栏 12 钉的 not_ready 句两端同源不变（mini 该分支是死分支：werun status
 *   枚举无 not_ready）。本组把「分叉的正确方向」钉死：谁为了「统一」把 mini
 *   文案改回主端版本，这里立刻红。
 */
describe('WX-5 · mini 健康绑定错误引导修复 + 审计字段对齐（2026-11-19）', () => {
  const miniHealth = MINI_HEALTH_WX()
  const mainHealth = stripComments(read('src/lib/health/index.ts'))
  const miniApi = stripComments(read('mini/src/lib/api.ts'))

  it('WX-5a mini denied 必须指向小程序权限管理路径，不得抄 iOS「系统设置 > 健康」', () => {
    const body = fnBody(miniHealth, 'healthStatusHint')
    expect(
      /权限管理/.test(body) && !/系统设置\s*>\s*健康/.test(body),
      'mini denied 又指回 iOS 系统设置路径 → 微信用户找不到开关，误判功能坏了',
    ).toBe(true)
  })

  it('WX-5b mini empty 必须给出主动出口（同步微信运动），不得声称「会自动读取」', () => {
    const body = fnBody(miniHealth, 'healthStatusHint')
    expect(
      /同步微信运动/.test(body) && !/会自动读取/.test(body),
      'mini empty 声称自动读取 → 微信运动只在进入小程序时更新，用户会干等',
    ).toBe(true)
  })

  it('WX-5c mini connectHealth 必须写 health_connected_at（与主端三分支对齐）', () => {
    expect(/health_connected_at:\s*new Date\(\)\.toISOString\(\)/.test(fnBody(miniHealth, 'connectHealth'))).toBe(true)
  })

  it('WX-5d mini disconnectHealth 必须清 health_connected_at（不得残留上次连接时间）', () => {
    expect(/health_connected_at:\s*null/.test(fnBody(miniHealth, 'disconnectHealth'))).toBe(true)
  })

  it('WX-5e 两端 error/unavailable 措辞必须同源（not_ready 同源由护栏 12 钉）', () => {
    expect(
      ['读取健康数据时出错，请稍后重试；步数暂时保持上次结果。', '当前设备不支持健康数据同步，请手动记录运动。']
        .every((s) => miniHealth.includes(s) && mainHealth.includes(s)),
      'error/unavailable 被单端改写 → 同一状态两端说法不同，用户以为是两个问题',
    ).toBe(true)
  })

  it('WX-5f mini Profile 接口必须声明 health_connected_at 且列入可写白名单', () => {
    expect(/health_connected_at\?:\s*string\s*\|\s*null/.test(miniApi) && /'health_connected_at'/.test(miniApi)).toBe(true)
  })
})


/* ── 十六、智能设备两级视图（2026-12-14 拍板） ─────────────────── */
// 用户拍板：列表宫格 + 渠道详情页；仅 Apple 真连接、其余逐步完善；
// 接受「通用只读系统健康」分组；手表改宫格、手表端暂不实现；品牌图标用官方 logo。
// 本组断言覆盖：CTA 分级零假授权、双端同构、图标资源齐全、渠道详情同源。

describe('智能设备 · 两级视图与 CTA 分级', () => {
  it('CTA 分级：仅 available 且命中本机型且可连接时给 connect', () => {
    expect(deviceCta('available', true, true, false).kind).toBe('connect')
  })

  it('CTA 分级：已连接时给 sync（复用现有数据手动同步）', () => {
    expect(deviceCta('available', true, true, true).kind).toBe('sync')
  })

  it('CTA 分级：非本机型不得给 connect', () => {
    expect(deviceCta('available', false, true, false).kind).not.toBe('connect')
  })

  it('CTA 分级：接入中不得给 connect', () => {
    expect(deviceCta('in_progress', true, true, false).kind).not.toBe('connect')
  })

  it('CTA 分级：引导查看不得给 connect', () => {
    expect(deviceCta('guided', true, true, false).kind).not.toBe('connect')
  })

  it('CTA 分级：规划中不得给 connect', () => {
    expect(deviceCta('planned', true, true, false).kind).not.toBe('connect')
  })

  it('CTA 分级：不可连接端只给 hint，不给 connect', () => {
    expect(deviceCta('available', true, false, false).kind).toBe('hint')
  })

  it('目录每项都有渠道详情真源（零组件内硬编码说明）', () => {
    expect(HEALTH_APP_CATALOG.every((d) => DEVICE_CHANNEL_DETAILS[d.key] !== undefined)).toBe(true)
  })

  it('iOS 目录每项都有 iOS 渠道详情真源（不因裁剪而回落到含安卓字样的项）', () => {
    expect(HEALTH_APP_CATALOG_IOS.every((d) => DEVICE_CHANNEL_DETAILS_IOS[d.key] !== undefined)).toBe(true)
  })

  it('目录每项都有官方图标真源', () => {
    expect(HEALTH_APP_CATALOG.every((d) => deviceIcon(d.key) !== '')).toBe(true)
  })

  it('通用设备每项都有中性图标真源', () => {
    expect(FUTURE_DEVICE_CATALOG.every((d) => deviceIcon(d.key) !== '')).toBe(true)
  })

  it('iOS 目录沿用同一图标真源（分叉只改文案，不改 key 与图标）', () => {
    expect([...HEALTH_APP_CATALOG_IOS, ...FUTURE_DEVICE_CATALOG_IOS].every((d) => deviceIcon(d.key) !== '')).toBe(true)
  })

  it('通用设备详情回落到只读说明（不冒充可连接渠道）', () => {
    expect(deviceChannelDetail('body-fat-scale')).toBe(deviceChannelDetail('unknown-key'))
  })

  it('两端列表页标题都取自 shared 真源（主端按平台在 DEVICE_LIST_TITLE/_IOS 间选）', () => {
    expect(WEB_DEVICE().includes('DEVICE_LIST_TITLE_IOS') && WEB_DEVICE().includes('DEVICE_LIST_TITLE')).toBe(true)
    expect(MINI_DEVICE().includes('DEVICE_LIST_TITLE')).toBe(true)
  })

  it('两端都渲染两个分组标题真源（第三分组「其他」随手表全删）', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) =>
      x.includes('DEVICE_SECTION_APPS') && x.includes('DEVICE_SECTION_READONLY'))).toBe(true)
  })

  it('两端都有渠道详情视图切换状态 detailKey', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => x.includes('detailKey'))).toBe(true)
  })

  it('两端 CTA 都由 shared 的 deviceCta 分级（零假授权分支）', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => x.includes('deviceCta('))).toBe(true)
  })

  it('两端渠道详情文案都取自 shared（主端 deviceChannelDetailIn 传平台映射，mini deviceChannelDetail）', () => {
    expect(WEB_DEVICE().includes('deviceChannelDetailIn(')).toBe(true)
    expect(MINI_DEVICE().includes('deviceChannelDetail(')).toBe(true)
  })

  it('两端零「去授权」假按钮', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => !x.includes('去授权'))).toBe(true)
  })

  it('两端 CTA 的 connect/sync 都真调 runCta（不摆设）', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => x.includes('runCta(cta)'))).toBe(true)
  })

  it('主端官方图标走 public/brand-icons 路径', () => {
    expect(WEB_DEVICE().includes("'/brand-icons/'")).toBe(true)
  })

  it('mini 端官方图标走静态 import 映射（保证进包）', () => {
    expect(MINI_DEVICE().includes('deviceIconAsset(')).toBe(true)
  })

  it('mini 图标映射模块覆盖真源全部 12 项', () => {
    const m = stripComments(read('mini/src/lib/deviceIcons.ts'))
    expect(Object.keys(DEVICE_ICON).every((key) => m.includes(`'${key}'`) || m.includes(`${key},`))).toBe(true)
  })

  it('两端图标资源目录各有 12 个 PNG 且与真源同名', () => {
    expect(Object.values(DEVICE_ICON).every((f) =>
      existsSync(join(ROOT, 'public/brand-icons', f)) && existsSync(join(ROOT, 'mini/src/assets/brand-icons', f)))).toBe(true)
  })

  it('shared 真源写明分组标题不是旧四段列表', () => {
    expect(DEVICE_LIST_TITLE === '智能设备与应用' && DEVICE_SECTION_APPS === '连接健康应用').toBe(true)
  })
})


/* ── 十七、官方图标色 / 圆角 / 手表宫格单列（2026-12-14 二次拍板） ───
 * 用户要求「图标一定要和各个公司的图标一致，不能胡编乱造」，
 * 并批准三处修正：①品牌底色改官方 hex ②详情页 logo 圆角 ③手表页单列。
 * 本组断言把色值真源、素材字节与两端样式一起钉死，防回退。
 */
describe('智能设备 · 官方图标与三处细节修正', () => {
  const WEB_CSS = read('src/styles.css')
  const MINI_SCSS = read('mini/src/components/MyPageSheets.scss')
  const WEB_SHEET = read('src/components/SmartDeviceSheet.tsx')
  const MINI_SHEET = read('mini/src/components/SmartDeviceSheet.tsx')
  const HASHES: Record<string, string> = {
    apple: '7b163dc4dda61b0',
    health_connect: '1c021b55ac34e74',
    huawei: '059133121353287',
    xiaomi: '3e8a9c67a60c119',
    oppo: 'dc029c02860d8caa',
    weapp: '4c158c1e1c797d7a',
  }

  it('官方主色真源 6 项齐全且逐字等于 simple-icons 官方 hex', () => {
    expect(DEVICE_BRAND_HEX).toEqual({
      apple: '000000', health_connect: '4285F4', huawei: 'FF0000',
      xiaomi: 'FF6900', oppo: '2D683D', weapp: '07C160',
    })
  })

  it('官方主色真源与品牌图标 key 一一对应', () => {
    expect(Object.keys(DEVICE_BRAND_HEX).sort()).toEqual(HEALTH_APP_CATALOG.map((d) => d.key).sort())
  })

  it('6 个品牌 PNG 双端逐字节一致', () => {
    expect(Object.keys(DEVICE_BRAND_HEX).every((k) =>
      pngHash(`public/brand-icons/${DEVICE_ICON[k]}`) === pngHash(`mini/src/assets/brand-icons/${DEVICE_ICON[k]}`))).toBe(true)
  })

  it('6 个品牌 PNG 钉死为官方色校正版（防回退旧配色）', () => {
    expect(Object.entries(HASHES).every(([k, h]) =>
      pngHash(`public/brand-icons/${DEVICE_ICON[k]}`).startsWith(h))).toBe(true)
  })

  it('主端详情页 logo 圆角 14px，不再是切角的 50%', () => {
    expect(/\.dev-logo \{[^}]*border-radius: 14px/.test(WEB_CSS)).toBe(true)
  })

  it('mini 详情页 logo 圆角 28px（主端 2 倍）', () => {
    expect(/\.mp-dev-logo \{[^}]*border-radius: 28px/.test(MINI_SCSS)).toBe(true)
  })

  it('两端列表页「连接健康应用」分组的宫格是默认 2 列', () => {
    expect(/DEVICE_SECTION_APPS\}[^]*?className="dev-grid"/.test(WEB_SHEET)).toBe(true)
    expect(/DEVICE_SECTION_APPS\}[^]*?className='mp-dev-grid'/.test(MINI_SHEET)).toBe(true)
  })

  it('两端列表页「血糖与身体数据」分组的宫格是默认 2 列', () => {
    expect(/DEVICE_SECTION_READONLY[\s\S]*?className="dev-grid"/.test(WEB_SHEET)).toBe(true)
    expect(/DEVICE_SECTION_READONLY[\s\S]*?className='mp-dev-grid'/.test(MINI_SHEET)).toBe(true)
  })

  // 🔴 2026-12-22：手表分组四端全删 → single 单列宫格随之消失。
  // 旧断言「两端手表页都走 single 单列宫格」已删除；这里反向钉死：
  // 两端组件不再出现 single 单列宫格（手表页没了），列表页恰好 2 个宫格。
  it('两端设备页零 single 单列宫格（手表页已删）', () => {
    expect(WEB_SHEET.includes('dev-grid single') && MINI_SHEET.includes('mp-dev-grid single')).toBe(false)
  })

  it('两端列表页宫格总数各为 2（手表页第三宫格已删）', () => {
    expect((WEB_SHEET.match(/className="dev-grid"/g) ?? []).length).toBe(2)
    expect((MINI_SHEET.match(/className='mp-dev-grid'/g) ?? []).length).toBe(2)
  })
})


/* ── 十八、设备提示文案单一真源（2026-12-14 二次验证补齐） ─────── */
// 二次四端一致性验证发现：两端组件各有「已同步今天的数据」「本机型 · 」两条硬编码，
// 已收进 shared 真源 DEVICE_SYNCED_MSG / DEVICE_CURRENT_VENDOR_PREFIX。
// 本组钉死：两端都引用真源、且不再出现裸中文字面量，防止再退回各自硬编码。

describe('设备提示文案 · 单一真源', () => {
  it('shared 真源定义了同步提示与本机型前缀', () => {
    const s = read('packages/shared/src/myPage.ts')
    expect(s.includes("export const DEVICE_SYNCED_MSG = '已同步今天的数据'")).toBe(true)
    expect(s.includes("export const DEVICE_CURRENT_VENDOR_PREFIX = '本机型 · '")).toBe(true)
  })

  it('两端都从 shared 引入这两条真源', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) =>
      x.includes('DEVICE_SYNCED_MSG') && x.includes('DEVICE_CURRENT_VENDOR_PREFIX'))).toBe(true)
  })

  // 🔴 「零裸『已同步今天的数据』」「零裸『本机型 · 』」两条专项断言已删除：
  //    第十九组「两端零裸中文字面量」总闸（CJK_LITERAL_RE 全量扫）完全覆盖它们，
  //    保留只会让一个变异点亮多条重叠断言、归因变浑。负向检查统一交总闸，
  //    本组只留正向：真源存在(#1) + 两端引入(#2) + 渲染/调用处真用(#5)。
  it('两端同步提示都调 setDeviceMsg(DEVICE_SYNCED_MSG)', () => {
    expect([WEB_DEVICE(), MINI_DEVICE()].every((x) => x.includes('setDeviceMsg(DEVICE_SYNCED_MSG)'))).toBe(true)
  })
})


/* ── 十九、设备面板两端零裸中文（2026-12-14 二次验证收口） ────── */
// 二次四端一致性验证：设备面板所有中文（含 HEAD 既有的记入 toast）全部收进 shared 真源。
// mini 端因 smartDeviceLine 对 mini 恒返回 action=null 而不渲染记入行，属真源控制的诚实降级。
// 本组钉死：两端设备面板源码（去注释后）不得再出现任何裸中文字面量。

const CJK_LITERAL_RE = /'[^']*[\u4e00-\u9fff][^']*'|"[^"]*[\u4e00-\u9fff][^"]*"|`[^`]*[\u4e00-\u9fff][^`]*`|>[^<>{}]*[\u4e00-\u9fff][^<>{}]*</gu

describe('设备面板 · 两端零裸中文字面量', () => {
  it('mini 设备面板零裸中文（全部走 shared 真源）', () => {
    expect(MINI_DEVICE().match(CJK_LITERAL_RE) ?? []).toEqual([])
  })

  it('主端设备面板零裸中文（记入 toast 也已收进真源）', () => {
    expect(WEB_DEVICE().match(CJK_LITERAL_RE) ?? []).toEqual([])
  })

  it('记入 toast 三条真源在 shared 定义且被主端引用', () => {
    const s = read('packages/shared/src/myPage.ts')
    expect(s.includes("export const DEVICE_SAVED_WEIGHT_MSG = '已把体重记入今天，并更新当前体重'")).toBe(true)
    expect(s.includes("export const DEVICE_SAVED_ROPE_MSG = '已按今日跳绳读数记入运动'")).toBe(true)
    expect(s.includes("export const DEVICE_RECORD_FAILED_MSG = '记入失败，请稍后重试'")).toBe(true)
    expect(WEB_DEVICE().includes('DEVICE_SAVED_WEIGHT_MSG') && WEB_DEVICE().includes('DEVICE_SAVED_ROPE_MSG')
      && WEB_DEVICE().includes('DEVICE_RECORD_FAILED_MSG')).toBe(true)
  })

  // 🔴 必须匹配「实际使用处」而非 import 行：只查 import 的话，
  //    组件里把 {DEVICE_BRAND_MARK} 退回硬编码 '蜜蜂' 仍会绿（符号名还在 import 里）。
  it('详情页双 logo 品牌标识两端都在渲染处取 DEVICE_BRAND_MARK', () => {
    expect(WEB_DEVICE().includes('<span className="dev-brand">{DEVICE_BRAND_MARK}</span>')).toBe(true)
    expect(MINI_DEVICE().includes('<Text>{DEVICE_BRAND_MARK}</Text>')).toBe(true)
  })

  // 🔴 跨端口径：跳绳名必须与两端 EXERCISES 热量表逐字同名，
  // 否则 exerciseKcal() 查不到 MET 会静默回落 4.5，热量算错且无报错。
  // 三条断言各配专属变异证明非空洞：改 web 表名→#1 红；改 mini 表名→#2 红；
  // 只改 mini 的 met 数字→#3 红。（改名会让 #2 与 #3 同红，因为名没了 MET 也无从比对，
  // 这是两个属性都被破坏的真实反映，不是断言重叠。）
  // 只校验「名字行存在」，不绑 met 数字：否则只改 met 会误报成名字漂移，归因不清。
  it('跳绳运动名与主端热量表 EXERCISES 逐字同名', () => {
    expect(read('src/lib/nutrition.ts').includes(`name: '${DEVICE_ROPE_EXERCISE_NAME}'`)).toBe(true)
  })

  it('跳绳运动名与 mini 端热量表 EXERCISES 逐字同名', () => {
    expect(read('mini/src/lib/nutrition.ts').includes(`name: '${DEVICE_ROPE_EXERCISE_NAME}'`)).toBe(true)
  })

  // met 一致性独立成条：取主端跳绳行整体，要求 mini 逐字含有同一行。
  it('两端跳绳条目的 MET 值逐字一致（口径不漂移）', () => {
    const row = (read('src/lib/nutrition.ts').match(/\{ name: '[^']*', met: [0-9.]+ \}/g) ?? [])
      .find((r) => r.includes(`name: '${DEVICE_ROPE_EXERCISE_NAME}'`))
    expect(row !== undefined).toBe(true)
    expect(read('mini/src/lib/nutrition.ts').includes(row as string)).toBe(true)
  })

  /* 🔴 2026-12-22 修正：`saveWeight(` → `saveWeightOrKeep(`。断网留存改造后，
   * 记入体重也走 outbox 队列（联网落库 / 断网留存），旧断言写死改造前的函数名。
   * 断言原意「口径走真源常量、零裸字面量」保持不变，只更新函数名到当前实现。 */
  it('记入体重与跳绳都走真源常量，主端零裸口径字面量', () => {
    expect(WEB_DEVICE().includes('saveWeightOrKeep(todayKey(), kg, DEVICE_WEIGHT_NOTE)')).toBe(true)
    expect(WEB_DEVICE().includes('exerciseKcal(DEVICE_ROPE_EXERCISE_NAME')).toBe(true)
    expect(WEB_DEVICE().includes("name: '跳绳'")).toBe(false)
  })

  /* 🔴 2026-12-22 新增：断网留存提示也必须在 shared 真源（收编前是两句裸中文，
   * 同时点亮「零裸中文」总闸与本组）。钉死真源存在 + 主端引用，防再退回硬编码。 */
  it('断网留存两条提示在 shared 真源定义', () => {
    const s = read('packages/shared/src/myPage.ts')
    expect(s.includes("export const DEVICE_KEPT_WEIGHT_MSG = '体重已留在这台设备上，联网后自动上传。'")).toBe(true)
    expect(s.includes("export const DEVICE_KEPT_ROPE_MSG = '跳绳已留在这台设备上，联网后自动上传。'")).toBe(true)
  })

  it('主端留存提示引用真源常量，零裸中文字面量', () => {
    expect(WEB_DEVICE().includes('setDeviceMsg(DEVICE_KEPT_WEIGHT_MSG)')).toBe(true)
    expect(WEB_DEVICE().includes('setDeviceMsg(DEVICE_KEPT_ROPE_MSG)')).toBe(true)
  })
})
