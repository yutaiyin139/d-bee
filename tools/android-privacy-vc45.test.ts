/**
 * 护栏 58 · Android vc45 隐私合规整改（2026-12-27 · 小米上架驳回「隐私违规」）
 *
 * ## 背景
 * 小米上架自动化检测驳回两条：①应用简介极限词「永久」；②APP 内存在隐私违规问题。
 * 静态审计定位到的确定事实：
 *   P0-A  Android 端声明并读取 8 项 Health Connect 数据（含血糖/体脂/营养/运动/体重），
 *         但隐私政策写「健康数据读取（仅 iOS 版）」「Android 不会读取任何厂商健康数据」；
 *   P0-B  本地通知插件带入 RECEIVE_BOOT_COMPLETED / WAKE_LOCK / SCHEDULE_EXACT_ALARM
 *         与开机恢复接收器，隐私政策只写「本地提醒」。
 *
 * ## vc45 的整改口径（用户 22:2x 明确「同意出 vc45」）
 *   · Android HC 只保留 READ_STEPS + READ_ACTIVE_CALORIES_BURNED 两项读权限；
 *     其余 6 项（距离/体重/体脂/运动/营养/血糖）从 Manifest、READ_PERMISSIONS、
 *     Kotlin fetchDevices、Java fetchHealthDevices 桥、前端 Android 只读目录一并移除；
 *   · 本地通知改非精确闹钟（isExactNotification:false），清单 remove 掉开机/精确闹钟/WakeLock
 *     与开机恢复接收器；allowBackup=false；requestLegacyExternalStorage=false；
 *   · 隐私政策 Android 段如实披露 Health Connect 读取范围与提醒机制，并刷新 LEGAL_UPDATED；
 *   · iOS 分支文案保持原样（iOS 包内不得出现安卓字样由既有护栏继续守住）。
 *
 * ## 断言三铁律：一 it() 一断言 / 动态取真值优先 / 先 stripComments() 再匹配
 * 运行：npx vitest run tools/android-privacy-vc45.test.ts
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FUTURE_DEVICE_CATALOG,
  FUTURE_DEVICE_CATALOG_STEPS_ONLY,
  DEVICE_SECTION_READONLY_STEPS_ONLY,
  DEVICE_READONLY_DETAIL_STEPS_ONLY,
  deviceIcon,
} from '@dbee/shared'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8')

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ')
}

/** XML 清单去注释（保留标签与属性） */
function stripXmlComments(src: string): string {
  return src.replace(/<!--[\s\S]*?-->/g, ' ')
}

const HEALTH_MANIFEST = stripXmlComments(read('native-plugins/dbee-health/android/src/main/AndroidManifest.xml'))
const APP_MANIFEST = stripXmlComments(read('android/app/src/main/AndroidManifest.xml'))
const READER_KT = stripComments(read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/HealthConnectReader.kt'))
const PLUGIN_JAVA = stripComments(read('native-plugins/dbee-health/android/src/main/java/com/dbee/health/DbeeHealthPlugin.java'))
const NOTIFY_TS = stripComments(read('src/lib/notifications.ts'))
const LEGAL_TS = stripComments(read('src/content/legal.ts'))
const DEVICE_SHEET = stripComments(read('src/components/SmartDeviceSheet.tsx'))

describe('vc45 · P0-A 健康权限裁剪到 2 项', () => {
  it('插件清单只声明 READ_STEPS 与 READ_ACTIVE_CALORIES_BURNED 两项 health 读权限', () => {
    const declared = [...HEALTH_MANIFEST.matchAll(/android\.permission\.health\.([A-Z_]+)/g)].map((m) => m[1]).sort()
    expect(declared).toEqual(['READ_ACTIVE_CALORIES_BURNED', 'READ_STEPS'])
  })

  it('清单不再声明任何 health 写权限/历史/后台权限（只读、最小必要）', () => {
    expect(HEALTH_MANIFEST).not.toMatch(/health\.(WRITE_|READ_HEALTH_DATA_HISTORY|READ_HEALTH_DATA_IN_BACKGROUND)/)
  })

  it('Kotlin READ_PERMISSIONS 动态申请集合只含 StepsRecord 与 ActiveCaloriesBurnedRecord', () => {
    const block = READER_KT.match(/val READ_PERMISSIONS[\s\S]*?\)/)?.[0] ?? ''
    expect(block).not.toMatch(/DistanceRecord|WeightRecord|BodyFatRecord|ExerciseSessionRecord|NutritionRecord|BloodGlucoseRecord/)
  })

  it('Kotlin 读数端不再引用任何被移除的敏感健康记录类型', () => {
    expect(READER_KT).not.toMatch(/WeightRecord|BodyFatRecord|ExerciseSessionRecord|NutritionRecord|BloodGlucoseRecord|DistanceRecord/)
  })

  it('Kotlin 不再有 fetchDevices 读取方法', () => {
    expect(READER_KT).not.toMatch(/fun fetchDevices\s*\(/)
  })

  it('Java 桥不再暴露 fetchHealthDevices 方法（JS 侧按桥缺失自然降级为 null）', () => {
    expect(PLUGIN_JAVA).not.toMatch(/void fetchHealthDevices\s*\(/)
  })

  it('Java 侧仍保留 fetchHealthConnectToday 且只传 2 个参数（移除 distance 开关）', () => {
    expect(PLUGIN_JAVA.includes('HealthConnectReader.fetchToday(getContext(), (HashMap<String, Object> data)')).toBe(true)
  })

  it('Android 只读目录只保留步数卡（band），不渲染已无法读取的 6 张卡', () => {
    expect(FUTURE_DEVICE_CATALOG_STEPS_ONLY.map((d) => d.key)).toEqual(['band'])
  })

  it('Android 只读目录每一项仍有图标真源', () => {
    expect(FUTURE_DEVICE_CATALOG_STEPS_ONLY.every((d) => deviceIcon(d.key) !== '')).toBe(true)
  })

  it('全量只读目录（Web/mini 用）保持 6 项不动，未被误伤', () => {
    expect(FUTURE_DEVICE_CATALOG.length).toBe(6)
  })

  it('Android 只读分组标题不再含血糖/体重/体脂（只剩步数）', () => {
    expect(/血糖|体脂|体重/.test(DEVICE_SECTION_READONLY_STEPS_ONLY)).toBe(false)
  })

  it('Android 只读详情不再挂血糖免责句（Android 已不读取血糖）', () => {
    expect(DEVICE_READONLY_DETAIL_STEPS_ONLY.caution == null || DEVICE_READONLY_DETAIL_STEPS_ONLY.caution === '').toBe(true)
  })

  it('SmartDeviceSheet 在 android 平台选用 ANDROID 专用只读目录/标题/回落详情', () => {
    expect(
      DEVICE_SHEET.includes('FUTURE_DEVICE_CATALOG_STEPS_ONLY') &&
      DEVICE_SHEET.includes('DEVICE_SECTION_READONLY_STEPS_ONLY') &&
      DEVICE_SHEET.includes('DEVICE_READONLY_DETAIL_STEPS_ONLY'),
    ).toBe(true)
  })
})

describe('vc45 · P0-B 本地通知去自启动/精确闹钟', () => {
  it('应用清单用 tools:node="remove" 移除开机广播/精确闹钟/WakeLock 三个权限', () => {
    const removed = ['RECEIVE_BOOT_COMPLETED', 'SCHEDULE_EXACT_ALARM', 'WAKE_LOCK'].every((p) =>
      new RegExp(`<uses-permission[^>]*android:name="android\\.permission\\.${p}"[^>]*tools:node="remove"`).test(APP_MANIFEST) ||
      new RegExp(`<uses-permission[^>]*tools:node="remove"[^>]*android:name="android\\.permission\\.${p}"`).test(APP_MANIFEST))
    expect(removed).toBe(true)
  })

  it('应用清单移除 LocalNotificationRestoreReceiver（开机/解锁后自动重排提醒）', () => {
    expect(
      /<receiver[^>]*android:name="com\.capacitorjs\.plugins\.localnotifications\.LocalNotificationRestoreReceiver"[^>]*tools:node="remove"/.test(APP_MANIFEST),
    ).toBe(true)
  })

  it('应用清单显式关闭 allowBackup 与 requestLegacyExternalStorage', () => {
    expect(/android:allowBackup="false"/.test(APP_MANIFEST) && /android:requestLegacyExternalStorage="false"/.test(APP_MANIFEST)).toBe(true)
  })

  it('通知排程显式传 isExactNotification:false（不弹系统闹钟与提醒授权页）', () => {
    expect(/isExactNotification:\s*false/.test(NOTIFY_TS)).toBe(true)
  })
})

describe('vc45 · 隐私政策如实披露 + 版本刷新', () => {
  it('隐私政策 Android 段披露 Health Connect 读取当天步数与活动能量', () => {
    expect(LEGAL_TS.includes('Android 版中，当你选择连接系统「健康连接（Health Connect）」并同意系统授权页后，我们会通过它读取你**当天的步数与活动能量**')).toBe(true)
  })

  it('隐私政策不再出现与事实相反的「Android 不会读取任何厂商健康数据」', () => {
    expect(LEGAL_TS.includes('不会读取任何厂商健康数据')).toBe(false)
  })

  it('隐私政策不再对 Android 宣称健康数据读取「仅 iOS 版」，Android 单独成条', () => {
    expect(LEGAL_TS.includes('健康数据读取（系统「健康连接（Health Connect）」）')).toBe(true)
  })

  it('隐私政策明确 Android 不读取体重/体脂/血糖/运动/营养等其他健康数据', () => {
    expect(LEGAL_TS.includes('也不会读取体重、体脂、血糖、运动记录或饮食营养等其他健康数据')).toBe(true)
  })

  it('隐私政策 iOS 分支文案保持原样（仅 iOS 版健康数据行未被删除）', () => {
    expect(LEGAL_TS.includes('健康数据读取（仅 iOS 版）｜ 用途：读取当天步数与活动能量')).toBe(true)
  })

  it('隐私政策通知条如实说明不申请自启动/精确闹钟，重启后重开 App 恢复提醒', () => {
    expect(LEGAL_TS.includes('本应用不会申请开机自启动、精确闹钟（闹钟与提醒）等特殊权限，设备重启后重新打开一次应用即可恢复已设置的提醒')).toBe(true)
  })

  it('LEGAL_UPDATED 已刷新为 2026 年 12 月 27 日（实质变更须重新同意）', () => {
    expect(LEGAL_TS.includes("const UPDATED = '2026 年 12 月 27 日'")).toBe(true)
  })

  it('LEGAL_UPDATED 仍等于 UPDATED（同意门控只认这一个日期）', () => {
    expect(LEGAL_TS.includes('export const LEGAL_UPDATED = UPDATED')).toBe(true)
  })
})
