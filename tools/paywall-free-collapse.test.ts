/**
 * 升级页免费版说明默认收起护栏。
 *
 * 免费用户打开「升级 D-Bee」后应先看到订阅档位；免费版清单仍完整保留，
 * 点「展开」后逐条渲染 FREE_ITEMS，点「收起」回到默认态。
 * 公开定价页 PricingSheet 不是升级弹层，本护栏不要求它折叠。
 *
 * 运行：npx vitest run tools/paywall-free-collapse.test.ts
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8')
}

describe('升级页免费版说明默认收起', () => {
  it('主端付费墙默认收起免费版说明，展开后仍渲染完整 FREE_ITEMS', () => {
    const src = read('src/pages/PaywallSheet.tsx')
    expect(src).toContain('const [freeOpen, setFreeOpen] = useState(false)')
    expect(src).toContain('setFreeOpen(false)')
    expect(src).toContain('aria-expanded={freeOpen}')
    expect(src).toContain("{freeOpen ? '收起' : '展开'}")
    expect(src).toContain('{freeOpen && (')
    expect(src).toContain('FREE_ITEMS.map')
    expect(src).toContain('id="paywall-free-items"')
  })

  it('小程序升级页同样默认收起，展开后仍渲染完整 FREE_ITEMS', () => {
    const src = read('mini/src/pages/paywall/paywall.tsx')
    expect(src).toContain('const [freeOpen, setFreeOpen] = useState(false)')
    expect(src).toContain("{freeOpen ? '收起' : '展开'}")
    expect(src).toContain('{freeOpen ? (')
    expect(src).toContain('FREE_ITEMS.map')
  })

  it('公开定价页仍直接展示免费版清单，不走升级页折叠', () => {
    const src = read('src/pages/PricingSheet.tsx')
    expect(src).toContain('FREE_ITEMS.map')
    expect(src).not.toContain('freeOpen')
  })
})
