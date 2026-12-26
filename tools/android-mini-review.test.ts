import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  AI_REDEEM_DAILY_LIMIT, FREE_ITEMS, HONEY_PRICE, HONEY_REWARD_KINDS, HONEY_REWARD_LABELS,
  LIFETIME_MEMBER_LABEL, MY_FOOD_PHOTO_PRIVACY_TEXT, PRODUCTS, honeyRedeemBlock,
  purchaseProductName, type Entitlement,
} from '../packages/shared/src'

const now = Date.parse('2026-12-26T04:00:00Z')
const activeUntil = new Date(now + 3_600_000).toISOString()
const entitlement = (overrides: Partial<Entitlement> = {}): Entitlement => ({
  plan: 'pro', pro_until: activeUntil, ...overrides,
})
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

describe('shared honey redemption mirrors the server rule', () => {
  it.each(['pro1Day', 'pro30Day'] as const)('blocks lifetime and active non-honey Pro for %s', (kind) => {
    expect(honeyRedeemBlock(kind, entitlement({ plan: 'lifetime', pro_until: null }), now)?.label)
      .toBe(LIFETIME_MEMBER_LABEL)
    for (const source of ['apple', 'alipay', 'wechat', 'redeem']) {
      expect(honeyRedeemBlock(kind, entitlement({ source }), now)?.label).toBe('当前会员到期后可兑')
    }
  })

  it.each(['pro1Day', 'pro30Day'] as const)('allows %s with free, expired or honey entitlement, and legacy rows', (kind) => {
    for (const value of [
      null, entitlement({ plan: 'free' }), entitlement({ source: 'honey' }),
      entitlement(), entitlement({ source: null }),
      entitlement({ source: 'apple', pro_until: new Date(now).toISOString() }),
      entitlement({ source: 'apple', pro_until: null }),
    ]) expect(honeyRedeemBlock(kind, value, now)).toBeNull()
  })

  it('does not use the membership gate for scan credits and shares user-facing prices and limits', () => {
    expect(honeyRedeemBlock('ai1Scan', entitlement({ plan: 'lifetime' }), now)).toBeNull()
    expect(honeyRedeemBlock('ai1Scan', entitlement({ source: 'apple' }), now)).toBeNull()
    expect(HONEY_REWARD_KINDS).toEqual(['pro1Day', 'pro30Day', 'ai1Scan'])
    expect(HONEY_REWARD_LABELS.ai1Scan).toContain(`每日最多兑 ${AI_REDEEM_DAILY_LIMIT} 次`)
    expect(FREE_ITEMS.some((item) => item.includes(`${HONEY_PRICE.ai1Scan} 积分/次`))).toBe(true)
  })
})

describe('Android and WeChat review UI', () => {
  it('distinguishes one-time passes from Apple subscriptions without changing tiers', () => {
    expect(PRODUCTS.map((p) => purchaseProductName(p, false))).toEqual(['Pro 月卡', 'Pro 年卡', '终身买断'])
    expect(PRODUCTS.map((p) => purchaseProductName(p, true))).toEqual(['月订阅', '年订阅', '终身买断'])
    const miniPaywall = read('mini/src/pages/paywall/paywall.tsx')
    expect(miniPaywall).toContain('{purchaseProductName(p, false)}')
    expect(miniPaywall).toContain('微信支付购买${purchaseProductName(selectedProduct, false)}')
    for (const file of [miniPaywall, read('mini/src/lib/xpay.ts')]) {
      expect(file).not.toMatch(/(?:去|前往|可在|或在)\s*(?:iOS App|官网|网页|网站)\s*(?:内)?(?:开通|购买|下单)/)
    }
    expect(miniPaywall).toMatch(/if \(!canBuy \|\| lifetime \|\| purchaseInFlight\.current\) return\s+purchaseInFlight\.current = true[\s\S]*?await buyProduct/)
  })

  it('keeps WeChat invitation attribution without reward promises in shared text', () => {
    const page = read('mini/src/pages/invite/invite.tsx')
    expect(page).toContain('return { title: INVITE_SHARE_TITLE, path }')
    expect(page).toContain('return { title: INVITE_SHARE_TITLE, query }')
    expect(page).toContain('invite=${encodeURIComponent(code)}')
    expect(page).not.toMatch(/(?:双方|注册|分享).{0,14}(?:获得积分|得积分)/)
  })

  it('gates optional food photos and leaves manual entry available', () => {
    const sheet = read('mini/src/components/MyFoodSheet.tsx')
    expect(sheet).toMatch(/async function pickPhoto\(\)[\s\S]*?await ensurePrivacyAuthorized\(\)[\s\S]*?if \(!privacy.ok\)[\s\S]*?return ''[\s\S]*?await Taro.chooseImage/)
    expect(sheet).toContain('text: MY_FOOD_PHOTO_PRIVACY_TEXT')
    expect(MY_FOOD_PHOTO_PRIVACY_TEXT).toContain('也可以不添加照片，继续手动录入')
  })

  it('enables valid-domain checks for the tracked WeChat project', () => {
    const config = JSON.parse(read('mini/project.config.json'))
    expect(config.setting.urlCheck).toBe(true)
    expect(config.miniprogramRoot).toBe('dist/')
  })
})
