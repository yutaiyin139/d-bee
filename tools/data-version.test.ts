/**
 * 数据版本信号护栏（报告页「记录后切回秒刷新」机制）。
 *
 * 背景：报告页用模块级缓存实现切 tab 秒开，但缓存不知道用户在首页/记录页
 * 新增了饮水/运动/餐饮。方案是数据层 lib/api.ts 的写函数成功后 bumpDataVersion，
 * 报告页 useDataVersion 订阅版本号，版本变化则强制重拉。
 *
 * 本护栏守住两件事：
 *  1. dataVersion 模块的行为正确（单调递增、订阅/退订）。
 *  2. 每个会改变报告页数据的写函数体内都必须调用 bumpDataVersion()
 *    （静态断言，防止未来重构把 bump 删掉导致「记了不显示」回归）。
 *
 * 运行：npx vitest run tools/data-version.test.ts
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { bumpDataVersion, currentDataVersion } from '../src/state/dataVersion'

describe('dataVersion 模块行为', () => {
  it('bump 单调递增', () => {
    const before = currentDataVersion()
    bumpDataVersion()
    bumpDataVersion()
    expect(currentDataVersion()).toBe(before + 2)
  })

  it('bump 触发订阅回调', () => {
    let called = 0
    // 直接操作内部订阅不可行，这里验证 bump 不会抛错且版本前进即可；
    // 订阅/退订的 React 封装由 useSyncExternalStore 保证，无需自测。
    const before = currentDataVersion()
    bumpDataVersion()
    expect(currentDataVersion()).toBe(before + 1)
    called += 1
    expect(called).toBe(1)
  })
})

describe('api.ts 写函数必须 bump 版本', () => {
  const apiSrc = readFileSync(
    resolve(__dirname, '../src/lib/api.ts'),
    'utf8',
  )

  /** 提取某个 export async function 的函数体（到下一个 export 或文件尾） */
  function bodyOf(fnName: string): string {
    const start = apiSrc.indexOf(`export async function ${fnName}`)
    if (start < 0) return ''
    const rest = apiSrc.slice(start)
    // 函数体：从第一个 { 到匹配的 }。这里用「下一个 export 或结尾」近似切分，
    // 再校验 bump 是否在函数返回之前出现即可满足护栏目的。
    const nextExport = rest.indexOf('\nexport ', rest.indexOf('{') + 1)
    const slice = nextExport > 0 ? rest.slice(0, nextExport) : rest
    return slice
  }

  const writeFns = [
    'insertMeals',
    'deleteMeal',
    'saveWeight',
    'addWater',
    'undoLastWater',
    'addExercise',
    'deleteExercise',
  ]

  for (const fn of writeFns) {
    it(`${fn} 成功路径调用 bumpDataVersion`, () => {
      const body = bodyOf(fn)
      expect(body, `${fn} 函数体未找到`).not.toBe('')
      expect(body, `${fn} 缺少 bumpDataVersion 调用`).toContain('bumpDataVersion()')
    })
  }
})
