import type { CapacitorConfig } from '@capacitor/cli'

/**
 * Capacitor 配置。
 *
 * 设计要点（改动前请先读 docs/原生App化方案.md §2.1 与 §4）：
 *
 * 1. `server.androidScheme = 'https'`
 *    原生 WebView 若用 `http://localhost` 承载页面，页面不是 Secure Context，
 *    getUserMedia（扫码用）会直接不可用；且 http 与云端 https 混用会触发混合内容拦截。
 *    设为 https 后 Android 侧来源为 `https://localhost`。
 *    ℹ️ 这个键名是 Capacitor 的固定字段，iOS 工程里也会写，但它只是「WebView scheme」
 *       的配置项名，不构成 2.3.10 意义上的「Android 引用」（扫描器按词边界放行）。
 *
 * 2. `plugins.CapacitorHttp.enabled = true` ← 阶段 1 的成败关键
 *    云 SDK 以绝对地址 `${endpoint}/.cloud/...` 发请求并携带 apikey 请求头，
 *    在原生 WebView 里属于跨域；而云端在 CORS 预检时**不允许 apikey 请求头**
 *    （已实测）。开启 CapacitorHttp 后这些请求由原生层代发，绕开 WebView 的
 *    CORS 预检，apikey 才能生效。
 *    ⚠️ 关掉它 = 原生端登录后读不到任何数据。
 *
 * 3. webDir 指向 `dist`
 *    与 vite 构建输出一致；`npx cap sync` 会把它拷进两个原生工程。
 *    注意 `dist/` 与原生工程内的 web 资源副本都不入库（见 .gitignore）。
 *
 * 4. 🔴🔴 **按目标平台裁剪 `android` / `ios` 段**（2026-12-22 · Guideline 2.3.10 整改）
 *    `cap sync` 会把本文件解析后写成 `ios/App/App/capacitor.config.json`，
 *    **该文件随 .ipa 一起分发**。此前它无条件带着字面量 `"android"` 键 +
 *    `@dbee/alipay` + `@capgo/capacitor-wechat` 两个 Android 专属插件名 ——
 *    这是 Apple「*remove Android references from the binary*」的第三层残留
 *    （前两层是 legal 静态页与 JS bundle 里的厂商文案）。
 *    平台取自 `D_BEE_TARGET_PLATFORM`，由 `tools/build-native.mjs` 注入；
 *    直接手跑 `npx cap sync` 时该变量为空 → 保留双段（向后兼容）并**大声告警**，
 *    但 `npm run check:ios-binary` 会在产物里抓到 `"android"` 键 → 红。
 */

/** 目标平台：与 vite.config.ts 的 resolveTargetPlatform() 同口径（空 = 未指定）。 */
const RAW_PLATFORM = (process.env.D_BEE_TARGET_PLATFORM ?? '').trim().toLowerCase()
const TARGET_PLATFORM: 'ios' | 'android' | '' =
  RAW_PLATFORM === 'ios' || RAW_PLATFORM === 'android' ? RAW_PLATFORM : ''

if (RAW_PLATFORM !== '' && TARGET_PLATFORM === '') {
  throw new Error(
    `[capacitor] D_BEE_TARGET_PLATFORM 只接受 'ios' / 'android'（或留空），收到 ${JSON.stringify(RAW_PLATFORM)}。` +
      '请改用 npm run native:sync:ios / native:sync:android。',
  )
}
if (TARGET_PLATFORM === '') {
  console.warn(
    '[capacitor] ⚠️ 未指定 D_BEE_TARGET_PLATFORM：将同时写出 android 与 ios 两段插件白名单。\n' +
      '   这份配置若被 `cap sync ios` 拷进 iOS 工程，capacitor.config.json 会带上\n' +
      '   字面量 "android" 键与 @dbee/alipay / @capgo/capacitor-wechat —— 随 .ipa 分发，\n' +
      '   属 App Store Guideline 2.3.10 拒审理由（本项目已因此被拒三次）。\n' +
      '   🔴 出 iOS 包请用：npm run native:sync:ios（或 node tools/build-native.mjs ios release sync）',
  )
}

const config: CapacitorConfig = {
  appId: 'cn.com.dbee.app',
  appName: '自律蜜蜂',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  // iOS 端只纳入白名单插件。微信插件（@capgo/capacitor-wechat）当前因
  // 营业执照未办、WECHAT_LOGIN_ENABLED=false 而整体关闭，且其 SPM 包名
  // 带连字符与 Capacitor 8 的 CapApp-SPM 模板叠加会触发 SwiftPM 模块名
  // 转换兼容 bug（报 Missing package product Wechat_CapgoCapacitorWechat）。
  // 先排除它让 iOS 编译跑通；办照后启用微信时再单独处理其 SDK 集成。
  // 插件白名单按平台区分：
  // - Android 需要微信插件（wxapi 回调 Activity 依赖 @capgo/capacitor-wechat 的类），
  //   且微信 SDK 已接入（WECHAT_LOGIN_ENABLED=false 只是前端隐藏入口，原生链路保留）。
  // - iOS 必须排除微信插件：其 SPM 包名带连字符，与 Capacitor 8 的 CapApp-SPM 模板
  //   叠加会触发 SwiftPM 模块名转换兼容 bug（报 Missing package product
  //   Wechat_CapgoCapacitorWechat），导致 iOS 编译失败。
  //   （办照后启用微信时再单独处理其 SDK 集成。）
  // 🔴 @capacitor/filesystem 必须两端都纳入：原生图片/文件分享先把 Blob 写进 Cache
  //   目录，再交给 Share.share({ files })。缺这个插件 = 分享按钮点了没反应。
  // 🔴 @dbee/alipay 只进 Android 白名单，**不进** iOS 列表：
  //   ① iOS 端收款走 Apple 内购（@dbee/iap / StoreKit 2）—— 苹果 App Store 审核指南
  //      3.1.1 要求 App 内数字商品/服务必须用 IAP，接入支付宝属违规、会被拒审；
  //   ② 该插件本身也只有 android/ 源码（无 ios/Sources），纳入 iOS 会让 cap sync 找不到实现。
  //   支付宝 SDK 依赖（com.alipay.sdk:alipaysdk-android）随 Android 插件模块引入，
  //   版本钉死在 android/variables.gradle 的 alipaySdkVersion（禁动态 `+`，理由见该处注释）。
  //
  // 🔴 上面两条只是「不纳入 iOS 白名单」，但 `android` 段本身仍会被写进
  //   ios/App/App/capacitor.config.json —— 键名与插件名都是随包分发的字面量。
  //   故按 TARGET_PLATFORM 整段裁剪：iOS 构建里 `"android"` 键根本不存在。
  ...(TARGET_PLATFORM === 'ios'
    ? {}
    : {
        android: {
          includePlugins: ['@dbee/origin-proxy', '@dbee/health', '@dbee/alipay', '@capacitor/share', '@capacitor/filesystem', '@capgo/capacitor-wechat', '@capacitor/camera', '@capacitor/app', '@capacitor/preferences', '@capacitor/local-notifications'],
        },
      }),
  ...(TARGET_PLATFORM === 'android'
    ? {}
    : {
        ios: {
          includePlugins: ['@dbee/origin-proxy', '@capacitor/share', '@capacitor/filesystem', '@dbee/health', '@dbee/iap', '@capacitor/camera', '@capacitor/app', '@capacitor/preferences', '@capacitor/local-notifications'],
        },
      }),
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
}

export default config
