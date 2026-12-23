/**
 * 微信支付（Android / Web）适配器 —— 微信 JSAPI 下单 + 原生 SDK 拉起收银台。
 *
 * 与 iosIap.ts 完全同构，实现同一份 PaymentAdapter 接口，让 Android/Web 的付费墙
 * 行为逻辑与 iOS 一致（不再「在线支付正在接入中」一棍子打死，而是走真实链路，
 * 资质未就绪时返回 null，调用方据此降级）。
 *
 * ── 渠道走向（2026-10-25 拍板）──────────────────────────────────────────
 *   Android / Web 支持「微信 + 支付宝」双渠道；本文件是微信分支。
 *   checkout.ts 的 getAdapter() 默认（不传 provider）路由到这里，
 *   支付宝走 alipay.ts（getAdapter('alipay')）。
 *
 * ✅ 2026-11-09 用户定案后**工程链路已实装**（(A)，取代阶段 0 的 (B) 不收款）：
 *   `fetchPrepayParams()` 已接网关 `/.cloud/payment/apppay/prepay`，
 *   服务端补了统一下单 / 回调验签 / 主动查单 / 幂等结算（见 `server/lib/apppay.mjs`
 *   与 `db/migrations/0047-app-payment-settlement.sql`）。
 *
 * 🔴 但「代码就绪」≠「已经能收到钱」：付费墙仍由构建期开关
 *   `D_BEE_APPPAY_ENABLED` 门住（默认 false）。开启前必须完成平台侧五步：
 *   微信支付商户号 + APP 支付权限、`WECHAT_PAY_*` env、0047 上生产、
 *   `apppay.mjs` 部署、**真机 1 分钱联调**。缺任一项就开按钮 = 展示价格却
 *   必然支付失败（《广告法》第 4 条 /《网络交易监督管理办法》第 14、19 条）。
 *   详见 `docs/Web引导闭环与Android收款实装-2026-11-09.md` §五。
 *
 * ── 微信支付链路（与苹果 IAP 的「下单→支付→回传凭证→核销」同构）────────────
 *   ① 网关 /.cloud/payment/apppay/prepay 走微信支付 V3 APP 下单，返回 prepay 参数
 *   ② 客户端 @capgo/capacitor-wechat 的 sendPaymentRequest 拉起收银台
 *   ③ 网关 /.cloud/payment/wechat-app/notify 验签后 settle_app_payment 发会员
 *   ④ 前端再向网关查单并刷新权益
 *   商户密钥未配时网关对该渠道返回 503，不会发出会员。
 *
 * ── 前置条件（缺则 createWechatPayAdapter 返回 null）────────────────────
 *   1. 微信开放平台「移动应用」AppID（构建时注入 VITE_WECHAT_APPID）
 *      不能填小程序 AppID。构建期会与 mini/project.config.json 比对并拒绝。
 *   2. 服务端 WECHAT_PAY_APPID 与上面是同一个值，并配齐商户号、证书、APIv3 密钥、平台证书
 *   3. @capgo/capacitor-wechat 已打进 Android 包
 *
 *   未配移动应用 AppID 或插件不在包里时，探测返回 null，付费墙不画微信支付按钮。
 *   微信支付可用不等于原生微信登录可用（登录另有 NATIVE_CODE_EXCHANGE_SUPPORTED）。
 */

import { PRODUCT_IDS, type ProductId } from '../entitlement'
import { isAndroid, isWeb } from '../platform'
import { requestAppPrepay } from './apppayClient'
import type { PaymentAdapter, ProductInfo, PurchaseResult } from './types'

/**
 * @capgo/capacitor-wechat 插件的最小支付接口（鸭子类型探测）。
 * 字段对齐微信支付「JSAPI 下单」返回的 prepay 参数（WechatPaymentOptions）。
 */
interface WechatPayPlugin {
  initialize: (opts: { appId: string; universalLink?: string }) => Promise<void>
  isInstalled: () => Promise<{ installed: boolean }>
  /** 拉起微信收银台；支付完成 resolve，用户取消/失败 reject */
  sendPaymentRequest: (opts: {
    partnerId: string
    prepayId: string
    nonceStr: string
    timeStamp: string
    package: string
    sign: string
  }) => Promise<void>
}

/**
 * 服务端「统一下单」返回的 prepay 参数（微信支付 V3 JSAPI）。
 * 由 server 侧 provider='wechat' 分支生成；资质就绪后由网关暴露
 * /.cloud/payment/wechat/prepay 之类端点返回。
 */
interface WechatPrepayParams {
  partnerId: string
  prepayId: string
  nonceStr: string
  timeStamp: string
  package: string
  sign: string
  /** 服务端订单号，用于核销定位（可选，微信场景以商户单号为准） */
  orderNo?: string
}

/** 微信开放平台「移动应用」AppID（构建时注入；未配置返回空串） */
function wechatAppId(): string {
  // 🔴 构建期门（2026-12-22 · Guideline 2.3.10）：理由与 alipay.ts 的 alipayAppId() 逐字同源——
  //   本模块被 PaywallSheet 静态 import，iOS 包里绝不能带微信 AppID 字面量或
  //   @capgo/capacitor-wechat（Android 专属插件）。iOS 构建下恒返回空串 →
  //   isWechatPayAvailable() 恒 false，且 AppID 字面量被 terser 折叠消除。
  if (__TARGET_PLATFORM__ === 'ios') return ''
  return ((import.meta.env.VITE_WECHAT_APPID as string | undefined) ?? '').trim()
}

/**
 * 微信支付是否具备运行条件（平台 + AppID + 插件齐备）。
 * 资质未就绪（未配 AppID / 插件缺失 / 服务端统一下单未接）时返回 false，
 * 前端据此降级为诚实提示，与 iOS 未接插件时的行为一致。
 */
export function isWechatPayAvailable(): boolean {
  if (!isAndroid() && !isWeb()) return false
  if (!wechatAppId()) return false
  return getPlugin() !== null
}

function getPlugin(): WechatPayPlugin | null {
  if (typeof window === 'undefined') return null
  const cap = (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor
  const p = cap?.Plugins?.CapacitorWechat
  if (!p || typeof p !== 'object') return null
  const candidate = p as Partial<WechatPayPlugin>
  if (typeof candidate.sendPaymentRequest !== 'function') return null
  return candidate as WechatPayPlugin
}

/**
 * 创建微信支付适配器。
 *
 * 微信支付是「一次性支付」（月/年订阅在微信生态按预付费周期续费，无 StoreKit 式
 * 自动续订），因此：
 *   - fetchProducts 返回硬编码价（无商店本地化价格，商品价由服务端查价兜底）
 *   - purchase 拉起收银台，返回商户单号作为 providerTxnId + prepayId 作为凭证
 *   - restore 无「恢复购买」概念（非订阅自动续期），返回空数组
 *
 * 资质未就绪时返回 null，与 createIosIapAdapter 的「非 iOS 或插件缺失返回 null」同构。
 */
export function createWechatPayAdapter(): PaymentAdapter | null {
  if (!isAndroid() && !isWeb()) return null
  if (!wechatAppId()) return null
  const plugin = getPlugin()
  if (!plugin) return null

  return {
    async fetchProducts(): Promise<ProductInfo[]> {
      // 微信支付无商店本地化价格；返回空，付费墙回退到 @dbee/shared 的 priceTag(p)
      // （由 PRODUCTS + PRICE_* 生成，2026-11-03 起取代此前 PaywallSheet 里的硬编码 PRICE_TAG）。
      // 真实价格以服务端下单查价为准（防篡改），这里仅作展示。
      return []
    },

    async purchase(productId: ProductId, orderNo?: string): Promise<PurchaseResult> {
      const appId = wechatAppId()
      // 移动应用走原生 SDK：初始化后确认微信已安装，再拉起收银台
      if (isAndroid()) {
        await plugin.initialize({ appId })
        const { installed } = await plugin.isInstalled()
        if (!installed) {
          throw new Error('未检测到微信，请先安装微信后再试')
        }
      }

      // ① 服务端统一下单：复用 checkout 已建的 order_no 作为 out_trade_no，
      //    金额由服务端查 payment_products 决定，客户端传的 product_id 只作校验。
      if (!orderNo) throw new Error('支付订单未创建，请重试')
      const prepay = await fetchPrepayParams(productId, orderNo)

      // ② 拉起收银台（用户取消/失败会 reject，由 checkout 统一转 cancelled/error）
      await plugin.sendPaymentRequest({
        partnerId: prepay.partnerId,
        prepayId: prepay.prepayId,
        nonceStr: prepay.nonceStr,
        timeStamp: prepay.timeStamp,
        package: prepay.package,
        sign: prepay.sign,
      })

      // ③ 凭证回传：微信支付以「商户单号 + prepayId」为凭证（服务端据回调验签，
      //    客户端回传仅作核销定位，不作为信任依据 —— 与 Apple 侧同一安全模型）
      return {
        providerTxnId: prepay.orderNo || prepay.prepayId,
        receipt: prepay.prepayId,
        productId,
      }
    },

    async restore(): Promise<PurchaseResult[]> {
      // 微信一次性支付无「恢复购买」概念（非订阅自动续期）；返回空数组，
      // restorePurchases 会据此提示「未找到可恢复的购买记录」。
      return []
    },
  }
}

/**
 * 服务端统一下单（已接线，2026-11-09）。
 *
 * 网关 `/.cloud/payment/apppay/prepay` 用商户私钥调微信支付 V3
 * `POST /v3/pay/transactions/app`，再做 APP 拉起的二次签名后返回参数。
 * 这里只做「渠道一致性校验 + 字段映射」，不拼价格、不算签名 ——
 * 四端业务逻辑与信任边界都不在客户端。
 *
 * 🔴 网关未配齐商户号/env 时会返回 503，客户端转成「支付服务尚未开通」，
 *    绝不谎报成功；此时构建开关本就应为 false，按钮根本不会渲染。
 */
async function fetchPrepayParams(
  productId: ProductId,
  orderNo: string,
): Promise<WechatPrepayParams> {
  const prepay = await requestAppPrepay({
    orderNo,
    productId: PRODUCT_IDS[productId],
    provider: 'wechat',
  })
  if (prepay.provider !== 'wechat') {
    throw new Error('支付渠道与订单不一致，请重试')
  }
  return { ...prepay.wechat, orderNo: prepay.orderNo }
}
