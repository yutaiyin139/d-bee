import {
  AI_REDEEM_DAILY_LIMIT, FREE_DAILY_AI, FREE_HONEY_PRO_ITEM, FREE_NO_ADS_ITEM,
  FREE_REPORT_DAYS, HONEY_PRICE, PRO_REPORT_DAYS,
} from '../constants'

/** 四端共用权益清单。包装营养表等真实端能力差异由各端另行说明。 */
// 已撤下「完善资料再送拍照次数」：完善资料只有 grantHoney 新手积分，不直接发拍照次数。
// 已撤下「长期 AI 膳食规划」与「宏量营养素深度分析」：没有独立交付给 Pro 用户的这两项权益。
export const FREE_ITEMS = [
  `每日 ${FREE_DAILY_AI} 次免费 AI 拍照识别（识别成功才扣次数）`,
  `积分可再兑换拍照识别，每日最多 ${AI_REDEEM_DAILY_LIMIT} 次（${HONEY_PRICE.ai1Scan} 积分/次）`,
  FREE_HONEY_PRO_ITEM,
  '扫条码不限次数永久免费',
  '文字描述识别、手动录入、体重饮水运动记录全部免费',
  '饮食体检与公式体重方案免费，不消耗拍照次数',
  'AI 问答不限次数（每分钟限 3 次防刷）',
  `饮食报告看近 ${FREE_REPORT_DAYS} 天`,
  '连续打卡 7 天再送拍照次数',
  FREE_NO_ADS_ITEM,
]

export const PRO_ITEMS = [
  'AI 拍照识别不限次数',
  'AI 问答不限流',
  '长文本 AI 复盘（本期解读）无限次',
  '解读刚记下的一餐',
  '更改目标后可重新生成建议',
  `饮食报告扩展到 ${PRO_REPORT_DAYS} 天 + 数据导出`,
]
