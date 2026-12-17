/**
 * 食物名检索档位。精确匹配永远第一；近 30 天吃过的名称排在普通前缀之前。
 * 纯字母关键词按食物库汉字的首字母匹配，例如 xhs 命中「番茄（西红柿）」。
 */
import { HANZI_INITIAL } from './hanziInitial'

export function foodNameInitials(name: string): string {
  let out = ''
  for (const ch of name) {
    const letter = HANZI_INITIAL[ch]
    if (letter) out += letter
  }
  return out
}

/** 0 精确，1 近 30 天吃过，2 名称或首字母开头，3 包含。9 未命中。 */
export function foodMatchTier(name: string, keyword: string, recent = false): number {
  const n = name.trim().toLowerCase()
  const q = keyword.trim().toLowerCase()
  if (!q) return 9
  if (n === q) return 0
  const prefix = n.startsWith(q)
  const contains = !prefix && n.includes(q)
  let initialPrefix = false
  let initialContains = false
  if (/^[a-z]+$/.test(q)) {
    const initials = foodNameInitials(name)
    if (initials) {
      initialPrefix = initials === q || initials.startsWith(q)
      initialContains = !initialPrefix && initials.includes(q)
    }
  }
  if (!prefix && !contains && !initialPrefix && !initialContains) return 9
  if (recent) return 1
  if (prefix || initialPrefix) return 2
  return 3
}
