/**
 * 配置加载：从环境变量读取，缺失时给**明确**的报错而不是静默用默认值。
 *
 * 加载顺序（后者不覆盖前者已存在的值）：
 *   1. process.env —— systemd EnvironmentFile / 手动 export，生产唯一来源
 *   2. 项目根 .env —— 仅本地开发便利；生产服务器上不存在此文件
 *
 * ⚠️ 不用 dotenv 包：.env 解析 20 行代码就够，少一个依赖少一个审计面。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(HERE, '../..')

/** 极简 .env 解析：支持 # 注释、KEY=VALUE、值两侧引号。不做变量插值。 */
export function parseEnv(text) {
  const out = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    // 去掉成对引号（单/双），并处理双引号内的 \n 转义
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
      if (rawLine.trim().startsWith(key + '="')) val = val.replace(/\\n/g, '\n')
    } else {
      // 无引号时，行尾 # 之后视为注释
      const hash = val.indexOf(' #')
      if (hash >= 0) val = val.slice(0, hash).trim()
    }
    out[key] = val
  }
  return out
}

/** 加载项目根 .env（若存在）。已存在于 process.env 的键不被覆盖。 */
export function loadDotEnv(path = resolve(ROOT, '.env')) {
  if (!existsSync(path)) return {}
  const parsed = parseEnv(readFileSync(path, 'utf8'))
  let applied = 0
  for (const [k, v] of Object.entries(parsed)) {
    if (process.env[k] === undefined) {
      process.env[k] = v
      applied++
    }
  }
  return { path, applied, keys: Object.keys(parsed) }
}

const bool = (v, dflt = false) => {
  if (v === undefined || v === '') return dflt
  return /^(1|true|yes|on)$/i.test(String(v).trim())
}

// 与 identity.normalizePhone 语义一致（剥到 11 位裸号）。这里内联一份，
// 因为 config.mjs 是叶子模块，不应反向依赖 identity.mjs（避免循环 import）。
const PHONE_RE = /^1\d{10}$/
const normalizePhone = (raw) => {
  if (typeof raw !== 'string') return null
  let digits = raw.replace(/\D/g, '')
  if (digits.startsWith('0086')) digits = digits.slice(4)
  else if (digits.startsWith('86') && digits.length === 13) digits = digits.slice(2)
  return PHONE_RE.test(digits) ? digits : null
}

const int = (v, dflt) => {
  const n = Number.parseInt(String(v ?? ''), 10)
  return Number.isFinite(n) ? n : dflt
}

/**
 * 归一化配置。**启动时一次性求值**，运行期不重读 env（避免半新半旧的状态）。
 *
 * @param {object} env  默认 process.env；自测时可注入伪造 env
 */
export function loadConfig(env = process.env) {
  const require = (key, hint) => {
    const v = env[key]
    if (typeof v !== 'string' || v.trim() === '') {
      throw new Error(`缺少必需环境变量 ${key}${hint ? ` —— ${hint}` : ''}`)
    }
    return v.trim()
  }

  const jwtSecret = require('JWT_SECRET', '生产必须是独立随机值：node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"')
  // 拦住开发占位符跑到生产：这个值在仓库历史与文档里出现过，等于公开
  const cfgProd = bool(env.DBEE_PROD, false)
  if (cfgProd && /dev-only|change-me|changeme/i.test(jwtSecret)) {
    throw new Error('JWT_SECRET 仍是开发占位符，生产环境拒绝启动')
  }

  const cfg = {
    prod: cfgProd,
    host: env.GATEWAY_HOST?.trim() || '127.0.0.1',
    port: int(env.GATEWAY_PORT, 8080),

    // ── auth ───────────────────────────────────────────────
    jwtSecret,
    // 🔴 安全审计①（2026-10-26）：access TTL 从 7 天缩短到 30 分钟。
    //   access 是无状态 JWT，无法主动吊销；7 天 = 被盗会话可用 7 天。
    //   30 分钟 + 可吊销的 refresh（30 天）滚动续期，是被盗窗口的标准做法：
    //   即使 token 泄露，30 分钟内失效；用户主动登出则立即可作废（见 token_version）。
    //   保留 JWT_EXPIRES_IN 覆盖入口，排查/特殊场景可调，但默认收紧。
    accessTtlSec: parseTtlSafe(env.JWT_EXPIRES_IN, 30 * 60),
    refreshTtlSec: parseTtlSafe(env.JWT_REFRESH_EXPIRES_IN, 30 * 86400),
    // 前端 SDK 的 publishableKey（src/cloudConfig.ts 里的 wbpk_…）。
    // 自托管下它只是「应用标识」，不承担安全职责（真密钥是 JWT_SECRET），
    // 但仍校验它以避免误连到别的应用的网关。留空则跳过校验。
    publishableKey: env.WB_PUBLISHABLE_KEY?.trim() || '',

    smsProvider: (env.SMS_PROVIDER?.trim() || 'log').toLowerCase(),
    smsMasterCode: env.SMS_MASTER_CODE?.trim() || '',
    // 签名默认值（2026-10-29 实测口径）：阿里云账号下唯一审核通过的签名是
    // 「北京迪蜂科技有限公司」（「自律蜜蜂」尚未在该账号申请）。品牌签名审核
    // 通过后设 SMS_SIGN_NAME=自律蜜蜂 一行 env 即可切换，无需改代码。
    smsSignName: env.SMS_SIGN_NAME?.trim() || '北京迪蜂科技有限公司',
    // 腾讯云短信凭据（SMS_PROVIDER=tencent 时四项必填；采购签约后在控制台获取）。
    // 实现零依赖：TC3-HMAC-SHA256 签名用 node:crypto 手写（见 lib/sms.mjs），
    // 不装 tencentcloud-sdk-nodejs —— 与本工程「只依赖 pg」的审计面原则一致。
    smsTencentSecretId: env.SMS_TENCENT_SECRET_ID?.trim() || '',
    smsTencentSecretKey: env.SMS_TENCENT_SECRET_KEY?.trim() || '',
    // SdkAppId：控制台「应用管理」里的 SDKAppID（纯数字，如 1400xxxxxx）
    smsTencentSdkAppId: env.SMS_TENCENT_SDKAPPID?.trim() || '',
    // TemplateId：控制台「正文模板管理」审核通过的模板 ID；
    // 模板须形如「您的验证码是{1}，{2}分钟内有效」，{1}=code {2}=有效分钟
    smsTencentTemplateId: env.SMS_TENCENT_TEMPLATE_ID?.trim() || '',
    smsTencentRegion: env.SMS_TENCENT_REGION?.trim() || 'ap-guangzhou',
    // 阿里云短信凭据（SMS_PROVIDER=aliyun 时三项必填；2026-10-29 签名+模板审核通过）。
    // 实现零依赖：RPC HMAC-SHA1 签名用 node:crypto 手写（见 lib/sms.mjs），
    // 不装 @alicloud/dysmsapi SDK —— 与本工程「只依赖 pg」的审计面原则一致。
    // AccessKey 建议用 RAM 子账号并只授 AliyunDysmsFullAccess（勿用主账号 AK）。
    smsAliyunAccessKeyId: env.SMS_ALIYUN_ACCESS_KEY_ID?.trim() || '',
    smsAliyunAccessKeySecret: env.SMS_ALIYUN_ACCESS_KEY_SECRET?.trim() || '',
    // TemplateCode：控制台「模板管理」审核通过的模板 CODE（SMS_512482436，
    // 正文「您的验证码：${code}，您正在进行身份验证，请勿泄露于他人！」——仅 code 一个变量，
    // 2026-10-29 QuerySmsTemplate API 实测），变量约定见 sms.mjs aliyun 实现
    smsAliyunTemplateCode: env.SMS_ALIYUN_TEMPLATE_CODE?.trim() || '',
    // endpoint 默认国内中心（华北2）；国际短信才需改 dysmsapi.ap-southeast-1.aliyuncs.com
    smsAliyunEndpoint: env.SMS_ALIYUN_ENDPOINT?.trim() || 'dysmsapi.aliyuncs.com',
    // ── 邮件通道（email 登录验证码，与短信解耦，2026-10-27 新增）────────
    // EMAIL_PROVIDER=log   默认：验证码进日志（开发占位，WEB 端收不到真邮件）
    // EMAIL_PROVIDER=smtp  通用 SMTP 发信：企业邮箱/QQ/163/阿里企业邮/Resend/SendGrid 均可
    //   凭据：EMAIL_SMTP_HOST / EMAIL_SMTP_PORT / EMAIL_SMTP_SECURE / EMAIL_SMTP_USER /
    //         EMAIL_SMTP_PASS / EMAIL_SMTP_FROM / EMAIL_SMTP_FROM_NAME
    emailProvider: (env.EMAIL_PROVIDER?.trim() || 'log').toLowerCase(),
    emailSmtpHost: env.EMAIL_SMTP_HOST?.trim() || '',
    emailSmtpPort: int(env.EMAIL_SMTP_PORT, 587),
    emailSmtpSecure: bool(env.EMAIL_SMTP_SECURE, false),
    emailSmtpUser: env.EMAIL_SMTP_USER?.trim() || '',
    emailSmtpPass: env.EMAIL_SMTP_PASS?.trim() || '',
    emailSmtpFrom: env.EMAIL_SMTP_FROM?.trim() || '',
    emailSmtpFromName: env.EMAIL_SMTP_FROM_NAME?.trim() || '自律蜜蜂',
    // ── 意见反馈（2026-12-13）─────────────────────────────────────────
    // 反馈邮件收件人。默认回落到 EMAIL_SMTP_USER：163 强制 From == 认证账号，
    // 故「自己发给自己」是唯一可行路径，不需要额外配置任何键。
    feedbackInbox: env.FEEDBACK_INBOX?.trim() || env.EMAIL_SMTP_USER?.trim() || '',
    // 同一用户 24h 内可提交条数 / 全站每自然日最多发出的反馈邮件数
    feedbackUserDailyCap: int(env.FEEDBACK_USER_DAILY_CAP, 5),
    feedbackDailyCap: int(env.FEEDBACK_DAILY_CAP, 150),
    // 审核演示账户（⑦）：仅对指定手机号生效的固定验证码，与全局万能码无关。
    // 用途：App Store 审核员没有真实手机号，用演示号 + 固定码登录。
    // 安全性：与万能码不同，它只解锁这一个号，不影响其他任何账号；
    //   故在生产（DBEE_PROD=1）也允许保留，但 DEMO_CODE 与万能码必须不同。
    demoPhone: normalizePhone(env.DEMO_PHONE) || '',
    demoCode: env.DEMO_CODE?.trim() || '',
    otpTtlSec: parseTtlSafe(env.OTP_TTL_SEC, 300),
    otpMaxAttempts: int(env.OTP_MAX_ATTEMPTS, 5),
    // 发码频率限制：同号 60 秒一次（与前端倒计时一致），同 IP 每小时 20 次
    otpResendSec: int(env.OTP_RESEND_SEC, 60),
    otpIpHourLimit: int(env.OTP_IP_HOUR_LIMIT, 20),

    // ── 微信小程序登录凭据（A3，2026-11-05，/v1/login-wechat）────────────
    // 🔴 试用与正式是**两套独立小程序**（SDK signInWithWechat 注释原文：
    //   「必须带当前账号的 appid」，mini 端取 Taro.getAccountInfoSync().
    //   miniProgram.appId），故 secret 必须支持按 appid 配多组：
    //     WECHAT_MINI_SECRETS="wxAAA=secretA,wxBBB=secretB"
    //   单组简写 WECHAT_APPID + WECHAT_SECRET 也收，合并进同一张表。
    //   AppSecret 是 32 位 hex（不含逗号/等号），解析无歧义。
    // 值只进服务器 /etc/dbee/gateway.env 或 deploy/gateway/.secrets.local，
    //   不入库。未配置 → login-wechat 返回 503（同 IAP/LLM 模式，不阻止启动）。
    wechatMiniSecrets: parseWechatSecrets(env),
    // jscode2session 端点。默认微信官方；可覆盖仅供自测注入 mock。
    wechatApiBase: (env.WECHAT_API_BASE?.trim() || 'https://api.weixin.qq.com').replace(/\/+$/, ''),
    wechatTimeoutMs: int(env.WECHAT_TIMEOUT_MS, 10000),

    // ── 微信小程序虚拟支付 xpay（0046，2026-11-08）──────────────────────
    // 🔴 为什么不是普通微信支付：会员订阅是**虚拟商品**，微信 2026-02-27 公告
    //   明确 2026-04-01 起全终端强制走虚拟支付；用 wx.requestPayment(JSAPI)
    //   卖虚拟商品会在真机报「小程序对应的支付能力已经被限制」且判定违规。
    //   虚拟支付用**专用二级商户号**（offerId + AppKey），与普通商户号不通用，
    //   签名是 HMAC-SHA256（非 RSA-SHA256 证书）。详见 db/migrations/0046 头注。
    //
    // 值只进服务器 /etc/dbee/gateway.env 或 deploy/gateway/.secrets.local，
    //   不入库、不进日志、绝不下发前端。未配置 → 相关端点返回 503
    //   （同 IAP/LLM/微信登录模式，不阻止网关启动）。
    xpayOfferId: env.XPAY_OFFER_ID?.trim() || '',
    // 虚拟支付归属的小程序 appid（= offerId 所在的那个小程序）。
    // 🔴 只有「主动查单兜底」用到它：/xpay/query_order 需 access_token，
    //   而 access_token 由 appid+secret 换取（secret 从 wechatMiniSecrets 查）。
    //   下单签名与推送发货都**不需要** access_token，故此字段缺失只降级兜底能力。
    //   未配时若 wechatMiniSecrets 恰好只有一组，则自动用那组（单小程序零额外配置）。
    xpayAppid: env.XPAY_APPID?.trim() || '',
    // 现网与沙箱是**两把不同的 AppKey**（MP 后台「虚拟支付→基本配置」可查），
    // 按 xpayEnv 选：env=0 用现网，env=1 用沙箱。用错一把必然签名校验失败。
    xpayAppKey: env.XPAY_APP_KEY?.trim() || '',
    xpaySandboxAppKey: env.XPAY_SANDBOX_APP_KEY?.trim() || '',
    // 🔴 沙箱默认值刻意与 Apple（appleSandbox 非生产默认 true）相反 —— 一律默认
    //   现网(0)，须显式 XPAY_SANDBOX=1 才切沙箱。理由：iOS 端虚拟支付**不支持
    //   沙箱**（官方原文「Apple 支付不支持使用沙箱环境，仅支持现网环境」），
    //   若沿用 Apple 的「非生产默认沙箱」，iOS 真机调试会静默失败且极难排查。
    //   validate() 另有兜底：prod 且显式开沙箱时给出致命拦截。
    xpayEnv: bool(env.XPAY_SANDBOX, false) ? 1 : 0,
    // 消息推送（发货/退款通知）验签：Token + EncodingAESKey。
    //   加密方式建议「安全模式」→ 推送体是 AES 密文，需 aesKey 解密；
    //   配了 aesKey 就按安全模式解，没配则按明文模式处理（两者都验 signature）。
    xpayPushToken: env.XPAY_PUSH_TOKEN?.trim() || '',
    xpayPushAesKey: env.XPAY_PUSH_AES_KEY?.trim() || '',
    // session_key 加密密钥：64 位 hex（= 32 字节 AES-256 key）。
    //   🔴 虚拟支付的 signature = HMAC-SHA256(session_key, signData)，服务端
    //   必须持有 session_key —— 这与 auth.mjs 原「拿到即弃、不落库」纪律冲突，
    //   折中方案是 AES-256-GCM 加密后存 app_users.wechat_session_key_enc
    //   （0046），只在签名时于内存解密，绝不下发前端、绝不进日志。
    //   未配置 → 不落库，微信登录照常可用，但 xpay/params 返回 503。
    wechatSessionEncKey: env.WECHAT_SESSION_ENC_KEY?.trim() || '',
    // session_key 可用时长（小时）。微信未承诺有效期，但重新登录会换发；
    //   超期即视为不可用并要求重新登录，避免拿可能失效的密钥签名导致验签失败。
    xpaySessionKeyTtlHours: int(env.XPAY_SESSION_KEY_TTL_HOURS, 72),
    // 主动查单兜底（推送丢失时）：/xpay/query_order
    xpayApiBase: (env.XPAY_API_BASE?.trim() || 'https://api.weixin.qq.com').replace(/\/+$/, ''),
    xpayTimeoutMs: int(env.XPAY_TIMEOUT_MS, 10000),

    // ── Android APP 支付（D，0047 / apppay.mjs）────────────────────────
    // 🔴 回调通知的公网基础 URL：微信 V3 / 支付宝的 notify_url 必须是平台可回达的
    //   https 绝对地址。默认取项目统一域名 https://d-bee.cn（与四端 endpoint 同源），
    //   可用 PUBLIC_BASE_URL 覆盖（如灰度域名）。**不含末尾斜杠**（拼接处补路径）。
    publicBaseUrl: (env.PUBLIC_BASE_URL?.trim() || 'https://d-bee.cn').replace(/\/+$/, ''),
    //
    // 微信 APP 支付（V3，普通商户号）。值只进 /etc/dbee/gateway.env 或
    //   deploy/gateway/.secrets.local，不入库、不进日志、绝不下发前端。
    //   未配齐 → prepay/notify 对 wechat 渠道返回 503（同 IAP/xpay notConfigured 模式）。
    wechatPayAppId: env.WECHAT_PAY_APPID?.trim() || '',       // 开放平台「移动应用」AppID
    wechatPayMchid: env.WECHAT_PAY_MCHID?.trim() || '',       // 商户号
    wechatPaySerialNo: env.WECHAT_PAY_SERIAL_NO?.trim() || '', // 商户 API 证书序列号
    // 商户 API 私钥（PKCS#8 PEM）。支持 \n 转义的单行写法（同 JWT PrivateKey 惯例）。
    wechatPayPrivateKey: (env.WECHAT_PAY_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim(),
    wechatPayApiV3Key: env.WECHAT_PAY_APIV3_KEY?.trim() || '', // APIv3 密钥（32 字节，回调 AES-GCM 解密）
    // 微信支付平台证书公钥（PEM，验回调签名）。🔴 缺失 → 回调验签必失败 → 拒发权益（安全默认）。
    wechatPayPlatformCert: (env.WECHAT_PAY_PLATFORM_CERT || '').replace(/\\n/g, '\n').trim(),
    //
    // 支付宝 App 支付（RSA2）。同样未配齐 → alipay 渠道 503。
    alipayAppId: env.ALIPAY_APP_ID?.trim() || '',             // 支付宝开放平台应用 AppID
    alipayPrivateKey: (env.ALIPAY_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim(), // 应用私钥（PKCS8）
    alipayPublicKey: (env.ALIPAY_PUBLIC_KEY || '').replace(/\\n/g, '\n').trim(),   // 支付宝公钥（验异步通知）

    // ── database ───────────────────────────────────────────
    dbHost: env.DBEE_HOST?.trim() || '127.0.0.1',
    dbPort: int(env.DBEE_PORT, 5432),
    dbName: env.DBEE_DB?.trim() || 'dbee',
    // 两套角色刻意分离：auth 模块能写 app_users（身份表），PostgREST 只能碰业务表。
    // 这样即便 PostgREST 被打穿也读不到身份哈希（0031 已 REVOKE，这里是第二道）。
    dbUser: env.DBEE_USER?.trim() || 'dbee_app',
    dbPassword: env.DBEE_PWD ?? '',
    dbGatewayUser: env.DBEE_GATEWAY_USER?.trim() || env.DBEE_USER?.trim() || 'dbee_app',
    dbGatewayPassword: env.DBEE_GATEWAY_PWD ?? env.DBEE_PWD ?? '',
    dbPoolMax: int(env.DBEE_POOL_MAX, 10),
    dbStatementTimeoutMs: int(env.DBEE_STMT_TIMEOUT_MS, 15000),
    // db.mjs 会读 cfg.dbSsl 决定是否开 TLS。此前**漏了在这里定义** →
    // 恒为 undefined → 即使设了 DBEE_SSL=1 也静默不生效（ssl 恒 false）。
    // 本机回环连库不需要 TLS，默认 false 是对的；补上定义是为了让开关真的可用
    // （将来把库挪到别的机器 / 跨网段时必须能打开）。
    dbSsl: bool(env.DBEE_SSL, false),
    // HMAC 身份哈希的 PEPPER。**必须**独立于 JWT_SECRET：
    // 泄露一个不至于连带泄露另一个，且轮换 JWT 密钥不会让用户身份全部失配。
    identPepper: env.IDENT_PEPPER?.trim() || '',

    // ── PostgREST 上游（A2）────────────────────────────────
    postgrestUrl: (env.POSTGREST_URL?.trim() || 'http://127.0.0.1:3001').replace(/\/+$/, ''),
    postgrestJwtSecret: env.POSTGREST_JWT_SECRET?.trim() || jwtSecret,
    postgrestSchema: env.POSTGREST_SCHEMA?.trim() || 'public',

    // ── LLM（A3）───────────────────────────────────────────
    llmBaseUrl: (env.LLM_BASE_URL?.trim() || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
    llmApiKey: env.LLM_API_KEY?.trim() || '',
    llmModelText: env.LLM_MODEL_TEXT?.trim() || 'deepseek-flash',
    llmModelVision: env.LLM_MODEL_VISION?.trim() || 'deepseek-flash',
    // 视觉 provider 可独立于文本 provider：视觉识别对精度要求高、且 DeepSeek
    // 官方 flash 的视觉能力偏弱，故支持把「拍照/包装识别」单独切到阿里云 Qwen-VL。
    // 三个视觉键任一未配，则回落到 llmBaseUrl / llmApiKey / llmModelVision（同 provider）。
    llmVisionBaseUrl: (env.LLM_VISION_BASE_URL?.trim() || env.LLM_BASE_URL?.trim() || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
    llmVisionApiKey: (env.LLM_VISION_API_KEY?.trim() || env.LLM_API_KEY?.trim() || ''),
    llmVisionModel: env.LLM_VISION_MODEL?.trim() || env.LLM_MODEL_VISION?.trim() || 'deepseek-flash',
    // Qwen-VL 的 image detail：low 把图缩到 512 级（省 token），high/original 保留原图。
    // 食物识别需要看清细节，默认 high；低配/高并发场景可改 low。
    llmImageDetail: (env.LLM_IMAGE_DETAIL?.trim() || 'high').toLowerCase(),
    llmTimeoutMs: int(env.LLM_TIMEOUT_MS, 120000),
    // 🔴 视觉请求是否开启上游「深度思考」（仅对阿里云百炼 Qwen3.x 系生效）。
    //   为什么默认关：qwen3.8-max 等混合思考模型**默认开启思考**，2026-11-01 生产实测
    //   一单午餐识别 completion_tokens=3221，其中 reasoning_tokens=3105（96%），
    //   真正输出仅 241 token —— 思考链路对「看图报菜名」这种任务毫无收益，
    //   却把单次识别拖到 30–60s+（用户实测「超过 1 分钟」），且按 token 计费白烧钱。
    //   官方口径：enable_thinking 非 OpenAI 标准参数，OpenAI 兼容模式下作为 body 顶层参数传入
    //   （SDK 的 extra_body 即 raw JSON 顶层），false=直接回复。
    //   https://help.aliyun.com/zh/model-studio/deep-thinking
    //   需要更强推理时可设 LLM_VISION_ENABLE_THINKING=true 打开。
    //   注意：DeepSeek 上游会忽略该未知参数，不会报错。
    llmVisionEnableThinking: bool(env.LLM_VISION_ENABLE_THINKING, false),
    // 每用户每日 AI 调用上限的兜底闸（数据库里另有 consume_ai_quota，这是防打穿的第二层）
    llmDailyCapPerUser: int(env.LLM_DAILY_CAP, 200),
    // 🔴 安全审计③：文本请求独立降额。
    //   此前文本与视觉共用 llmDailyCapPerUser（200/日）——文本不经过 llm_gate 业务额度，
    //   等于「200 次/日的免费通用 LLM 代理」（可拿它当免费 DeepSeek 用）。
    //   产品口径只有拍照识别计费，文本仅用于轻量交互，20–50/日足够。
    llmTextDailyCapPerUser: int(env.LLM_TEXT_DAILY_CAP, 50),
    // ── LLM 服务端授权与输入限制（0039 P0-C 配套）────────────────────
    // 视觉请求的服务端权益闸门开关。开启后：含图片的请求必须先经 llm_gate
    //   核销一条当日额度占用（正常「先 consume 后调 LLM」流程必然命中），
    //   无占用则落入下方「包装识别日配额」，两者皆尽 → 拒绝。
    //   关闭（false）仅用于本地无库自测；生产必须为 true。
    llmGateEnabled: bool(env.LLM_GATE_ENABLED, true),
    // 包装识别（条码兜底，不占拍照额度）的每用户每日视觉调用上限。
    //   这是「绕过前端额度直打网关」的硬封顶：即便伪造无 claim 的视觉请求，
    //   每天也最多这么多张，成本可控。
    llmPackageDailyCap: int(env.LLM_PACKAGE_DAILY_CAP, 8),
    // 单请求输入规模上限（防超长 prompt 烧 token / DoS）。
    llmMaxInputTokens: int(env.LLM_MAX_INPUT_TOKENS, 32000),
    llmMaxImages: int(env.LLM_MAX_IMAGES, 4),
    llmMaxMessages: int(env.LLM_MAX_MESSAGES, 60),
    // 同时在途的 LLM 流式请求上限（全进程）。SSE 长连接占内存与上游并发，
    // 超限直接 429 而不是排队 —— 排队会把慢请求堆成雪崩。
    llmMaxConcurrentStreams: int(env.LLM_MAX_CONCURRENT_STREAMS, 32),

    // ── Apple IAP（C1）─────────────────────────────────────
    appleBundleId: env.APPLE_BUNDLE_ID?.trim() || '',
    appleSharedSecret: env.APPLE_SHARED_SECRET?.trim() || '',
    // 🔴 安全审计④（2026-10-26）：沙盒开关默认值按是否生产环境区分。
    //   · 非生产（提审/开发）：默认 true（审核员用沙盒账号，双环境都收）。
    //   · 生产（DBEE_PROD=1）：默认 false —— 正式上架后若漏改，沙盒收据
    //     （沙盒账号假钱购买）能换真会员。除非**显式** APPLE_SANDBOX=1，
    //     否则生产一律只收 Production 环境收据。
    //   validate() 另有兜底：prod 且 appleSandbox 显式为 true 时给出致命拦截。
    appleSandbox: cfgProd ? bool(env.APPLE_SANDBOX, false) : bool(env.APPLE_SANDBOX, true),
    appleWebhookSecret: env.APPLE_WEBHOOK_SECRET?.trim() || '',
    // 🔴 0039：收据环境白名单。Apple 验签响应的 environment 字段标明收据来源
    //   （Sandbox / Production）。此前不做校验 → 正式上架后，任何拥有沙盒账号的
    //   人都能用「沙盒假钱购买」的合法收据换走真会员。
    //   默认口径：APPLE_SANDBOX=true（提审期）→ 双环境都收（审核员用沙盒账号）；
    //   APPLE_SANDBOX=false（已上架）→ 只收 Production。
    //   可用 APPLE_ALLOWED_ENVS=Sandbox,Production 显式覆盖。
    appleAllowedEnvs: new Set(
      (env.APPLE_ALLOWED_ENVS || '').trim()
        ? (env.APPLE_ALLOWED_ENVS || '').split(',').map((s) => s.trim()).filter(Boolean)
        : bool(env.APPLE_SANDBOX, !cfgProd)
          ? ['Sandbox', 'Production']
          : ['Production'],
    ),

    // ── 限流 ───────────────────────────────────────────────
    rateLimitPerMin: int(env.RATE_LIMIT_PER_MIN, 300),
    bodyLimitBytes: int(env.BODY_LIMIT_BYTES, 32 * 1024 * 1024), // 32 MiB：base64 图片 + 富余
    // ── CORS（安全审计⑦）───────────────────────────────────
    // 🔴 此前无条件回显请求里的 Origin 头（`access-control-allow-origin: <任意>`），
    //   等于向任意恶意网站开放「带着用户 JWT 的跨域请求」——JWT 虽不走 cookie，
    //   但配合 XSS/CSRF 场景仍放大了攻击面。现在改为白名单：
    //   · 生产（DBEE_PROD=1）：必须显式配 CORS_ALLOWED_ORIGINS，否则拒绝所有跨域 Origin；
    //   · 非生产：未配时回显任意 Origin（开发/自测便利，与旧行为一致）。
    //   支持精确域名与通配子域（*.example.com）。逗号分隔。
    corsAllowedOrigins: new Set(
      (env.CORS_ALLOWED_ORIGINS || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
    // 可信代理 IP 白名单（🔴 0039：XFF 只在直连对端可信时才被解析）。
    // 回环地址天然可信（同机 nginx），无需配置；若网关与 nginx 分机部署，
    // 把 nginx 的内网 IP 写进 TRUSTED_PROXY_IPS（逗号分隔）。
    trustedProxyIps: new Set(
      (env.TRUSTED_PROXY_IPS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  }

  // 启动期就暴露配置问题，而不是等第一个请求 500
  const problems = validate(cfg)
  if (problems.length) {
    throw new Error('配置不完整：\n  - ' + problems.join('\n  - '))
  }
  return cfg
}

/**
 * 解析微信小程序凭据 → Map<appid, secret>（A3）。
 * 两个来源合并（多组优先，单组作补充）：
 *   · WECHAT_MINI_SECRETS="wxAAA=secretA,wxBBB=secretB"  ← 试用/正式两套小程序
 *   · WECHAT_APPID + WECHAT_SECRET                        ← 单组简写
 * 格式非法（缺 =、空值）的条目直接忽略并留待 warnings() 提示，不抛 ——
 * 凭据未配不应阻止网关启动（login-wechat 端点自返 503，同 IAP/LLM 模式）。
 */
export function parseWechatSecrets(env) {
  const map = new Map()
  const multi = typeof env.WECHAT_MINI_SECRETS === 'string' ? env.WECHAT_MINI_SECRETS : ''
  for (const seg of multi.split(',')) {
    const s = seg.trim()
    if (!s) continue
    const eq = s.indexOf('=')
    if (eq <= 0) continue
    const appid = s.slice(0, eq).trim()
    const secret = s.slice(eq + 1).trim()
    if (appid && secret) map.set(appid, secret)
  }
  const appid = env.WECHAT_APPID?.trim() || ''
  const secret = env.WECHAT_SECRET?.trim() || ''
  if (appid && secret && !map.has(appid)) map.set(appid, secret)
  return map
}

function parseTtlSafe(v, dflt) {
  // 延迟 require 避免循环依赖
  const n = typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : null
  if (n) return n
  if (typeof v !== 'string' || !v.trim()) return dflt
  const m = /^\s*(\d+)\s*([smhd])?\s*$/i.exec(v)
  if (!m) return dflt
  const mult = { s: 1, m: 60, h: 3600, d: 86400 }[(m[2] || 's').toLowerCase()]
  const r = Number(m[1]) * mult
  return r > 0 ? r : dflt
}

/** 返回问题清单（空数组 = 配置可用）。区分「致命」与「警告」。 */
export function validate(cfg) {
  const problems = []
  if (cfg.jwtSecret.length < 32) {
    problems.push('JWT_SECRET 太短（<32 字符），HS256 密钥应至少 32 字节')
  }
  if (!cfg.identPepper) {
    problems.push('缺少 IDENT_PEPPER —— app_users 的身份哈希需要它，否则 11 位手机号可被穷举反查')
  }
  if (cfg.identPepper && cfg.identPepper === cfg.jwtSecret) {
    problems.push('IDENT_PEPPER 不应与 JWT_SECRET 相同 —— 两个密钥职责不同，须独立')
  }
  if (!cfg.dbPassword) {
    problems.push('缺少 DBEE_PWD（数据库密码）')
  }
  if (cfg.smsProvider === 'tencent') {
    // 采购签约后走真短信。四项凭据缺一即无法发送，启动就拦下（比运行时 502 好排查）
    const missing = [
      ['SMS_TENCENT_SECRET_ID', cfg.smsTencentSecretId],
      ['SMS_TENCENT_SECRET_KEY', cfg.smsTencentSecretKey],
      ['SMS_TENCENT_SDKAPPID', cfg.smsTencentSdkAppId],
      ['SMS_TENCENT_TEMPLATE_ID', cfg.smsTencentTemplateId],
    ].filter(([, v]) => !v).map(([k]) => k)
    if (missing.length) {
      problems.push(`SMS_PROVIDER=tencent 缺少凭据：${missing.join('、')}（控制台获取，详见 deploy/gateway/gateway.env.template）`)
    }
    // 真短信模式下留着万能码 = 后门；生产必须清空（app.mjs 也只在 log 模式传 masterCode）
    if (cfg.smsMasterCode) {
      problems.push('SMS_PROVIDER=tencent 时不应再配 SMS_MASTER_CODE —— 万能码是开发期后门，切真短信必须删除该行')
    }
  } else if (cfg.smsProvider === 'aliyun') {
    // 阿里云真短信（2026-10-29）。三项凭据缺一即无法发送，启动就拦下
    const missing = [
      ['SMS_ALIYUN_ACCESS_KEY_ID', cfg.smsAliyunAccessKeyId],
      ['SMS_ALIYUN_ACCESS_KEY_SECRET', cfg.smsAliyunAccessKeySecret],
      ['SMS_ALIYUN_TEMPLATE_CODE', cfg.smsAliyunTemplateCode],
    ].filter(([, v]) => !v).map(([k]) => k)
    if (missing.length) {
      problems.push(`SMS_PROVIDER=aliyun 缺少凭据：${missing.join('、')}（阿里云控制台获取，详见 deploy/gateway/gateway.env.template）`)
    }
    // 真短信模式下留着万能码 = 后门；生产必须清空（app.mjs 也只在 log 模式传 masterCode）
    if (cfg.smsMasterCode) {
      problems.push('SMS_PROVIDER=aliyun 时不应再配 SMS_MASTER_CODE —— 万能码是开发期后门，切真短信必须删除该行')
    }
  } else if (cfg.smsProvider !== 'log') {
    problems.push(`SMS_PROVIDER=${cfg.smsProvider} 尚未实现，当前支持 log（日志+万能码）、tencent（腾讯云真短信）与 aliyun（阿里云真短信）`)
  }
  // ── 邮件通道校验 ──────────────────────────────────────────
  if (cfg.emailProvider === 'smtp') {
    const missing = [
      ['EMAIL_SMTP_HOST', cfg.emailSmtpHost],
      ['EMAIL_SMTP_FROM', cfg.emailSmtpFrom],
    ].filter(([, v]) => !v).map(([k]) => k)
    if (missing.length) {
      problems.push(`EMAIL_PROVIDER=smtp 缺少凭据：${missing.join('、')}（详见 deploy/gateway/gateway.env.template）`)
    }
  } else if (cfg.emailProvider && cfg.emailProvider !== 'log') {
    // 未配（undefined/''）视为 log 占位，不报错；配了未知值才报
    problems.push(`EMAIL_PROVIDER=${cfg.emailProvider} 尚未实现，当前支持 log（日志占位）与 smtp（通用 SMTP）`)
  }
  if (cfg.smsProvider === 'log' && !cfg.smsMasterCode) {
    problems.push('SMS_PROVIDER=log 时必须配 SMS_MASTER_CODE（万能验证码），否则无人能登录')
  }
  if (cfg.prod && cfg.smsProvider === 'log') {
    // 这是最危险的一条：万能码 = 任何人可登录任何账号。放在末尾以便最醒目
    problems.push('生产环境（DBEE_PROD=1）仍用 SMS_PROVIDER=log —— 万能码意味着任何人可登录任何账号')
  }
  // 演示账户（⑦）只在「配了号却没配码」或「配了码却没配号」时提醒；
  // 二者都配且不同号时合法。演示码绝不能与万能码相同（否则万能码后门覆盖演示号）。
  if ((cfg.demoPhone && !cfg.demoCode) || (!cfg.demoPhone && cfg.demoCode)) {
    problems.push('DEMO_PHONE 与 DEMO_CODE 必须成对配置（审核演示账户）')
  }
  if (cfg.demoPhone && cfg.demoCode && cfg.smsMasterCode && cfg.demoCode === cfg.smsMasterCode) {
    problems.push('DEMO_CODE 不能与 SMS_MASTER_CODE 相同 —— 演示码应只锁定演示号，万能码是全局后门，二者职责不同')
  }
  // 🔴 安全审计④：生产环境若显式 APPLE_SANDBOX=1，沙盒收据可换真会员。
  //   这是「正式上架忘关沙盒」的最后一道兜底。确实需要（如灰度期双环境）时，
  //   用 APPLE_ALLOWED_ENVS=Sandbox,Production 显式表达意图，而非留 APPLE_SANDBOX=1。
  if (cfg.prod && cfg.appleSandbox) {
    problems.push('生产环境（DBEE_PROD=1）不应开启 APPLE_SANDBOX —— 沙盒收据可兑换真会员；确需双环境请显式设 APPLE_ALLOWED_ENVS=Sandbox,Production')
  }
  // ── 微信虚拟支付 xpay（0046）────────────────────────────────────────
  // 🔴 生产开沙箱 = 资损级：沙箱环境不产生真实扣款，但 settle_xpay_purchase
  //   照发权益 → 任何人切 XPAY_SANDBOX=1 就能白拿会员。与 appleSandbox 同类兜底。
  if (cfg.prod && cfg.xpayEnv === 1) {
    problems.push('生产环境（DBEE_PROD=1）不应开启 XPAY_SANDBOX —— 沙箱单不产生真实扣款却会发放权益（资损）')
  }
  if (cfg.xpayOfferId && !cfg.xpayAppKey) {
    // 配了 offerId 说明有意开通，缺现网 AppKey 必然签名失败 —— 启动就拦下比运行时 503 好排查
    problems.push('XPAY_OFFER_ID 已配但缺少 XPAY_APP_KEY（现网 AppKey）—— paySig 无法计算，虚拟支付不可用')
  }
  if (!cfg.xpayOfferId && (cfg.xpayAppKey || cfg.xpaySandboxAppKey)) {
    problems.push('配了 XPAY_APP_KEY 但缺少 XPAY_OFFER_ID —— signData 缺 offerId，微信会直接拒单')
  }
  if (cfg.xpayEnv === 1 && !cfg.xpaySandboxAppKey) {
    problems.push('XPAY_SANDBOX=1 但缺少 XPAY_SANDBOX_APP_KEY —— 沙箱与现网是两把不同 AppKey，用错必然签名失败')
  }
  if (cfg.xpayOfferId && !cfg.xpayPushToken) {
    // 推送 Token 缺失 → 无法验签发货通知 → 只能靠主动查单兜底，可靠性大幅下降。
    // 微信「发货推送配置」保存时会发 GET 握手，Token 必须与后端一致才能通过。
    problems.push('XPAY_PUSH_TOKEN 未配置 —— 无法验签 xpay_goods_deliver_notify 发货推送（只剩主动查单兜底，推送会一直重试）')
  }
  if (cfg.wechatSessionEncKey && !/^[0-9a-fA-F]{64}$/.test(cfg.wechatSessionEncKey)) {
    // AES-256-GCM 要求 32 字节密钥 = 64 位 hex。格式错会让每次签名都抛异常。
    problems.push('WECHAT_SESSION_ENC_KEY 必须是 64 位十六进制（32 字节 AES-256 密钥）')
  }
  if (cfg.xpayOfferId && !cfg.wechatSessionEncKey) {
    // signature = HMAC-SHA256(session_key, signData)：没有加密密钥就无法存 session_key，
    // 也就无法算 signature → 虚拟支付必然失败。这是「配了商户号却漏了会话密钥」的典型漏配。
    problems.push('XPAY_OFFER_ID 已配但缺少 WECHAT_SESSION_ENC_KEY —— session_key 无法落库，用户态签名 signature 算不出来')
  }
  // ── Android APP 支付（0047 / apppay.mjs）半配状态拦截 ────────────────
  // 微信 APP 支付：五项缺一即「下单能起、回调必失败」或「签名必错」，启动就拦下比运行时 503 好排查。
  const wechatPayKeys = [
    ['wechatPayAppId', 'WECHAT_PAY_APPID'],
    ['wechatPayMchid', 'WECHAT_PAY_MCHID'],
    ['wechatPaySerialNo', 'WECHAT_PAY_SERIAL_NO'],
    ['wechatPayPrivateKey', 'WECHAT_PAY_PRIVATE_KEY'],
    ['wechatPayApiV3Key', 'WECHAT_PAY_APIV3_KEY'],
  ]
  const wechatPaySet = wechatPayKeys.filter(([k]) => cfg[k])
  if (wechatPaySet.length > 0 && wechatPaySet.length < wechatPayKeys.length) {
    const missing = wechatPayKeys.filter(([k]) => !cfg[k]).map(([, e]) => e)
    problems.push(`微信 APP 支付配置不完整：已配 ${wechatPaySet.length}/5 项，缺 ${missing.join(', ')} —— 半配状态下单会签名失败或回调无法验签`)
  }
  if (cfg.wechatPayApiV3Key && Buffer.byteLength(cfg.wechatPayApiV3Key, 'utf8') !== 32) {
    problems.push('WECHAT_PAY_APIV3_KEY 必须是 32 字节（AES-256-GCM 回调解密要求）')
  }
  if (cfg.wechatPayMchid && !cfg.wechatPayPlatformCert) {
    // 平台证书缺失 → 回调验签必失败 → 权益永远发不出（用户付了钱拿不到会员）。
    // 这是资损级漏配，必须启动即拦（而非运行时静默 400）。
    problems.push('WECHAT_PAY_MCHID 已配但缺少 WECHAT_PAY_PLATFORM_CERT —— 支付回调无法验签，用户付款后权益发不出（资损）')
  }
  // 支付宝 App 支付：三项缺一即半配。
  const alipayKeys = [
    ['alipayAppId', 'ALIPAY_APP_ID'],
    ['alipayPrivateKey', 'ALIPAY_PRIVATE_KEY'],
    ['alipayPublicKey', 'ALIPAY_PUBLIC_KEY'],
  ]
  const alipaySet = alipayKeys.filter(([k]) => cfg[k])
  if (alipaySet.length > 0 && alipaySet.length < alipayKeys.length) {
    const missing = alipayKeys.filter(([k]) => !cfg[k]).map(([, e]) => e)
    problems.push(`支付宝 App 支付配置不完整：已配 ${alipaySet.length}/3 项，缺 ${missing.join(', ')} —— 半配状态下单或回调验签必失败`)
  }
  return problems.filter(Boolean)
}

/** 启动时的非致命提示（打印但不阻断） */
export function warnings(cfg) {
  const w = []
  if (!cfg.llmApiKey) w.push('LLM_API_KEY 未配置 —— A3 的 LLM 代理将返回 503')
  if (!cfg.publishableKey) w.push('WB_PUBLISHABLE_KEY 未配置 —— 跳过 access-key 校验（内网部署可接受）')
  if (!cfg.appleBundleId) w.push('APPLE_BUNDLE_ID 未配置 —— C1 的 IAP 验签不可用')
  if (!cfg.wechatPayMchid) w.push('WECHAT_PAY_MCHID 未配置 —— Android 微信 APP 支付不可用（/.cloud/payment/apppay 对该渠道返回 503）')
  if (!cfg.alipayAppId) w.push('ALIPAY_APP_ID 未配置 —— Android 支付宝 App 支付不可用（/.cloud/payment/apppay 对该渠道返回 503）')
  if (cfg.appleBundleId && !cfg.appleSharedSecret) {
    w.push('APPLE_SHARED_SECRET 未配置 —— 自动续期订阅商品验签会返回 21004（买断商品不受影响）')
  }
  if (cfg.prod && cfg.accessTtlSec > 30 * 86400) w.push('access token 有效期超过 30 天，偏长')
  // A3：微信小程序凭据未配 → login-wechat 返回 503（小程序微信登录不可用）
  if (!cfg.wechatMiniSecrets || cfg.wechatMiniSecrets.size === 0) {
    w.push('WECHAT_MINI_SECRETS / WECHAT_APPID+WECHAT_SECRET 未配置 —— /v1/login-wechat 将返回 503（小程序微信登录不可用）')
  }
  // 安全审计⑦：生产未配 CORS 白名单 → 提示（不阻断，跨域请求会被拒绝，同源不受影响）
  if (cfg.prod && cfg.corsAllowedOrigins.size === 0) {
    w.push('生产环境未配置 CORS_ALLOWED_ORIGINS —— 所有跨域请求将被拒绝（同源请求不受影响）')
  }
  return w
}

/**
 * 安全审计⑦：判断某个 Origin 是否在 CORS 白名单内。
 *
 * 规则：
 *   · cfg 未开启白名单（非生产且未配）→ 放行任意 Origin（开发便利，旧行为）；
 *   · 生产或显式配了白名单 → 严格匹配。
 *
 * 白名单条目支持三种形态（逗号分隔，大小写不敏感的 host 比较）：
 *   · 完整 Origin（含 scheme，可带端口）：`https://dbee.example.com`
 *   · 纯 host（不含 scheme，匹配任意 scheme）：`d-bee.com.cn`、`150.158.51.106`
 *   · 通配子域（`*.` 前缀，可含或不含 scheme）：`*.example.com` 或 `https://*.cdn.example.com`
 *     —— 匹配任意一级及更深子域，但不匹配裸域本身。
 *
 * 注：Origin 是 `scheme://host[:port]` 的完整串。端口不做归一化（http/https 默认
 * 端口须写全，避免 `https://x:443` 与 `https://x` 二义）。capacitor://localhost 等
 * 自定义 scheme 也按「完整 Origin」精确匹配处理。
 *
 * @param {object} cfg loadConfig 产物
 * @param {string|null} origin 请求的 Origin 头（无 Origin = 同源/非浏览器，不涉及 CORS）
 * @returns {boolean}
 */
export function isOriginAllowed(cfg, origin) {
  if (!origin) return true // 无 Origin 头 = 非跨域，不设 allow-origin 也不影响
  const allow = cfg.corsAllowedOrigins
  // 非生产且未显式配白名单 → 回显任意 Origin（开发/自测便利）
  if (!cfg.prod && allow.size === 0) return true
  if (allow.size === 0) return false // 生产未配 → 拒绝所有跨域
  let u
  try {
    u = new URL(origin)
  } catch {
    return false
  }
  const host = u.hostname.toLowerCase()
  const port = u.port
  const full = `${u.protocol}//${u.hostname.toLowerCase()}${port ? `:${port}` : ''}`.toLowerCase()

  for (const raw of allow) {
    const entry = raw.trim().toLowerCase()
    if (!entry) continue

    // 通配子域：`*.xxx` 或 `scheme://*.xxx`（含端口的 `scheme://*.xxx:port`）
    const wildIdx = entry.indexOf('*.')
    if (wildIdx >= 0) {
      const prefix = entry.slice(0, wildIdx) // '' 或 'https://' 或 'https://'
      const suffixWithPort = entry.slice(wildIdx + 1) // '.example.com' 或 '.cdn.example.com:8443'
      // 拆出 host 后缀与可选端口
      let suffixHost = suffixWithPort
      let suffixPort = ''
      const colon = suffixWithPort.lastIndexOf(':')
      if (colon > 0) {
        suffixHost = suffixWithPort.slice(0, colon)
        suffixPort = suffixWithPort.slice(colon + 1)
      }
      // scheme 前缀约束：entry 带 scheme 时，Origin 的 scheme 必须一致
      if (prefix && !full.startsWith(prefix)) continue
      // host 必须以后缀结尾，且不是裸域本身（*.example.com 不匹配 example.com）
      if (host.endsWith(suffixHost) && host !== suffixHost.slice(1)) {
        // 端口约束：entry 显式带端口时须一致
        if (suffixPort && port !== suffixPort) continue
        return true
      }
      continue
    }

    // 完整 Origin 精确匹配
    if (entry === full) return true
    // 纯 host（无 scheme，如 `d-bee.com.cn`、`150.158.51.106`）→ 匹配任意 scheme
    if (!entry.includes('://') && entry === host) return true
  }
  return false
}
