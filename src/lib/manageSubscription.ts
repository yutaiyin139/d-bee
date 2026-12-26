/** 由 StoreKit 呈现订阅管理。缺插件或系统调用失败时，由付费墙提示设置里的备用路径。 */
export async function openManageSubscriptions(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  const cap = (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor
  const plugin = cap?.Plugins?.DbeeIap as { manageSubscriptions?: () => Promise<void> } | undefined
  if (typeof plugin?.manageSubscriptions !== 'function') return false
  try {
    await plugin.manageSubscriptions()
    return true
  } catch {
    return false
  }
}
