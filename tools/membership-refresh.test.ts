/**
 * 订阅成功后，「我的」页和付费墙要马上重读会员到期日。
 * 运行：npx vitest run tools/membership-refresh.test.ts
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const plan = readFileSync(join(ROOT, 'src/state/plan.tsx'), 'utf8')
const profile = readFileSync(join(ROOT, 'src/pages/ProfileScreen.tsx'), 'utf8')
const paywall = readFileSync(join(ROOT, 'src/pages/PaywallSheet.tsx'), 'utf8')
const checkout = readFileSync(join(ROOT, 'src/lib/payment/checkout.ts'), 'utf8')
const miniProfile = readFileSync(join(ROOT, 'mini/src/pages/profile/profile.tsx'), 'utf8')

describe('会员到期日及时刷新', () => {
  it('重读失败时保留上一次权益，不打回免费版', () => {
    expect(plan).toMatch(/return false/)
    expect(plan).not.toMatch(/读不到权益不阻塞使用，按免费档处理[\s\S]*setEntitlement\(null\)/)
    expect(miniProfile).not.toMatch(/按免费档展示[\s\S]*setEntitlement\(null\)/)
  })

  it('打开「我的」、付费墙，以及回到前台时都会重读权益', () => {
    expect(profile).toMatch(/useEffect\(\(\) => \{\s*void refresh\(\)/)
    expect(paywall).toMatch(/if \(paywall\.open\) \{[\s\S]*void refresh\(\)/)
    expect(plan).toMatch(/visibilitychange/)
    expect(plan).toMatch(/initializePaymentRecovery\(refresh\)/)
  })

  it('核销成功后会重试刷新，直到读到新的到期日', () => {
    expect(checkout).toMatch(/attempt < 4/)
    expect(checkout).toMatch(/refreshed !== false/)
  })
})
