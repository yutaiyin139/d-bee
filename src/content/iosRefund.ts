import type { TransparencyNote } from '@dbee/shared'

export const IOS_APPLE_REFUND_POLICY =
  'iOS App Store 购买请用付款的 Apple ID 在 Apple 的购买记录中通过「报告问题」申请退款。退款由 Apple 审核并按其政策处理，不适用自营订单的七天退款规则。'

export const IOS_HONEY_REFUND_POLICY = '符合撤销条件的蜜糖兑换会退回蜜糖，不退现金。'

export function withIosRefundPolicy(notes: readonly TransparencyNote[]): readonly TransparencyNote[] {
  return notes.map((note) => note.label === '退款'
    ? { ...note, text: `${IOS_APPLE_REFUND_POLICY}${IOS_HONEY_REFUND_POLICY}` }
    : note)
}
