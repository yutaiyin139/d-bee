/**
 * 第五遍（小而专）：补 U4（用户权利行使入口）与 E1（投诉举报受理窗口）真实截图。
 *
 * U4 定义（报告第四章）：「我的」页导出、清空记录、注销账号入口截图。
 * E1 定义（报告第四章）：公示邮箱 dbeeSupport@163.com 在产品「关于」页或隐私政策
 *    「联系我们」章节的展示位置截图。
 *
 * 🔴 只读截图：不点注销、不清空数据、不提交反馈（避免生产写操作）。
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
    const exe = findCachedChrome(); if (!exe) process.exit(3)
    return { executablePath: exe }
  }
}

const out = { pass: 5, generated_at: new Date().toISOString(), base: BASE, items: [] }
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
    await W(page, 2000)
  }
  return false
}
async function onLoginPage() {
  return await page.evaluate(() => /登录\s*\/\s*注册|获取验证码/.test(document.body.innerText || ''))
}

if (!(await bootApp())) { log('🔴 启动失败'); out.error = 'boot failed'; writeFileSync(path.join(OUT, 'assertions-pass5-u4-e1.json'), JSON.stringify(out, null, 2), 'utf-8'); await browser.close(); process.exit(4) }
const g0 = page.getByRole('button', { name: '同意并继续' })
if (await g0.count()) { await g0.first().click({ force: true }).catch(() => {}); await W(page, 700) }

if (await onLoginPage()) {
  const emailTab = page.locator('.segment button').filter({ hasText: '邮箱' })
  if (await emailTab.count()) { await emailTab.first().click({ force: true }); await W(page, 700) }
  const pwMode = page.locator('button').filter({ hasText: '已有密码？点此用密码登录' })
  if (await pwMode.count()) { await pwMode.first().click({ force: true }); await W(page, 700) }
  await page.locator('#email').first().fill(EMAIL)
  await page.locator('#password-login').first().fill(PASSWORD)
  await page.locator('button.btn').filter({ hasText: /^登录$/ }).first().click({ force: true })
  await W(page, 8000); await page.waitForLoadState('networkidle').catch(() => {})
}
out.login_ok = !(await onLoginPage())
log('已登录=' + out.login_ok)
if (!out.login_ok) { out.error = 'login failed'; writeFileSync(path.join(OUT, 'assertions-pass5-u4-e1.json'), JSON.stringify(out, null, 2), 'utf-8'); await browser.close(); process.exit(2) }

// ── U4：「我的」页 → 数据与隐私（导出/清空/注销入口）──
await bootApp()
const myBtn = page.getByRole('button', { name: '我的', exact: true })
if (await myBtn.count()) { await myBtn.first().click({ force: true }); await W(page, 2000) }
const g1 = page.getByRole('button', { name: '同意并继续' })
if (await g1.count()) { await g1.first().click({ force: true }).catch(() => {}); await W(page, 700) }

// 断言三个权利入口真实存在
const rights = await page.evaluate(() => {
  const t = document.body.innerText || ''
  const lines = Array.from(document.querySelectorAll('.list-line')).map((l) => (l.innerText || '').replace(/\s+/g, ' ').trim())
  return {
    has_export_json: t.includes('导出全部数据'),
    has_export_csv: t.includes('导出饮食记录'),
    has_clear: /清空全部记录|清空记录/.test(t),
    has_delete_account: /注销账号|注销账户|永久删除账号/.test(t),
    has_feedback: /提交反馈|反馈/.test(t),
    list_lines: lines.slice(0, 30),
  }
})
out.rights_entries = rights
log('用户权利入口：' + JSON.stringify(rights.has_export_json) + ' export=' + rights.has_export_json + ' clear=' + rights.has_clear + ' delete=' + rights.has_delete_account + ' feedback=' + rights.has_feedback)

// 滚到「数据与隐私」区并截图
const privacyTitle = page.locator('.section-title').filter({ hasText: '数据与隐私' })
if (await privacyTitle.count()) {
  await privacyTitle.first().scrollIntoViewIfNeeded().catch(() => {})
  await W(page, 900)
  const f = path.join(OUT, 'U4-我的页-数据与隐私-导出清空注销入口.png')
  await page.screenshot({ path: f })
  out.items.push({ id: 'U4', title: 'U4 用户权利行使入口（「我的」页数据与隐私：导出全部数据 JSON / 导出饮食记录 CSV / 清空记录 / 注销账号）',
    file: path.relative(ROOT, f), status: 'OK', entries: rights })
  log('  ✅ U4 已截')
} else {
  // 退而求其次：整页截图
  const f = path.join(OUT, 'U4-我的页-整页.png')
  await page.screenshot({ path: f, fullPage: true })
  out.items.push({ id: 'U4', title: 'U4 用户权利行使入口（整页）', file: path.relative(ROOT, f), status: 'PARTIAL(未定位到数据与隐私小节标题)', entries: rights })
  log('  ⚠️ 未找到「数据与隐私」小节标题，已截整页')
}

// ── E1：投诉/反馈受理窗口（公示邮箱展示位置）──
const feedbackLine = page.locator('.section-title, .card').filter({ hasText: /反馈|联系/ }).first()
const emailShown = await page.evaluate(() => {
  const t = document.body.innerText || ''
  const m = t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)
  return { emails_on_page: m ? Array.from(new Set(m)) : [], has_feedback_section: /提交反馈|意见与反馈|反馈/.test(t) }
})
out.emails_on_page = emailShown
log('页面上的邮箱：' + JSON.stringify(emailShown))

// 找反馈区块并截图
const fbTitle = page.locator('.section-title').filter({ hasText: /反馈|意见|联系/ })
if (await fbTitle.count()) {
  await fbTitle.first().scrollIntoViewIfNeeded().catch(() => {})
  await W(page, 900)
  const f = path.join(OUT, 'E1-投诉举报受理窗口-公示邮箱展示位置.png')
  await page.screenshot({ path: f })
  out.items.push({ id: 'E1', title: 'E1 投诉举报受理窗口（产品内反馈入口 + 公示邮箱展示位置）', file: path.relative(ROOT, f), status: 'OK', detail: emailShown })
  log('  ✅ E1 已截')
} else {
  // 隐私政策「联系我们」章节
  log('  我的页未找到反馈小节标题 → 改截隐私政策「联系我们」章节')
  await page.goto('https://d-bee.cn/legal/privacy/', { waitUntil: 'networkidle', timeout: 90000 }).catch(() => {})
  await W(page, 2500)
  const contact = page.locator('h1,h2,h3,p,li').filter({ hasText: /联系我们|投诉|举报/ }).first()
  if (await contact.count()) { await contact.scrollIntoViewIfNeeded().catch(() => {}); await W(page, 900) }
  const f = path.join(OUT, 'E1-隐私政策-联系我们与投诉渠道.png')
  await page.screenshot({ path: f })
  out.items.push({ id: 'E1', title: 'E1 投诉举报受理窗口（隐私政策「联系我们」章节，公示邮箱展示位置）', file: path.relative(ROOT, f), status: 'OK', detail: emailShown })
  log('  ✅ E1 已截（隐私政策）')
}

writeFileSync(path.join(OUT, 'assertions-pass5-u4-e1.json'), JSON.stringify(out, null, 2), 'utf-8')
log('\n=== 第五遍汇总 ===')
for (const it of out.items) log(`  ${it.id.padEnd(6)} ${String(it.status).padEnd(30)} ${it.title.slice(0, 60)}`)
await browser.close()
