/**
 * 四端共用的用户可见文案（2026-12-15 四端一致性梳理收编）。
 *
 * 背景：这些句子此前在 Web/iOS/Android（共用 src/）与小程序（mini/）里各写一份，
 * 已实测出现两类漂移：
 *  ① 主端报告页把 Pro 回看天数写死成「30」，而 PRO_REPORT_DAYS 已是可变常量；
 *  ② 注销警示 / 健康解绑提示 / 反馈回执在两端措辞与信息量不同。
 * 统一放这里，任一端改文案都必须改真源，护栏逐字锁定。
 *
 * 🔴 唯一允许的分叉：小程序无「导出文件」能力（诚实降级，见护栏 25-B），
 *    故报告付费理由保留 WITH_EXPORT / NO_EXPORT 两条，天数均来自 shared 常量。
 */
import { FREE_REPORT_DAYS, PRO_REPORT_DAYS } from './constants'

/** 报告页付费理由：主端（Web/iOS/Android）支持导出 */
export const REPORT_PAYWALL_WITH_EXPORT =
  `免费版可以看近 ${FREE_REPORT_DAYS} 天的报告，${PRO_REPORT_DAYS} 天趋势与导出是 Pro 功能。`

/** 报告页付费理由：小程序无导出能力，只承诺趋势 */
export const REPORT_PAYWALL_NO_EXPORT =
  `免费版可以看近 ${FREE_REPORT_DAYS} 天的报告，${PRO_REPORT_DAYS} 天趋势是 Pro 功能。`

/** 注销二次确认的警示文案（Apple 5.1.1(v) 要求 App 内真删号，措辞两端必须一致） */
export const DELETE_ACCOUNT_CONFIRM_WARNING =
  '⚠️ 将永久删除你的账号及全部数据（含饮食、体重、饮水、运动记录，身体档案、徽章、蜂蜜与会员权益），并退出登录。此操作不可恢复。'

/** 健康数据源连接动作抛错提示（连接失败时给用户明确出口，不能静默吞掉） */
export const HEALTH_CONNECT_FAILED_MSG = '连接失败，请稍后重试。'

/** 健康数据源解绑成功提示（既说清后果，也说明可重连） */
export const HEALTH_DISCONNECTED_MSG = '已解除连接，步数不再自动同步，可随时重新连接。'

/** 健康数据源解绑失败提示 */
export const HEALTH_DISCONNECT_FAILED_MSG = '解除连接失败，请稍后重试。'

/** 意见反馈提交成功回执（与 FEEDBACK_SLA 的「2 个工作日」口径一致） */
export const FEEDBACK_SUBMITTED_MSG = '已收到你的反馈，我们会在 2 个工作日内回复。'

/**
 * 终身会员兑换 Pro 的拦截提示（2026-12-15 四端梳理）。
 * 终身会员已永久解锁 Pro，兑换 pro1Day/pro30Day 是白花积分；两端必须在
 * handler 里拦截并给出同一句话。（ai1Scan 不受档位限制，仍可兑换。）
 */
export const LIFETIME_NO_REDEEM = '已是终身会员，无需兑换'

/** 终身会员在 Pro 兑换按钮上的标签（按钮同时 disabled） */
export const LIFETIME_MEMBER_LABEL = '已是终身会员'
