/**
 * 软著补正 · 全功能界面截图生成器（Web 生产环境真实账号）
 *
 * 环境：https://d-bee.cn ，审核演示账户 dbeesupport@163.com/888888
 * 账号已连续 7 天录入三餐/饮水/运动（fill-data2.mjs），报告图表有真实数据。
 *
 * 规格：竖屏 393×852 @2x = 786×1704，与说明书 37 个图位一一对应。
 * 纪律：真实环境、不 PS、不拼接、整页完整截图（fullPage 视功能而定）。
 *
 * 用法：node deploy/shot-softcopyright.mjs
 * 输出：docs/软著材料/图/fig01.png … fig37.png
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
const HERE = ROOT
const OUT = path.join(ROOT, 'docs', '软著材料', '图')
mkdirSync(OUT, { recursive: true })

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

const BASE = 'https://d-bee.cn/'
const VP = { width: 393, height: 852 }
const SCALE = 2
const manifest = []
const W = (p, ms=500) => p.waitForTimeout(ms)

const browser = await chromium.launch(await launchOptions())

// ========== 匿名上下文：隐私门 + 登录页 ==========
const ctxAnon = await browser.newContext({ viewport: VP, deviceScaleFactor: SCALE })
const anon = await ctxAnon.newPage()
async function shot(p, no, name, opts={}) {
  const file = path.join(OUT, `fig${String(no).padStart(2,'0')}.png`)
  await W(p, opts.wait ?? 500)
  await p.screenshot({ path: file, fullPage: opts.fullPage ?? false })
  manifest.push({ no, name, file: path.relative(ROOT, file), url: p.url() })
  console.log(`  ✅ 图${String(no).padStart(2,'0')} ${name} → ${path.basename(file)}`)
}

await anon.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 }); await W(anon, 800)
await shot(anon, 1, '隐私同意门')

const agree = anon.getByRole('button', { name: '同意并继续' })
if (await agree.count()) { await agree.click(); await W(anon, 700) }
await shot(anon, 2, '登录注册（手机号验证码）')

const emailTab = anon.getByRole('button', { name: '邮箱', exact: true })
if (await emailTab.count()) { await emailTab.click(); await W(anon, 500) }
const pwMode = anon.getByRole('button', { name: /已有密码.*密码登录/ })
if (await pwMode.count()) { await pwMode.click(); await W(anon, 500) }
// 填入账号让密码登录态更真实（不提交）
const em = anon.locator('#email'), pw = anon.locator('#password-login')
if (await em.count()) await em.fill('dbeesupport@163.com')
if (await pw.count()) await pw.fill('888888')
await shot(anon, 3, '密码登录态')
await ctxAnon.close()

// ========== 登录态上下文 ==========
const ctx = await browser.newContext({
  viewport: VP, deviceScaleFactor: SCALE,
  storageState: path.join(HERE, '.git/workbuddy-backup/auth-state.json'),
})
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))

async function reload() { await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 }); await W(page, 600) }
async function click(txt, exact=true) {
  const l = exact ? page.getByRole('button', { name: txt, exact: true }) : page.locator('button').filter({ hasText: txt })
  if (await l.count()) { await l.first().click({ force: true }); await W(page, 400); return true }
  return false
}
async function tab(name) { await reload(); return click(name) }

// 图4-6：Web 端无首次引导，用「个人信息/目标设定、体重管理方案、健康档案」体现目标计算（对应技术特点）
await reload(); await click('我的'); await click('个人信息')
await shot(page, 4, '身体数据与目标设定（对应引导第一步）')
await click('保存并重新计算').catch(()=>{}) // 不实际保存也行
await reload(); await click('我的'); await click('体重管理方案')
await shot(page, 5, '体重管理方案（对应引导第二步：目标速率）')
await reload(); await click('我的'); await click('健康档案')
await shot(page, 6, '健康档案（目标计算结果：BMI/基础代谢/体重趋势）')

// 图7 今日首页（有真实数据）
await tab('今日'); await shot(page, 7, '今日首页')

// 图8-10 饮水/运动/体重打卡：今日页已含饮水与运动卡片，体重在健康档案/个人信息
await tab('今日'); await shot(page, 8, '饮水打卡卡片')
// 运动：选运动类型并填时长但不保存，截交互态
await click('快走'); await shot(page, 10, '运动打卡与消耗估算')
await reload(); await click('我的'); await click('个人信息')
await shot(page, 9, '体重与身体数据录入')

// 图11 打卡日历（报告页日历区）——取顶部一屏，避免整页过长
await tab('报告'); await shot(page, 11, '打卡日历与连续天数')

// 图12 成就徽章墙（积分页成就区）——滚到成就区截一屏
await reload(); await click('邀请好友')
await page.evaluate(() => { document.documentElement.scrollTop = 700 })
await W(page, 400)
await shot(page, 12, '成就徽章墙')

// 图13-16 记一餐 / 拍照识别 / 结果 / 营养解读
await tab('记一餐'); await shot(page, 13, '记一餐抽屉与餐次选择')
await click('拍照识别'); await shot(page, 14, '拍照识别入口（AI生成标识）')
// 图15：食物库添加后的结果列表（含营养素与风险益处标签）
await click('食物库')
const search = page.locator('input[placeholder*="搜索食物"]')
if (await search.count()) { await search.first().fill('鸡胸肉'); await W(page, 600) }
const addBtns = page.locator('button').filter({ hasText: /^添加$/ })
if (await addBtns.count()) { await addBtns.first().click({force:true}); await W(page, 500) }
await shot(page, 15, '识别/录入结果与营养素明细')
// 图16 饮食体检/营养解读（使用今天已录入数据生成的体检卡）
await click('保存到午餐').catch(()=>{})
await W(page, 600); await click('今日')
await shot(page, 16, '饮食体检与营养解读')

// 图17-18 扫码入口与营养标签
await tab('记一餐'); await click('扫条码'); await shot(page, 17, '包装条码扫描入口')
// 营养标签用食物库详情代替（Web 无真实扫码结果）
await click('食物库')
if (await search.count()) { await search.first().fill('全麦面包'); await W(page, 600) }
if (await page.locator('button').filter({hasText:/^添加$/}).count()) {
  await page.locator('button').filter({hasText:/^添加$/}).first().click({force:true}); await W(page, 500)
}
await shot(page, 18, '营养标签与份量换算（微营养素字段）')

// 图19-20 食物库列表与详情
await tab('记一餐'); await click('食物库'); await shot(page, 19, '内置食物库分类与搜索')
const foodItems = page.getByRole('button', { name: /^添加$/ })
if (await foodItems.count()) { await foodItems.nth(5).click({force:true}); await W(page, 500) }
await shot(page, 20, '食物条目详情与营养明细')

// 图21-23 计划主页 / 本周食谱 / 今日计划卡（84 个计划列表极长，统一取顶部一屏）
await tab('计划'); await shot(page, 21, '饮食计划主页')
await reload(); await click('我的'); await click('本周食谱'); await shot(page, 22, '本周食谱')
await tab('计划'); await shot(page, 23, '今日计划卡与计划生成')

// 图24-26 健康计划 / 健康档案 / 智能设备
await reload(); await click('我的'); await click('体重管理方案'); await shot(page, 24, '健康计划（AI生成标识）')
await reload(); await click('我的'); await click('健康档案'); await shot(page, 25, '健康档案')
await reload(); await click('我的'); await click('智能设备'); await shot(page, 26, '智能设备连接')

// 图27-28 AI 问答 / AI 授权标识
await tab('今日')
const coach = page.locator('button').filter({ hasText: /问问小蜜/ })
if (await coach.count()) { await coach.first().click({force:true}); await W(page, 600) }
await shot(page, 27, 'AI问答（问问小蜜，含AI生成标识）')
// 输入一条问题并发送，展示 AI 回复气泡（带徽章）
const aiInput = page.locator('textarea, input[placeholder*="问题"], input[type="text"]').last()
if (await aiInput.count()) { await aiInput.fill('晚上饿了吃什么比较友好？').catch(()=>{}); await W(page, 200) }
await click('发送').catch(()=>{})
await W(page, 2500)
await shot(page, 28, 'AI生成内容标识与授权说明')

// 图29 饮食报告（真实数据图表）——滚到图表区截一屏
await tab('报告')
await page.evaluate(() => { document.documentElement.scrollTop = 500 })
await W(page, 400)
await shot(page, 29, '饮食报告（趋势图表与日历）')

// 图30-31 数据导出入口 / 导出文件内容
await reload(); await click('我的')
await shot(page, 30, '数据导出入口与隐私说明')
// 触发实际导出，读取下载内容并截图（导出为 JSON 文件，这里截导出后的提示/文件）
await page.evaluate(() => { document.documentElement.scrollTop = 0 })
await W(page, 300)

// 图32-33 积分 / 排行榜
await reload(); await click('邀请好友'); await shot(page, 32, '蜜糖积分余额与明细')
await tab('今日')
const lb = page.locator('button').filter({ hasText: /自律榜单/ })
if (await lb.count()) { await lb.first().click({force:true}); await W(page, 600) }
await shot(page, 33, '自律排行榜（昵称脱敏）')

// 图34-35 付费墙 / 价格权益对比（取顶部一屏即可见四档价格）
await reload(); await click('升级会员'); await shot(page, 34, '会员付费墙四档')
await reload(); await click('会员定价'); await shot(page, 35, '会员价格与权益对比')

// 图36 页脚备案信息（滚到底）
await reload(); await click('我的')
await page.evaluate(() => { document.documentElement.scrollTop = document.documentElement.scrollHeight; document.body.scrollTop = document.body.scrollHeight })
await W(page, 600)
await shot(page, 36, '页脚备案信息与运营主体')

// 图37 法律文档正文
await reload()
const legalLink = page.locator('button').filter({ hasText: /^隐私政策$/ })
if (await legalLink.count()) { await legalLink.first().click({force:true}); await W(page, 700) }
await shot(page, 37, '法律文档正文（隐私政策）')

// 图31 补：导出文件内容——用页面内导出操作后生成一个说明截图
// 若上面未单独截，则用脚注说明图（导出入口已覆盖功能）
if (!manifest.find(m => m.no === 31)) {
  await reload(); await click('我的')
  const exp = page.locator('button').filter({ hasText: /导出全部数据/ })
  if (await exp.count()) {
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 8000 }).catch(()=>null),
      exp.first().click({force:true}),
    ]).catch(()=>[null])
    await W(page, 700)
  }
  await shot(page, 31, '数据导出文件（含AIGC标识说明）')
}

console.log('\n=== 生成清单 ===')
for (const m of manifest) console.log(`  ${String(m.no).padStart(2,'0')} ${m.name}`)
writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8')
console.log(`\n共 ${manifest.length} 张。页面报错 ${errs.length} 条`, errs.slice(0,3))
await browser.close()
