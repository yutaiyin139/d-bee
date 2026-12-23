/**
 * 「透明化文案」单一真相源（2026-11-12 · P1.4 / P1.5 / P1.6）。
 *
 * ## 为什么集中在这里
 *
 * 官网 `features.html` 早在 11-11 就把额度规则讲清楚了，但**产品内四端**
 * 只在代码注释里写着「手动录入不扣 / 复用不扣 / 识别失败退还」，用户看不见。
 * 把规则从注释搬进 UI，若各端各写一份文案，必然再次漂移 —— 权益文案漂移
 * 不是排版问题，是《广告法》第 4 条的虚假宣传风险（见 `membership.ts` 文件头）。
 *
 * 故：文案只此一份，四端渲染同一份；所有数字一律插值 `constants/index.ts`
 * 的配额/价格/热量常量，不写死数字（改常量即改文案，无副本可漏改）。
 *
 * ## 边界（改动前必读）
 *
 * - 本文件是**纯展示文案**，不含任何业务逻辑、不读取环境、不触发网络请求。
 * - 不新增任何数据收集、不改变任何配额/价格/权益规则。
 * - 条款类表述（退款、注销）只做「指路」，权利义务以 `src/content/legal.ts`
 *   生成的用户协议 / 隐私政策为准；改那里的条款须单独评审且不刷 `LEGAL_UPDATED`。
 * - 🔴 全能力端口（Web / 原生）生成的额度文案与官网
 *   `E:/DEV/d-bee-website/src/data/site.mjs` 的 `QUOTA_RULES` 前 4 条**逐字一致**
 *   （官网是真源快照比对对象，措辞差异会被 `check-facts.mjs` 判红）。
 * - 🔴 **端能力差异不得抹平**：mini 可以扫条码，但不读包装营养表。
 *   若在 mini 渲染「包装营养表读取不占额度」，等于宣传一个不存在的功能。
 *   文案由 `quotaNotes(caps)` 按端能力生成，而不是四端硬贴同一份数组。
 */
import {
  AI_REDEEM_DAILY_LIMIT,
  FREE_DAILY_AI,
  HONEY_PRICE,
  ACTIVITY_EATBACK_RATIO,
} from '../constants'

export type TransparencyNote = {
  /** 短标签，UI 里作小标题；不含数字，便于逐字比对 */
  label: string
  /** 说明正文 */
  text: string
}

/**
 * 端能力声明。🔴 必须与真实实现一致，否则「不占额度」的承诺就是虚假宣传。
 * Web / 原生有 barcode 模式（Open Food Facts + Scanner）与包装营养表兜底。
 * mini 可以扫条码，但只匹配「我的食物」和食物库同名条目，不读包装营养表。
 */
export type RecordingCaps = {
  /** 条码扫码。全能力端查 Open Food Facts；小程序只查自己的食物和同名食物库。 */
  barcode: boolean
  /** 拍包装正面读营养表（条码查不到时的兜底） */
  packagedLabel: boolean
}

export const FULL_RECORDING_CAPS: RecordingCaps = { barcode: true, packagedLabel: true }
export const MINI_RECORDING_CAPS: RecordingCaps = { barcode: true, packagedLabel: false }

/**
 * P1.5 · 次数怎么算。按端能力生成，全能力端口输出与官网 QUOTA_RULES 前 4 条逐字一致。
 * 纯函数：不读环境、不缓存，每次调用由常量现算，改配额常量即改文案。
 */
export function quotaNotes(caps: RecordingCaps): readonly TransparencyNote[] {
  const notCounted = [
    '手动录入',
    '文字描述识别',
    ...(caps.packagedLabel ? ['包装营养表读取'] : []),
    ...(caps.barcode ? ['条码扫码'] : []),
    '体重 / 饮水 / 运动打卡',
  ].join('、')
  const fallback = caps.barcode
    ? '额度用完仍可手动录入、扫码与查看历史记录。'
    : '额度用完仍可手动录入、复用「最近吃过 / 我的食谱」与查看历史记录。'
  return [
    { label: '计入次数', text: '仅 AI 拍照识别消耗次数，且识别成功才扣、失败不扣。' },
    { label: '不计次数', text: `${notCounted}均不占额度。` },
    { label: '重置规则', text: '基础额度按自然日 0 点重置，不累计、不结转；奖励额度带 7 天有效期。' },
    { label: '免费兜底', text: `${fallback}本服务免费版永久可用，不承诺服务不中断、无差错。` },
    {
      label: '免费额度',
      text: `每日 ${FREE_DAILY_AI} 次免费 AI 拍照识别；积分可再兑换，每日最多 ${AI_REDEEM_DAILY_LIMIT} 次（${HONEY_PRICE.ai1Scan} 积分/次）。`,
    },
  ]
}

/**
 * 付费墙开头两句。下周热量只有用户点头才写入每日目标。
 */
export const PAYWALL_LEAD = [
  '拍照识别不限次数。',
  '确认后的下周热量，点头之后才改每日目标。',
] as const

/** 定价页与付费墙共用。只写代码里已经成立的事，不写「订阅随时可退」。 */
export const TRUST_NOTES_TITLE = '这些承诺怎么兑现'

export const TRUST_NOTES: readonly TransparencyNote[] = [
  { label: '广告', text: '没有开屏广告，也不接入广告 SDK。' },
  { label: '推送', text: '不发送营销推送。打卡和饮水提醒默认关闭，只有你打开才会提醒。' },
  { label: '价格', text: '不做首月优惠价。同一档位对所有用户价格一致。' },
  { label: '到期', text: '会员到期后回到免费版，基础记录仍然可用。' },
  {
    label: '退款',
    text: '购买后 7 天内可全额退回原支付方式；之后按未使用时长折算，不退积分、代金券和蜜糖。苹果支付按 App Store 规则申请。',
  },
]

export const MANUAL_LOG_FREE_HINT = '手动录入永久免费，不消耗识别次数。'

export function freePhotoQuotaLine(remaining: number): string {
  return `免费版每日 ${FREE_DAILY_AI} 次拍照识别，今日还剩 ${remaining} 次，可用积分再兑 ${AI_REDEEM_DAILY_LIMIT} 次`
}

/** P1.4 · 已经实现、但此前只写在代码注释里的能力。 */
export const CAPABILITY_NOTES: readonly TransparencyNote[] = [
  {
    label: '目标怎么算',
    // 🔴 C3-fix（Guideline 1.4.1）：公式名必须带**可核验的原始文献**，否则「健康计算无出处」。
    //   文献已核对：Am J Clin Nutr. 1990;51(2):241-247，DOI 10.1093/ajcn/51.2.241。
    text: '每日热量目标由性别、年龄、身高、体重与活动量按 Mifflin-St Jeor 公式估算（Mifflin MD, St Jeor ST, et al. Am J Clin Nutr. 1990;51(2):241-247），再按你设定的每周体重变化速率调整，并设有安全下限。',
  },
  {
    label: '食物营养数值',
    // 🔴 C1-fix（Guideline 1.4.1）：来源此前只写在 foodsData*.ts 的代码注释里，产物内
    //   「中国食物成分表」命中 = 0 → 用户每天看的热量/三大营养素数字**来源完全不可见**。
    //   Apple 要的是 easy for the user to find，故上浮到这条常驻说明（四端同源渲染通路）。
    text: '食物库的热量与三大营养素为每 100g 可食部的估算值，参考《中国食物成分表（第 6 版）》常见条目整理；包装食品优先采用你扫到的条形码对应的营养成分表，AI 拍照识别结果为估算，可自行修改。',
  },
  {
    label: '预计达成日',
    text: '报告页用近期体重记录做趋势拟合，外推到达目标体重的日期；体重记录至少 3 次、跨 5 天才显示，仅为推算，不是承诺。',
  },
  {
    label: '运动回补',
    text: `活动消耗只按 ${ACTIVITY_EATBACK_RATIO * 100}% 计入可吃回额度：手环与步数普遍高估消耗，全额回补容易抵消热量缺口。`,
  },
  {
    label: '积分规则',
    text: `蜜糖积分可兑拍照次数（${HONEY_PRICE.ai1Scan} 分/次）或 Pro 天数（${HONEY_PRICE.pro1Day} 分/天、${HONEY_PRICE.pro30Day} 分/30 天），在「蜜糖积分」页兑换。`,
  },
  {
    label: '复用不扣',
    text: '从「最近吃过 / 我的食谱」复用一餐，以及饮食体检、风险益处标签，都在本机计算，不消耗 AI 次数。',
  },
]

/**
 * P1.6 · 数据权与退款「可找到」。只指路，不替代法务条款。
 * 📌 2026-11-15：数据导出此前存在端差异（mini 的 `isExportAvailable=false`，入口显示
 *    「即将上线」），现已在小程序端实装（writeFileSync + shareFileMessage），四端均可导出。
 *    导出方式各端不同（Web 浏览器下载 / 原生系统分享面板 / 小程序转发文件到聊天），
 *    故本段只讲入口位置与兜底权利，不写死「下载到本地」这类单端措辞，两端都成立。
 */
export const DATA_RIGHTS_NOTES: readonly TransparencyNote[] = [
  {
    label: '导出',
    text: '导出入口在「我的 → 数据与隐私」，含全部数据（JSON）与饮食记录（CSV）；导出属 Pro 权益。Web/App 导出为下载或系统分享文件，小程序导出为生成文件后转发到微信聊天再保存。免费版仍可通过隐私政策中的联系渠道申请数据副本。',
  },
  {
    label: '清空',
    text: '「清空全部记录」删除饮食 / 体重 / 饮水 / 运动记录，账号与身体档案保留；操作前有两步确认。',
  },
  {
    label: '注销',
    text: '「我的 → 账号管理 → 注销账号」可删除账号及全部数据；具体流程以产品内隐私政策为准。',
  },
  {
    label: '退款',
    text: '微信支付和支付宝购买，在「我的 → 账号管理 → 退款」申请。购买后 7 天内全额退回原支付方式；之后按未使用时长折算，不退积分、代金券和蜜糖。苹果支付请到 App Store 的购买记录里申请。蜜糖兑换可在同一处撤销并退回蜜糖。',
  },
]

export const FEEDBACK_SLA = '我们在 2 个工作日内回复。退款请在「我的 → 账号管理」按规则申请，这里不改会员时长。'
