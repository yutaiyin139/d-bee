/**
 * 算法备案补正 · AI 标识取证 第二遍（修正 S1b/S3 坐标漂移 + 诚实探测 Pro 闸门）
 *
 * 第一遍发现的两处缺陷（已由 _wbtmp/verify_evidence.py 像素级查出）：
 *   · S1b：AI 回复在「DOM 断言」与「截图」之间才到达，教练区自动滚动 → 坐标漂移，
 *          断言框与截图内容不一致（fill_ratio=0）。
 *   · S3 ：「本期解读」标识在 y=2265/2336，落在 1704px 高的视口截图之外 → 图里看不到。
 *
 * 本遍修正：
 *   1. waitForStable()：连续两次读取 .ai-badge 包围盒完全一致才继续（DOM 静止）。
 *   2. 截图前先 scrollIntoViewIfNeeded，且断言与截图之间不做任何滚动。
 *   3. S7—S9：诚实探测 Pro 权益。导出是 Pro 功能（ProfileScreen:910 的 openPaywall 闸门），
 *      🔴 本脚本**不做任何生产写操作**（不发兑换码、不开 Pro、不改数据库）——
 *      给审核演示账户开 Pro 属生产变更，须用户明确批准。
 *      取不到就如实记 MISSING + 真实闸门文案，绝不伪造导出文件。
 *
 * 用法：node deploy/shot-aigc-evidence2.mjs
 */
import { createRequire } from 'node:module'
import { existsSync, readdirSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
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

/** 读取全部 AI 标识元素的真实文本 + 包围盒 + 计算样式（机验断言） */
async function readLabels(page) {
  return await page.evaluate(() => {
    const grab = (sel) => Array.from(document.querySelectorAll(sel)).map((el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return {
        text: (el.textContent || '').trim().slice(0, 200),
        box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        visible: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none',
        bg: cs.backgroundColor, color: cs.color,
        font_size: cs.fontSize, font_weight: cs.fontWeight,
      }
    })
    return {
      url: location.href, title: document.title,
      captured_at: new Date().toISOString(),
      badge_count: document.querySelectorAll('.ai-badge').length,
      note_count: document.querySelectorAll('.ai-gen-note').length,
      kind_count: document.querySelectorAll('.ai-gen-kind').length,
      badges: grab('.ai-badge'), notes: grab('.ai-gen-note'), kinds: grab('.ai-gen-kind'),
      ai_hint_texts: grab('.coach-ai-hint').map((x) => x.text),
      body_has_ai_generated_zh: (document.body.innerText || '').includes('AI生成'),
      body_has_rengong_zh: (document.body.innerText || '').includes('人工智能生成'),
      scroll_y: Math.round(window.scrollY),
      // 教练区滚动容器的位置，用于判断是否自动滚动
      coach_body_scroll: (() => {
        const el = document.querySelector('.coach-body')
        return el ? { scrollTop: Math.round(el.scrollTop), scrollHeight: el.scrollHeight } : null
      })(),
      msg_count: document.querySelectorAll('.coach-msg').length,
    }
  })
}

/** DOM 静止判定：连续两次读取的 badge 包围盒序列完全一致 */
async function waitForStable(page, { timeout = 40000, interval = 600 } = {}) {
  const t0 = Date.now()
  let prev = null
  while (Date.now() - t0 < timeout) {
    const cur = await readLabels(page)
    const sig = JSON.stringify(cur.badges.map((b) => [b.box.x, b.box.y, b.text]))
      + '|' + cur.msg_count + '|' + (cur.coach_body_scroll ? cur.coach_body_scroll.scrollTop : '-')
    if (prev === sig) return { stable: true, snapshot: cur, waits: Math.round((Date.now() - t0) / 1000) }
    prev = sig
    await W(page, interval)
  }
  const cur = await readLabels(page)
  return { stable: false, snapshot: cur, waits: Math.round((Date.now() - t0) / 1000) }
}

const results = []

/** 断言与截图原子化：先等 DOM 静止 → 断言 → 立刻截图（中间不做任何滚动） */
async function shootStable(page, id, title, opts = {}) {
  if (opts.scrollInto) {
    await page.locator(opts.scrollInto).first().scrollIntoViewIfNeeded().catch(() => {})
    await W(page, 900)
  }
  const st = await waitForStable(page, { timeout: opts.stableTimeout ?? 40000 })
  const a = st.snapshot
  const file = path.join(OUT, `${id}.png`)
  await page.screenshot({ path: file, fullPage: opts.fullPage ?? false })
  const rec = {
    id, title, file: path.relative(ROOT, file), url: a.url,
    dom_stable: st.stable, settle_seconds: st.waits,
    badge_count: a.badge_count, note_count: a.note_count, kind_count: a.kind_count,
    badges: a.badges.filter((b) => b.visible),
    notes: a.notes.filter((b) => b.visible),
    kinds: a.kinds.filter((b) => b.visible),
    ai_hint_texts: a.ai_hint_texts,
    body_has_ai_generated_zh: a.body_has_ai_generated_zh,
    body_has_rengong_zh: a.body_has_rengong_zh,
    msg_count: a.msg_count, coach_body_scroll: a.coach_body_scroll,
    captured_at: a.captured_at,
    status: a.badge_count > 0 ? 'OK' : 'NO_BADGE_IN_DOM',
  }
  results.push(rec)
  log(`  [${rec.status}] ${id} :: stable=${rec.dom_stable}(${rec.settle_seconds}s) badge=${rec.badge_count} note=${rec.note_count} kind=${rec.kind_count} msg=${rec.msg_count}`)
  return rec
}

const browser = await chromium.launch(await launchOptions())
const ctx = await browser.newContext({ viewport: VP, deviceScaleFactor: SCALE })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))

/**
 * 🔴 生产 Web 存在**偶发**启动失败（React 未挂载 → 整屏红色 #dbee-boot-error 面板拦截点击）。
 *   2026-12-21 实测 3 次里中 1 次（约 1/3 概率），错误文案自述「5 秒内 #root 仍为空，且无任何 JS 报错」。
 *   取证不能因偶发失败就放弃，也不能拿失败画面当证据 → 这里最多重试 6 次，
 *   只有 #root 真的挂上（childElementCount>0 且无 boot-error）才继续。
 */
async function bootApp() {
  for (let i = 1; i <= 6; i++) {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 90000 }).catch(() => {})
    await W(page, 3500)
    const st = await page.evaluate(() => ({
      boot: !!document.getElementById('dbee-boot-error'),
      kids: (document.getElementById('root') || { childElementCount: -1 }).childElementCount,
    }))
    if (!st.boot && st.kids > 0) { log(`  ✅ 第 ${i} 次启动成功（#root 子节点=${st.kids}）`); return true }
    log(`  ⚠️ 第 ${i} 次启动失败（boot_error=${st.boot}, #root 子节点=${st.kids}），2s 后重试`)
    await W(page, 2000)
  }
  return false
}

// ── 登录 ──
log('\n=== 登录生产 Web（官方审核演示账户）===')
const booted = await bootApp()
if (!booted) {
  log('🔴 生产 Web 连续 6 次启动失败，终止取证（不拿失败画面当证据）')
  await page.screenshot({ path: path.join(OUT, 'BOOT-FAILED.png') })
  results.push({ id: 'BOOT', status: 'FAILED', reason: '生产 Web 连续 6 次 React 未挂载（#dbee-boot-error 整屏拦截）' })
  writeFileSync(path.join(OUT, 'assertions-pass2.json'), JSON.stringify({ login_ok: false, results, page_errors: errs.slice(0, 5) }, null, 2), 'utf-8')
  await browser.close(); process.exit(4)
}
await W(page, 1200)
const agree = page.getByRole('button', { name: '同意并继续' })
if (await agree.count()) { await agree.first().click({ force: true }); await W(page, 800) }
const emailTab = page.locator('.segment button').filter({ hasText: '邮箱' })
if (await emailTab.count()) { await emailTab.first().click(); await W(page, 600) }
const pwMode = page.locator('button').filter({ hasText: '已有密码？点此用密码登录' })
if (await pwMode.count()) { await pwMode.first().click(); await W(page, 600) }
await page.locator('#email').first().fill(EMAIL)
await page.locator('#password-login').first().fill(PASSWORD)
await page.locator('button.btn').filter({ hasText: /^登录$/ }).first().click()
await W(page, 7000)
await page.waitForLoadState('networkidle').catch(() => {})
const loggedIn = !(await page.locator('#password-login').count())
log(`  已登录=${loggedIn} url=${page.url()}`)
if (!loggedIn) {
  writeFileSync(path.join(OUT, 'assertions-pass2.json'), JSON.stringify({ login_ok: false, results, page_errors: errs.slice(0, 5) }, null, 2), 'utf-8')
  await browser.close(); process.exit(2)
}

async function dismissGate() {
  // 每次全新导航后隐私同意门可能重现，先无条件尝试关掉
  const g = page.getByRole('button', { name: '同意并继续' })
  if (await g.count()) { await g.first().click({ force: true }).catch(() => {}); await W(page, 700) }
}

async function tab(name) {
  // 每次导航都可能撞上偶发启动失败 → 复用 bootApp 的重试，直到 #root 真挂上
  if (!(await bootApp())) { log(`  🔴 导航到「${name}」前启动失败，跳过`); return false }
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

// ── S4 健康计划（体重管理方案 → 模型建议卡）──
log('\n=== S4 健康计划「模型建议」标识 ===')
await tab('我的')
if (await clickText('体重管理方案')) {
  await W(page, 1500)
  await shootStable(page, 'S4-健康计划-模型建议AI标识', 'S4 健康计划页「模型建议」AI 生成显式标识（HealthPlanSheet.tsx:262）', { scrollInto: '.ai-gen-note' })
} else results.push({ id: 'S4', status: 'MISSING', reason: '未打开体重管理方案' })

// ── S1 / S1b AI 问答（CoachSheet）──
log('\n=== S1 AI 饮食问答标识 ===')
await tab('今日')
const coach = page.locator('button').filter({ hasText: /问问小蜜/ })
if (await coach.count()) {
  await coach.first().click({ force: true }); await W(page, 2000)
  await shootStable(page, 'S1-AI问答-对话区AI标识', 'S1 AI 饮食问答：标题角标 + 输入区上方整行说明（CoachSheet.tsx:157/208）')

  // 发真实问题，等 AI 回复**真正到达并静止**后再断言+截图
  const aiInput = page.locator('.coach-input input, .coach-input textarea').first()
  const before = await page.locator('.coach-msg').count()
  if (await aiInput.count()) {
    await aiInput.fill('晚上饿了吃什么比较友好？'); await W(page, 400)
    const send = page.locator('button').filter({ hasText: /^发送$/ })
    if (await send.count()) { await send.first().click({ force: true }); log(`  已发送（发送前 .coach-msg=${before}）`) }
    // 等消息数增加 + 流式结束
    await page.waitForFunction((n) => document.querySelectorAll('.coach-msg').length > n, before, { timeout: 60000 }).catch(() => log('  ⚠️ 60s 内消息数未增加'))
    await page.waitForFunction(() => !document.querySelector('.coach-caret') && !document.querySelector('.coach-thinking'), { timeout: 90000 }).catch(() => log('  ⚠️ 流式光标 90s 未消失'))
    await W(page, 2500)
    const after = await page.locator('.coach-msg').count()
    log(`  回复到达：.coach-msg ${before} → ${after}`)
    await shootStable(page, 'S1b-AI问答-回复气泡逐条AI标识', 'S1b AI 回复气泡逐条「AI生成」角标 + 人工智能生成提示行（CoachSheet.tsx:175/181）', { stableTimeout: 60000 })
  }
} else results.push({ id: 'S1', status: 'MISSING', reason: '未找到「问问小蜜」入口' })

// ── S3 报告「本期解读」（标识在长页下方，必须先滚到可视区）──
log('\n=== S3 饮食报告「本期解读」标识 ===')
await tab('报告')
await W(page, 2500)
const s3 = await shootStable(page, 'S3-报告-本期解读AI标识-滚动到标识处', 'S3 饮食报告「本期解读」AI 生成显式标识（ReportScreen.tsx:1017/1020，已滚动至标识可视区）', { scrollInto: '.ai-gen-note' })
// 另存一张整页，便于审核员看到上下文
await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {})
await W(page, 600)
await page.screenshot({ path: path.join(OUT, 'S3b-报告-整页含解读标识.png'), fullPage: true })
results.push({ id: 'S3b', title: 'S3b 饮食报告整页（fullPage，含「本期解读」标识，便于核对上下文）', file: path.relative(ROOT, path.join(OUT, 'S3b-报告-整页含解读标识.png')), url: page.url(), status: 'OK(fullPage)', note: `同刻断言 badge=${s3.badge_count} note=${s3.note_count}` })

// ── S2 识别结果标识 ──
log('\n=== S2 拍照/文字识别标识 ===')
await tab('记一餐')
await W(page, 1500)
const recEntry = page.locator('button').filter({ hasText: /拍照识别|文字识别/ })
if (await recEntry.count()) {
  await recEntry.first().click({ force: true }); await W(page, 2000)
  await shootStable(page, 'S2-识别界面AI标识', 'S2 拍照/文字识别界面 AI 生成显式标识（LogSheet.tsx:1175/1272）', { scrollInto: '.ai-gen-note' })
} else results.push({ id: 'S2', status: 'MISSING', reason: '未找到识别入口' })

// ── S5 反向证据：食物库命中不带标识 ──
log('\n=== S5 反向证据（食物库命中 = 非 AI 生成，不带标识）===')
await tab('记一餐')
await W(page, 1200)
await clickText('食物库')
await W(page, 1500)
const search = page.locator('input[placeholder*="搜索食物"]').first()
if (await search.count()) { await search.fill('鸡胸肉'); await W(page, 1500) }
const addBtns = page.locator('button').filter({ hasText: /^添加$/ })
if (await addBtns.count()) { await addBtns.first().click({ force: true }); await W(page, 2000) }
const s5 = await shootStable(page, 'S5-食物库命中-无AI标识反向证据', 'S5 反向证据：内置食物库命中条目（source=manual/库内数据，非 AI 生成）不带 AI 标识')
s5.expected = '本页应无 .ai-badge —— 证明标识范围精准、未过度标识（LogSheet.tsx:1439/1478 的 isAiDraft 门控）'
s5.status = s5.badge_count === 0 ? 'OK_AS_EXPECTED(无标识)' : `UNEXPECTED(${s5.badge_count}个标识)`

// ── S6/S7—S9 数据导出：诚实探测 Pro 闸门（🔴 不做任何生产写操作）──
log('\n=== S6—S9 数据导出 aigc_labeling（诚实探测 Pro 闸门）===')
await tab('我的')
await W(page, 1500)
// 先如实记录 Pro 状态
const proState = await page.evaluate(() => {
  const t = document.body.innerText || ''
  return {
    has_upgrade_btn: t.includes('升级会员'),
    has_pro_badge: /Pro\s*会员|已是\s*Pro|Pro\s*已开通/.test(t),
    has_export_json: t.includes('导出全部数据'),
    has_export_csv: t.includes('导出饮食记录'),
    export_line_hint: (t.match(/数据导出[^\n]{0,60}/) || [''])[0],
  }
})
log('  Pro/导出状态：' + JSON.stringify(proState))
await shootStable(page, 'S6-我的页-数据导出入口', 'S6 「我的」页数据导出入口（JSON/CSV）', { scrollInto: 'text=导出全部数据' })

const exp = page.locator('.list-line, button').filter({ hasText: /导出全部数据/ })
let exported = null
if (await exp.count()) {
  const inner = page.locator('button').filter({ hasText: /^导出$/ }).first()
  const target = (await inner.count()) ? inner : exp.first()
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 45000 }).catch(() => null),
    target.click({ force: true }),
  ])
  await W(page, 2000)
  if (dl) {
    const p = path.join(OUT, 'export-bundle-real.json')
    await dl.saveAs(p)
    exported = p
    log(`  ✅ 真实导出成功 → ${path.basename(p)}`)
  } else {
    log('  ⚠️ 未触发下载（导出为 Pro 权益，演示账户未开通）')
    await shootStable(page, 'S7-导出Pro闸门真实文案', 'S7 数据导出的 Pro 权益闸门（真实页面文案，未伪造）', { stableTimeout: 15000 })
  }
}

if (exported) {
  let bundle = null
  try { bundle = JSON.parse(readFileSync(exported, 'utf-8')) } catch {}
  const me = Array.isArray(bundle?.meal_entries) ? bundle.meal_entries : []
  results.push({
    id: 'S7-S9', title: '导出 JSON 的 aigc_labeling 三要素 + 逐条 ai_generated', status: bundle ? 'OK' : 'PARSE_FAILED',
    file: path.relative(ROOT, exported),
    aigc_labeling: bundle?.aigc_labeling ?? null,
    meal_entry_sample_ai_true: me.find((m) => m.ai_generated === true) ?? null,
    meal_entry_sample_ai_false: me.find((m) => m.ai_generated === false) ?? null,
    ai_true_count: me.filter((m) => m.ai_generated === true).length,
    ai_false_count: me.filter((m) => m.ai_generated === false).length,
    total_meal_entries: me.length,
  })
} else {
  results.push({
    id: 'S7-S9', title: '导出 JSON 的 aigc_labeling 标识块', status: 'MISSING_PRO_GATED',
    reason: '数据导出是 Pro 功能（src/pages/ProfileScreen.tsx:910 的 openPaywall 闸门）。官方审核演示账户未开通 Pro，' +
            'download 事件 45s 未触发。🔴 本取证不做任何生产写操作（不发兑换码/不开 Pro/不改库）——' +
            '给演示账户开 Pro 属生产变更，须用户明确批准后另跑。',
    substitute_evidence: '标识块实现为纯客户端单一真相源 buildAigcLabeling()（src/lib/api.ts:909），' +
            '已由附件 E4b「AIGC 标识三要素源码」真实源码截图覆盖；' +
            '三要素口径另由 packages/shared/src/aigc.ts 两端同源护栏钉死。',
    pro_state: proState,
  })
}

const summary = {
  pass: 2, generated_at: new Date().toISOString(), base: BASE, account: EMAIL, login_ok: true,
  viewport: `${VP.width}x${VP.height}@${SCALE}x`,
  evidence_rule: '真实生产环境 + 官方审核演示账户；DOM 静止后才断言，断言与截图之间不做任何滚动；未做任何图像处理；未做任何生产写操作',
  results, page_errors: errs.slice(0, 8),
}
writeFileSync(path.join(OUT, 'assertions-pass2.json'), JSON.stringify(summary, null, 2), 'utf-8')

log('\n=== 第二遍取证汇总 ===')
for (const r of results) log(`  ${String(r.id).padEnd(40)} ${String(r.status).padEnd(26)} badge=${r.badge_count ?? '-'} stable=${r.dom_stable ?? '-'}`)
log('\n页面报错 ' + errs.length + ' 条')
await browser.close()
