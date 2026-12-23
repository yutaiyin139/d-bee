/**
 * 🔴🔴 iOS 提审产物零 Android 护栏（2026-12-22 · Guideline 2.3.10 整改的**机器闸门**）。
 *
 * ## 为什么需要它（源码护栏不够）
 *
 * Apple 第三次拒审原文：*"Revise the app's binary to remove Android references."*
 * 关键词是 **binary**。`tools/my-page-health-record-consistency.test.ts` 的护栏 30
 * 钉的是「源码里每处安卓文案都处在构建期门控内」—— 那是**必要条件，不是充分条件**：
 *
 *   · 门控写法正确，但 terser 版本/配置变化导致没折叠 → 源码绿、产物红；
 *   · 有人新增了**导出名/对象属性名**含安卓专名的代码（terser 不混淆这两类）→ 源码可能绿；
 *   · 第三方依赖、legal 静态页、capacitor.config.json、index.html 注释 → 根本不在源码护栏射程内。
 *
 * 故本文件**直接扫产物**（`dist/` 与 `ios/App/App/`），是提审前的最后一道闸门。
 * 铁律 #13：本地绿 ≠ 产物绿。
 *
 * ## 与 tools/check-ios-binary.mjs 的关系
 *
 * 那个脚本是**人跑的 CLI**（exit code + 人类可读输出）；本文件是**同一口径的 vitest 护栏**。
 * 两者共用一份 BLOCK 模式定义（从脚本 import），避免「CLI 严、护栏松」的口径漂移。
 *
 * ## 🔴 产物是否存在的条件性执行
 *
 * `dist/` 被 .gitignore 忽略，fresh clone 后没有产物。若无条件扫描，护栏在 CI/新机器上
 * 恒红 —— 而一个永远红的测试等于没有测试（人会习惯性忽略，见 four-end-consistency 头注释）。
 * 故：**产物不存在 → skip 并说明怎么构建；产物存在 → 必须零命中**。
 * 平台前置校验由脚本负责（它会拒绝扫非 iOS 产物），本护栏只在清单确认是 iOS 时才跑产物断言。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '..')
const DIST = path.join(ROOT, 'dist')
const IOS_PUBLIC = path.join(ROOT, 'ios', 'App', 'App', 'public')
const IOS_CFG = path.join(ROOT, 'ios', 'App', 'App', 'capacitor.config.json')
const MANIFEST = path.join(DIST, '.build-manifest.json')

/** 跑扫描器 CLI，返回解析后的 JSON（--json 口径）。exit 0 = 零命中，1 = 有 BLOCK。 */
function scan(scope: 'dist' | 'ios'): { ok: boolean; scanned: number; findings: unknown[]; exempted: unknown[]; refused?: string } {
  try {
    const out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'check-ios-binary.mjs'), scope, '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    return JSON.parse(out)
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string }
    // exit 1 = 有 BLOCK 命中（stdout 仍是合法 JSON）；其余（如清单校验拒绝）是 refused
    if (err.status === 1 && err.stdout?.trim().startsWith('{')) return JSON.parse(err.stdout)
    return { ok: false, scanned: 0, findings: [], exempted: [], refused: (err.stderr || err.stdout || String(err)).slice(0, 500) }
  }
}

/** dist 是否存在且被标记为 iOS 产物（决定产物级断言跑不跑）。 */
function iosDistReady(): boolean {
  if (!existsSync(DIST) || !existsSync(MANIFEST)) return false
  try {
    return JSON.parse(readFileSync(MANIFEST, 'utf8'))?.targetPlatform === 'ios'
  } catch {
    return false
  }
}

/** 字符级状态机：把注释替换成等长空格（保留换行 → 行号不变）。与四端护栏同口径。 */
function stripComments(src: string): string {
  let out = ''
  let i = 0
  let state: 'code' | 'line' | 'block' | 'str' = 'code'
  let quote = ''
  while (i < src.length) {
    const c = src[i]
    const n = src[i + 1]
    if (state === 'code') {
      if (c === '/' && n === '/') { state = 'line'; i += 2; continue }
      if (c === '/' && n === '*') { state = 'block'; i += 2; continue }
      if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i++; continue }
      out += c
      i++
    } else if (state === 'line') {
      if (c === '\n') { state = 'code'; out += c }
      i++
    } else if (state === 'block') {
      if (c === '*' && n === '/') { state = 'code'; i += 2; continue }
      out += c === '\n' ? '\n' : ' '
      i++
    } else {
      out += c
      if (c === '\\') { out += n ?? ''; i += 2; continue }
      if (c === quote) state = 'code'
      i++
    }
  }
  return out
}

const SRC_SKIP = new Set(['node_modules', 'dist', '.git', 'ios', 'android', 'mini'])

function walkSrc(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SRC_SKIP.has(e.name)) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walkSrc(p, out)
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
  }
  return out
}

const SRC_FILES = walkSrc(path.join(ROOT, 'src'))

/** 把 \uXXXX 还原成真中文（vite/Taro 产物中文一律转义，不解码必假阴性）。 */
function decode(s: string): string {
  return s.replace(/\\u([0-9a-fA-F]{4})/g, (_, g) => String.fromCharCode(parseInt(g, 16)))
}

const READINESS_HINT =
  'dist/ 不存在或平台清单不是 ios → 产物级断言已跳过。\n' +
  '   构建 iOS 产物：node tools/build-native.mjs ios release sync\n' +
  '   （脚本会写入 dist/.build-manifest.json，扫描器据此确认扫的是 iOS 包）'

/**
 * 按 scope 缓存扫描结果。
 * 🔴 为什么必须缓存：铁律「一 it() 一断言」要求把「扫描器有没有被拒」与「有没有命中」
 * 拆成两条独立 it() —— 否则扫描器被拒时 findings 恒为 []，第二条会**假绿**。
 * 拆开后同一 scope 会被多条 it() 各取一次，而 CLI 全量扫产物要数秒，故在此 memo。
 */
const SCAN_CACHE = new Map<'dist' | 'ios', ReturnType<typeof scan>>()
function scanOnce(scope: 'dist' | 'ios'): ReturnType<typeof scan> {
  let r = SCAN_CACHE.get(scope)
  if (!r) {
    r = scan(scope)
    SCAN_CACHE.set(scope, r)
  }
  return r
}

/** iOS 工程的 capacitor.config.json（cap sync 产物）。多条 it() 共用，故缓存。 */
let IOS_CFG_CACHE: Record<string, unknown> | null | undefined
function iosCapConfig(): Record<string, unknown> | null {
  if (IOS_CFG_CACHE !== undefined) return IOS_CFG_CACHE
  IOS_CFG_CACHE = existsSync(IOS_CFG) ? (JSON.parse(readFileSync(IOS_CFG, 'utf8')) as Record<string, unknown>) : null
  return IOS_CFG_CACHE
}

/** dist/legal 下的静态法律页路径（多条 it() 共用）。 */
function legalPages(): string[] {
  const dir = path.join(DIST, 'legal')
  const pages: string[] = []
  if (!existsSync(dir)) return pages
  const collect = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) collect(p)
      else if (e.name.endsWith('.html')) pages.push(p)
    }
  }
  collect(dir)
  return pages
}

describe('iOS 提审产物零 Android（Guideline 2.3.10 / 3.1.1）', () => {
  // ── 〇、🔴 反「静默 skip 假绿」：本节**不挂 skipIf**，故永远会跑 ─────────────
  //
  // 为什么需要这一节（2026-12-22 红验证 V6 抓出的真实漏洞）：
  //   下面所有产物级断言都挂在 `it.skipIf(!iosDistReady())` 下 —— 这是必要的
  //   （fresh clone 没有 dist，无条件扫会恒红，而永远红的测试等于没有测试）。
  //   但它有一个致命副作用：**`iosDistReady()` 读的是 dist/.build-manifest.json，
  //   一旦有人跑了 `npm run build`（web 模式）覆盖 dist，清单变成 web →
  //   18 条产物断言全部静默 skip → vitest 仍报 "Test Files 1 passed" / exit 0**。
  //   12-22 当时的实测（护栏尚为 25 项、产物断言 17 条）：25 passed 变成
  //   8 passed | 17 skipped，全量套件照样显示 2185 全绿。
  //   这就是「跑了且通过」与「根本没跑」的混淆 —— 护栏自己头注释里警告过的假绿，
  //   护栏却没防住。
  //
  //   修法：以**随包副本**（`ios/App/App/public/`，即真正进 .ipa 的那份）为锚。
  //   cap sync 会把 `.build-manifest.json` 一起拷过去（实测存在），所以「提审的这份
  //   产物属于哪个平台」是可机读的。本节断言**不用 skipIf**，只在文件存在时才判定
  //   （fresh clone 无副本 → 直接 return，此时也无从提审）。
  //
  //   🔴 不许靠删清单绕过：断言先钉「副本存在 ⇒ 清单必须存在」，再钉「清单必须是 ios」。

  /** 随包副本是否已 sync 过（存在即代表「有一份准备提审的产物」）。 */
  const iosPublicSynced = () => existsSync(IOS_PUBLIC)
  const IOS_MANIFEST = path.join(IOS_PUBLIC, '.build-manifest.json')

  it('🔴 随包副本存在时，平台清单必须存在（不许靠删清单让下面的断言空转）', () => {
    if (!iosPublicSynced()) return // fresh clone：还没 cap sync，无从判定
    expect(
      existsSync(IOS_MANIFEST),
      `ios/App/App/public/ 已存在（说明 cap sync 跑过），但没有 .build-manifest.json。\n` +
        '   这份清单是「提审产物属于哪个平台」的唯一机器判据；缺了它，下面的产物级断言\n' +
        '   会全部静默 skip 而 vitest 仍报全绿（红验证 V6 抓出的假绿形态）。\n' +
        '   修法：node tools/build-native.mjs ios release sync',
    ).toBe(true)
  })

  it('🔴 随包副本的平台清单必须标明 ios（提审的就是这份产物）', () => {
    if (!existsSync(IOS_MANIFEST)) return // 无副本/无清单：上一条负责报红
    const platform = JSON.parse(readFileSync(IOS_MANIFEST, 'utf8'))?.targetPlatform
    expect(
      platform,
      `🔴 真正进 .ipa 的产物（ios/App/App/public/）标记为 ${JSON.stringify(platform)}，不是 ios。\n` +
        '   这意味着有人用 web/android 构建的产物 sync 进了 iOS 工程 —— 提审必被 2.3.10 拒。\n' +
        '   修法：node tools/build-native.mjs ios release sync',
    ).toBe('ios')
  })

  it('🔴 随包副本存在时 dist 必须也是 ios 产物（否则 18 条产物断言会静默 skip = 假绿）', () => {
    if (!iosPublicSynced()) return // fresh clone
    // 这条专门堵 V6：`npm run build` 静默把 dist 变成 web 产物后，
    // 所有 skipIf(!iosDistReady()) 断言集体跳过，而套件仍显示全绿。
    // 此时 .ipa 副本可能还是好的，但**护栏已经什么都没验了** —— 必须报红要求重建。
    expect(
      iosDistReady(),
      '🔴 ios/App/App/public/ 已 sync（有一份待提审产物），但 dist/ 不是 ios 产物\n' +
        '   （dist/.build-manifest.json 缺失或 targetPlatform≠ios）。\n' +
        '   后果：本文件 18 条产物级断言会**静默 skip**，vitest 仍报 "Test Files 1 passed"，\n' +
        '   全量套件显示全绿 —— 这是最危险的假绿（「跑了且通过」与「根本没跑」无法区分）。\n' +
        '   多半是有人跑了 `npm run build`（web 模式）覆盖了共用的 dist/。\n' +
        '   修法：node tools/build-native.mjs ios release sync（重建 + 重新 sync）',
    ).toBe(true)
  })

  // ── 一、产物级实证（铁律 #13 的验收闸门；产物不存在则跳过）──────────────

  it.skipIf(!iosDistReady())('🔴 扫描器必须真的跑起来（被平台清单拒绝 ≠ 零命中）', () => {
    // 拆出独立一条的原因见 scanOnce 注释：refused 时 findings 为空，混在一条里必假绿。
    expect(
      scanOnce('dist').refused,
      `扫描器拒绝执行（多半是 dist 不是 iOS 产物，或清单校验被改坏）：${scanOnce('dist').refused}\n   ${READINESS_HINT}`,
    ).toBeUndefined()
  })

  it.skipIf(!iosDistReady())('🔴 dist/ 产物零 BLOCK 命中（安卓文案已从二进制移除）', () => {
    const r = scanOnce('dist')
    expect(
      r.findings,
      `dist/ 里有 ${r.findings.length} 处安卓残留 —— 🔴 禁止提审。用 ` +
        `node tools/check-ios-binary.mjs dist 看人类可读的窗口定位。`,
    ).toEqual([])
  })

  it.skipIf(!iosDistReady())('🔴 ios/App/App/ 随包副本零 BLOCK（含 capacitor.config.json 与 legal 静态页）', () => {
    const r = scanOnce('ios')
    expect(
      r.findings,
      `随包副本里有 ${r.findings.length} 处安卓残留 —— 🔴 禁止提审（扫描器是否被拒：` +
        `${r.refused ?? '未被拒'}）。capacitor.config.json 的 "android" 键属 A6` +
        '（cap sync 时须带 D_BEE_TARGET_PLATFORM=ios）。',
    ).toEqual([])
  })

  it.skipIf(!iosDistReady())('🔴 iOS 产物不产出 alipay / wechatPay chunk（内含支付宝生产 AppID，另撞 3.1.1）', () => {
    const assets = path.join(DIST, 'assets')
    const chunks = existsSync(assets) ? readdirSync(assets).filter((f) => /\.(js|mjs)$/.test(f)) : []
    const bad = chunks.filter((f) => /alipay|wechatPay|wechat-pay/i.test(f))
    expect(
      bad,
      `iOS 包产出了第三方支付 chunk：${bad.join(', ')} —— 见 src/lib/payment/checkout.ts 的构建期门（A5）`,
    ).toEqual([])
  })

  it.skipIf(!iosDistReady())('🔴 iOS 工程 capacitor.config.json 无 "android" 顶层键（A6）', () => {
    const cfg = iosCapConfig()
    if (!cfg) return // 未 sync 过：产物级断言由上面几条覆盖
    expect(cfg.android, 'capacitor.config.json 出现了字面量 "android" 键 → 随 .ipa 分发即 2.3.10 残留').toBeUndefined()
  })

  it.skipIf(!iosDistReady())('🔴 iOS 工程未注册安卓专属支付插件（A6）', () => {
    const cfg = iosCapConfig()
    if (!cfg) return
    const bad = Object.keys((cfg.plugins ?? {}) as Record<string, unknown>).filter((p) => /alipay|wechat/i.test(p))
    expect(bad, `iOS 工程注册了安卓专属支付插件：${bad.join(', ')}`).toEqual([])
  })

  it.skipIf(!iosDistReady())('🔴 `android` 一词的豁免总量钉在基线 7（豁免面未失控）', () => {
    // 豁免规则见 tools/check-ios-binary.mjs 的 androidWordExemption()：只认
    // ==="android" / ?"android": / case"android": 三种「所有 Capacitor App 共有」的框架形态。
    // 本条钉的是**豁免总量**：一旦有人放宽规则或引入新的 android 用法，数量会跳变 → 红。
    const exempted = scanOnce('dist').exempted as { why: string }[]
    // 2026-12-22 实测基线：7 处，全部是 Capacitor getPlatform()/platform.ts 归一与支付分派。
    expect(
      exempted.length,
      `android 一词的豁免数量从基线 7 变成 ${exempted.length}。` +
        '多了 → 有人新增了未折叠的 android 用法（须加构建期门）；' +
        '少了 → 框架探测代码被误删或豁免规则被改（须核对 androidWordExemption）。',
    ).toBe(7)
  })

  it.skipIf(!iosDistReady())('🔴 每一处 android 豁免都必须写明理由（防止放宽豁免规则时静默扩大）', () => {
    const exempted = scanOnce('dist').exempted as { why: string }[]
    const unexpected = exempted.filter((x) => !/平台等值比较|三元平台分支|switch 平台分支/.test(x.why))
    expect(unexpected, `出现了未在豁免规则里写明理由的形态：${JSON.stringify(unexpected.slice(0, 3))}`).toEqual([])
  })

  // ── 二、驼峰专名：只有**产物级**断言才是真相（源码级会误报，见下）──────────
  //
  // 🔴 2026-12-22 实测校正（首版护栏在这里写错过一次）：
  //   我原先断言「src/ 的 export 名不得含安卓专名，因为 terser 不混淆导出名」。
  //   **实测推翻**：`connect.ts` / `index.ts` 有 13 个 export 名含 HealthConnect
  //   驼峰形态，而 iOS 产物里这些名字 **0 命中** —— vite/rollup 单入口 chunk 输出时
  //   会把非入口 export 当内部符号 mangle 掉。故源码级 export 名断言是**误报**。
  //
  //   但风险真实存在，只是位置不同：terser 一律不动的是 ①**对象属性名** ②字符串字面量。
  //   ① 正是 connect.ts 的原生桥调用（`plugin.healthConnectStatus`）—— 属性名是与
  //      Swift/Kotlin @PluginMethod 的契约，改不得，只能靠「函数体首行构建期 return」
  //      使其成为不可达代码被删除（护栏 30 已钉）。
  //   ② 由护栏 30 + 本文件产物级断言覆盖。
  //
  //   结论：**不在源码里猜，直接扫产物**。产物 0 命中 = 真安全；产物命中 = 真违规。
  //   源码级只保留「新增文件带安卓字样必须门控或写明豁免」这一条兜底（见第五节）。

  /** 扫描器 BLOCK 口径中的驼峰/英文专名（中文文案由护栏 30 负责）。 */
  const CAMEL_BLOCK: [string, RegExp][] = [
    // 🔴 必须带 g 标志：下面用 matchAll 收集命中数与窗口，非 global 正则会让 matchAll
    //   **直接抛 TypeError**。2026-12-22 首版就漏了 g —— 这条产物级驼峰扫描当时
    //   根本没跑起来（是 vitest 把它当失败报出来才发现）。
    ['Health Connect（`Health\\s*Connect` 中 \\s* 匹配零空白 → 驼峰同样命中）', /Health\s*Connect/gi],
    ['Google Play', /Google\s*Play/gi],
    ['安卓系统 API 名', /SharedPreferences|getSystemService|AndroidManifest/gi],
    ['安卓支付 SDK', /alipaysdk|com\.alipay\.sdk/gi],
  ]

  /**
   * 读 iOS 产物里全部 js/css/html 的文本。
   * 🔴 产物不存在时**抛错**而不是返回 null —— 调用方一律挂在 `it.skipIf(!iosDistReady())` 下，
   * 走到这里说明产物应当存在；若不存在就是环境异常，抛错比返回 null 再补一条
   * 「expect(texts).not.toBeNull()」更安全（后者会违反「一 it() 一断言」，见文件头纪律）。
   */
  function iosBundleTexts(): { name: string; text: string }[] {
    if (!iosDistReady()) throw new Error(`iOS 产物不存在：\n   ${READINESS_HINT}`)
    const out: { name: string; text: string }[] = []
    const assets = path.join(DIST, 'assets')
    if (existsSync(assets)) {
      for (const f of readdirSync(assets)) {
        if (!/\.(js|mjs|css)$/.test(f)) continue
        out.push({ name: `dist/assets/${f}`, text: readFileSync(path.join(assets, f), 'utf8') })
      }
    }
    const html = path.join(DIST, 'index.html')
    if (existsSync(html)) out.push({ name: 'dist/index.html', text: readFileSync(html, 'utf8') })
    return out
  }

  it.skipIf(!iosDistReady())('🔴 iOS 产物零驼峰安卓专名（含原生桥属性名 —— terser 不改属性名，只能靠构建期短路删除）', () => {
    const texts = iosBundleTexts() // 产物缺失时它自己抛错（不再占一条断言）
    const bad: string[] = []
    for (const { name, text } of texts) {
      for (const [label, re] of CAMEL_BLOCK) {
        re.lastIndex = 0
        const hits = [...text.matchAll(re)]
        if (hits.length) {
          const at = text.indexOf(hits[0][0])
          bad.push(`${name} → ${label} × ${hits.length}（窗口：…${text.slice(Math.max(0, at - 40), at + 60).replace(/\s+/g, ' ')}…）`)
        }
      }
    }
    expect(
      bad,
      `iOS 产物残留驼峰安卓专名：\n  ${bad.join('\n  ')}\n` +
        '定位口径：① 原生桥属性名（plugin.healthConnectStatus 等）→ 查 src/lib/health/connect.ts\n' +
        '各函数体首行的 `if (__TARGET_PLATFORM__ === \'ios\') return …` 是否被删；\n' +
        '② 字符串字面量 → 查护栏 30 的门控是否失效；③ 导出名 → 通常已被 rollup mangle，\n' +
        '若命中说明该符号跨 chunk 被引用（新增了动态 import），须改名或门控。',
    ).toEqual([])
  })

  // 🔴🔴 曾在此写过一条「源码里的驼峰安卓专名不得出现在属性位」的检查，2026-12-22 **删除**。
  //   删除理由（红验证时抓出的假阳性，逐字留痕以免有人再写回来）：
  //     · 它命中的 `src/pages/Dashboard.tsx → isHealthConnectVendor` 是**函数参数的 TS 类型
  //       注解**（`isHealthConnectVendor: boolean`），类型注解在 esbuild 转译时就被擦除，
  //       **永不进产物** —— 报红 = 假阳性；
  //     · `const isHealthConnectVendor = …` 是局部变量，terser 会 mangle，同样不进产物；
  //     · 真正的对象属性位（如原生桥 `plugin.healthConnectStatus`）只在 connect.ts，已被显式豁免；
  //     · 排除 connect.ts 后，这条检查**真阳性为零、假阳性不断** —— 正是本文件头部
  //       「不在源码里猜，直接扫产物」要反对的东西（源码级猜形态必然误判 TS 语法）。
  //   ⇒ 真相源是上面那条产物级 CAMEL_BLOCK 扫描：它只报**真的进了二进制**的名字。
  //     源码新增驼峰专名若真进了产物，产物级扫描必红；没进产物则无害。二者取其一，取产物级。

  // ── 三、随包分发的非 JS 文件（源码护栏射程外，最容易漏）──────────────────

  it('🔴 index.html 的注释不得含其它平台名（vite 会把它原样拷进产物、随 .ipa 分发）', () => {
    // 📌 踩坑留痕：2026-12-22 发现 index.html 里有一条**解释「别在 HTML 里写 Android」
    //   的注释，本身写了 5 次 "Android"**，直接构成 5 处 BLOCK。注释不会随 JS 被 terser 剥离。
    const f = path.join(ROOT, 'index.html')
    const raw = readFileSync(f, 'utf8')
    const bad: string[] = []
    for (const [label, re] of [['Android/安卓', /Android|安卓/g], ['厂商名', /华为|小米|OPPO|vivo|荣耀/g], ['HarmonyOS/鸿蒙', /HarmonyOS|鸿蒙/g]]) {
      const hits = [...raw.matchAll(re)]
      if (hits.length) bad.push(`${label} × ${hits.length}`)
    }
    expect(
      bad,
      `index.html 含其它平台字样（会原样进产物）：${bad.join('、')}。` +
        '排障知识请写进 docs/ 或 src/ 的注释 —— 那些不随包分发。',
    ).toEqual([])
  })

  it.skipIf(!iosDistReady())('🔴 dist/legal/*.html 必须存在（法律页缺失会让「零安卓字样」变成对空集的假绿）', () => {
    // 拆成独立一条：若与下面那条混在一起，pages.length 断言先抛 → 内容断言永不执行；
    // 反过来若只留内容断言，legal 目录整个没生成时它扫的是空集 → 静默通过。
    expect(legalPages().length, 'legal 静态页没生成 → gen-legal-static.mjs 未跑或失败').toBeGreaterThan(0)
  })

  it.skipIf(!iosDistReady())('🔴 dist/legal/*.html 静态法律页零安卓字样（审核员 curl 即可读到）', () => {
    const bad: string[] = []
    for (const p of legalPages()) {
      const text = decode(readFileSync(p, 'utf8'))
      for (const [label, re] of [
        ['厂商健康', /华为|小米运动|小米健康|OPPO\s*健康|vivo\s*运动|Health\s*Connect/gi],
        ['分发商店', /Google\s*Play|应用宝|\.apk\b/gi],
        ['系统API', /SharedPreferences|OpenSDK\s*for\s*Android/g],
        ['中文安卓', /安卓|鸿蒙|HarmonyOS/gi],
      ]) {
        const hits = [...text.matchAll(re)]
        if (hits.length) bad.push(`${path.relative(ROOT, p).replace(/\\/g, '/')} → ${label} × ${hits.length}`)
      }
      const androidWord = [...text.matchAll(/(?<![A-Za-z])android(?![A-Za-z])/gi)]
      // 法律页里 android 一词同样无框架噪声借口（那是给审核员读的散文，不是探测代码）
      if (androidWord.length) bad.push(`${path.relative(ROOT, p).replace(/\\/g, '/')} → android 词 × ${androidWord.length}`)
    }
    expect(
      bad,
      `legal 静态页含安卓字样（由 src/content/legal.ts 的平台分叉决定，A3）：\n  ${bad.join('\n  ')}`,
    ).toEqual([])
  })

  it.skipIf(!iosDistReady())('🔴 iOS 产物不含支付宝生产 AppID（第三方支付方式 = 另撞 Guideline 3.1.1）', () => {
    const APPID = '2021007122635998'
    const assets = path.join(DIST, 'assets')
    const files = readdirSync(assets).filter((f) => /\.(js|css|json|html)$/.test(f))
    const bad = files.filter((f) => readFileSync(path.join(assets, f), 'utf8').includes(APPID))
    // index.html 也要查（vite 会把 import.meta.env 注入进内联脚本）
    const html = path.join(DIST, 'index.html')
    if (existsSync(html) && readFileSync(html, 'utf8').includes(APPID)) bad.push('dist/index.html')
    expect(
      bad,
      `iOS 产物含支付宝生产 AppID：${bad.join(', ')}。` +
        '来源是 .env 的 VITE_ALIPAY_APPID 被内联进 import.meta.env；' +
        'src/content/legal.ts 已改为逐个静态取值，不得再出现 `import.meta.env[k]` 动态取值。',
    ).toEqual([])
  })

  // ── 四、构建脚本自身的纪律（防「以为构建了 iOS 包，其实是 Web 包」）────────

  /*
   * 📌 踩坑留痕（这一节存在的原因）：native 与 web **共用 dist/**，`npm run build` 会静默覆盖。
   *   2026-12-22 实测：iOS 构建 → 扫描 0 命中 → 为验证安卓零回归跑了 `npm run build`
   *   → dist 已变 Web 产物但**目录里无任何痕迹** → 此时 cap sync ios 会把带全套安卓
   *   文案的产物拷进 iOS 工程，构建与 sync 都 exit 0，直接产出必被拒的包。
   *   故引入 dist 平台清单（`.build-manifest.json`）作为「这份产物属于哪个平台」的机器判据。
   * 🔴 本节每条一个 it()（铁律：多断言挤一条时，首条失败会让后面的断言永不执行 → 假绿）。
   */
  const buildScriptSrc = () => readFileSync(path.join(ROOT, 'tools', 'build-native.mjs'), 'utf8')

  it('🔴 build-native.mjs 必须在 vite build 之后写 dist 平台清单（写早了会被 build 清空 dist 时删掉）', () => {
    const src = buildScriptSrc()
    const buildAt = src.indexOf("'vite', 'build'")
    const writeAt = src.indexOf('await writeDistManifest()')
    expect(
      writeAt > 0 && buildAt > 0 && writeAt > buildAt,
      '清单写入缺失或不在 vite build 之后 → dist 内容归属无法判定（会把 Web 产物当 iOS 包 sync 进工程）',
    ).toBe(true)
  })

  it('🔴 build-native.mjs 必须在 cap sync 之前校验平台清单（校验写在 sync 之后等于没校验）', () => {
    const src = buildScriptSrc()
    const assertAt = src.indexOf('await assertDistMatchesPlatform()')
    const syncAt = src.indexOf("'cap', 'sync'")
    expect(
      assertAt > 0 && syncAt > 0 && assertAt < syncAt,
      '平台校验没有在 cap sync 之前执行 → 仍可能把非 iOS 产物拷进 iOS 工程',
    ).toBe(true)
  })

  it('🔴 assertDistMatchesPlatform 必须真的被定义（只调用不定义 = 运行时 ReferenceError，构建直接失败）', () => {
    const src = buildScriptSrc()
    expect(
      /(?:async\s+)?function\s+assertDistMatchesPlatform/.test(src),
      '缺少 assertDistMatchesPlatform 定义',
    ).toBe(true)
  })

  it('🔴 check-ios-binary.mjs 扫 dist 前必须校验平台清单（否则会把 Web 产物的红误当整改失效）', () => {
    const src = readFileSync(path.join(ROOT, 'tools', 'check-ios-binary.mjs'), 'utf8')
    expect(
      /if \(wantDist\) await assertDistIsIosBuild\(\)/.test(src),
      '扫描器缺「dist 口径的平台前置校验」→ 扫到 Web 产物时报的一堆红是误报，会误导整改方向',
    ).toBe(true)
  })

  // ── 五、源码全量兜底：新增文件带安卓字样必须门控或豁免（防漂移）──────────

  /*
   * 2026-12-22 实测基线（剥离注释后仍含扫描器口径字样的文件共 14 个）。
   * 逐个说明为什么它可以是绿的：
   *
   *  ① 已加构建期门（产物实测零残留）：
   *     brand.ts / index.ts / connect.ts / Dashboard.tsx / ProfileScreen.tsx / legal.ts /
   *     checkout.ts —— 由护栏 30 + 本文件产物级断言双重覆盖。
   *  ② 只剩平台探测代码形态（Capacitor 框架必需，扫描器已显式豁免）：
   *     platform.ts / cloudConfig.ts / api.ts / feedbackClient.ts / globals.d.ts /
   *     android.ts（该文件剥注释后仅剩类型名里的 Android 字样，运行时字符串已无）。
   *  ③ 驼峰局部变量名（terser 会混淆 → 不进产物）：HealthRecordSheet.tsx 的 `healthConnected`。
   *     它当前安全**只因为 mangle**（侥幸，非结构性安全）；一旦升级成对象属性位或导出位
   *     且真进了产物，由上面「产物零驼峰安卓专名」那条 CAMEL_BLOCK 扫描负责报红。
   *     （源码级猜形态会误判 TS 类型注解 → 已删除，详见第二节的删除留痕。）
   *
   * 🔴 本条的作用：新增文件（或既有文件新增安卓字样）会落在清单外 → 立刻红，
   *    逼迫作者当场决定「加门控」还是「写明豁免理由」，而不是默默进包。
   */
  const KNOWN_ANDROID_SRC = new Set([
    'src/cloudConfig.ts',
    'src/components/HealthRecordSheet.tsx',
    'src/content/legal.ts',
    'src/globals.d.ts',
    'src/lib/api.ts',
    'src/lib/feedbackClient.ts',
    'src/lib/health/android.ts',
    'src/lib/health/brand.ts',
    'src/lib/health/connect.ts',
    'src/lib/health/index.ts',
    'src/lib/payment/checkout.ts',
    'src/lib/platform.ts',
    'src/pages/Dashboard.tsx',
    'src/pages/ProfileScreen.tsx',
  ])

  /** 剥注释后仍命中扫描器口径字样的 src/ 文件（相对路径，正斜杠）。 */
  function androidSrcFiles(): string[] {
    const PAT = [
      /华为|荣耀运动|小米运动|小米健康|OPPO\s*健康|vivo\s*运动|Health\s*Connect|HMS\s*Health|Mi\s*Fitness/gi,
      /Google\s*Play|应用宝|\.apk\b|APK\s*下载/gi,
      /SharedPreferences|OpenSDK\s*for\s*Android|微信\s*OpenSDK|getSystemService|AndroidManifest/g,
      /2021007122635998|@dbee\/alipay|@capgo\/capacitor-wechat|alipaysdk|com\.alipay\.sdk/g,
      /安卓|鸿蒙|HarmonyOS/gi,
      /(?<![A-Za-z])android(?![A-Za-z])/gi,
    ]
    const found: string[] = []
    for (const f of SRC_FILES) {
      const rel = path.relative(ROOT, f).replace(/\\/g, '/')
      const code = stripComments(readFileSync(f, 'utf8'))
      if (PAT.some((re) => { re.lastIndex = 0; return re.test(code) })) found.push(rel)
    }
    return found
  }

  // 🔴 拆两条：「清单外新增」与「清单内已清」是互不蕴含的两件事，混一条时前者失败会
  //   让后者永不执行（铁律：多断言挤一个 it() 会假绿）。
  it('🔴 src/ 全量：含安卓驼峰专名的文件必须逐个在豁免清单内或已加构建期门控', () => {
    const unlisted = androidSrcFiles().filter((f) => !KNOWN_ANDROID_SRC.has(f))
    expect(
      unlisted,
      `这些 src/ 文件含安卓字样但不在豁免清单里 —— 必须①加构建期门控（__TARGET_PLATFORM__），` +
        `或②确认只剩平台探测代码形态后把文件路径与理由写进 KNOWN_ANDROID_SRC：\n  ${unlisted.join('\n  ')}`,
    ).toEqual([])
  })

  it('🔴 src/ 豁免清单不得有「已清干净」的死条目（留着会让将来该文件的违规被静默放过）', () => {
    const found = androidSrcFiles()
    const cleaned = [...KNOWN_ANDROID_SRC].filter((k) => !found.includes(k))
    expect(
      cleaned,
      `豁免清单里有文件已不再含安卓字样（历史债已清）：${cleaned.join(', ')}。请把它从清单移除。`,
    ).toEqual([])
  })

  it('🔴 构建期门控必须直接与字面量比较（间接变量会让 terser 折叠失效）', () => {
    // 纪律来源 src/globals.d.ts。最隐蔽的回归路径：`const p = __TARGET_PLATFORM__`
    // 之后 `if (p !== 'ios')` —— 源码看着有门控，产物里安卓文案全部回来。
    const bad: string[] = []
    for (const f of SRC_FILES) {
      const rel = path.relative(ROOT, f).replace(/\\/g, '/')
      const code = stripComments(readFileSync(f, 'utf8'))
      if (/(?:const|let|var)\s+\w+\s*=\s*__TARGET_PLATFORM__\s*[;\n]/.test(code)) bad.push(rel)
    }
    expect(bad, `这些文件把 __TARGET_PLATFORM__ 先赋值给变量 → terser 无法折叠：${bad.join(', ')}`).toEqual([])
  })

  // ── 六、随包副本必须与 dist 同源（防「扫的是新产物、提审的是旧产物」）──────
  //
  // 🔴 这一节是铁律 #13 在原生链路上的具体化：前面所有产物级实证都打在 `dist/` 上，
  //   而真正进 .ipa 的是 `ios/App/App/public/`（cap sync 拷过去的副本）。
  //   两者若不同源，实证全部作废。四条独立 it()（一 it 一断言）。

  /** cap sync 会额外注入的桥接脚本（实证：dist=241 / ios/public=243，差集正是这 2 个）。 */
  const SYNC_INJECTED = new Set(['cordova.js', 'cordova_plugins.js'])

  function relFiles(dir: string): Set<string> {
    const out = new Set<string>()
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name)
        if (e.isDirectory()) walk(p)
        else if (statSync(p).isFile()) out.add(path.relative(dir, p).replace(/\\/g, '/'))
      }
    }
    walk(dir)
    return out
  }

  /** index.html 里引用的入口 js 名（唯一真源判据，见 MEMORY「以 index.html 入口 JS 为唯一真源」）。 */
  function entryOf(dir: string): string {
    const html = readFileSync(path.join(dir, 'index.html'), 'utf8')
    return /assets\/(index-[A-Za-z0-9_-]+\.js)/.exec(html)?.[1] ?? ''
  }

  const syncReady = () => iosDistReady() && existsSync(IOS_PUBLIC) && existsSync(path.join(DIST, 'index.html'))

  it.skipIf(!syncReady())('🔴 dist/index.html 必须能解析出入口 js（否则下面「两侧入口一致」会双双为空而假绿）', () => {
    expect(entryOf(DIST), 'dist/index.html 里找不到 assets/index-*.js 入口引用').not.toBe('')
  })

  it.skipIf(!syncReady())('🔴 随包副本入口 js 必须与 dist 入口一致（不一致 = 提审的是旧产物）', () => {
    const distEntry = entryOf(DIST)
    expect(
      entryOf(IOS_PUBLIC),
      `随包副本入口与 dist 入口（${distEntry}）不一致 → ios/App/App/public 是旧产物。` +
        '重跑 node tools/build-native.mjs ios release sync。',
    ).toBe(distEntry)
  })

  it.skipIf(!syncReady())('🔴 dist 的每个文件都必须进随包副本（漏拷 → App 缺资源、可能白屏）', () => {
    const iosFiles = relFiles(IOS_PUBLIC)
    const missing = [...relFiles(DIST)].filter((f) => !iosFiles.has(f)).sort()
    expect(missing, `这些 dist 文件没进随包副本：\n  ${missing.join('\n  ')}`).toEqual([])
  })

  it.skipIf(!syncReady())('🔴 随包副本只允许比 dist 多出 cap sync 注入的 cordova 桥接脚本', () => {
    const distFiles = relFiles(DIST)
    const extra = [...relFiles(IOS_PUBLIC)].filter((f) => !distFiles.has(f) && !SYNC_INJECTED.has(f)).sort()
    expect(
      extra,
      `随包副本里多出这些 dist 没有的文件（只允许 cordova.js / cordova_plugins.js）：\n  ${extra.join('\n  ')}`,
    ).toEqual([])
  })

  it.skipIf(!syncReady())('🔴 cap sync 的 cordova 桥接脚本必须真的被注入（缺了原生桥调不通）', () => {
    const iosFiles = relFiles(IOS_PUBLIC)
    expect(
      [...SYNC_INJECTED].filter((f) => !iosFiles.has(f)),
      'cap sync 未注入 cordova 桥接脚本（Capacitor 行为变了？请复核原生桥是否还能调通）',
    ).toEqual([])
  })

  it.skipIf(!syncReady())('🔴 随包副本的 android 豁免总量也必须钉在基线 7（与 dist 对称，防副本单边扩大）', () => {
    // 🔴 2026-12-23 阳性对照实测抓出的真实缺口（`_wbtmp/poc-ios-exempt-gap.mjs`）：
    //   豁免数量断言与 why 形态断言都只扫 `scanOnce('dist')`，而 ios scope 只有「零 BLOCK」
    //   那条 —— 但**豁免命中不进 findings**。于是在 `ios/App/App/public/index.html` 里加一处
    //   落在豁免规则内的 `==="android"`：扫描器 exempted 从 14 变 15（ios/public 7→8）、
    //   findings 仍为 0、dist 侧豁免仍是 7、sync 五条只比文件集与入口名不比内容
    //   → **护栏 33 项全绿、零 skip**。
    //   而随包副本正是**真正进 .ipa、审核员能拿到的那份**；dist 只是构建中间产物。
    //   对外回信里 "each one is individually documented and pinned by an automated test"
    //   在副本侧当时并不成立 → 必须补这条。
    //
    // 为什么钉**绝对基线 7** 而不是「等于 dist 的数量」：ios scope 还额外扫
    //   capacitor.config.json / config.xml / Info.plist（dist scope 不扫），两者文件集本就
    //   不完全对称，跨 scope 相等只是当前的事实而非结构不变量。绝对基线与 dist 侧同口径。
    const exempted = scanOnce('ios').exempted as unknown[]
    expect(
      exempted.length,
      `随包副本（ios/App/App/）的 android 豁免数量从基线 7 变成 ${exempted.length}。` +
        '多了 → 副本被单独改过（dist 侧断言抓不到这种单边漂移），或 sync 混入了非 iOS 产物；' +
        '少了 → 副本内容缺失或与 dist 不同源。两边都必须同步更新 dist 侧那条与本条基线。',
    ).toBe(7)
    // 📌 这里**故意不重复** dist 侧那条「每一处豁免都必须写明理由」的检查：
    //   豁免理由由扫描器的全局函数 `androidWordExemption()` 决定，放宽它会**同时**
    //   影响两个 scope → dist 侧那条必然先报红。在副本侧再写一遍是**恒 pass 的空转断言**
    //   （给虚假安全感，比不写更危险）。本条只钉 dist 侧抓不到的那半边：**副本单边数量漂移**。
  })

  // ── 七、🔴 护栏自身健康（防「断言被改弱」）────────────────────────────────
  //
  // 为什么需要（2026-12-22 红验证 V9 抓出的真实逃逸）：
  //   把「豁免总量」那条的 `).toBe(7)` 改成 `).toBeGreaterThan(0)`，护栏**依旧 25 项全绿**。
  //   同理，CAMEL_BLOCK 的正则被删掉一项、`KNOWN_ANDROID_SRC` 被塞进一堆文件、
  //   `assertDistIsIosBuild` 的调用被注释掉 —— 全都不会报红，因为**没有任何断言检查断言本身**。
  //   这与 R2 侧 `check-asc-product-page.py` 被改弱是同一类问题，R2 用「R2-E · python 脚本
  //   自身健康」组解决；本组是 iOS 侧的对应物。
  //
  // 🔴 诚实边界（不自欺）：本组读的是**本文件自己的源码**。如果有人连本组一起删/改弱，
  //   就没有下一层能抓了 —— 这是「自检」的固有极限（R2-E 同样如此）。它的价值在于：
  //   ① 拦住**无意**的改弱（改基线数字时顺手放宽、复制粘贴丢字符）；
  //   ② 把「放宽护栏」从**单点改动**变成**必须同时改两处**的显式行为，
  //      从而在 code review / git diff 里显眼可见。
  //   真正的兜底仍是 `_wbtmp/red-verify-ios.mjs` 的变异注入（V9 正是为它而设）。

  /** 读本文件自身源码（自检的唯一数据源）。 */
  const selfSrc = () => readFileSync(new URL(import.meta.url), 'utf8')

  it('🔴 自检：android 豁免基线必须仍是硬编码 toBe(7)（改成上界/区间即为放宽）', () => {
    // 🔴 2026-12-23 扩为**两侧**：新增的随包副本侧断言若不受本自检保护，就等于把 V9 抓出的
    //   那个逃逸形态（toBe(7) → toBeGreaterThan(0) 护栏照样全绿）在副本侧原样重开一遍。
    //
    // 🔴 锚定口径（首版扩两侧时自查出的自指假绿）：不能用 `src.indexOf(anchor)` ——
    //   anchor 字符串在本自检的数组字面量里**也出现一次**。若真断言被删，indexOf 会命中
    //   数组里那个副本，再往前找 opener 就找到**本自检自己**的 `it(`，而 body 里恰好含
    //   下面错误信息中的 `.toBe(7)` 字面文本 → 自检**假绿**（删了断言却报通过）。
    //   故要求 anchor 前紧邻 `('🔴 `（真断言标题的固定形态），并只截该断言自己的函数体。
    const src = selfSrc()
    for (const anchor of [
      '`android` 一词的豁免总量钉在基线', // dist 侧（第一节）；标题里 android 带反引号，锚点须一致
      '随包副本的 android 豁免总量也必须钉在基线 7', // 副本侧（第六节，2026-12-23 新增）
    ]) {
      const at = src.indexOf(`('🔴 ${anchor}`)
      expect(
        at,
        `🔴 找不到断言「${anchor}」（要求标题形如 \`('🔴 ${anchor}…\`）—— 整条被删了，` +
          '或标题被改写导致本自检失锚。删断言与断言通过在 vitest 里都是绿的，只能靠本条抓。',
      ).toBeGreaterThan(0)
      // 只截到本条断言结束（与 `_wbtmp/red-verify-ios.mjs` V15 的删除锚点同口径），
      // 避免窗口跨进下一条断言、把别处的 toBe(7) 当成本条证据。
      const end = src.indexOf('\n  })', at)
      expect(end, `🔴 找不到「${anchor}」断言的结束位置 —— 自检口径失效，请复核本条实现`).toBeGreaterThan(at)
      const body = src.slice(at, end)
      expect(
        /\.toBe\(7\)/.test(body),
        `🔴「${anchor}」的豁免基线断言被改弱：不再是 \`.toBe(7)\`。` +
          '基线数字只能随「产物里真的多了/少了一处框架探测」而变，且必须同步更新本条注释与' +
          ' `_wbtmp/red-verify-ios.mjs` 的 V9/V18。放宽成 toBeGreaterThan/区间 = 豁免面失控也不再报红。',
      ).toBe(true)
    }
  })

  it('🔴 自检：CAMEL_BLOCK 四类驼峰专名一个都不能少（少一类 = 那类安卓残留不再被扫）', () => {
    const src = selfSrc()
    const at = src.indexOf('const CAMEL_BLOCK')
    expect(at, '找不到 CAMEL_BLOCK 定义').toBeGreaterThan(0)
    const body = src.slice(at, at + 900)
    for (const [label, token] of [
      ['Health Connect', /Health\\s\*Connect/],
      ['Google Play', /Google\\s\*Play/],
      ['安卓系统 API 名', /SharedPreferences\|getSystemService\|AndroidManifest/],
      ['安卓支付 SDK', /alipaysdk/],
    ] as [string, RegExp][]) {
      expect(
        token.test(body),
        `🔴 CAMEL_BLOCK 丢了「${label}」这一类 —— 该类安卓专名进产物也不再报红。`,
      ).toBe(true)
    }
    // 每条正则必须带 g 标志（首版漏过：非 global 正则让 matchAll 直接抛 TypeError，
    // 当时那条扫描**根本没跑起来**，是 vitest 报错才发现）
    expect(
      (body.match(/\/gi?\]/g) ?? []).length,
      '🔴 CAMEL_BLOCK 里有正则缺 g 标志 → matchAll 会抛 TypeError（扫描根本没跑）',
    ).toBe(4)
  })

  it('🔴 自检：反「静默 skip」三条断言不得被挂上 skipIf（挂了就等于删掉）', () => {
    // 第〇节的价值**全在于它不用 skipIf**。一旦有人给它加上 skipIf(!iosDistReady())，
    // 它就会在 dist 变 web 时一起 skip —— 正是它要防的那个假绿。
    //
    // 🔴 实测校正（2026-12-22，红验证 V14 前的自查）：首版用
    //   `/it(?:\.skipIf\([^)]*\))?\($/.exec(before.trimEnd() + '(')` 提取 opener，
    //   **三条全部 NO MATCH**（源码里标题前是 `it('🔴 …`，正则要求紧邻 `(` 结尾，
    //   而 skipIf 形态的嵌套括号也让 `[^)]*` 失配）→ opener 恒为 '' → 本条**恒 pass**，
    //   是个空转断言。改为「比较两种 opener 谁更靠后」，并要求至少命中一个。
    const src = selfSrc()
    for (const title of [
      '随包副本存在时，平台清单必须存在',
      '随包副本的平台清单必须标明 ios',
      '随包副本存在时 dist 必须也是 ios 产物',
    ]) {
      const at = src.indexOf(title)
      expect(at, `找不到断言「${title}」—— 整条被删了？`).toBeGreaterThan(0)
      // 取标题前的一小段（断言 opener 一定紧邻标题：`it('🔴 <title>` 或
      // `it.skipIf(…)('🔴 <title>`），比较两种形态谁出现在更后面。
      const before = src.slice(Math.max(0, at - 160), at)
      const iSkip = before.lastIndexOf('it.skipIf(')
      const iPlain = before.lastIndexOf('it(')
      expect(
        Math.max(iSkip, iPlain),
        `🔴 在断言「${title}」前找不到 it( / it.skipIf( opener —— 自检口径失效，请复核本条实现`,
      ).toBeGreaterThanOrEqual(0)
      expect(
        iSkip > iPlain,
        `🔴 断言「${title}」被挂上了 skipIf —— 它会在 dist 变 web 时跟着一起 skip，` +
          '正好失去防「静默 skip 假绿」的作用。第〇节三条必须无条件执行。',
      ).toBe(false)
    }
  })

  it('🔴 自检：产物级断言确实存在且数量未缩水（整段被删也会「全绿」）', () => {
    // 「删掉断言」和「断言通过」在 vitest 输出里都是绿的。用**数量**做判据。
    //
    // 🔴 口径（首版把这里数错，实测 12 ≠ 17）：dist/.build-manifest.json 变 web 时
    //   **会跟着静默 skip 的**不止 `skipIf(!iosDistReady())` 那 12 条，还有第六节的
    //   `skipIf(!syncReady())` 5 条 —— 因为 syncReady() 的定义里也包含 iosDistReady()
    //   （见上方 `const syncReady = () => iosDistReady() && …`）。两种形态必须一起数，
    //   否则本条自检会把「少 5 条」误判成「少 5 条以外的情况」，数字也对不上实测。
    const src = selfSrc()
    // 12 条 = 第一节产物级实证 8 + 第二节驼峰专名 1 + 第三节随包分发非 JS 文件 3
    const nIos = (src.match(/it\.skipIf\(!iosDistReady\(\)\)\(/g) ?? []).length
    // 6 条 = 第六节「随包副本与 dist 同源」5 + 副本侧豁免基线 1（2026-12-23 阳性对照补）
    const nSync = (src.match(/it\.skipIf\(!syncReady\(\)\)\(/g) ?? []).length
    expect(
      nIos,
      `🔴 第一/二/三节产物级断言（skipIf(!iosDistReady())）从 12 条变成 ${nIos} 条。` +
        '少了 = 有断言被删；被改成无条件 = fresh clone 无 dist 时恒红。' +
        '增删都必须同步更新本数字与 `_wbtmp/red-verify-ios.mjs` 的对照组。',
    ).toBe(12)
    expect(
      nSync,
      `🔴 第六节「随包副本」断言（skipIf(!syncReady())）从 6 条变成 ${nSync} 条。` +
        'syncReady() 含 iosDistReady()，故清单变 web 时这 6 条也会静默 skip —— 属同批风险面。',
    ).toBe(6)
    // 合计 18：即「dist 清单被覆盖成 web 时会集体静默 skip」的断言总数，与第〇节
    // 头注释、`_wbtmp/red-verify-ios.mjs` 的 V6 变异预期保持同一口径。
    expect(nIos + nSync, '🔴 会静默 skip 的产物级断言总数变了（基线 18 = 12 + 6）').toBe(18)
  })

  it('🔴 自检：扫描器必须仍被以 --json 口径调用（改成人读输出 = 解析恒为空 = 假绿）', () => {
    const src = selfSrc()
    const at = src.indexOf('function scan(scope')
    expect(at, '找不到 scan() 定义').toBeGreaterThan(0)
    const body = src.slice(at, at + 800)
    expect(body.includes("'--json'"), '🔴 scan() 不再传 --json → JSON.parse 恒失败 → findings 恒为空 → 假绿').toBe(true)
    // 且必须区分「exit 1 = 有命中」与「其它 = 被拒」，否则被拒会被当成零命中
    expect(
      /err\.status === 1/.test(body),
      '🔴 scan() 不再按 exit code 区分「有命中」与「被拒」→ 扫描器被拒时会被当成零命中',
    ).toBe(true)
  })
})
