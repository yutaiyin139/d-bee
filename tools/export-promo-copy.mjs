/**
 * R1（2.3.14 整改）· 从真源导出 IAP 促销图文案清单 → output/promo/promo-copy.json
 *
 * 🔴 为什么走 vite ssrLoadModule 而不是在 make_promo.py 里写死文案：
 *   `src/content/membership.ts` 的头注释写明它是会员权益的**唯一文案真源**，
 *   数字一律插值自 @dbee/shared 配额常量（PRO_REPORT_DAYS 等）、「禁止写死数字」。
 *   促销图若手抄一份「30 天报告」，配额一改就漂移 →「宣传的权益与实际不符」
 *   （广告法第 4 条虚假宣传风险）。故复用 gen-legal-static.mjs 同款加载模式。
 *
 * 🔴 促销图口径（创意素材，2.3.14）≠ 截屏口径（final-v5 hardBanned）：
 *   创意素材按 R1 保留「档位名 + 权益要点 + 品牌落款」，只禁具体定价与折扣信息。
 *
 * 用法：node tools/export-promo-copy.mjs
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
  const rules = await server.ssrLoadModule('/packages/shared/src/rules/index.ts')
  const { PRO_ITEMS } = membership
  const { PRODUCTS } = rules

  if (!Array.isArray(PRO_ITEMS) || PRO_ITEMS.length === 0) throw new Error('PRO_ITEMS 为空')
  if (!Array.isArray(PRODUCTS) || PRODUCTS.length !== 3) throw new Error('PRODUCTS 应有三档')

  // 促销图空间有限，只能放三条权益要点。挑选规则＝**按能力族去重、每族取一条代表**，
  // 而不是机械取前三条：PRO_ITEMS 的第 3/4/5 条（长文本 AI 复盘、解读刚记下的一餐、
  // 更改目标后可重新生成建议）同属「AI 解读」一族，全放上去会挤掉真正的付费差异点。
  //   · AI 识别族  → 「AI 拍照识别不限次数」（免费版每日 FREE_DAILY_AI 次 → 不限次，第一卖点）
  //   · AI 问答族  → 「AI 问答不限流」
  //   · 报告数据族 → 「饮食报告扩展到 30 天 + 数据导出」（数字插值自 PRO_REPORT_DAYS，
  //                   与免费版 FREE_REPORT_DAYS 形成真实差异，不是话术）
  // 🔴 三条一律从 PRO_ITEMS **逐字引用**（match 而非手抄）：真源改字这里就跟着变，
  //    匹配不上直接抛错，绝不静默退化成硬编码副本。
  const FAMILY_PICKS = [
    /^AI 拍照识别不限次数$/,
    /^AI 问答不限流$/,
    /^饮食报告扩展到 \d+ 天 \+ 数据导出$/,
  ]
  const picked = FAMILY_PICKS.map((re) => {
    const hit = PRO_ITEMS.find((item) => re.test(item))
    if (!hit) {
      throw new Error(
        `真源 PRO_ITEMS 里找不到 ${re} 对应条目——权益文案已改动。\n` +
          `🔴 请同步更新本脚本的 FAMILY_PICKS，不要在促销图里保留一份过期的手抄副本。\n` +
          `当前真源：${JSON.stringify(PRO_ITEMS, null, 2)}`,
      )
    }
    return hit
  })

  const byId = new Map(PRODUCTS.map((p) => [p.id, p]))
  const out = {
    _meta: {
      generated_by: 'tools/export-promo-copy.mjs',
      generated_at: new Date().toISOString(),
      source: 'src/content/membership.ts PRO_ITEMS（唯一文案真源）+ packages/shared rules PRODUCTS（档位名真源）',
      principle:
        '创意素材口径（2.3.14 R1）：保留档位名/权益要点/品牌落款，禁止任何 ¥ 金额、订阅单位、' +
        '折扣比较（最划算/约¥X/月/按年更划算）。权益数字随 PRO_REPORT_DAYS 等配额常量自动跟随。',
    },
    brand: 'D-Bee · 自律蜜蜂',
    benefits: picked,
    tiers: {
      monthly: { id: 'proMonthly', label: byId.get('proMonthly').name },
      yearly: { id: 'proYearly', label: byId.get('proYearly').name },
      lifetime: { id: 'lifetime', label: byId.get('lifetime').name },
    },
  }

  const dest = join(ROOT, 'output', 'promo', 'promo-copy.json')
  writeFileSync(dest, JSON.stringify(out, null, 2) + '\n', 'utf8')
  console.log('[export-promo-copy] ✅ 已导出 →', dest)
  console.log('  档位：', Object.values(out.tiers).map((t) => t.label).join(' / '))
  console.log('  权益要点：')
  for (const b of out.benefits) console.log('   ·', b)
} finally {
  await server.close()
}
