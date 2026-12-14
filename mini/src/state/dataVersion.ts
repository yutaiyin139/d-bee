import { useSyncExternalStore } from 'react'

/**
 * 与主工程 src/state/dataVersion.ts 同一套信号。
 * 小程序切页会 reLaunch，但页面实例和图表图片不一定拆掉；
 * 首页写完饮水、运动、餐次后 bump，报告页订阅到就重拉。
 */

let version = 0
const listeners = new Set<() => void>()

export function bumpDataVersion(): void {
  version += 1
  for (const fn of listeners) fn()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): number {
  return version
}

export function useDataVersion(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function currentDataVersion(): number {
  return version
}
