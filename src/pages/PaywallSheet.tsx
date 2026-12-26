import { useEffect, useState } from 'react'
import { IconCrown, IconGift } from '../components/Icons'
import { Sheet } from '../components/Sheet'
import type { DocId } from '../content/legal'
import { FREE_ITEMS, PAYWALL_LEAD, PRO_ITEMS } from '../content/membership'
import { PRODUCTS, TRUST_NOTES, TRUST_NOTES_TITLE, priceTag, proNoticeText, purchaseProductName, type ProductId } from '../lib/entitlement'
import { REDEEM_CODE_RULE } from '../lib/validate'
import { usePlan } from '../state/plan'
import { errText } from '../lib/errmsg'
import { checkout, getAdapter, restorePurchases, type PayProvider } from '../lib/payment/checkout'
import { openManageSubscriptions } from '../lib/manageSubscription'
import { isAlipayAvailable } from '../lib/payment/alipay'
import { isWechatPayAvailable } from '../lib/payment/wechatPay'
import { isIOS, isWeb, isAndroid } from '../lib/platform'
import { ALIPAY_SALE_ENABLED, APPPAY_SALE_ENABLED, MINI_APP_NAME } from '../lib/miniOrderGuide'
import { publicConfig } from '../cloudConfig'
import { MiniOrderGuide } from '../components/MiniOrderGuide'
import { TransparencyNotes } from '../components/TransparencyNotes'

/**
 * Web → 微信小程序下单（ICP 经营许可证绕行口径，2026-11-07；2026-11-08 收敛到真源模块）。
 *
 * Web 端只展示定价，**绝不收款、绝不创建订单**；交易闭环放在微信小程序内。
 * 名称与跳转凭证（小程序码 / URL Link）、以及「引不引导去下单」的售卖开关
 * 全部收敛在 `lib/miniOrderGuide.ts`，展示由 `components/MiniOrderGuide.tsx` 承担；
 * 权益清单收敛在 `content/membership.ts` —— 公开定价页与本付费墙共用同一实现，
 * 不再各写一份（改口径必漏改的源头）。
 *
 * 🔴 售卖开关与 mini 端 `D_BEE_XPAY_ENABLED` **同源同值**：默认关闭时本页零处
 * 「去小程序下单」字样，与线上 mini「免费提供、不销售任何商品」的公示一致；
 * 开启后两端同一次发版一起生效。详见 miniOrderGuide.ts 文件头。
 */

/**
 * 付费墙。
 * 三档：免费 / Pro（月·年订阅）/ 终身买断。
 *
 * 支付渠道（2026-11-09 用户定案：政策允许的端都要能收款，以盈利为目标；
 *          Web 暂不收费，靠引导到微信端 / App 端闭环）：
 *   · iOS      → App 内购（StoreKit 2），自动续期订阅（Apple 3.1.1 强制 IAP）
 *   · Android  → 微信 / 支付宝 APP 支付，**工程链路已实装**（见
 *                `docs/Web引导闭环与Android收款实装-2026-11-09.md`）
 *   · Web      → 暂不收款，只展示定价 + 引导去微信端 / App 端（护栏 18 + 20）
 * 权益写入服务端 entitlements，换设备同样生效。
 */

/**
 * 🔴 Android 两个收银台分开开门，不能互相带开。
 *
 *   · 微信支付 = `APPPAY_SALE_ENABLED`（`D_BEE_APPPAY_ENABLED`）。
 *     这个值同时决定 Web 是否写「去 App 内购买」。微信还在等软著，保持关闭。
 *   · 支付宝 = `ALIPAY_SALE_ENABLED`（`D_BEE_ALIPAY_ENABLED`）。
 *     服务端渠道已配齐时可以单独打开，不把微信支付按钮一起放出来。
 *
 * 每一边还要同时满足：仅 Android、本机插件在、服务端 `channels` 说该渠道已配齐。
 * 服务端没配齐的渠道不画按钮，避免点下去必然失败。
 */

// 🔴 FREE_ITEMS / PRO_ITEMS 已抽到 `content/membership.ts`（2026-11-08）：
//   公开定价页（PricingSheet）要展示同一份清单，两处各写一份必然漂移 ——
//   而权益文案漂移 = 「宣传的权益与实际不符」，属虚假宣传风险，不是排版问题。
//   清单里的配额数字全部插值自 @dbee/shared 常量，本文件不再出现第二个副本。

// 🔴 此处曾有一份硬编码的 PRICE_TAG（{ proMonthly: '¥18 / 月', ... }），2026-11-03 删除：
//   它与 shared 的 PRICE_* 常量、PRODUCTS[].price 构成**三份互相独立的价格副本**，
//   改价必漏改。现统一走 @dbee/shared 的 priceTag(p) 从 PRODUCTS 生成，价格只剩
//   PRICE_* 一个真相源。回归测试见 tools/price-single-source.test.ts。
//   ⚠️ 注意 priceTag 只在 Android/Web 分支使用；iOS 分支仍只用 App Store 拉到的
//   真实价（见下方渲染注释），绝不回退到本地生成的价格文案 —— 商店价才是唯一合法成交价。

export function PaywallSheet({ onOpenLegal }: { onOpenLegal: (id: DocId) => void }) {
  const { paywall, closePaywall, redeem, pro, lifetime, entitlement, refresh } = usePlan()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [hint, setHint] = useState('')
  const [ok, setOk] = useState(false)
  // 正在支付的商品 id（null 表示无进行中支付）
  const [payingId, setPayingId] = useState<string | null>(null)
  // 正在支付的渠道（与 payingId 配套，用于区分微信/支付宝两个按钮的 spinner）
  const [payingProvider, setPayingProvider] = useState<PayProvider | null>(null)
  // Android/Web：用户选中的商品 id（先选商品，再选微信/支付宝支付方式）；iOS 无此概念
  const [selectedId, setSelectedId] = useState<ProductId | null>(null)
  // 商店本地化价格（iOS 打开付费墙时经 DbeeIap.getProducts 拉取）；
  // key = ProductId（'proMonthly' 等），value = 本地化价格文案（如 "¥18.00"）。
  const [storePrice, setStorePrice] = useState<Record<string, string>>({})
  // 免费版说明默认收起：打开升级页先看到订阅档位，需要时再展开完整清单。
  // 刻意不记忆展开偏好；每次打开付费墙都回到收起。
  const [freeOpen, setFreeOpen] = useState(false)
  // iOS 商品价格状态（HIG / App Store 3.1.2）：
  //   loading → 拉取中；ok → 用商店真实价格；error → 拉取失败。
  // 拉取失败时**禁止购买**而不是回退硬编码价：商店价才是唯一合法成交价，
  // 展示一个与实际扣款不一致的静态价既误导用户，也可能被审核认定为价格欺诈。
  const [iosPriceState, setIosPriceState] = useState<'loading' | 'ok' | 'error'>('loading')

  /**
   * 🔴 微信/支付宝通道**能力探测**（2026-11-06 修「可见但不可用」）。
   *
   * 此前按钮无条件渲染，点下去必返「当前平台暂不支持在线支付或支付组件需要升级」。
   * 根因不是资质没到位，而是 **web 端根本没有支付通道**：
   *   · `getPlugin()` 读 `window.Capacitor.Plugins.CapacitorWechat`，而 web 端
   *     `isNative()` 恒 false、`window.Capacitor` 不存在 → adapter 恒 null；
   *   · `@capgo/capacitor-wechat` 的 package.json 只声明 `{ios, android}`，**无 web 实现**；
   *   · 支付宝走本地插件 @dbee/alipay（注册名 DbeeAlipay）；未打进当前安装包时探测同样为 null。
   * `isWechatPayAvailable()` / `isAlipayAvailable()` 本来就为此而写，却全仓 0 处调用。
   *
   * 用**能力探测**而非 `isWeb()` 平台判断：资质就绪后 Android 插件装上，同一份代码
   * 自动恢复按钮，无需再改这里（架构铁律 #1：运行时探测，不写死平台分支）。
   * 每次打开付费墙重算一次 —— 插件注册在 Capacitor 启动时完成，打开时必然已稳定。
   */
  const [payChannels, setPayChannels] = useState({ wechat: false, alipay: false })
  useEffect(() => {
    if (!paywall.open || isIOS()) return
    let cancelled = false
    // 微信、支付宝各过各的构建期开关。再要求仅 Android、本机插件、服务端该渠道已配齐。
    const local = isAndroid()
      ? {
          wechat: APPPAY_SALE_ENABLED && isWechatPayAvailable(),
          alipay: ALIPAY_SALE_ENABLED && isAlipayAvailable(),
        }
      : { wechat: false, alipay: false }
    if (!local.wechat && !local.alipay) {
      setPayChannels(local)
      return
    }
    void (async () => {
      try {
        const resp = await fetch(`${publicConfig.endpoint}/.cloud/payment/apppay/channels`)
        const data = await resp.json() as { wechat?: boolean; alipay?: boolean }
        if (cancelled) return
        setPayChannels({
          wechat: local.wechat && data?.wechat === true,
          alipay: local.alipay && data?.alipay === true,
        })
      } catch {
        if (!cancelled) setPayChannels({ wechat: false, alipay: false })
      }
    })()
    return () => { cancelled = true }
  }, [paywall.open])
  const noPayChannel = !isIOS() && !payChannels.wechat && !payChannels.alipay

  // 付费墙每次打开时重置选中商品，避免上一次的选择残留高亮
  useEffect(() => {
    if (paywall.open) {
      setSelectedId(null)
      setErr('')
      setHint('')
      setFreeOpen(false)
    }
  }, [paywall.open])

  // iOS：付费墙每次打开时拉一次商店价格。失败则禁用购买（见 iosPriceState 注释）。
  // priceNonce 变化即重新拉取，供「重试」按钮使用（网络抖动/商店短暂不可用时可自救）。
  const [priceNonce, setPriceNonce] = useState(0)
  useEffect(() => {
    if (!paywall.open || !isIOS()) return
    let cancelled = false
    setIosPriceState('loading')
    setStorePrice({})
    void (async () => {
      try {
        const adapter = await getAdapter()
        // 插件不可用同样算失败：iOS 上没有内购通道，购买按钮必须禁用
        if (!adapter) {
          if (!cancelled) setIosPriceState('error')
          return
        }
        const products = await adapter.fetchProducts()
        if (cancelled) return
        if (products.length === 0) {
          setIosPriceState('error')
          return
        }
        const map: Record<string, string> = {}
        for (const p of products) map[p.productId] = p.price
        // 商店没返回全部在架商品时也视为失败，避免某个档位显示不出真实价格
        const missing = PRODUCTS.filter((p) => !map[p.id])
        if (missing.length > 0) {
          setIosPriceState('error')
          return
        }
        setStorePrice(map)
        setIosPriceState('ok')
      } catch {
        if (!cancelled) setIosPriceState('error')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [paywall.open, priceNonce])

  // iOS 上商店价格未就绪 = 不允许发起购买（避免按硬编码价误导用户后实际扣款不符）
  const iosBlocked = isIOS() && iosPriceState !== 'ok'

  if (!paywall.open) return null

  /** 点击支付：iOS 走内购，Android/Web 走微信/支付宝，均由 checkout 统一分发 */
  async function buyProduct(id: ProductId, provider: PayProvider) {
    setErr('')
    setHint('')
    // 🔴 Web 侧永不发起支付：即使将来误把支付插件注册到 Web 或误加购买按钮，也在此拦住，
    //    保证「Web 只展示定价、不收款、不创建订单」不被后续改动破坏（ICP 证绕行口径）。
    //    提示文案不写「下单」二字 —— 售卖开关关闭时 mini 根本不卖，写「去小程序下单」
    //    就是引导到一个买不到东西的入口（与 MiniOrderGuide 的门控口径保持一致）。
    if (isWeb() && noPayChannel) {
      setErr('网页版仅展示价格，不提供在线支付，也不会通过网页收取任何费用。')
      return
    }
    setPayingId(id)
    setPayingProvider(provider)
    try {
      const res = await checkout(id, provider, refresh)
      if (res.status === 'cancelled') {
        // 用户取消，静默返回，不报错
        return
      }
      if (res.status === 'error') {
        setErr(res.message)
        return
      }
      if (res.status === 'pending' || res.status === 'pending_settlement') {
        setHint(res.message)
        return
      }
      // 购买成功：刷新后关闭付费墙
      setOk(true)
      setTimeout(() => {
        closePaywall()
        setOk(false)
      }, 1400)
    } catch (e) {
      setErr(errText(e, '支付失败，请重试'))
    } finally {
      setPayingId(null)
      setPayingProvider(null)
    }
  }

  /** 恢复 iOS 订阅或终身买断 */
  async function restore() {
    setErr('')
    setHint('')
    setBusy(true)
    try {
      const res = await restorePurchases(refresh)
      if (res.status === 'error') {
        setErr(res.message)
        return
      }
      if (res.status === 'pending_settlement') {
        setHint(res.message)
        return
      }
      setOk(true)
      setTimeout(() => {
        closePaywall()
        setOk(false)
      }, 1400)
    } catch (e) {
      setErr(errText(e, '恢复购买失败，请重试'))
    } finally {
      setBusy(false)
    }
  }

  /** 管理订阅（仅 iOS，3.1.2）：跳系统订阅管理页，可查看/取消全部订阅 */
  async function manageSubscriptions() {
    // 🔴 阶段 0 分端门控（总纲 L3 #7）：openManageSubscriptions() 只有 iOS 的
    //    StoreKit 实现，非 iOS 调用会走进「无法打开订阅管理页」的误导提示。
    //    按钮已由 isIOS() 包住，这里是第二道防御，防止后续复用时漏掉门控。
    if (!isIOS()) return
    setErr('')
    setHint('')
    const done = await openManageSubscriptions()
    if (!done) {
      setErr('无法打开订阅管理页，请在 iPhone「设置 → 你的头像 → 订阅」中管理。')
    }
  }

  async function submitCode() {
    if (!code.trim()) return
    setBusy(true)
    setErr('')
    try {
      const res = await redeem(code)
      if (res === 'bad') {
        setErr('兑换码不对，检查一下大小写和连字符。')
        return
      }
      if (res === 'used') {
        setErr('该兑换码已被使用。')
        return
      }
      setOk(true)
      setTimeout(() => {
        closePaywall()
        setOk(false)
        setCode('')
      }, 1400)
    } catch (e) {
      setErr(errText(e, '兑换失败，请重试'))
    } finally {
      setBusy(false)
    }
  }

  const title = lifetime ? 'D-Bee 终身会员' : pro ? 'D-Bee Pro' : '升级 D-Bee'

  return (
    <Sheet title={title} onClose={closePaywall}>
      {paywall.reason && <div className="notice info">{paywall.reason}</div>}
      {hint && <div className="notice info">{hint}</div>}
      {/* 🔴 2026-11-07 修：err / ok 原先只渲染在下方「兑换码」区块内，而该区块
          在 iOS 下被刻意隐藏（Apple 3.1.1）→ iOS 上购买失败、恢复购买失败、
          管理订阅失败全部静默无任何提示。提示与支付链路无关，必须全局可见。 */}
      {err && <div className="err">{err}</div>}
      {ok && <div className="ok-msg">购买成功，会员已生效 🐝</div>}
      {pro && (
        <div className="notice ok">
          {/* 2026-11-03 四端一致性：整句收到 shared proNoticeText，与小程序端共用同一实现。
              此前这里直接 new Date(pro_until).toLocaleDateString('zh-CN')，输出取决于各端
              JS 引擎的 ICU/locale 数据（web/iOS/Android 与微信小程序并不同步），
              同一到期日可能给出不同文案。 */}
          {lifetime ? '你已是终身会员，全部功能永久解锁。' : proNoticeText(entitlement?.pro_until)}
        </div>
      )}

      <div className="pay-lead">
        {PAYWALL_LEAD.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>

      {/* 三档权益对比 */}
      <div className="pay-card pay-card-pro">
        <div className="pay-badge">
          <IconCrown color="#6b4a08" size={16} />
          Pro / 终身
        </div>
        {PRO_ITEMS.map((t) => (
          <div className="pay-line" key={t}>
            <span className="tick">✓</span>
            {t}
          </div>
        ))}
      </div>

      <div className="pay-card pay-card-free">
        <button
          type="button"
          className="pay-free-toggle"
          aria-expanded={freeOpen}
          aria-controls="paywall-free-items"
          aria-label={`${freeOpen ? '收起' : '展开'}免费版说明`}
          onClick={() => setFreeOpen((v) => !v)}
        >
          <span className="pay-badge pay-badge-free">免费版</span>
          <span className="pay-free-toggle-meta">
            <span className="hint">共 {FREE_ITEMS.length} 条</span>
            <span className="pay-free-toggle-action">
              <span
                className="pay-free-toggle-caret"
                aria-hidden="true"
                style={{ transform: freeOpen ? 'rotate(0deg)' : 'rotate(-90deg)' }}
              >▾</span>
              {freeOpen ? '收起' : '展开'}
            </span>
          </span>
        </button>
        {freeOpen && (
          <div id="paywall-free-items">
            {FREE_ITEMS.map((t) => (
              <div className="pay-line muted" key={t}>
                <span className="tick">·</span>
                {t}
              </div>
            ))}
          </div>
        )}
      </div>

      <TransparencyNotes title={TRUST_NOTES_TITLE} notes={TRUST_NOTES} />

      {/* 「管理订阅」入口（iOS 3.1.2 硬要求）。
          🔴 刻意放在 {!lifetime && ...} 购买区之外 = iOS 端**无论是否会员都渲染**：
          审核员用的是演示账户（非订阅态），入口若只对会员可见，审核员看不到 = 仍判缺失。
          月会员未到期仍可购买年卡或终身；只有终身会员才隐藏购买区。 */}
      {isIOS() && (
        <>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ width: '100%', marginTop: 12, fontSize: 13 }}
            disabled={busy || payingId !== null}
            onClick={() => void manageSubscriptions()}
          >
            管理订阅
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ width: '100%', marginTop: 12, fontSize: 13 }}
            disabled={busy || payingId !== null}
            onClick={() => void restore()}
          >
            {busy ? <span className="spinner" /> : '恢复购买'}
          </button>
        </>
      )}

      {!lifetime && (
        <>
          {/* iOS 商店价格未就绪：明确告知并提供重试，禁止以硬编码价发起购买 */}
          {isIOS() && iosPriceState === 'error' && (
            <div className="notice err" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ flex: 1 }}>暂时无法获取 App Store 商品价格，请检查网络后重试。</span>
              <button type="button" className="btn-text" style={{ flexShrink: 0 }} onClick={() => setPriceNonce((n) => n + 1)}>
                重试
              </button>
            </div>
          )}
          {/* 🔴 无可用支付通道：如实告知，不渲染点了必失败的按钮。
              Web（ICP 证绕行口径）：只展示定价 + 按售卖开关决定是否引导去小程序，网页绝不收款；
              Android 无插件时仍引导去 App 内开通 / 兑换码。
              引导区块与公开定价页共用 components/MiniOrderGuide.tsx（口径单一真源）。 */}
          {noPayChannel && (isWeb() ? (
            <MiniOrderGuide showRedeemHint />
          ) : (
            <div className="notice info" style={{ marginTop: 14 }}>
              {isAndroid()
                ? `当前安装包还不能在应用内付款。你可以在微信小程序「${MINI_APP_NAME}」里购买，或在下方输入兑换码解锁。`
                : '当前暂无可用支付通道。你可以在已开放购买的客户端开通会员，或在下方输入兑换码解锁。'}
            </div>
          ))}
          {/* 商品选择：iOS 点商品直接内购；Android/Web 先选中商品，再在下方选微信/支付宝 */}
          <div className="pay-grid" style={{ marginTop: 18 }}>
            {PRODUCTS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`pay-option ${p.highlight ? 'is-hl' : ''} ${!isIOS() && selectedId === p.id ? 'is-sel' : ''}`}
                disabled={payingId !== null || busy || iosBlocked || noPayChannel}
                aria-disabled={payingId !== null || busy || iosBlocked || noPayChannel}
                onClick={() => {
                  if (iosBlocked || noPayChannel) return
                  if (isIOS()) {
                    void buyProduct(p.id, 'apple')
                  } else {
                    setSelectedId(p.id)
                    setErr('')
                  }
                }}
              >
                <div className="pay-option-name">{purchaseProductName(p, isIOS())}</div>
                <div className="pay-option-price">
                  {isIOS() && payingId === p.id && <span className="spinner" aria-hidden="true" />}
                  {isIOS() ? (
                    // iOS 只显示商店真实价：加载中显示占位，失败显示「—」，绝不回退硬编码价
                    iosPriceState === 'ok' ? storePrice[p.id] : iosPriceState === 'loading' ? '获取中…' : '—'
                  ) : (
                    priceTag(p)
                  )}
                </div>
                {__TARGET_PLATFORM__ !== 'ios' && !isIOS() && p.highlight && <div className="pay-option-tag">最划算</div>}
              </button>
            ))}
          </div>

          {/* 订阅信息摘要（App Store 3.1.2(c) + Developer Program License Agreement Schedule 2 硬要求）：
              订阅前须清楚展示——订阅时长与价格、到期前 24 小时自动续订扣款、取消路径。
              价格以商店拉取的真实价为准（iosPriceState==='ok' 时引用），拉不到就不展示具体数字，
              与「绝不回退硬编码价」的护栏保持一致。 */}
          {isIOS() && (
            <div className="card" style={{ marginTop: 14, padding: '12px 14px' }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>订阅说明</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.8 }}>
                · 月订阅：每 1 个月一期；年订阅：每 12 个月一期
                {iosPriceState === 'ok' && (
                  <>
                    ，价格分别为 {storePrice['proMonthly']} 与 {storePrice['proYearly']}（以 App Store 实际显示为准）
                  </>
                )}
                <br />
                · 确认购买后将从你的 Apple ID 账户扣款；订阅到期前 24 小时内自动续订并按当前周期价格扣款，除非你在到期 24 小时前关闭自动续订
                <br />
                · 取消路径：iPhone「设置 → 你的头像 → 订阅」，或本页面「管理订阅」按钮；取消后当前周期内权益仍可使用
                <br />
                · 终身买断为一次性购买，不含自动续订，权益永久有效
              </div>
            </div>
          )}

          {/* Android/Web：选中商品后出现支付方式（微信 + 支付宝，2026-10-25 拍板）。
              🔴 逐渠道能力探测：只渲染真正可用的通道，避免「按钮在但必失败」。
              web 端两渠道均不可用 → 整块不渲染，由上方 noPayChannel 提示接管。 */}
          {!isIOS() && selectedId && (payChannels.wechat || payChannels.alipay) && (
            <div className="pay-methods" style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              {payChannels.wechat && (
                <button
                  type="button"
                  className="btn"
                  style={{ flex: 1 }}
                  disabled={payingId !== null || busy}
                  onClick={() => void buyProduct(selectedId, 'wechat')}
                >
                  {payingProvider === 'wechat' && payingId === selectedId ? <span className="spinner" /> : '微信支付'}
                </button>
              )}
              {payChannels.alipay && (
                <button
                  type="button"
                  className="btn"
                  style={{ flex: 1 }}
                  disabled={payingId !== null || busy}
                  onClick={() => void buyProduct(selectedId, 'alipay')}
                >
                  {payingProvider === 'alipay' && payingId === selectedId ? <span className="spinner" /> : '支付宝'}
                </button>
              )}
            </div>
          )}

          {/* 兑换码输入（仅 web/Android）：iOS 下隐藏，避免 Apple 3.1.1 认定绕过 IAP。
              蜂蜜兑换（邀请中心）不受影响，那是 earned 积分，属 3.1.1 允许的虚拟货币。 */}
          {!isIOS() && (
            <div className="field" style={{ marginTop: 16 }}>
              <label htmlFor="redeem">兑换码</label>
              <div style={{ display: 'flex', gap: 10 }}>
                <input
                  id="redeem"
                  placeholder="输入兑换码"
                  maxLength={REDEEM_CODE_RULE.max}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value)
                    setErr('')
                  }}
                  autoCapitalize="characters"
                />
                <button
                  className="btn btn-ghost"
                  style={{ width: 96, flexShrink: 0, fontSize: 14 }}
                  disabled={busy || !code.trim()}
                  onClick={submitCode}
                >
                  {busy ? <span className="spinner" /> : <><IconGift size={16} /> 兑换</>}
                </button>
              </div>
            </div>
          )}

          {/* 法律链接（3.1.2 硬要求：付费墙内须含《使用条款》《隐私政策》） */}
          <div className="helper" style={{ marginTop: 14, lineHeight: 1.7, fontSize: 12.5 }}>
            购买即表示你同意
            <button
              type="button"
              className="btn-text"
              onClick={() => onOpenLegal('terms')}
            >
              《使用条款》
            </button>
            与
            <button
              type="button"
              className="btn-text"
              onClick={() => onOpenLegal('privacy')}
            >
              《隐私政策》
            </button>
            {/* 🔴 阶段 0 分端口径（总纲 L3 #7）：Android/Web 是一次性预付或根本不收款，
                「系统设置中取消订阅」只适用于 iOS 的 App Store 自动续期订阅，
                在非 iOS 端展示属误导性表述。 */}
            {isIOS() ? '。订阅可随时在系统设置中取消。退款请到 App Store 的购买记录里申请。' : '。一次性购买不自动续费，无需取消。如需退款，在「我的」页按公示规则申请。'}
          </div>

          {/* 透明定价承诺：对标 Cal AI 动态定价/试用陷阱的差异化武器 */}
          <div className="card" style={{ marginTop: 14, background: 'var(--honey-soft, #FAEEDA)', border: 'none', padding: '12px 14px' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--honey-dark)', marginBottom: 6 }}>我们的承诺</div>
            <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.8 }}>
              · 统一定价，对所有人一样，永不杀熟<br />
              {isIOS()
                ? '· 订阅可随时取消，无隐藏扣费、无自动续费陷阱'
                : '· 一次性购买，不自动续费、不自动扣款。如需退款，在「我的」页按公示规则申请'}<br />
              · 免费版永久可用，不逼你付费
            </div>
          </div>
        </>
      )}
    </Sheet>
  )
}
