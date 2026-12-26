import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DATA_RIGHTS_NOTES, TRUST_NOTES } from '@dbee/shared'
import { IOS_APPLE_REFUND_POLICY, IOS_HONEY_REFUND_POLICY, withIosRefundPolicy } from '../src/content/iosRefund'

describe('iOS 退款口径', () => {
  it('Apple 审核 App Store 退款，不承诺自营七天全额；蜜糖撤销不退现金', () => {
    expect(IOS_APPLE_REFUND_POLICY).toContain('由 Apple 审核')
    expect(IOS_APPLE_REFUND_POLICY).toContain('不适用自营订单的七天退款规则')
    expect(IOS_APPLE_REFUND_POLICY).not.toContain('全额')
    expect(IOS_HONEY_REFUND_POLICY).toContain('退回蜜糖，不退现金')
  })

  it('iOS 只替换数据权和购买前提示中的退款项，保留其他平台及非退款提示', () => {
    for (const shared of [DATA_RIGHTS_NOTES, TRUST_NOTES]) {
      const ios = withIosRefundPolicy(shared)
      expect(shared.find(({ label }) => label === '退款')?.text).toContain('7 天内')
      expect(ios.find(({ label }) => label === '退款')?.text).toBe(IOS_APPLE_REFUND_POLICY + IOS_HONEY_REFUND_POLICY)
      expect(ios.filter(({ label }) => label !== '退款')).toEqual(shared.filter(({ label }) => label !== '退款'))
    }
  })

  it('iOS 条款、账号页及每笔退款入口采用分渠道口径', () => {
    const read = (file: string) => readFileSync(file, 'utf8')
    expect(read('src/content/legal.ts')).toMatch(/__TARGET_PLATFORM__ === 'ios'\s*\? `退款：\$\{IOS_APPLE_REFUND_POLICY\}\$\{IOS_HONEY_REFUND_POLICY\}`/)
    const sharedAdapter = read('src/lib/entitlement.ts')
    for (const group of ['DATA_RIGHTS_NOTES', 'TRUST_NOTES']) {
      expect(sharedAdapter).toMatch(new RegExp(
        `export const ${group} = __TARGET_PLATFORM__ === 'ios'\\s*\\? withIosRefundPolicy\\(SHARED_${group}\\)\\s*:\\s*SHARED_${group}`,
      ))
    }
    const request = read('src/components/RefundRequest.tsx')
    expect(request).toContain("__TARGET_PLATFORM__ === 'ios' ? IOS_APPLE_REFUND_POLICY")
    expect(request).toContain('只适用于此笔自营订单，不适用于 App Store 购买')
    expect(request).toContain("view?.channel === 'honey' && ready && !pro")
    expect(read('mini/src/components/RefundRequest.tsx')).toContain("view?.channel === 'honey' && !honeyUndoAllowed")
    expect(read('mini/src/pages/profile/profile.tsx')).toContain('honeyUndoAllowed={pro}')
  })
})
