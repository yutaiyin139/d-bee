/**
 * 付费墙免费版说明默认收起：打开升级页时一屏先看到订阅档位，点「展开」再看免费权益。
 * 运行：npx vitest run tools/paywall-free-collapse.test.ts
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const main = readFileSync(join(ROOT, 'src/pages/PaywallSheet.tsx'), 'utf8')
const mini = readFileSync(join(ROOT, 'mini/src/pages/paywall/paywall.tsx'), 'utf8')

describe('付费墙免费版说明默认收起', () => {
  it('主端默认收起，打开付费墙时重置为收起', () => {
    expect(main).toMatch(/const \[freeOpen, setFreeOpen\] = useState\(false\)/)
    expect(main).toMatch(/setFreeOpen\(false\)/)
    expect(main).toMatch(/aria-expanded=\{freeOpen\}/)
    expect(main).toMatch(/freeOpen \? '收起' : '展开'/)
    expect(main).toMatch(/\{freeOpen && FREE_ITEMS\.map/)
    expect(main.indexOf('className="pay-grid"')).toBeGreaterThan(-1)
    expect(main.indexOf('className="pay-grid"')).toBeLessThan(main.indexOf('pay-card-free'))
  })

  it('小程序端同样默认收起，展开后仍渲染 FREE_ITEMS', () => {
    expect(mini).toMatch(/const \[freeOpen, setFreeOpen\] = useState\(false\)/)
    expect(mini).toMatch(/freeOpen \? '收起' : '展开'/)
    expect(mini).toMatch(/\{freeOpen && FREE_ITEMS\.map/)
  })
})
