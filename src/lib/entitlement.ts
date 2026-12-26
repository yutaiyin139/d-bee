/**
 * 会员与配额的核心规则（薄壳转发层）。
 *
 * 所有常量、纯函数、类型已迁至 `@dbee/shared`（多端单一真相源）：
 *  - 常量：FREE_DAILY_AI / AI_REDEEM_DAILY_LIMIT / FREE_REPORT_DAYS / PRO_REPORT_DAYS
 *          / STREAK_BONUS_* / NEWBIE_BONUS_AMOUNT / BONUS_TTL_DAYS / SCAN_FEATURE
 *          / PRICE_* / PRODUCT_IDS / HONEY_PRICE
 *  - 函数：isPro / isLifetime / effectivePlan / mondayOf / normalizeCode
 *          / proUntilFromMonths / quotaExhaustedReason / INSIGHT_PAYWALL_REASON / photoLadderHint
 *          / isDuplicatePhoto / summarizePhoto
 *  - 类型：UserPlan / Entitlement / Product / ProductId / HoneyRewardKind / LadderHint ...
 *
 * 规则仍由 shared 提供；iOS 仅按 App Store 渠道替换公共提示里的退款说明。
 */
import { DATA_RIGHTS_NOTES as SHARED_DATA_RIGHTS_NOTES, TRUST_NOTES as SHARED_TRUST_NOTES } from '@dbee/shared'
import { withIosRefundPolicy } from '../content/iosRefund'

export * from '@dbee/shared'

export const DATA_RIGHTS_NOTES = __TARGET_PLATFORM__ === 'ios'
  ? withIosRefundPolicy(SHARED_DATA_RIGHTS_NOTES)
  : SHARED_DATA_RIGHTS_NOTES
export const TRUST_NOTES = __TARGET_PLATFORM__ === 'ios'
  ? withIosRefundPolicy(SHARED_TRUST_NOTES)
  : SHARED_TRUST_NOTES
