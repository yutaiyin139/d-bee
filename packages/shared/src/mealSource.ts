/**
 * 饮食记录来源的短标签。条码只标「扫码」，不写成实测。
 * 没有 source 时不显示，避免把旧数据说成某一种来源。
 */
export function mealSourceLabel(source: unknown): string | null {
  if (source === 'photo' || source === 'text') return 'AI 估算'
  if (source === 'barcode') return '扫码'
  if (source === 'manual') return '你填的'
  return null
}

export function mealSourceNote(source: unknown): string | null {
  if (source === 'photo' || source === 'text') return '这是估算，请核对后再决定。'
  if (source === 'barcode') return '来自包装上的信息。'
  if (source === 'manual') return '这是你输入的数字。'
  return null
}
