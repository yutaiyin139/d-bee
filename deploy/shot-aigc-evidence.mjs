/**
 * 算法备案补正 · AI 生成内容显式标识「活体取证」脚本（2026-12-21）
 *
 * 目的：为《算法安全自评估报告》S1—S5 提供**可机验**的产品界面证据。
 *   不只截图，还在截图瞬间从 DOM 里抽取每一个 `.ai-badge` / `.ai-gen-note` /
 *   `.ai-gen-kind` 的真实文本与包围盒，落成 JSON 断言文件。
 *   —— 这比像素猜色强得多：审核员可核对「截图里的标识」与「DOM 断言里的标识」一致。
 *
 * 环境：https://d-bee.cn/app/ 生产 Web，官方审核演示账户 dbeesupport@163.com/888888
 * 纪律：🔴 真实环境真实账号，绝不 PS、绝不伪造、绝不拼接。
 *      取不到就如实记 status:"MISSING" + reason，不拿别的图顶替。
 *
 * 用法：node deploy/shot-aigc-evidence.mjs
 * 输出：docs/算法备案补正-2026-12-21/AI标识取证/S*.png + assertions.json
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
const VP = { width: 393, height: 852 }
const SCALE = 2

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

/** 从 DOM 抽取所有 AI 标识元素的真实文本与位置（机验断言） */
async function assertAiLabels(page) {
  return await page.evaluate(() => {
    const grab = (sel) => Array.from(document.querySelectorAll(sel)).map((el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return {
        text: (el.textContent || '').trim().slice(0, 160),
        cls: el.className && String(el.className),
        box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        visible: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none',
        bg: cs.backgroundColor,
        color: cs.color,
      }
    })
    return {
      url: location.href,
      title: document.title,
      captured_at: new Date().toISOString(),
      badge_count: document.querySelectorAll('.ai-badge').length,
      note_count: document.querySelectorAll('.ai-gen-note').length,
      kind_count: document.querySelectorAll('.ai-gen-kind').length,
      badges: grab('.ai-badge'),
      notes: grab('.ai-gen-note'),
      kinds: grab('.ai-gen-kind'),
      // 反向证据：页面上有没有 .coach-ai-hint / 手写文案
      ai_hint_texts: grab('.coach-ai-hint').map((x) => x.text),
      body_has_ai_generated_zh: (document.body.innerText || '').includes('AI生成'),
      body_has_rengong_zh: (document.body.innerText || '').includes('人工智能生成'),
    }
  })
}

const results = []

async function shoot(page, id, title, opts = {}) {
  const file = path.join(OUT, `${id}.png`)
  await W(page, opts.wait ?? 700)
  if (opts.scroll) await page.evaluate((y) => { window.scrollTo(0, y) }, opts.scroll).catch(() => {})
  if (opts.scrollInto) {
    await page.locator(opts.scrollInto).first().scrollIntoViewIfNeeded().catch(() => {})
    await W(page, 400)
  }
  const before = await assertAiLabels(page)
  await page.screenshot({ path: file, fullPage: opts.fullPage ?? false })
  const rec = {
    id, title, file: path.relative(ROOT, file),
    url: before.url,
    badge_count: before.badge_count,
    note_count: before.note_count,
    kind_count: before.kind_count,
    badges: before.badges.filter((b) => b.visible),
    notes: before.notes.filter((b) => b.visible),
    kinds: before.kinds.filter((b) => b.visible),
    ai_hint_texts: before.ai_hint_texts,
    body_has_ai_generated_zh: before.body_has_ai_generated_zh,
    body_has_rengong_zh: before.body_has_rengong_zh,
    captured_at: before.captured_at,
    status: before.badge_count > 0 ? 'OK' : 'NO_BADGE_IN_DOM',
  }
  results.push(rec)
  log(`  [${rec.status}] ${id} ${title} :: badge=${rec.badge_count} note=${rec.note_count} kind=${rec.kind_count} url=${rec.url}`)
  return rec
}

const browser = await chromium.launch(await launchOptions())
const ctx = await browser.newContext({ viewport: VP, deviceScaleFactor: SCALE })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))

// ── 0. 登录 ────────────────────────────────────────────────
log('\n=== 登录生产 Web（审核演示账户）===')
await page.goto(BASE, { waitUntil: 'networkidle', timeout: 90000 })
await W(page, 1200)

// 隐私同意门
const agree = page.getByRole('button', { name: '同意并继续' })
if (await agree.count()) { await agree.first().click(); await W(page, 800); log('  已同意隐私门') }

// 切到邮箱通道
const emailTab = page.locator('.segment button').filter({ hasText: '邮箱' })
if (await emailTab.count()) { await emailTab.first().click(); await W(page, 600); log('  已切邮箱通道') }

// 切到密码登录
const pwMode = page.locator('button').filter({ hasText: '已有密码？点此用密码登录' })
if (await pwMode.count()) { await pwMode.first().click(); await W(page, 600); log('  已切密码登录') }

const em = page.locator('#email')
if (await em.count()) { await em.first().fill(EMAIL); log('  已填邮箱') } else { log('  🔴 找不到 #email') }
const pw = page.locator('#password-login')
if (await pw.count()) { await pw.first().fill(PASSWORD); log('  已填密码') } else { log('  🔴 找不到 #password-login') }

await page.screenshot({ path: path.join(OUT, 'L0-登录页-已填审核账号.png') })
const loginBtn = page.locator('button.btn').filter({ hasText: /^登录$/ })
if (await loginBtn.count()) { await loginBtn.first().click(); log('  已点登录') }
await W(page, 6000)
await page.waitForLoadState('networkidle').catch(() => {})
await W(page, 1500)

const afterLoginUrl = page.url()
const loggedIn = !(await page.locator('#password-login').count())
log(`  登录后 URL=${afterLoginUrl}  已登录=${loggedIn}`)
await page.screenshot({ path: path.join(OUT, 'L1-登录后落地页.png') })
results.push({ id: 'L1', title: '登录成功落地页（审核演示账户）', file: path.relative(ROOT, path.join(OUT, 'L1-登录后落地页.png')), url: afterLoginUrl, status: loggedIn ? 'OK' : 'LOGIN_FAILED', note: loggedIn ? '审核演示账户可登录生产环境' : '登录未成功，后续 S* 无法取证' })

if (!loggedIn) {
  log('\n🔴 登录失败，终止取证（不伪造截图）')
  writeFileSync(path.join(OUT, 'assertions.json'), JSON.stringify({ generated_at: new Date().toISOString(), base: BASE, account: EMAIL, login_ok: false, results, page_errors: errs.slice(0, 5) }, null, 2), 'utf-8')
  await browser.close()
  process.exit(2)
}

// 通用导航
async function tab(name) {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 90000 }); await W(page, 900)
  const b = page.getByRole('button', { name, exact: true })
  if (await b.count()) { await b.first().click({ force: true }); await W(page, 900); return true }
  const l = page.locator('button').filter({ hasText: name })
  if (await l.count()) { await l.first().click({ force: true }); await W(page, 900); return true }
  return false
}
async function myPage() { return tab('我的') }
async function clickText(txt) {
  const l = page.locator('button, .list-line, [role="button"]').filter({ hasText: txt })
  if (await l.count()) { await l.first().click({ force: true }); await W(page, 800); return true }
  return false
}

// ── S4 健康计划/体重管理方案（HealthPlanSheet:262 模型建议卡）──
log('\n=== S4 健康计划（体重管理方案 → 模型建议）===')
await myPage()
const s4ok = await clickText('体重管理方案')
if (s4ok) {
  await W(page, 1500)
  await shoot(page, 'S4-健康计划-模型建议AI标识', 'S4 健康计划页「模型建议」AI 生成显式标识', { scrollInto: '.ai-gen-note' })
} else {
  results.push({ id: 'S4', title: '健康计划', status: 'MISSING', reason: '未能打开体重管理方案' })
}

// ── S1 AI 问答（问问小蜜 CoachSheet）──
log('\n=== S1 AI 饮食问答（问问小蜜）===')
await tab('今日')
const coach = page.locator('button').filter({ hasText: /问问小蜜/ })
if (await coach.count()) {
  await coach.first().click({ force: true }); await W(page, 1500)
  await shoot(page, 'S1-AI问答-对话区AI标识', 'S1 AI 饮食问答界面标识（对话区标题角标 + 输入区上方整行说明）')
  // 发一条真实问题，取 AI 回复气泡的逐条标识
  const aiInput = page.locator('.coach-input input, .coach-input textarea').first()
  if (await aiInput.count()) {
    await aiInput.fill('晚上饿了吃什么比较友好？'); await W(page, 400)
    const send = page.locator('button').filter({ hasText: /^发送$/ })
    if (await send.count()) { await send.first().click({ force: true }) }
    log('  已发送问题，等待模型回复…')
    await W(page, 16000)
    await shoot(page, 'S1b-AI问答-回复气泡逐条AI标识', 'S1b AI 回复气泡逐条「AI生成」角标 + 人工智能生成提示行', { wait: 500 })
  }
} else {
  results.push({ id: 'S1', title: 'AI 问答', status: 'MISSING', reason: '今日页未找到「问问小蜜」入口' })
}

// ── S3 饮食报告「本期解读」（ReportScreen:1017/1020）──
log('\n=== S3 饮食报告「本期解读」===')
await tab('报告')
await W(page, 2000)
const rep = await shoot(page, 'S3-报告-本期解读AI标识', 'S3 饮食报告「本期解读」AI 生成标识', { fullPage: false })
if (rep.badge_count === 0) {
  // 可能需要滚动到解读区
  await page.evaluate(() => window.scrollTo(0, 400)).catch(() => {})
  await shoot(page, 'S3b-报告-解读区AI标识', 'S3b 饮食报告解读区（滚动后）', { wait: 800 })
}

// ── S2 识别结果（LogSheet:1175/1272 拍照/文字识别 inline 标识）──
log('\n=== S2 拍照/文字识别结果标识 ===')
await tab('记一餐')
await W(page, 1200)
const recEntry = page.locator('button').filter({ hasText: /拍照识别|文字识别/ })
if (await recEntry.count()) {
  await recEntry.first().click({ force: true }); await W(page, 1500)
  await shoot(page, 'S2-识别入口与结果AI标识', 'S2 拍照/文字识别界面 AI 生成标识', {})
} else {
  results.push({ id: 'S2', title: '识别结果', status: 'MISSING', reason: '记一餐页未找到识别入口' })
}

// ── S5 反向证据：食物库命中（非 AI 生成）不带标识 ──
log('\n=== S5 反向证据（手动/商品库命中不带 AI 标识）===')
await tab('记一餐')
await W(page, 1000)
await clickText('食物库')
await W(page, 1200)
const search = page.locator('input[placeholder*="搜索食物"]').first()
if (await search.count()) { await search.fill('鸡胸肉'); await W(page, 1200) }
const addBtns = page.locator('button').filter({ hasText: /^添加$/ })
if (await addBtns.count()) { await addBtns.first().click({ force: true }); await W(page, 1500) }
const s5 = await shoot(page, 'S5-食物库命中-无AI标识反向证据', 'S5 反向证据：内置食物库命中条目（非 AI 生成）不带 AI 标识')
s5.expected = '本页应无 .ai-badge（证明标识范围精准、未过度标识）'
s5.status = s5.badge_count === 0 ? 'OK_AS_EXPECTED(无标识)' : `UNEXPECTED(${s5.badge_count}个标识)`

// ── S7—S9 导出 JSON（Pro 闸门，取不到就如实记）──
log('\n=== S7—S9 数据导出 JSON 的 aigc_labeling 标识块 ===')
await myPage()
const exp = page.locator('button, .list-line').filter({ hasText: /导出全部数据/ })
if (await exp.count()) {
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }).catch(() => null),
    exp.first().click({ force: true }),
  ])
  await W(page, 1500)
  if (dl) {
    const p = path.join(OUT, 'export-bundle.json')
    await dl.saveAs(p)
    log(`  ✅ 导出成功 → ${path.basename(p)}`)
    let bundle = null
    try { bundle = JSON.parse(require('node:fs').readFileSync(p, 'utf-8')) } catch {}
    results.push({
      id: 'S7', title: '导出 JSON 的 aigc_labeling 标识块', status: bundle ? 'OK' : 'PARSE_FAILED',
      file: path.relative(ROOT, p),
      aigc_labeling: bundle ? bundle.aigc_labeling : null,
      meal_entry_sample: bundle && bundle.meal_entries && bundle.meal_entries[0] ? bundle.meal_entries[0] : null,
      ai_generated_true_count: bundle && Array.isArray(bundle.meal_entries) ? bundle.meal_entries.filter((m) => m.ai_generated === true).length : null,
      ai_generated_false_count: bundle && Array.isArray(bundle.meal_entries) ? bundle.meal_entries.filter((m) => m.ai_generated === false).length : null,
    })
    await shoot(page, 'S9-导出成功提示', 'S9 导出成功后的页面提示', {})
  } else {
    await shoot(page, 'S7-导出被Pro闸门拦截', 'S7 导出入口（Pro 闸门）', {})
    results.push({ id: 'S7-JSON', title: '导出 JSON aigc_labeling', status: 'MISSING', reason: '导出需 Pro 权益，审核演示账户未开通；download 事件未触发' })
  }
} else {
  results.push({ id: 'S7', title: '导出 JSON', status: 'MISSING', reason: '我的页未找到「导出全部数据」入口' })
}

// ── 汇总 ──
const summary = {
  generated_at: new Date().toISOString(),
  base: BASE,
  account: EMAIL,
  login_ok: true,
  viewport: `${VP.width}x${VP.height}@${SCALE}x`,
  evidence_rule: '真实生产环境 + 官方审核演示账户；截图与 DOM 断言同刻采集，未做任何图像处理',
  results,
  page_errors: errs.slice(0, 8),
}
writeFileSync(path.join(OUT, 'assertions.json'), JSON.stringify(summary, null, 2), 'utf-8')

log('\n=== 取证结果汇总 ===')
for (const r of results) {
  log(`  ${r.id.padEnd(34)} ${String(r.status).padEnd(24)} badge=${r.badge_count ?? '-'} note=${r.note_count ?? '-'}`)
}
log(`\n断言文件：${path.join(OUT, 'assertions.json')}`)
log(`页面报错 ${errs.length} 条`)
await browser.close()
