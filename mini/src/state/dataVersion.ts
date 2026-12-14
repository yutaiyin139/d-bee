import { useSyncExternalStore } from 'react'
import Taro from '@tarojs/taro'

/**
 * 与主工程 src/state/dataVersion.ts 同一套信号。
 *
 * 小程序首页和报告页可能被打进两份代码，模块里的数字互不相通。
 * 版本号放在 App.globalData，两边读写的是同一个数：
 * 今日页写完饮水、运动、餐次后 bump，报告页再次显示时用这个数判断要不要重拉。
 */

type VersionSlot = { dataVersion?: number }

let fallback = 0
const listeners = new Set<() => void>()

function slot(): VersionSlot {
  try {
    const app = Taro.getApp() as { globalData?: VersionSlot } | undefined
    if (!app) return { dataVersion: fallback }
    if (!app.globalData) app.globalData = {}
    if (typeof app.globalData.dataVersion !== 'number') app.globalData.dataVersion = fallback
    return app.globalData
  } catch {
    return { dataVersion: fallback }
  }
}

export function bumpDataVersion(): void {
  const box = slot()
  const next = (box.dataVersion ?? 0) + 1
  box.dataVersion = next
  fallback = next
  for (const fn of listeners) fn()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): number {
  const n = slot().dataVersion ?? 0
  fallback = n
  return n
}

export function useDataVersion(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function currentDataVersion(): number {
  return getSnapshot()
}
