/**
 * R2（2.3.14 / 2.3.1 元数据准确性）· 导出会员权益与配额真源 → tools/membership-copy.json
 *
 * ## 为什么需要它
 * `tools/check-asc-product-page.py` 的 FIELDS 内联了一份**完整的 ASC 文案副本**，
 * `docs/AppStore产品页-填报包-2026-10-28.md` 又有一份 —— 两份都与
 * `src/content/membership.ts`（权益唯一文案真源）漂移了：
 *   · 「个性化完整膳食计划与长期规划」「宏量营养素深度分析」
 *     → membership.ts 注释记载 2026-11-13 已**删除**（实际未独立门控，属卖空头支票）
 *   · 「完善资料可再领拍照次数」
 *     → 2026-11-03 已**删除**（完善资料实际发蜜糖积分而非识别次数，属虚假承诺）
 *   · 描述与 IAP 描述写死 `¥18 / ¥128 / ¥298 / 约 ¥10.7/月 / 按年更划算`
 *     → 2.3.14 禁创意素材含定价；且非中国区用户看到 ¥ 属误导，2.3.1 元数据不准确
 *
 * Python 无法直接 import TS，故用与 gen-legal-static.mjs / export-promo-copy.mjs
 * 同款的 vite ssrLoadModule 把真源导出成 JSON，供两侧共用**同一份对账基准**。
 *
 * 用法：node tools/export-membership-copy.mjs
 */
import { createServer } from 'vite'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const server = await createServer({
  root: ROOT,
  mode: 'production',
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'warn',
})

try {
  const membership = await server.ssrLoadModule('/src/content/membership.ts')
  const constants = await server.ssrLoadModule('/packages/shared/src/constants/index.ts')
  const rules = await server.ssrLoadModule('/packages/shared/src/rules/index.ts')

  const { FREE_ITEMS, PRO_ITEMS } = membership
  const { FREE_DAILY_AI, AI_REDEEM_DAILY_LIMIT, FREE_REPORT_DAYS, PRO_REPORT_DAYS } = constants
  const { PRODUCTS } = rules

  for (const [name, v] of Object.entries({ FREE_ITEMS, PRO_ITEMS, PRODUCTS })) {
    if (!Array.isArray(v) || v.length === 0) throw new Error(`真源 ${name} 为空或不是数组`)
  }

  const out = {
    _meta: {
      generated_by: 'tools/export-membership-copy.mjs',
      generated_at: new Date().toISOString(),
      source:
        'src/content/membership.ts（FREE_ITEMS / PRO_ITEMS 权益唯一文案真源）' +
        ' + packages/shared/src/constants（配额常量）+ rules（PRODUCTS 档位名）',
      purpose:
        '给 tools/check-asc-product-page.py 与 tools/asc-copy-consistency.test.ts 提供**同一份**' +
        '对账基准。ASC 文案是人工撰写的营销文案，权益声称必须能追溯到本文件的真源，' +
        '不得出现真源里没有的能力（虚假宣传 / Guideline 2.3.1 元数据不准确）。',
      // 🔴 已从真源删除、任何对外文案都不得再出现的表述。
      // 每条都附删除日期与依据（membership.ts 注释原文），不是凭印象拉的黑名单。
      revoked_claims: [
        {
          text: '个性化完整膳食计划',
          removed_at: '2026-11-13',
          reason: 'membership.ts 注释：注册引导里的 generatePlan 对免费用户也会跑一次，且无独立「长期规划」入口 → 写进 Pro 清单＝卖空头支票（广告法风险）',
        },
        {
          text: '长期规划',
          removed_at: '2026-11-13',
          reason: '同上：App 内无独立的「长期 AI 膳食规划」功能入口',
        },
        {
          text: '宏量营养素深度分析',
          removed_at: '2026-11-13',
          reason: 'membership.ts 注释：宏量数字在免费报告里已展示，不是 Pro 专属权益',
        },
        {
          text: '完善资料可再领拍照次数',
          removed_at: '2026-11-03',
          reason: 'membership.ts 注释：完善资料实际发的是蜜糖积分而非识别次数（src/state/plan.tsx grantHoney）→ 原文案属虚假承诺；小程序端已删同句',
        },
        {
          text: '完善资料再送拍照次数',
          removed_at: '2026-11-03',
          reason: '同上（PaywallSheet 里的原写法）',
        },
      ],
    },
    free_items: FREE_ITEMS,
    pro_items: PRO_ITEMS,
    products: PRODUCTS.map((p) => ({ id: p.id, plan: p.plan, name: p.name, months: p.months ?? null })),
    quota: { FREE_DAILY_AI, AI_REDEEM_DAILY_LIMIT, FREE_REPORT_DAYS, PRO_REPORT_DAYS },
  }

  const dest = join(ROOT, 'tools', 'membership-copy.json')
  writeFileSync(dest, JSON.stringify(out, null, 2) + '\n', 'utf8')
  console.log('[export-membership-copy] ✅ 已导出 →', dest)
  console.log(`  FREE_ITEMS ${FREE_ITEMS.length} 条 / PRO_ITEMS ${PRO_ITEMS.length} 条 / PRODUCTS ${PRODUCTS.length} 档`)
  console.log(`  配额：免费识别 ${FREE_DAILY_AI} 次/日、积分兑换上限 ${AI_REDEEM_DAILY_LIMIT} 次/日、报告 免费 ${FREE_REPORT_DAYS} 天 / Pro ${PRO_REPORT_DAYS} 天`)
  console.log(`  已撤销声称 ${out._meta.revoked_claims.length} 条（对外文案不得再出现）`)
} finally {
  await server.close()
}
