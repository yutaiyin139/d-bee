/**
 * App Store 商店截图生成器。
 *
 * 覆盖两类必填槽位：
 *   iPhone 6.3"（灵动岛中型屏）：viewport 393×852 @3x = 1179×2556
 *   iPad 12.9"（旧槽位）：viewport 1024×1366 @2x = 2048×2732（?full=1 解除 480px 宽限）
 *   iPad 13"（Apple 现用槽位，TARGETED_DEVICE_FAMILY=1,2 必填）：
 *       viewport 1032×1376 @2x = 2064×2752，8 个画面，native/full 两版
 *
 * `--ipad13` 专门出 13 英寸两套（真实渲染 + 铺满），不改原有 5 张图。
 *
 * 原理：起 vite dev → 逐个画面加载 store-preview.html?screen=xxx（已注入假 iOS 环境，
 * 付费墙按 App Store 形态渲染）→ 精确像素截图。
 *
 * 用法：
 *   node deploy/shot-store.mjs            # 用已运行的 dev server（默认 localhost:5173），iPhone+iPad 都出
 *   node deploy/shot-store.mjs --spawn    # 脚本自行拉起 dev server 再截图
 *   node deploy/shot-store.mjs --iphone   # 只出 iPhone
 *   node deploy/shot-store.mjs --ipad     # 只出 iPad
 *   PORT=5174 node deploy/shot-store.mjs  # 指定已运行端口
 *
 * 输出：deploy/screenshots/store/{iphone,ipad}-{today,log,report,paywall,me}.png
 * ⚠️ 截图用演示数据（preview-mock.ts），非真实用户记录；价格 ¥18/¥128/¥298 为硬编码回退值，与 ASC 定价一致。
 */
import { createRequire } from 'node:module'
import { mkdirSync, existsSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const WORKSPACE = process.env.PW_WORKSPACE || 'C:/Users/yuty/.workbuddy/binaries/node/workspace/'
const require = createRequire(WORKSPACE)
const { chromium } = require('playwright')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const OUT = path.join(__dirname, 'screenshots', 'store')
const PORT = process.env.PORT || '5173'
const BASE = `http://localhost:${PORT}/store-preview.html`
const SPAWN = process.argv.includes('--spawn')

// App Store 必填槽位精确像素（viewport × deviceScaleFactor）
const DEVICES = [
  {
    key: 'iphone',
    label: 'iPhone 6.3"（必填）',
    viewport: { width: 393, height: 852 },
    scale: 3, // = 1179×2556
    full: false,
  },
  {
    key: 'ipad',
    label: 'iPad 13"（Device Family=1,2 时必填）',
    viewport: { width: 1024, height: 1366 },
    scale: 2, // = 2048×2732
    full: true, // 解除 .app-shell/.tabbar 的 480px 宽限
  },
]

/**
 * 13 英寸 iPad：Apple App Store Connect 要求 2064×2752（竖屏）。
 * 两版并列产出：
 *   native —— 真实渲染（.app-shell 仍为 480px 居中列，与真机一致），推荐提交；
 *   full   —— 解除 480px 上限铺满版面，视觉更满，但不是真机实际布局，勿混用。
 * 两版都带 8 个画面，含用户点名的首页/尾页/支付/计划/报告/识别/AI。
 */
const IPAD13_DEVICES = [
  {
    key: 'ipad13-native',
    label: 'iPad 13" 真实渲染（推荐）',
    viewport: { width: 1032, height: 1376 },
    scale: 2, // = 2064×2752
    full: false,
    dir: 'ipad13-native',
  },
  {
    key: 'ipad13-full',
    label: 'iPad 13" 铺满版（非真机布局）',
    viewport: { width: 1032, height: 1376 },
    scale: 2,
    full: true,
    dir: 'ipad13-full',
  },
]

const wantIphone = process.argv.includes('--iphone')
const wantIpad = process.argv.includes('--ipad')
const wantIpad13 = process.argv.includes('--ipad13')
const ACTIVE = wantIpad13
  ? IPAD13_DEVICES
  : DEVICES.filter((d) => {
    if (wantIphone) return d.key === 'iphone'
    if (wantIpad) return d.key === 'ipad'
    return true
  })

const SHOTS = [
  ['today', '今日记录'],
  ['log', '记一餐'],
  ['report', '趋势报告'],
  ['paywall', '会员付费墙'],
  ['me', '我的'],
]

/**
 * [画面 key, 中文标签, URL 覆盖（可选）, 需等待的 DOM（可选）, 滚到底（可选）]
 * 'footer' 复用 'me' 页面但滚到底部，露出 SiteFooter 的备案号与法律文档入口 —— 即「尾页」。
 */
const IPAD13_SHOTS = [
  ['today', '首页'],
  ['plan', '计划页', null, '.plan-card'],
  ['report', '报告页', null, '.card'],
  ['scan', '识别页', null, '.sheet-head'],
  ['coach', 'AI页', null, '.coach-msg'],
  ['paywall', '支付页', null, '.pay-card'],
  ['me', '我的', null, '.hero'],
  ['footer', '尾页（备案与法律入口）', 'me', null, true],
]

function findCachedChrome() {
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
  let dirs = []
  try {
    dirs = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d))
  } catch {
    return null
  }
  dirs.sort((a, b) => parseInt(b.split('-')[1], 10) - parseInt(a.split('-')[1], 10))
  for (const d of dirs) {
    for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) {
      const p = path.join(base, d, rel)
      if (existsSync(p)) return p
    }
  }
  return null
}

async function launchOptions() {
  try {
    const b = await chromium.launch()
    await b.close()
    return {}
  } catch {
    const exe = findCachedChrome()
    if (!exe) {
      console.error('找不到可用的 chromium')
      process.exit(3)
    }
    return { executablePath: exe }
  }
}

async function waitForServer(url, timeoutMs = 40000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url)
      if (r.ok) return true
    } catch {
      /* 还没起 */
    }
    await new Promise((res) => setTimeout(res, 600))
  }
  return false
}

let devProc = null
if (SPAWN) {
  console.log('拉起 vite dev server …')
  devProc = spawn('npm', ['run', 'dev', '--', '--port', PORT, '--strictPort'], {
    cwd: ROOT,
    shell: true,
    stdio: 'ignore',
    detached: false,
  })
  const ok = await waitForServer(BASE)
  if (!ok) {
    console.error('dev server 启动超时')
    devProc?.kill()
    process.exit(4)
  }
} else {
  const ok = await waitForServer(BASE, 5000)
  if (!ok) {
    console.error(`未检测到 dev server（${BASE}）。先 npm run dev，或加 --spawn 让脚本自起。`)
    process.exit(5)
  }
}

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch(await launchOptions())

const errors = []
const results = []

for (const dev of ACTIVE) {
  console.log(`\n【${dev.label}】viewport ${dev.viewport.width}×${dev.viewport.height} @${dev.scale}x`)
  const ctx = await browser.newContext({ viewport: dev.viewport, deviceScaleFactor: dev.scale })
  const page = await ctx.newPage()
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${dev.key}] ${m.text()}`)
  })
  page.on('pageerror', (e) => errors.push(`[${dev.key}] ${String(e)}`))

  const shots = wantIpad13 ? IPAD13_SHOTS : SHOTS
  const dir = dev.dir ? path.join(OUT, dev.dir) : OUT
  mkdirSync(dir, { recursive: true })

  for (const [shot, label, urlOverride, waitFor, scrollBottom] of shots) {
    const screen = urlOverride ?? shot
    const qs = dev.full ? `?screen=${screen}&full=1` : `?screen=${screen}`
    await page.goto(`${BASE}${qs}`, { waitUntil: 'networkidle' })
    // 等 tabbar 与各卡片渲染稳定（图表/动画留足时间）
    await page.waitForSelector('.tabbar', { timeout: 8000 }).catch(() => {})
    if (waitFor) await page.waitForSelector(waitFor, { timeout: 8000 }).catch(() => {})
    await page.waitForTimeout(1400)
    // 「尾页」：滚到页面底部，露出 SiteFooter 的 App 备案号与三份法律文档入口
    if (scrollBottom) {
      await page.evaluate(() => {
        document.documentElement.scrollTop = document.documentElement.scrollHeight
        document.body.scrollTop = document.body.scrollHeight
      })
      await page.waitForTimeout(500)
    }
    const file = path.join(dir, dev.dir ? `${shot}.png` : `${dev.key}-${shot}.png`)
    await page.screenshot({ path: file, fullPage: false })
    results.push([dev.key, shot, label, file])
    console.log(`  ✅ ${label.padEnd(6)} → ${path.relative(ROOT, file)}`)
  }
  await ctx.close()
}

await browser.close()
if (devProc) devProc.kill()

console.log('─'.repeat(48))
console.log(`共 ${results.length} 张，输出目录：${path.relative(ROOT, OUT)}`)
for (const dev of ACTIVE) {
  const n = results.filter((r) => r[0] === dev.key).length
  console.log(`  ${dev.key}: ${n} 张 · ${dev.viewport.width * dev.scale}×${dev.viewport.height * dev.scale}`)
}
if (errors.length) console.log(`页面报错 ${errors.length} 条：`, errors.slice(0, 3))
else console.log('页面报错：0 条')
