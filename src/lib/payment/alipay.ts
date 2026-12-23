/**
 * 支付宝（Android / Web）适配器 —— 支付宝 App 支付 SDK 拉起收银台。
 *
 * 与 iosIap.ts / wechatPay.ts 完全同构，实现同一份 PaymentAdapter 接口，
 * 让 Android/Web 的付费墙行为逻辑与 iOS 一致（资质未就绪时返回 null，调用方据此降级）。
 *
 * ── 渠道走向（2026-10-25 拍板）──────────────────────────────────────────
 *   Android / Web 支持「微信 + 支付宝」双渠道；本文件是支付宝分支。
 *   checkout.ts 的 getAdapter('alipay') 会路由到这里。
 *
 * ✅ 2026-11-09 用户定案后**工程链路已实装**（Android (A)，取代阶段 0 的 (B)）：
 *   `fetchPrepayParams()` 已接网关 `/.cloud/payment/apppay/prepay`，
 *   服务端补了统一下单 / 异步通知验签 / 主动查单 / 幂等结算。
 *
 * 🔴 按钮另由 `D_BEE_ALIPAY_ENABLED` 门控（默认 false）。微信支付不读这个开关。
 *    开启前置：支付宝企业应用签约 + `ALIPAY_*` env + 0047 上生产 +
 *    `apppay.mjs` 部署 + 真机 1 分钱联调。渠道可独立由服务端 env 决定是否投放，
 *    但任何一个未就绪时都不得渲染「可点但收不到钱」的按钮。
 *    详见 `docs/Web引导闭环与Android收款实装-2026-11-09.md` §五。
 *
 * ── 支付宝链路（与苹果 IAP 的「下单→支付→回传凭证→核销」同构）────────────
 *   ① 网关 /.cloud/payment/apppay/prepay 用服务端私钥签出 orderStr
 *   ② 客户端 DbeeAlipay.pay({ orderStr }) 拉起收银台（PayTask.payV2）
 *   ③ 网关 /.cloud/payment/alipay/notify 验签后 settle_app_payment 发会员
 *   ④ 前端再向网关查单并刷新权益
 *   商户密钥未配时网关对该渠道返回失败，不会发出会员。
 *
 * ── 前置条件（缺则 createAlipayAdapter 返回 null）───────────────────────
 *   1. 支付宝开放平台「移动应用」AppID（构建时注入 VITE_ALIPAY_APPID）
 *   2. 服务端 ALIPAY_APP_ID / ALIPAY_PRIVATE_KEY / ALIPAY_PUBLIC_KEY 已配
 *      （ALIPAY_PUBLIC_KEY 是支付宝公钥，不是应用公钥）
 *   3. @dbee/alipay 已打进 Android 包（插件名 DbeeAlipay）
 *
 *   未配 AppID 或插件不在包里时，探测返回 null，付费墙不画支付宝按钮。
 */

import { PRODUCT_IDS, type ProductId } from '../entitlement'
import { isAndroid, isWeb } from '../platform'
import { requestAppPrepay } from './apppayClient'
import type { PaymentAdapter, ProductInfo, PurchaseResult } from './types'

/**
 * Capacitor 支付宝插件的最小支付接口（鸭子类型探测）。
 * 字段对齐支付宝 SDK「App 支付」返回形态：
 *   resultStatus: '9000' 支付成功 | '8000' 处理中 | '6001' 用户取消 | '4000' 失败
 *
 * 🔴 探测名 = `DbeeAlipay`，对应自写本地插件 `native-plugins/dbee-alipay`
 *    （路线①，2026-11-20 拍板）。三处必须逐字一致，改任一处都要同步：
 *      ① 本文件 `cap?.Plugins?.DbeeAlipay`
 *      ② 原生 `DbeeAlipayPlugin.java` 的 `@CapacitorPlugin(name = "DbeeAlipay")`
 *      ③ `native-plugins/dbee-alipay/dist/plugin.js` 的 `registerPlugin('DbeeAlipay')`
 *    不一致的后果是**静默失效**：`getPlugin()` 返回 null → `isAlipayAvailable()` false
 *    → 支付宝按钮永不出现，且构建 exit 0、无任何警告。
 *    ⚠️ 历史值 `CapacitorAlipay` 是当初为社区插件预留的名字（其真实注册名其实是
 *       `Alipay`、入参字段是 `orderInfo`，两边都对不上），已随自写插件统一为 Dbee* 体系。
 */
interface AlipayPlugin {
  pay: (opts: { orderStr: string }) => Promise<{ resultStatus: string; result: string; memo: string }>
}

/**
 * 服务端「统一下单」返回的 orderStr（支付宝 App 支付）。
 * 由 server 侧 provider='alipay' 分支生成；资质就绪后由网关暴露
 * /.cloud/payment/alipay/prepay 之类端点返回。
 */
interface AlipayPrepayParams {
  /** 支付宝 SDK 拉起收银台所需的完整 orderStr */
  orderStr: string
  /** 服务端订单号，用于核销定位 */
  orderNo: string
}

/** 支付宝开放平台「移动应用」AppID（构建时注入；未配置返回空串） */
function alipayAppId(): string {
  // 🔴🔴 构建期门（2026-12-22 · Guideline 2.3.10 + 3.1.1）：本模块被 PaywallSheet
  //   **静态 import**（探测 isAlipayAvailable），故无论 checkout 的动态 import 是否折叠，
  //   alipay.ts 都会进主包；而 `import.meta.env.VITE_ALIPAY_APPID` 被 vite 替换成
  //   **明文 AppID 字面量**（实测 `2021007122635998` 出现在 index-*.js）——
  //   iOS 包内含第三方支付通道标识，既撞 2.3.10 又撞 3.1.1。
  //   iOS 构建下 `__TARGET_PLATFORM__ === 'ios'` 恒真 → 直接 return ''，
  //   下面那行带 AppID 字面量的代码成为死分支，被 terser 消除（直接比较字面量，
  //   不先赋值给变量——纪律见 src/globals.d.ts）。iOS 端收款只走 Apple IAP，本就无需支付宝。
  if (__TARGET_PLATFORM__ === 'ios') return ''
  return ((import.meta.env.VITE_ALIPAY_APPID as string | undefined) ?? '').trim()
}

function getPlugin(): AlipayPlugin | null {
  if (typeof window === 'undefined') return null
  const cap = (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor
  const p = cap?.Plugins?.DbeeAlipay
  if (!p || typeof p !== 'object') return null
  const candidate = p as Partial<AlipayPlugin>
  if (typeof candidate.pay !== 'function') return null
  return candidate as AlipayPlugin
}

/**
 * 支付宝是否具备运行条件（平台 + AppID + 插件齐备）。
 * 资质未就绪（未配 AppID / 插件缺失 / 服务端统一下单未接）时返回 false。
 */
export function isAlipayAvailable(): boolean {
  if (!isAndroid() && !isWeb()) return false
  if (!alipayAppId()) return false
  return getPlugin() !== null
}

/**
 * 创建支付宝适配器。
 *
 * 支付宝是「一次性支付」（月/年订阅按预付费周期续费，无 StoreKit 式自动续订）：
 *   - fetchProducts 返回空（无商店本地化价格，商品价由服务端下单查价兜底）
 *   - purchase 拉起收银台，返回支付宝交易号 trade_no 作为 providerTxnId
 *   - restore 无「恢复购买」概念，返回空数组
 *
 * 资质未就绪时返回 null，与 createWechatPayAdapter 同构。
 */
export function createAlipayAdapter(): PaymentAdapter | null {
  if (!isAndroid() && !isWeb()) return null
  if (!alipayAppId()) return null
  const plugin = getPlugin()
  if (!plugin) return null

  return {
    async fetchProducts(): Promise<ProductInfo[]> {
      // 支付宝无商店本地化价格；返回空，付费墙回退到 @dbee/shared 的 priceTag(p)
      // （由 PRODUCTS + PRICE_* 生成，2026-11-03 起取代此前 PaywallSheet 里的硬编码 PRICE_TAG）。
      // 真实价格以服务端下单查价为准（防篡改），这里仅作展示。
      return []
    },

    async purchase(productId: ProductId, orderNo?: string): Promise<PurchaseResult> {
      // ① 服务端统一下单：复用 checkout 已建的 order_no 作为 out_trade_no，
      //    金额由服务端查 payment_products 决定，客户端不参与算价。
      if (!orderNo) throw new Error('支付订单未创建，请重试')
      const prepay = await fetchPrepayParams(productId, orderNo)

      // ② 拉起收银台（用户取消/失败会 reject，由 checkout 统一转 cancelled/error）
      const res = await plugin.pay({ orderStr: prepay.orderStr })

      // resultStatus: 9000 成功 / 8000 处理中 / 6001 用户取消 / 4000 失败
      if (res.resultStatus === '6001') {
        throw new Error('取消支付')
      }
      // 8000 = 支付宝正在处理中，绝不报错（可能已扣款）；与 9000 一样返回凭证，
      // 交服务端异步通知 + verifyPaymentOrder 网关查单兜底确认，同微信 settling 防线。
      if (res.resultStatus !== '9000' && res.resultStatus !== '8000') {
        throw new Error(`支付宝支付未完成（${res.resultStatus || '未知状态'}）`)
      }

      // ③ 凭证回传：支付宝以「商户订单号 + trade_no」为凭证（服务端据异步通知验签，
      //    客户端回传仅作核销定位，不作为信任依据 —— 与 Apple / 微信同一安全模型）
      return {
        providerTxnId: prepay.orderNo,
        receipt: res.result || '',
        productId,
      }
    },

    async restore(): Promise<PurchaseResult[]> {
      // 支付宝一次性支付无「恢复购买」概念（非订阅自动续期）；返回空数组，
      // restorePurchases 会据此提示「未找到可恢复的购买记录」。
      return []
    },
  }
}

/**
 * 服务端统一下单（已接线，2026-11-09）。
 *
 * 网关 `/.cloud/payment/apppay/prepay` 用商户私钥对支付宝
 * `alipay.trade.app.pay` 的请求参数做 RSA2 签名，返回可直接喂给
 * SDK payV2 的完整 orderStr。客户端不算价、不签名。
 */
async function fetchPrepayParams(
  productId: ProductId,
  orderNo: string,
): Promise<AlipayPrepayParams> {
  const prepay = await requestAppPrepay({
    orderNo,
    productId: PRODUCT_IDS[productId],
    provider: 'alipay',
  })
  if (prepay.provider !== 'alipay') {
    throw new Error('支付渠道与订单不一致，请重试')
  }
  return { orderStr: prepay.alipay.orderStr, orderNo: prepay.orderNo }
}
