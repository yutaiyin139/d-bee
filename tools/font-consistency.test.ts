/**
 * 字体一致性护栏（2026-12-13 真机反馈「报告页体重卡字体与别处不同」后补）。
 *
 * 覆盖三个真实回归点：
 *  1. 两端字体栈必须逐字一致（主端 styles.css body ↔ mini tokens.scss $font-family）。
 *  2. 小程序原生组件（input/textarea/button）不继承 page 字体 → 必须显式声明，
 *     否则输入框/按钮回落系统默认字体，和正文不同。
 *  3. 主端体重输入框不能退回「继承全局 input 的 16px」——它比卡内 12–15px 明显大；
 *     同时 iOS 的 16px 防聚焦放大保护必须保留（见 styles.css 全局 input 注释）。
 *  4. 报告页体重卡「当前 X kg」必须取窗口内最新体重（bmiWeight），
 *     不能用 profile.current_weight_kg（档案快照，记了新体重也不会更新）。
 *
 * 运行：npx vitest run tools/font-consistency.test.ts
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** 注释字符替换成等长空格，保留换行与行号；字符串内容原样保留。 */
function stripComments(src: string): string {
  const out = src.split('')
  let state: 'code' | 'line' | 'block' | 'sq' | 'dq' = 'code'
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const c2 = src[i + 1]
    if (state === 'code') {
      if (c === '/' && c2 === '/') { state = 'line'; out[i] = ' '; out[i + 1] = ' '; i += 2; continue }
      if (c === '/' && c2 === '*') { state = 'block'; out[i] = ' '; out[i + 1] = ' '; i += 2; continue }
      if (c === "'") { state = 'sq'; i++; continue }
      if (c === '"') { state = 'dq'; i++; continue }
      i++; continue
    }
    if (state === 'line') {
      if (c === '\n') { state = 'code'; i++; continue }
      out[i] = ' '; i++; continue
    }
    if (state === 'block') {
      if (c === '*' && c2 === '/') { out[i] = ' '; out[i + 1] = ' '; state = 'code'; i += 2; continue }
      if (c !== '\n') out[i] = ' '
      i++; continue
    }
    if (state === 'sq') { if (c === "'") state = 'code'; i++; continue }
    if (state === 'dq') { if (c === '"') state = 'code'; i++; continue }
  }
  return out.join('')
}

/** 取出 `font-family:` 到 `;` 之间的字体栈，压成单行便于逐字比对。 */
function fontStack(src: string, declStart: RegExp): string {
  const m = src.match(declStart)
  const val = m?.[1]?.trim()
  return (val ?? '<缺失>').replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').replace(/;$/, '')
}

const mainCss = stripComments(read('src/styles.css'))
const tokenScss = stripComments(read('mini/src/styles/tokens.scss'))
const appScss = stripComments(read('mini/src/app.scss'))
const reportScss = stripComments(read('mini/src/pages/report/report.scss'))
const mainReport = stripComments(read('src/pages/ReportScreen.tsx'))
const miniReport = stripComments(read('mini/src/pages/report/report.tsx'))

describe('字体栈两端逐字一致', () => {
  it('主端 body 与 mini $font-family 是同一串字体栈', () => {
    const main = fontStack(mainCss, /body\s*\{[^}]*?font-family:\s*([^;]+);/)
    const mini = fontStack(tokenScss, /\$font-family:\s*([^;]+);/)
    expect(main).toBe(mini)
  })
})

describe('原生控件字体显式声明（小程序不继承 page）', () => {
  it('mini app.scss 为 input/textarea/button 声明 $font-family', () => {
    expect(/input\s*,\s*textarea\s*,\s*button\s*\{[^}]*font-family:\s*\$font-family/.test(appScss)).toBe(true)
  })

  it('主端全局 input/textarea/select 继承 body 字体', () => {
    expect(/input\s*,\s*textarea\s*,\s*select\s*\{[^}]*font-family:\s*inherit/.test(mainCss)).toBe(true)
  })

  it('mini 体重输入框自身也声明了字体（防全局规则被页面样式覆盖）', () => {
    expect(/\.weight-input\s*\{[^}]*font-family:\s*\$font-family/.test(reportScss)).toBe(true)
  })
})

describe('体重输入框字号与卡内文字协调', () => {
  it('主端 .weight-input input 显式字号为 15px（不再继承 16px）', () => {
    const block = mainCss.match(/\.weight-input input\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(/font-size:\s*15px/.test(block)).toBe(true)
  })

  it('iOS @supports 内仍保留 16px（防聚焦整页放大）', () => {
    const supports = mainCss.match(/@supports\s*\(\s*-webkit-touch-callout:\s*none\s*\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? ''
    const iosBlock = supports.match(/\.weight-input input\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(/font-size:\s*16px/.test(iosBlock)).toBe(true)
  })
})

describe('体重卡「当前」取全部称重里的最新一条', () => {
  it('主端用 bmiWeight 渲染「当前 X kg」', () => {
    expect(/·\s*当前\s*\{bmiWeight\}\s*kg/.test(mainReport)).toBe(true)
  })

  it('主端不再用 profile.current_weight_kg 渲染「当前」', () => {
    expect(/·\s*当前\s*\{profile\.current_weight_kg\}/.test(mainReport)).toBe(false)
  })

  it('mini 用 bmiWeight 渲染「当前 X kg」', () => {
    expect(/·\s*当前\s*\$\{bmiWeight\}\s*kg/.test(miniReport)).toBe(true)
  })

  it('mini 不再用 profile.current_weight_kg 渲染「当前」', () => {
    expect(/·\s*当前\s*\$\{profile\.current_weight_kg\}/.test(miniReport)).toBe(false)
  })
})

describe('体重预测说明与卡内辅助文字同一套字', () => {
  it('mini .forecast-line 使用页面字体栈，字号与 .helper 同为 24px', () => {
    const line = reportScss.match(/\.forecast-line\s*\{([^}]*)\}/)?.[1] ?? ''
    const helper = reportScss.match(/\.helper\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(/font-family:\s*\$font-family/.test(line)).toBe(true)
    expect(/font-size:\s*24px/.test(line)).toBe(true)
    expect(/font-size:\s*24px/.test(helper)).toBe(true)
    expect(/font-family:\s*\$font-family/.test(helper)).toBe(true)
  })
})

describe('弹层标题与正文同一套字，列表在弹层内滚动', () => {
  const sheets = read('mini/src/components/MyPageSheets.scss')
  const plan = read('mini/src/components/HealthPlanSheet.scss')

  it('四个 sheet 与计划 sheet 的标题都是 34px/600，正文 30px', () => {
    expect(sheets).toMatch(/\.mp-title\s*\{[^}]*font-size:\s*34px/)
    expect(sheets).toMatch(/\.mp-title\s*\{[^}]*font-weight:\s*600/)
    expect(plan).toMatch(/\.hp-title\s*\{[^}]*font-size:\s*34px/)
    expect(plan).toMatch(/\.hp-title\s*\{[^}]*font-weight:\s*600/)
    expect(sheets).toMatch(/\.mp-line\s*\{[^}]*font-size:\s*30px/)
    expect(plan).toMatch(/\.hp-body\s*\{[^}]*font-size:\s*30px/)
  })

  it('智能设备弹层自己滚动，滑动不交给底下的页面', () => {
    const device = read('mini/src/components/SmartDeviceSheet.tsx')
    expect(device).toContain('catchMove')
    expect(device).toContain('<ScrollView scrollY')
    expect(sheets).toMatch(/\.mp-body\s*\{[^}]*height:\s*0/)
  })
})

describe('计划卡片标题与设备页主色跟弹层同一套', () => {
  it('计划页卡片标题与弹层标题同为 17px/600', () => {
    const css = read('src/styles.css')
    const rule = css.match(/\.plan-custom h2, \.plan-card strong, \.plan-running strong, \.plan-hero h2 \{[^}]+\}/)?.[0] ?? ''
    expect(rule).toContain('font-size: 17px')
    expect(rule).toContain('font-weight: 600')
    const mini = read('mini/src/pages/plan/plan.scss')
    expect(mini).toMatch(/\.plan-card-title\s*\{[^}]*font-size:\s*34px/)
    expect(mini).toMatch(/\.plan-card-title\s*\{[^}]*font-weight:\s*600/)
    const page = read('mini/src/pages/plan/plan.tsx')
    expect(page).toContain("className='plan-card-title'>生成参考食谱")
  })

  it('智能设备页的蜜蜂标和主按钮用蜂蜜黄', () => {
    const css = read('src/styles.css')
    const brand = css.match(/\.dev-brand \{[^}]+\}/)?.[0] ?? ''
    const cta = css.match(/\.dev-cta \{[^}]+\}/)?.[0] ?? ''
    expect(brand).toContain('background: var(--honey)')
    expect(brand).toContain('color: var(--honey-btn-ink)')
    expect(cta).toContain('background: var(--honey)')
    expect(cta).toContain('color: var(--honey-btn-ink)')
    const sheets = read('mini/src/components/MyPageSheets.scss')
    expect(sheets).toMatch(/\.mp-dev-brand\s*\{[^}]*background:\s*\$honey/)
    expect(sheets).toMatch(/\.mp-dev-cta\s*\{[^}]*background:\s*\$honey/)
    expect(sheets).not.toMatch(/\.mp-dev-brand\s*\{[^}]*#3f9463/)
    expect(sheets).not.toMatch(/\.mp-dev-cta\s*\{[^}]*#3f9463/)
  })
})
