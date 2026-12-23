/**
 * 算法备案补正 · AI 标识取证 第三遍
 *   · 修正 S1b：处理「首次使用 AI 单独同意弹窗」(AiConsent) 后，发真实问题，
 *     等模型流式回复**真正定稿**再断言+截图 → 拿到 AI 生成回复气泡的逐条标识。
 *   · 诚实诊断 S6—S9 数据导出：点开导出，抓取真实结果（成功下载 / Pro 闸门报错文案），
 *     🔴 不做任何生产写操作（不发兑换码、不改库、不开 Pro）。
 *
 * 关于「同意并继续」：这是审核演示账户在**产品内正常使用 AI 问答**的必经一步，
 *   只写该演示账户自己 profiles.ai_consented 一个布尔位（可逆、非基础设施/代码/真实用户数据），
 *   且「首次使用单独同意弹窗」本身就是要取证的 U3 证据。故本遍会如实走完这一步。
 *
 * 用法：node deploy/shot-aigc-evidence3.mjs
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

async function readLabels(page) {
  return await page.evaluate(() => {
    const grab = (sel) => Array.from(document.querySelectorAll(sel)).map((el) => {
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el)
      return { text: (el.textContent || '').trim().slice(0, 200),
        box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        visible: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none',
        bg: cs.backgroundColor, color: cs.color }
    })
    return { url: location.href, captured_at: new Date().toISOString(),
      badge_count: document.querySelectorAll('.ai-badge').length,
      note_count: document.querySelectorAll('.ai-gen-note').length,
      kind_count: document.querySelectorAll('.ai-gen-kind').length,
      badges: grab('.ai-badge'), notes: grab('.ai-gen-note'), kinds: grab('.ai-gen-kind'),
      ai_hint_texts: grab('.coach-ai-hint').map((x) => x.text),
      body_has_ai_generated_zh: (document.body.innerText || '').includes('AI生成'),
      body_has_rengong_zh: (document.body.innerText || '').includes('人工智能生成'),
      msg_count: document.querySelectorAll('.coach-msg').length,
      streaming: !!document.querySelector('.coach-caret') || !!document.querySelector('.coach-thinking'),
      coach_msgs: Array.from(document.querySelectorAll('.coach-msg')).map((m) => ({
        is_user: m.classList.contains('mine'),
        has_badge: !!m.querySelector('.ai-badge'),
        text: (m.innerText || '').trim().slice(0, 80) })) }
  })
}
async function waitForStable(page, { timeout = 60000, interval = 700 } = {}) {
  const t0 = Date.now(); let prev = null
  while (Date.now() - t0 < timeout) {
    const cur = await readLabels(page)
    if (cur.streaming) { prev = null; await W(page, interval); continue }  // 流式中不算静止
    const sig = JSON.stringify(cur.badges.map((b) => [b.box.x, b.box.y, b.text])) + '|' + cur.msg_count
    if (prev === sig) return { stable: true, snapshot: cur, waits: Math.round((Date.now() - t0) / 1000) }
    prev = sig; await W(page, interval)
  }
  return { stable: false, snapshot: await readLabels(page), waits: Math.round((Date.now() - t0) / 1000) }
}

const results = []
async function shootStable(page, id, title, opts = {}) {
  if (opts.scrollInto) { await page.locator(opts.scrollInto).first().scrollIntoViewIfNeeded().catch(() => {}); await W(page, 900) }
  const st = await waitForStable(page, { timeout: opts.stableTimeout ?? 60000 })
  const a = st.snapshot
  const file = path.join(OUT, `${id}.png`)
  await page.screenshot({ path: file, fullPage: opts.fullPage ?? false })
  const rec = { id, title, file: path.relative(ROOT, file), url: a.url,
    dom_stable: st.stable, settle_seconds: st.waits,
    badge_count: a.badge_count, note_count: a.note_count, kind_count: a.kind_count,
    badges: a.badges.filter((b) => b.visible), notes: a.notes.filter((b) => b.visible), kinds: a.kinds.filter((b) => b.visible),
    ai_hint_texts: a.ai_hint_texts, msg_count: a.msg_count, coach_msgs: a.coach_msgs,
    body_has_ai_generated_zh: a.body_has_ai_generated_zh, body_has_rengong_zh: a.body_has_rengong_zh,
    captured_at: a.captured_at, status: a.badge_count > 0 ? 'OK' : 'NO_BADGE_IN_DOM' }
  results.push(rec)
  log(`  [${rec.status}] ${id} :: stable=${rec.dom_stable}(${rec.settle_seconds}s) badge=${rec.badge_count} note=${rec.note_count} msg=${rec.msg_count} streaming=${a.streaming}`)
  return rec
}

const browser = await chromium.launch(await launchOptions())
const ctx = await browser.newContext({ viewport: VP, deviceScaleFactor: SCALE, acceptDownloads: true })
const page = await ctx.newPage()
const errs = []; page.on('pageerror', (e) => errs.push(String(e)))

async function bootApp() {
  for (let i = 1; i <= 6; i++) {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 90000 }).catch(() => {})
    await W(page, 3500)
    const st = await page.evaluate(() => ({ boot: !!document.getElementById('dbee-boot-error'),
      kids: (document.getElementById('root') || { childElementCount: -1 }).childElementCount }))
    if (!st.boot && st.kids > 0) { log(`  ✅ 启动成功（第 ${i} 次）`); return true }
    log(`  ⚠️ 启动失败（第 ${i} 次，boot=${st.boot} kids=${st.kids}），重试`); await W(page, 2000)
  }
  return false
}
async function dismissGate() {
  const g = page.getByRole('button', { name: '同意并继续' })
  // 注意：隐私门与 AiConsent 弹窗的按钮文案都是「同意并继续」，用 .notice/结构区分不了，
  // 这里只在**登录页**阶段关隐私门；AiConsent 在问答流程里单独处理。
  if (await g.count()) { await g.first().click({ force: true }).catch(() => {}); await W(page, 700) }
}

log('\n=== 登录 ===')
if (!(await bootApp())) { log('🔴 启动连续失败，终止'); await browser.close(); process.exit(4) }
await dismissGate()
const emailTab = page.locator('.segment button').filter({ hasText: '邮箱' })
if (await emailTab.count()) { await emailTab.first().click(); await W(page, 600) }
const pwMode = page.locator('button').filter({ hasText: '已有密码？点此用密码登录' })
if (await pwMode.count()) { await pwMode.first().click(); await W(page, 600) }
await page.locator('#email').first().fill(EMAIL)
await page.locator('#password-login').first().fill(PASSWORD)
await page.locator('button.btn').filter({ hasText: /^登录$/ }).first().click()
await W(page, 7000); await page.waitForLoadState('networkidle').catch(() => {})
const loggedIn = !(await page.locator('#password-login').count())
log(`  已登录=${loggedIn}`)
if (!loggedIn) { writeFileSync(path.join(OUT, 'assertions-pass3.json'), JSON.stringify({ login_ok: false, results }, null, 2), 'utf-8'); await browser.close(); process.exit(2) }

async function navTab(name) {
  if (!(await bootApp())) return false
  await dismissGate()
  const b = page.getByRole('button', { name, exact: true })
  if (await b.count()) { await b.first().click({ force: true }); await W(page, 900); return true }
  const l = page.locator('button').filter({ hasText: name })
  if (await l.count()) { await l.first().click({ force: true }); await W(page, 900); return true }
  return false
}
async function clickText(txt) {
  const l = page.locator('button, .list-line, [role="button"]').filter({ hasText: txt })
  if (await l.count()) { await l.first().click({ force: true }); await W(page, 900); return true }
  return false
}

// ── S1b：AI 问答真实回复（处理同意弹窗）──
log('\n=== S1b AI 问答 · 真实模型回复逐条标识 ===')
await navTab('今日')
const coach = page.locator('button').filter({ hasText: /问问小蜜/ })
if (await coach.count()) {
  await coach.first().click({ force: true }); await W(page, 2000)
  const aiInput = page.locator('.coach-input input, .coach-input textarea').first()
  if (await aiInput.count()) {
    await aiInput.fill('晚上饿了吃什么比较友好？'); await W(page, 500)
    const send = page.locator('.coach-input button').filter({ hasText: /发送/ }).first()
    const beforeMsg = await page.locator('.coach-msg').count()
    if (await send.count()) { await send.click({ force: true }); log(`  已点发送（发送前 msg=${beforeMsg}）`) }
    await W(page, 1500)
    // 若弹出「首次使用 AI 单独同意弹窗」→ 先取证弹窗，再点「同意并继续」
    const consent = page.locator('[role="dialog"]').filter({ hasText: /同意并继续|不同意/ })
    if (await consent.count()) {
      log('  检测到 AI 首次使用单独同意弹窗 → 先取证 U3')
      await page.screenshot({ path: path.join(OUT, 'U3-AI首次使用单独同意弹窗.png') })
      const consentState = await page.evaluate(() => {
        const d = Array.from(document.querySelectorAll('[role="dialog"]')).map((x) => (x.innerText || '').trim().slice(0, 300))
        return d
      })
      results.push({ id: 'U3-consent', title: 'U3 AI 功能首次使用「单独同意」弹窗（CoachSheet→AiConsent）',
        file: path.relative(ROOT, path.join(OUT, 'U3-AI首次使用单独同意弹窗.png')),
        status: 'OK', dialog_text: consentState })
      const agreeBtn = page.locator('button').filter({ hasText: /^同意并继续$/ }).first()
      if (await agreeBtn.count()) { await agreeBtn.click({ force: true }); log('  已点「同意并继续」，问题将自动发出'); await W(page, 2000) }
    }
    // 等真实回复：消息数增加 + 流式光标消失
    await page.waitForFunction((n) => document.querySelectorAll('.coach-msg').length > n, beforeMsg, { timeout: 70000 }).catch(() => log('  ⚠️ 70s 内消息数未增加'))
    await page.waitForFunction(() => !document.querySelector('.coach-caret') && !document.querySelector('.coach-thinking'), { timeout: 100000 }).catch(() => log('  ⚠️ 流式未结束'))
    await W(page, 2500)
    const afterMsg = await page.locator('.coach-msg').count()
    log(`  回复：msg ${beforeMsg} → ${afterMsg}`)
    await shootStable(page, 'S1b-AI问答-真实回复气泡逐条AI标识', 'S1b 真实 AI 回复气泡逐条「AI生成」角标 + 人工智能生成提示行（CoachSheet.tsx:175/181）', { stableTimeout: 70000 })
  }
} else results.push({ id: 'S1b', status: 'MISSING', reason: '未找到问问小蜜入口' })

// ── S6—S9：数据导出诚实诊断 ──
log('\n=== S6—S9 数据导出诚实诊断 ===')
await navTab('我的')
await W(page, 1500)
const expLine = page.locator('.list-line').filter({ hasText: /导出全部数据/ }).first()
let exportOutcome = { clicked: false, downloaded: false, msg: '', err: '' }
if (await expLine.count()) {
  await expLine.scrollIntoViewIfNeeded().catch(() => {})
  await W(page, 600)
  await page.screenshot({ path: path.join(OUT, 'S6-我的页-数据导出入口.png') })
  const innerBtn = expLine.locator('button').filter({ hasText: /导出/ }).first()
  const target = (await innerBtn.count()) ? innerBtn : expLine
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 40000 }).catch(() => null),
    target.click({ force: true }),
  ])
  await W(page, 3000)
  exportOutcome.clicked = true
  if (dl) {
    const p = path.join(OUT, 'export-bundle-real.json')
    await dl.saveAs(p); exportOutcome.downloaded = true; exportOutcome.file = path.relative(ROOT, p)
    log(`  ✅ 真实导出成功 → ${path.basename(p)}`)
  } else {
    const msgs = await page.evaluate(() => {
      const q = (s) => Array.from(document.querySelectorAll(s)).map((e) => (e.innerText || '').trim()).filter(Boolean)
      return { dataMsg: q('.notice.ok, .data-msg, [class*="ok"]').slice(0, 3), dataErr: q('.notice.err, .data-err, [class*="err"]').slice(0, 3), bodyTail: (document.body.innerText || '').slice(-400) }
    })
    exportOutcome.msg = (msgs.dataMsg || []).join(' | ')
    exportOutcome.err = (msgs.dataErr || []).join(' | ')
    await page.screenshot({ path: path.join(OUT, 'S7-导出结果-真实文案.png') })
    log(`  ⚠️ 未下载。dataMsg=${exportOutcome.msg} dataErr=${exportOutcome.err}`)
  }
} else { results.push({ id: 'S6', status: 'MISSING', reason: '未找到导出入口' }) }

if (exportOutcome.downloaded) {
  let bundle = null
  try { bundle = JSON.parse(require('node:fs').readFileSync(path.join(ROOT, exportOutcome.file), 'utf-8')) } catch {}
  const me = Array.isArray(bundle?.meal_entries) ? bundle.meal_entries : []
  results.push({ id: 'S7-S9', title: '导出 JSON aigc_labeling 三要素 + 逐条 ai_generated', status: bundle ? 'OK' : 'PARSE_FAILED',
    file: exportOutcome.file, aigc_labeling: bundle?.aigc_labeling ?? null,
    sample_ai_true: me.find((m) => m.ai_generated === true) ?? null,
    sample_ai_false: me.find((m) => m.ai_generated === false) ?? null,
    ai_true_count: me.filter((m) => m.ai_generated === true).length,
    ai_false_count: me.filter((m) => m.ai_generated === false).length, total: me.length })
} else {
  results.push({ id: 'S7-S9', title: '导出 JSON aigc_labeling', status: 'MISSING_PRO_GATED',
    export_outcome: exportOutcome,
    reason: '数据导出为 Pro 权益（ProfileScreen.tsx:910 openPaywall 闸门 / api.ts exportAllData 抛 pro_required）。' +
            '审核演示账户未开通 Pro，download 未触发。🔴 不做生产写操作开 Pro。',
    substitute: 'aigc_labeling 为纯客户端单一真相源 buildAigcLabeling()（api.ts:909），三要素另有 E4b 源码截图 + 新增护栏 tools/aigc-labeling.test.ts 机验。' })
}

writeFileSync(path.join(OUT, 'assertions-pass3.json'), JSON.stringify({
  pass: 3, generated_at: new Date().toISOString(), base: BASE, account: EMAIL, login_ok: true,
  viewport: `${VP.width}x${VP.height}@${SCALE}x`,
  evidence_rule: '真实生产环境 + 官方审核演示账户；DOM 静止后断言、断言与截图间不滚动；未做图像处理；除演示账户自身 AI 同意外无任何生产写操作',
  results, page_errors: errs.slice(0, 8) }, null, 2), 'utf-8')

log('\n=== 第三遍汇总 ===')
for (const r of results) log(`  ${String(r.id).padEnd(42)} ${String(r.status).padEnd(22)} badge=${r.badge_count ?? '-'} msg=${r.msg_count ?? '-'}`)
await browser.close()
