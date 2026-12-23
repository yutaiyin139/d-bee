/**
 * 第四遍（小而专）：诚实取证 S6—S9 的 Pro 闸门真实状态。
 *
 * 事实：src/pages/ProfileScreen.tsx:910 的「导出全部数据（JSON）」在 pro=false 时
 *   渲染的是纯文本「Pro ›」（没有可点的「导出」按钮），点击 list-line 只 openPaywall。
 *   → 审核演示账户未开通 Pro，导出 JSON 无法在生产环境真实触发。
 *
 * 本脚本只读取证：断言闸门 DOM 形态 + 截付费墙真实文案。
 * 🔴 不发兑换码、不开 Pro、不改任何生产数据（属生产变更，须用户批准）。
 */
import { createRequire } from 'node:module'
import { existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WORKSPACE = process.env.PW_WORKSPACE || 'C:/Users/yuty/.workbuddy/binaries/node/workspace/'
const require = createRequire(WORKSPACE)
const { chromium } = require('playwright')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const OUT = path.join(ROOT, 'docs', '算法备案补正-2026-12-21', 'AI标识取证')
mkdirSync(OUT, { recursive: true })

const BASE = 'https://d-bee.cn/app/'
const EMAIL = 'dbeesupport@163.com'
const PASSWORD = '888888'
const W = (p, ms = 500) => p.waitForTimeout(ms)
const log = (...a) => console.log(...a)

function findCachedChrome() {
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
  let dirs = []
  try { dirs = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)) } catch { return null }
  dirs.sort((a, b) => parseInt(b.split('-')[1], 10) - parseInt(a.split('-')[1], 10))
  for (const d of dirs) for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) {
    const p = path.join(base, d, rel); if (existsSync(p)) return p
  }
  return null
}
async function launchOptions() {
  try { const b = await chromium.launch(); await b.close(); return {} } catch {
    const exe = findCachedChrome(); if (!exe) { console.error('no chromium'); process.exit(3) }
    return { executablePath: exe }
  }
}

const browser = await chromium.launch(await launchOptions())
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 })
const page = await ctx.newPage()

async function bootApp() {
  for (let i = 1; i <= 6; i++) {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 90000 }).catch(() => {})
    await W(page, 3500)
    const st = await page.evaluate(() => ({ boot: !!document.getElementById('dbee-boot-error'),
      kids: (document.getElementById('root') || { childElementCount: -1 }).childElementCount }))
    if (!st.boot && st.kids > 0) return true
    log(`  ⚠️ 启动失败第 ${i} 次，重试`); await W(page, 2000)
  }
  return false
}

const out = { pass: 4, generated_at: new Date().toISOString(), base: BASE, account: EMAIL }

if (!(await bootApp())) { log('🔴 启动失败'); await browser.close(); process.exit(4) }
const g = page.getByRole('button', { name: '同意并继续' })
if (await g.count()) { await g.first().click({ force: true }).catch(() => {}); await W(page, 700) }

// 🔴 登录判定修正（第四遍踩坑）：登录页**默认是手机号模式**，此时 DOM 里没有
//   #password-login，用「#password-login 是否存在」判断登录态会把「还在登录页」
//   误判成「已登录」→ 后续全部找不到元素。改为直接找登录页特征标记。
async function onLoginPage() {
  return await page.evaluate(() => {
    const t = document.body.innerText || ''
    return /登录\s*\/\s*注册|获取验证码/.test(t)
  })
}
async function login() {
  if (!(await onLoginPage())) { log('  已是登录态，跳过登录'); return true }
  const emailTab = page.locator('.segment button').filter({ hasText: '邮箱' })
  if (await emailTab.count()) { await emailTab.first().click({ force: true }); await W(page, 700) }
  const pwMode = page.locator('button').filter({ hasText: '已有密码？点此用密码登录' })
  if (await pwMode.count()) { await pwMode.first().click({ force: true }); await W(page, 700) }
  await page.locator('#email').first().fill(EMAIL)
  await page.locator('#password-login').first().fill(PASSWORD)
  await page.locator('button.btn').filter({ hasText: /^登录$/ }).first().click({ force: true })
  await W(page, 8000); await page.waitForLoadState('networkidle').catch(() => {})
  const ok = !(await onLoginPage())
  log('  登录结果=' + ok)
  return ok
}
out.login_ok = await login()
if (!out.login_ok) {
  out.error = '登录未成功，无法取证导出闸门'
  writeFileSync(path.join(OUT, 'assertions-pass4-export-gate.json'), JSON.stringify(out, null, 2), 'utf-8')
  await browser.close(); process.exit(2)
}

// 进「我的」
await bootApp()
const myBtn = page.getByRole('button', { name: '我的', exact: true })
if (await myBtn.count()) { await myBtn.first().click({ force: true }); await W(page, 1500) }
const g2 = page.getByRole('button', { name: '同意并继续' })
if (await g2.count()) { await g2.first().click({ force: true }).catch(() => {}); await W(page, 700) }

// 断言导出行的 Pro 闸门 DOM 形态
const gate = await page.evaluate(() => {
  const lines = Array.from(document.querySelectorAll('.list-line'))
  const hit = lines.find((l) => (l.innerText || '').includes('导出全部数据'))
  if (!hit) return { found: false }
  const btn = hit.querySelector('button')
  const val = hit.querySelector('.val')
  return {
    found: true,
    line_text: (hit.innerText || '').replace(/\s+/g, ' ').trim(),
    has_export_button: !!btn,
    export_button_text: btn ? (btn.innerText || '').trim() : null,
    val_text: val ? (val.innerText || '').replace(/\s+/g, ' ').trim() : null,
    shows_pro_tag: !!(val && /Pro/.test(val.innerText || '')),
  }
})
out.export_gate = gate
log('导出闸门 DOM 形态：' + JSON.stringify(gate))

const expLine = page.locator('.list-line').filter({ hasText: /导出全部数据/ }).first()
if (await expLine.count()) {
  await expLine.scrollIntoViewIfNeeded().catch(() => {})
  await W(page, 700)
  await page.screenshot({ path: path.join(OUT, 'S6-我的页-数据导出入口-Pro闸门.png') })
  out.s6_file = path.relative(ROOT, path.join(OUT, 'S6-我的页-数据导出入口-Pro闸门.png'))
  // 点击 → 付费墙
  await expLine.click({ force: true }).catch(() => {})
  await W(page, 2500)
  const paywall = await page.evaluate(() => {
    const d = Array.from(document.querySelectorAll('[role="dialog"], .sheet')).map((x) => (x.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 500))
    return d.filter(Boolean)
  })
  out.paywall_text = paywall
  log('付费墙文案：' + JSON.stringify(paywall).slice(0, 400))
  await page.screenshot({ path: path.join(OUT, 'S7-导出Pro闸门-付费墙真实文案.png') })
  out.s7_file = path.relative(ROOT, path.join(OUT, 'S7-导出Pro闸门-付费墙真实文案.png'))
}

out.conclusion = gate.found && !gate.has_export_button && gate.shows_pro_tag
  ? 'PRO_GATED_CONFIRMED：导出按钮不存在，仅渲染「Pro ›」标记 → 审核演示账户未开通 Pro，无法在生产环境真实触发导出'
  : 'INCONCLUSIVE：闸门形态与预期不符，需人工核对'
log('\n结论：' + out.conclusion)

writeFileSync(path.join(OUT, 'assertions-pass4-export-gate.json'), JSON.stringify(out, null, 2), 'utf-8')
await browser.close()
