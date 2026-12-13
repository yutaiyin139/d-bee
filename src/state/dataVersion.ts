import { useSyncExternalStore } from 'react'

/**
 * 轻量「数据版本」信号，用于跨组件通知「记录数据已变化」。
 *
 * 报告页靠模块级缓存 reportCache 实现切 tab 秒开，但缓存不知道用户在
 * 首页/记录页新增了饮水、运动、餐饮。任何一处写库成功后 bump 一下版本号，
 * 报告页订阅到版本变化就强制重拉，否则继续复用缓存秒开。
 *
 * 设计约束：
 * - bumpDataVersion 是纯模块级函数（零 React 依赖），供数据层 lib/api.ts 调用。
 * - useDataVersion 是 React 订阅 hook，供组件使用。
 * - 版本号只增不减，无需记录具体数据，最小化内存与耦合。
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

/** 返回当前数据版本号，版本变化时触发组件重渲染。 */
export function useDataVersion(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** 非 React 环境读取当前版本号（测试/调试用）。 */
export function currentDataVersion(): number {
  return version
}
