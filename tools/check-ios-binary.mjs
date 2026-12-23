/**
 * 🔴🔴 iOS 提审产物零 Android 扫描器（2026-12-22 · Guideline 2.3.10 整改的验收闸门）。
 *
 * ## 为什么必须有它
 *
 * Apple 第三次拒审原文：*"Revise the app's binary to remove Android references."*
 * 关键词是 **binary**。源码里 `if (isIOS())` 隐藏界面**不够**——字符串常量仍在
 * bundle 里，Apple 的静态扫描照样命中。本脚本扫**产物**（`dist/` 与随包副本
 * `ios/App/App/`），铁律 #13：本地绿 ≠ 产物绿，提审前必须实证产物零命中。
 *
 * ## 扫什么（任一命中即 exit 1，禁止提审）
 *
 *   1. 安卓厂商/系统专名：华为·小米·OPPO·vivo·荣耀·Health Connect·Google Play·
 *      SharedPreferences·OpenSDK·微信运动·应用宝·鸿蒙 等；
 *   2. 「安卓」中文字样（设备目录 note、手表手环文案都曾用它）；
 *   3. `android` 一词（词边界、大小写不敏感）——仅豁免平台探测代码形态，见下；
 *   4. 支付宝生产 AppID `2021007122635998` 与安卓支付 SDK 名
 *      （iOS 包内出现第三方支付 = 另撞 Guideline 3.1.1）；
 *   5. Android 专属原生插件名 `@dbee/alipay`、`@capgo/capacitor-wechat`
 *      （`ios/App/App/capacitor.config.json` 随 .ipa 分发，其 `"android"` 键
 *      就是 2.3.10 的第三层残留）。
 *
 * ## `\uXXXX` 陷阱（既有纪律）
 *
 * vite 产物把中文转义成 `\uXXXX`，**直接 grep 中文必假阴性**。本脚本先把每个
 * 文本文件做 `\uXXXX` 解码再匹配——2026-12-15 mini 产物扫描已验证此坑。
 *
 * ## `android` 一词的豁免规则（框架噪声 vs 真残留）
 *
 * Capacitor 运行时**必须**自带平台探测（`getPlatform()==="android"`、
 * `platformName()` 归一、诊断上报三元分支）——全世界的 Capacitor App 都带着
 * 这些代码上架 App Store，它不是 2.3.10 打击的对象。豁免**只认代码形态**、
 * 按命中位置的紧邻字符判定（不做长窗口签名——terser 混淆名跨构建漂移，
 * 长窗口签名白名单既不稳定又难人工复核，2026-12-22 首版实测已弃用）：
 *
 *   · `==="android"` / `=="android"` / `!=="android"`（等值比较，含反向）
 *   · `?"android":`（三元返回平台字符串）
 *   · `case"android":`（switch 分支）
 *
 * 其余一切形态——JSON 键 `"android":{...}`、文案「Android 应用：…」、
 * 目录值 `vendor:"android-other"`、注释 `V8（Android/Chrome）`——一律 BLOCK。
 * 想放行新形态必须在本文件**显式加规则并写明理由**，护栏才可能变绿；
 * 「悄悄混进一句安卓文案」不可能被静默放过（文案里的 android 前后没有
 * `===`/`?`/`case`，必命中 BLOCK）。
 *
 * 中文厂商名不设豁免：iOS 产物里出现「华为/小米/微信运动/Health Connect」
 * 没有任何框架噪声借口。
 *
 * ## 用法
 *
 *   node tools/check-ios-binary.mjs           # 扫 dist/ + ios/App/App/（提审默认口径）
 *   node tools/check-ios-binary.mjs dist      # 只扫 dist/
 *   node tools/check-ios-binary.mjs ios       # 只扫随包副本
 *   node tools/check-ios-binary.mjs --json    # 机器可读输出（护栏/CI 用）
 *
 * 🔴 语义前提：本脚本默认产物是 **iOS 构建**（`node tools/build-native.mjs ios`）。
 *   Web/Android 构建的 dist 合法地含有安卓文案，扫了必红——那不是误报，
 *   是提醒你「这份 dist 不是 iOS 包，别拿去 cap sync ios」。
 *
 * 退出码：0 = 零命中（可提审）；1 = 有 BLOCK 命中（🔴 禁止提审）；2 = 用法错误。
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 需要按文本扫描的扩展名（.map 若有也扫——sourcemap 含源码原文，同样随包泄露）。 */
const TEXT_EXT = new Set([
  '.js', '.mjs', '.cjs', '.html', '.css', '.json', '.map', '.txt',
  '.webmanifest', '.svg', '.xml', '.plist', '.swift',
])

/** BLOCK 级模式：iOS 产物里出现即拒审风险，无豁免。 */
const BLOCK_PATTERNS = [
  ['安卓厂商健康', /华为|荣耀运动|小米运动|小米健康|OPPO\s*健康|vivo\s*运动|Health\s*Connect|HMS\s*Health|Mi\s*Fitness/gi],
  ['安卓分发/商店', /Google\s*Play|应用宝|\.apk\b|APK\s*下载/gi],
  ['安卓系统 API 名', /SharedPreferences|OpenSDK\s*for\s*Android|微信\s*OpenSDK|getSystemService|AndroidManifest/g],
  ['安卓支付 SDK', /2021007122635998|@dbee\/alipay|@capgo\/capacitor-wechat|alipaysdk|com\.alipay\.sdk/g],
  ['安卓/鸿蒙中文字样', /安卓|鸿蒙|HarmonyOS/gi],
]

/**
 * ⚠️ 刻意**不拦**的词（写在这里是决策留痕，防止后人「顺手加严」）：
 *
 *   · 「微信运动」/「微信小程序」：属微信生态，**不是** Android 引用，不在 2.3.10
 *     打击面内。更重要的是，隐私政策如实披露小程序端的步数收集行为是
 *     **PIPL 第 17 条的法律必需**——iOS App 内展示的是公司级完整隐私政策，
 *     为过审而删掉这段 = 披露不完整（合规风险 > 审核风险）。
 *     故 legal.ts 的微信运动句**保留**，本扫描器不拦。
 *   · 「小米粥 / 小米椒 / 锅巴（小米）」等食物名：`foodsData*.ts` 里的食材，
 *     与小米公司无关。故厂商模式用「小米运动/小米健康」而非裸「小米」。
 *   · `Cordova` / `Capacitor`：跨端框架名，iOS 侧同样在用（Apache Cordova 是
 *     Capacitor 的前身，iOS 工程里确有 CDV* 类），非 Android 专属。
 */


/**
 * `android` 一词单独扫：词边界 = 前后都不是 ASCII 字母。
 * （`androidScheme`/`AndroidManifest` 这类驼峰复合词由各自规则负责：
 * 前者是 Capacitor 必填键、词边界不命中；后者在 BLOCK 模式里。）
 */
const ANDROID_WORD = /(?<![A-Za-z])android(?![A-Za-z])/gi

/**
 * 平台探测代码形态豁免：返回豁免理由，或 null（= BLOCK）。
 * 只看命中位置**紧邻**的字符，minified 产物里无空白，形态判定是确定的。
 * 🔴 每条豁免都必须对应「所有 Capacitor App 共有」的框架代码；新增须写明理由。
 */
function androidWordExemption(text, idx) {
  const W = 'android'.length
  const after = text.slice(idx + W)
  // 所有豁免形态里 android 都包在双引号里；不是 `"android"` 直接 BLOCK
  if (text[idx - 1] !== '"' || !after.startsWith('"')) return null
  const rest = after.slice(1)
  const before = text.slice(Math.max(0, idx - 4), idx - 1) // 引号前最多 3 字符
  // ① 等值比较：==="android" / =="android" / !=="android" / !="android"（含反向 "android"===）
  if (/(?:[!=]==?)$/.test(before)) return '平台等值比较（Capacitor 探测 / platform.ts / 支付分派）'
  if (/^[=!]==?/.test(rest)) return '平台等值比较（反向）'
  // ② 三元返回平台字符串：?"android":
  if (before.endsWith('?') && rest.startsWith(':')) return '三元平台分支（诊断上报）'
  // ③ switch 分支：case"android":
  if (before.endsWith('case') && rest.startsWith(':')) return 'switch 平台分支'
  return null
}

/** 把 \uXXXX 转义还原成真中文（vite/Taro 产物中文一律转义，不解码必假阴性）。 */
const UESC = /\\u([0-9a-fA-F]{4})/g
function decode(s) {
  return s.replace(UESC, (_, g) => String.fromCharCode(parseInt(g, 16)))
}

async function* walk(dir) {
  let entries
  try {
    entries = await readdir(dir)
  } catch {
    return
  }
  for (const name of entries) {
    const full = path.join(dir, name)
    const st = await stat(full)
    if (st.isDirectory()) yield* walk(full)
    else yield full
  }
}

async function collectFiles(target) {
  const st = await stat(target).catch(() => null)
  if (!st) return null
  if (!st.isDirectory()) return [target]
  const out = []
  for await (const f of walk(target)) {
    if (TEXT_EXT.has(path.extname(f).toLowerCase())) out.push(f)
  }
  return out
}

// ---------- 参数 ----------
const args = process.argv.slice(2)
const asJson = args.includes('--json')
const scopes = args.filter((a) => !a.startsWith('--'))
const wantDist = scopes.length === 0 || scopes.includes('dist')
const wantIos = scopes.length === 0 || scopes.includes('ios')
if (scopes.some((s) => !['dist', 'ios'].includes(s))) {
  console.error('用法：node tools/check-ios-binary.mjs [dist] [ios] [--json]')
  process.exit(2)
}

const targets = []
if (wantDist) targets.push(['dist', path.join(ROOT, 'dist')])
if (wantIos) {
  targets.push(['ios/public', path.join(ROOT, 'ios', 'App', 'App', 'public')])
  // 🔴 capacitor.config.json 在 public/ 之外、随 .ipa 分发，必须单独扫
  targets.push(['ios/cfg', path.join(ROOT, 'ios', 'App', 'App', 'capacitor.config.json')])
  targets.push(['ios/config.xml', path.join(ROOT, 'ios', 'App', 'App', 'config.xml')])
  targets.push(['ios/Info.plist', path.join(ROOT, 'ios', 'App', 'App', 'Info.plist')])
}

const findings = []
const exempted = [] // 豁免留痕：--json 时输出，人工复核豁免面是否失控
let scanned = 0

/**
 * 🔴 前置校验：确认 dist/ 确实是 iOS 产物（2026-12-22 实测踩坑后新增）。
 *
 * 场景：native 与 web **共用 `dist/`**，`npm run build` 会静默覆盖它。若此时跑本扫描器，
 * 会得到几十条「安卓厂商健康」命中 —— 那不是整改失效，是**扫错了对象**。
 * 更危险的是反向误判：有人看到红以为要回去改代码，或看到 0 命中以为 iOS 包干净
 * （其实是 Web 产物里恰好没被扫到的部分）。
 *
 * 故读 `dist/.build-manifest.json`（由 tools/build-native.mjs 写入）：
 *   · 清单缺失或 targetPlatform ≠ 'ios' → 明确报错并要求重建，不做扫描；
 *   · 只在扫 dist 口径时校验（扫 ios/App/App/ 随包副本不受此约束：那份内容
 *     由 cap sync 决定，其正确性由 build-native.mjs 的 sync 前校验保证）。
 */
async function assertDistIsIosBuild() {
  const { readFile } = await import('node:fs/promises')
  let manifest = null
  try {
    manifest = JSON.parse(await readFile(path.join(ROOT, 'dist', '.build-manifest.json'), 'utf8'))
  } catch {
    // 清单不存在
  }
  if (manifest?.targetPlatform === 'ios') return
  console.error(
    '\n💥 拒绝扫描：dist/ 当前不是 iOS 产物。\n' +
      `   清单读到：${manifest ? `targetPlatform=${manifest.targetPlatform}（构建于 ${manifest.builtAt}）` : '（无清单 → 可能是 npm run build 的 Web 产物，或旧版构建脚本产出）'}\n` +
      '   🔴 此时扫描结果无意义：Web/Android 产物**合法地**含有安卓文案，扫了必红，\n' +
      '      那不是整改失效，是扫错了对象。\n' +
      '   正确做法：node tools/build-native.mjs ios release sync   （会同时写入平台清单）\n',
  )
  process.exit(1)
}

if (wantDist) await assertDistIsIosBuild()

for (const [label, target] of targets) {
  const files = await collectFiles(target)
  if (files === null) {
    if (!asJson) console.warn(`⚠️  [${label}] ${path.relative(ROOT, target)} 不存在，跳过（未构建？）`)
    continue
  }
  for (const f of files) {
    scanned += 1
    const raw = await readFile(f, 'utf8')
    const text = decode(raw)
    const rel = path.relative(ROOT, f)

    for (const [pname, re] of BLOCK_PATTERNS) {
      re.lastIndex = 0
      let m
      while ((m = re.exec(text)) !== null) {
        const s = Math.max(0, m.index - 80)
        findings.push({
          level: 'BLOCK',
          scope: label,
          file: rel,
          pattern: pname,
          window: text.slice(s, m.index + m[0].length + 80).replace(/\s+/g, ' '),
        })
      }
    }

    ANDROID_WORD.lastIndex = 0
    let m
    while ((m = ANDROID_WORD.exec(text)) !== null) {
      const why = androidWordExemption(text, m.index)
      const s = Math.max(0, m.index - 100)
      const window = text.slice(s, m.index + 107).replace(/\s+/g, ' ')
      if (why) {
        exempted.push({ scope: label, file: rel, why, window })
        continue
      }
      findings.push({
        level: 'BLOCK',
        scope: label,
        file: rel,
        pattern: 'android-一词（非平台探测代码形态）',
        window,
      })
    }
  }
}

// ---------- 输出 ----------
if (asJson) {
  console.log(JSON.stringify({ ok: findings.length === 0, scanned, findings, exempted }, null, 2))
} else {
  console.log('='.repeat(72))
  console.log('🔍 iOS 提审产物零 Android 扫描（Guideline 2.3.10 / 3.1.1）')
  console.log(`   扫描 ${scanned} 个文本文件；口径：${targets.map((t) => t[0]).join(', ')}`)
  console.log('='.repeat(72))
  if (findings.length === 0) {
    console.log('✅ 零命中：产物中不含安卓厂商文案、「安卓/鸿蒙」字样、Android 系统 API 名、')
    console.log('   安卓支付 SDK、支付宝 AppID、Android 专属插件名；`android` 一词仅剩')
    console.log(`   ${exempted.length} 处平台探测代码形态（Capacitor 框架噪声，全部留痕于 --json 的 exempted）。`)
    console.log('   （铁律 #13：此为产物级实证，可进入 Archive 提审流程。）')
  } else {
    console.log(`💥 ${findings.length} 处命中 —— 🔴 禁止提审：`)
    for (const fd of findings) {
      console.log(`\n[BLOCK] ${fd.file}  ← ${fd.pattern}`)
      console.log(`   …${fd.window}…`)
    }
    console.log('\n修复指引：')
    console.log('  · 中文厂商文案/设备目录 → src/ 侧用 __TARGET_PLATFORM__ 构建期分叉（terser 折叠）')
    console.log('  · legal 静态页/法律文案 → node tools/build-native.mjs ios（gen-legal-static 同平台）')
    console.log('  · capacitor.config.json → 确认 cap sync 时带 D_BEE_TARGET_PLATFORM=ios（A6）')
    console.log('  · alipay/wechatPay chunk → src/lib/payment/checkout.ts 的构建期分叉（A5）')
    console.log('  · index.html 排障注释 → 直接改写注释措辞（注释随 HTML 原样分发）')
    console.log('  · 若确属框架噪声 → 在 androidWordExemption() **显式加规则并注明理由**，禁止放宽 BLOCK 模式')
  }
}
process.exit(findings.length === 0 ? 0 : 1)
