import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json'

const PRODUCTION_NATIVE_ENDPOINT = 'https://d-bee.cn'

/**
 * 🔴 小程序售卖开关（与 mini 端**同名同值**，2026-11-08）。
 *
 * 变量名刻意复用 mini 的 `D_BEE_XPAY_ENABLED`（不是另起 `VITE_MINI_SALE_ENABLED`）：
 * 一个环境变量同时决定「小程序卖不卖」与「Web 引不引导去小程序下单」。
 * 若两端各用一个变量，运维极可能只开一端 —— 那就是「Web 引导用户去小程序，
 * 进去却发现不卖」的虚假宣传（或反向：小程序在卖而 Web 说没有），
 * 属《消费者权益保护法》与《广告法》层面的风险，而非纯 UI 问题。
 *
 * 取值校验与 `mini/config/index.ts:86-94` 逐字同口径：只接受 'true' / 'false'，
 * 其余（含 '1' / 'yes' / 拼写错误）一律 throw 中断构建 —— 宁可构建失败，
 * 也不要发出一个「以为在引导其实没引导」的包。
 *
 * 默认 'false'：未显式开启时 Web 只展示价格、明示网页不收款，**不出现任何
 * 「去小程序下单」字样**，与 mini 默认「免费提供、不销售」口径一致。
 *
 * 命令行前缀优先；没写时读项目根目录 .env 里的同名变量。两端同一条命令
 * 前缀即可同时构建，例如
 *   D_BEE_XPAY_ENABLED=true npm run build      # Web
 *   D_BEE_XPAY_ENABLED=true npm run build:weapp # mini（在 mini/ 下）
 */
function resolveXpaySaleFlag(raw = process.env.D_BEE_XPAY_ENABLED ?? 'false'): 'true' | 'false' {
  const norm = raw.trim().toLowerCase()
  if (norm !== 'true' && norm !== 'false') {
    throw new Error(
      `[vite] D_BEE_XPAY_ENABLED 只接受 'true' / 'false'，收到 ${JSON.stringify(raw)}。` +
        '该开关同时决定「小程序是否售卖虚拟商品」与「Web 是否引导去小程序下单」，' +
        '两端必须同值，故不允许含糊取值。开启前请确认 mini/src/lib/xpayEnabled.ts 文件头' +
        '列出的平台侧前置条件（虚拟支付进件、道具发布、消息推送）已全部就绪，' +
        '否则用户会被引导到一个买不到东西的小程序。',
    )
  }
  if (norm === 'true') {
    // 构建日志留痕：产物是否引导下单是发布决策，必须在构建输出里看得见
    // （产物 grep 中文因 \uXXXX 转义会假阴性，日志是唯一可靠提示位）。
    console.warn(
      '[vite] ⚠️ 已开启小程序售卖引导（D_BEE_XPAY_ENABLED=true）：' +
        'Web 付费墙与公开定价页将展示「去微信小程序下单」引导，legal.ts 同步切换为收费口径。' +
        '发布前请确认：① mini 端已用同一变量构建并上传（否则引导指向一个不卖东西的小程序）；' +
        '② 静态小程序码已放 public/ 且 VITE_MINI_ORDER_QR 已配置。',
    )
  }
  return norm
}

/**
 * 🔴 App 端（Android 原生包）第三方支付售卖开关（2026-11-09 用户定案）。
 *
 * 与 `D_BEE_XPAY_ENABLED` 完全同构，但两者**各自独立**：mini 走微信虚拟支付、
 * App 走微信/支付宝 APP 支付，是两条互不依赖的收款通道，不应互相牵连。
 *
 * 一个环境变量同时决定两件事：
 *   ① Android 付费墙是否渲染可点的支付按钮（`PaywallSheet` 的渠道门）；
 *   ② Web 是否引导访客「去 App 内购买」（`MiniOrderGuide` 的 App 分支）。
 * 若 Web 单方面开引导而 App 还没开放收款，就是「引导到一个买不到东西的入口」，
 * 属《广告法》第 4 条引人误解宣传；反向（App 在卖但 Web 说没有购买渠道）则是
 * 口径不一致。故与 mini 一样强制**同源同值**，且非法取值构建期 throw。
 *
 * 默认 'false'：平台侧（商户号、证书、env、0047 迁移、网关部署）未就绪时，
 * Android 零支付按钮、Web 零 App 引导，杜绝「展示价格却必然支付失败」。
 *
 * 开启前置（详见 `docs/Web引导闭环与Android收款实装-2026-11-09.md` §五）：
 *   微信支付商户号 + APP 支付权限 / 支付宝企业应用、`APPPay_*` env 齐备、
 *   0047 迁移上生产、`apppay.mjs` 已部署、App 备案下证、真机 1 分钱联调通过。
 */
function resolveApppaySaleFlag(raw = process.env.D_BEE_APPPAY_ENABLED ?? 'false'): 'true' | 'false' {
  const norm = raw.trim().toLowerCase()
  if (norm !== 'true' && norm !== 'false') {
    throw new Error(
      `[vite] D_BEE_APPPAY_ENABLED 只接受 'true' / 'false'，收到 ${JSON.stringify(raw)}。` +
        '该开关同时决定「Android 是否可发起支付」与「Web 是否引导去 App 购买」，两端必须同值。',
    )
  }
  if (norm === 'true') {
    console.warn(
      '[vite] ⚠️ 已开启 App 售卖（D_BEE_APPPAY_ENABLED=true）：Android 付费墙将展示支付按钮，' +
        'Web 付费墙与公开定价页将展示「去 App 内购买」引导。' +
        '发布前请确认：① 网关 0047 + apppay.mjs 已部署且支付 env 齐备；' +
        '② 原生包用同一变量构建；③ VITE_APP_DOWNLOAD_LINK 或二维码已配置。',
    )
  }
  return norm
}

/** 小程序 AppID。Android 微信支付若填成这个值，真机签名校验会失败，构建本身不报错。 */
function readMiniProgramAppId(): string {
  try {
    const raw = JSON.parse(readFileSync(new URL('./mini/project.config.json', import.meta.url), 'utf8')) as { appid?: unknown }
    return typeof raw.appid === 'string' ? raw.appid.trim() : ''
  } catch {
    return ''
  }
}

/**
 * 客户端 AppID 与售卖开关的构建期校验。
 * 服务端 WECHAT_PAY_APPID / ALIPAY_APP_ID 不在这个构建里，填错只能到真机才发现；
 * 这里能挡住的是：把小程序 AppID 打进 Android 包，以及微信支付开关打开后移动应用 AppID 仍为空。
 */
function assertAppPayClientIds(env: Record<string, string>, sale: 'true' | 'false', alipaySale: 'true' | 'false'): void {
  const wechat = (env.VITE_WECHAT_APPID ?? '').trim()
  const alipay = (env.VITE_ALIPAY_APPID ?? '').trim()
  const mini = readMiniProgramAppId()
  if (wechat && mini && wechat === mini) {
    throw new Error(
      '[vite] VITE_WECHAT_APPID 与 mini/project.config.json 的小程序 AppID 相同。' +
        'Android 微信支付必须填微信开放平台「移动应用」AppID。请先把该变量清空，拿到移动应用 AppID 后再填。',
    )
  }
  if (sale === 'true' && !wechat) {
    throw new Error(
      '[vite] D_BEE_APPPAY_ENABLED=true，但 VITE_WECHAT_APPID 为空。' +
        'Android 收款走微信 APP 支付，必须填微信开放平台「移动应用」AppID。支付宝另走 D_BEE_ALIPAY_ENABLED，不能代替微信。',
    )
  }
  if (alipaySale === 'true' && !alipay) {
    throw new Error(
      '[vite] D_BEE_ALIPAY_ENABLED=true，但 VITE_ALIPAY_APPID 为空。支付宝按钮不会出现，请先填 AppID，或把开关改回 false。',
    )
  }
}

/**
 * 🔴🔴 构建期**目标平台**标志（2026-12-22 · iOS 第三次拒审 Guideline 2.3.10 整改）。
 *
 * ## 为什么必须有它（此前没有，正是本次拒审的结构性成因）
 *
 * Apple 审核意见原文：*"Revise the app's binary to remove Android references."*
 * 关键词是 **binary**——不是「界面上看不到」，是「二进制里不存在」。
 *
 * 此前 `native:ios` 与 `native:android` 跑**同一个** `build:native`、写**同一个**
 * `dist/`、`cap sync` 再把同一份内容拷进两个原生工程，于是 iOS 包里带着：
 *   · `legal/terms/index.html`「Android 应用：当前版本不提供应用内购买…」
 *   · `legal/privacy/index.html`「Android 版的厂商运动健康接入（华为、小米）…」
 *     「微信 OpenSDK for Android」「Android 的 SharedPreferences」
 *   · JS 主包 15 处 `android` + 华为/小米/OPPO/Health Connect 全套安卓厂商目录
 *   · `capacitor.config.json` 的字面量 `"android"` 键 + `@dbee/alipay`
 *   · `assets/alipay-*.js` 内**硬编码的支付宝生产 AppID**（另撞 3.1.1）
 *
 * 🔴 运行时 `if (isIOS())` 隐藏**不够**：字符串常量仍留在 bundle 里，
 *   Apple 的静态扫描照样命中。必须让 **terser 在构建期把整块分支折叠掉**。
 *
 * ## 取值纪律（与三个售卖开关同构）
 *
 * 只接受 `ios` / `android` / `web`，其余（含拼写错误、空串以外的任意值）一律
 * **throw 中断构建**——宁可构建失败，也不要发出一个「以为是 iOS 包其实带着
 * 安卓文案」的产物。空串/未设置 = `web`（保持 `npm run build` 既有行为不变，
 * Web 端零影响）。
 *
 * ## 谁读它
 *
 *   · `src/content/legal.ts`      → 渠道/SDK/本地存储段落按平台分叉
 *   · `src/components/SmartDeviceSheet.tsx` → 设备目录按平台取值（iOS 只见 Apple 健康）
 *   · `src/lib/payment/checkout.ts`→ iOS 构建不产出 alipay/wechatPay chunk
 *   · `capacitor.config.ts`        → iOS 工程不写 `"android"` 键与安卓专属插件
 *   · `tools/gen-legal-static.mjs` → 静态法律页按平台生成
 *
 * 🔴 `packages/shared` **不读本常量**：它由 tsc 独立编译，构建期常量穿不进去，
 *   且其设计约束明写「无环境依赖」。shared 只提供**按平台取值的纯函数与分平台常量**，
 *   由 src/ 侧把平台传进去——这样 rollup 能把未用到的那份目录整棵摇掉。
 */
function resolveTargetPlatform(raw = process.env.D_BEE_TARGET_PLATFORM ?? ''): 'ios' | 'android' | 'web' {
  const norm = raw.trim().toLowerCase()
  if (norm === '') return 'web'
  if (norm !== 'ios' && norm !== 'android' && norm !== 'web') {
    throw new Error(
      `[vite] D_BEE_TARGET_PLATFORM 只接受 'ios' / 'android' / 'web'（或留空 = web），收到 ${JSON.stringify(raw)}。` +
        '该值决定 Android 专属文案与支付渠道是否被编译进产物：' +
        'iOS 包里出现 Android 字样 = App Store Guideline 2.3.10 拒审（已因此被拒三次）。' +
        '请改用 npm run build:native:ios / build:native:android，不要手填这个变量。',
    )
  }
  return norm as 'ios' | 'android' | 'web'
}

/** 支付宝按钮单独开关。默认 false：Android 先只走微信支付。 */
function resolveAlipaySaleFlag(raw = process.env.D_BEE_ALIPAY_ENABLED ?? 'false'): 'true' | 'false' {
  const norm = raw.trim().toLowerCase()
  if (norm !== 'true' && norm !== 'false') {
    throw new Error(
      `[vite] D_BEE_ALIPAY_ENABLED 只接受 'true' / 'false'，收到 ${JSON.stringify(raw)}。`,
    )
  }
  return norm
}

/** 原生包必须在构建期确定数据面，不能把 Web 产物静默同步成云库正式包。 */
function validateNativeBuild(mode: string, env: Record<string, string>): void {
  if (mode !== 'native-release' && mode !== 'native-internal') return

  const endpoint = env.VITE_NATIVE_ENDPOINT?.trim() ?? ''

  // 🔴 2026-11-08 云端库彻底废弃：native-internal 也不再允许回退云库。
  //    未给 endpoint 时统一走自建网关，与运行时 resolveNativeEndpoint() 同口径。
  if (!endpoint && mode === 'native-internal') {
    console.log(`[native-internal] 未设置 VITE_NATIVE_ENDPOINT，使用自建网关 ${PRODUCTION_NATIVE_ENDPOINT}`)
    return
  }

  if (!endpoint) {
    throw new Error(
      `[native-release] 必须设置 VITE_NATIVE_ENDPOINT=${PRODUCTION_NATIVE_ENDPOINT}。` +
        '域名/HTTPS 未就绪时请改用 npm run native:sync:internal，不要发布内测包。',
    )
  }

  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new Error(`[${mode}] VITE_NATIVE_ENDPOINT 必须是绝对 URL，当前值：${endpoint}`)
  }
  const normalized = endpoint.replace(/\/+$/, '')
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    normalized !== url.origin
  ) {
    throw new Error(
      `[${mode}] VITE_NATIVE_ENDPOINT 必须是无凭据、路径、查询参数的 HTTPS origin，例如 ${PRODUCTION_NATIVE_ENDPOINT}`,
    )
  }
  if (mode === 'native-release' && url.origin !== PRODUCTION_NATIVE_ENDPOINT) {
    throw new Error(
      `[native-release] 正式包只能使用 ${PRODUCTION_NATIVE_ENDPOINT}，当前为 ${url.origin}；其他地址只能用于 internal 构建。`,
    )
  }
  console.log(`[${mode}] 原生数据面：${url.origin}`)
}

/**
 * 版本号统一由 package.json 提供，构建时注入为 __APP_VERSION__，
 * 页脚（src/content/legal.ts 的 SITE.version）直接引用，
 * 避免发版时出现「package.json 已升版、界面还显示旧版本」的不一致。
 */
function saleFlag(name: string, env: Record<string, string>): string {
  const fromProc = process.env[name]
  if (fromProc != null && fromProc.trim() !== '') return fromProc
  const fromFile = env[name]
  if (fromFile != null && fromFile.trim() !== '') return fromFile
  return 'false'
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const xpaySale = resolveXpaySaleFlag(saleFlag('D_BEE_XPAY_ENABLED', env))
  const apppaySale = resolveApppaySaleFlag(saleFlag('D_BEE_APPPAY_ENABLED', env))
  const alipaySale = resolveAlipaySaleFlag(saleFlag('D_BEE_ALIPAY_ENABLED', env))
  // 🔴 平台值**不能走 saleFlag()**：那个 helper 是为布尔开关设计的，取不到值时返回
  //    字符串 'false'（2026-12-22 实测踩坑：`npm run build` 直接 throw
  //    「只接受 'ios'/'android'/'web'，收到 "false"」，Web 构建全挂）。
  //    平台留空的语义是 'web'，由 resolveTargetPlatform 自己兜底，故这里只做
  //    「process.env 优先、.env 文件次之、都没有则传空串」。
  const targetPlatform = resolveTargetPlatform(
    process.env.D_BEE_TARGET_PLATFORM?.trim() || env.D_BEE_TARGET_PLATFORM?.trim() || '',
  )
  validateNativeBuild(mode, env)
  assertAppPayClientIds(env, apppaySale, alipaySale)

  // 🔴 构建日志留痕：原生包的目标平台是**发布决策**，必须在构建输出里看得见。
  //    产物 grep 中文因 \uXXXX 转义会假阴性，日志是唯一可靠的提示位（既有纪律）。
  //    iOS 包混进安卓文案已被 Apple 拒审三次，这一行是最后一道人工确认点。
  if (mode === 'native-release' || mode === 'native-internal') {
    console.log(
      `[vite] 🎯 目标平台 D_BEE_TARGET_PLATFORM = ${targetPlatform}` +
        (targetPlatform === 'web'
          ? '（⚠️ 未指定平台 = web：Android 专属文案与支付渠道会全部编译进产物，此包不得用于 iOS 提审）'
          : ''),
    )
  }

  return {
    define: {
      __APP_VERSION__: JSON.stringify(`v${pkg.version}`),
      // 🔴 注入**字符串字面量**（带引号），故产物里 `__TARGET_PLATFORM__` 会被替换成
      //    "ios" / "android" / "web"，`__TARGET_PLATFORM__ === 'ios'` 这类比较在构建期
      //    即为常量，terser 能把整个 false 分支连同其中的字符串常量一起折叠掉。
      //    这正是 Guideline 2.3.10 要求的「从二进制移除」，运行时隐藏做不到这一点。
      __TARGET_PLATFORM__: JSON.stringify(targetPlatform),
      // 🔴 注入**布尔字面量**（不是字符串 'true'），故产物里可直接 grep
      //    `__XPAY_SALE_ENABLED__` 被替换后的 `true`/`false`，用于核对
      //    「发出去的 Web 包到底引不引导下单」——与 mini 的 defineConstants 同理。
      __XPAY_SALE_ENABLED__: xpaySale === 'true' ? 'true' : 'false',
      // App 端售卖（同上面一样注入**布尔字面量**，可被 terser 死代码折叠）：
      // 默认 false 时 Android 支付按钮与 Web 的 App 引导一起被折叠掉，
      // 产物里 grep 不到「去 App 内购买」即为验证通过。
      __APPPAY_SALE_ENABLED__: apppaySale === 'true' ? 'true' : 'false',
      __ALIPAY_SALE_ENABLED__: alipaySale === 'true' ? 'true' : 'false',
    },
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
    },
    /**
     * 🔴 fileParallelism: false —— 关掉测试文件级并行，**必须保留**。
     *
     * 症状（2026-11-04 实测）：并行跑 `npm test` 时本机报
     *   `EPERM: operation not permitted, open '<TMPDIR>/ssr/<hash>'`
     * 而 vitest 把它当 unhandled error 吞掉，**被卡住的测试文件直接不统计**：
     *   并行 → Test Files 8 passed / Tests 150   ← 假绿
     *   串行 → Test Files 10 passed / Tests 190  ← 真相（多出的 40 项是 2 个文件）
     * 即「全绿」可能建立在丢了 20% 测试的基础上，且 exit code 仍是 0，CI/人眼都发现不了。
     *
     * 为何写在这里而不是只写进 package.json 的 `test` 脚本（--no-file-parallelism）：
     *   脚本参数只覆盖 `npm test` 一条路径；直接 `npx vitest run tools/xxx.test.ts`
     *   或 IDE 的测试按钮都不带该参数，仍会假绿。配置项对所有调用方式生效。
     *
     * 代价：全套 15.9s vs 并行 9.4s（慢 6.5s）。用 6.5 秒换「绿是真绿」，划算。
     * 排查提示：看到 `Test Files` 数 < `ls tools/*.test.ts | wc -l` 就是这个问题复发。
     */
    test: {
      fileParallelism: false,
    },
  }
})
