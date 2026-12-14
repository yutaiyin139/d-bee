/** 智能设备品牌/设备图标：静态 import 才会进小程序包，与主端 public/brand-icons 同源同图。 */
import apple from '../assets/brand-icons/apple.png'
import healthConnect from '../assets/brand-icons/health_connect.png'
import huawei from '../assets/brand-icons/huawei.png'
import xiaomi from '../assets/brand-icons/xiaomi.png'
import oppo from '../assets/brand-icons/oppo.png'
import weapp from '../assets/brand-icons/weapp.png'
import bodyFatScale from '../assets/brand-icons/body-fat-scale.png'
import nutritionScale from '../assets/brand-icons/nutrition-scale.png'
import jumpRope from '../assets/brand-icons/jump-rope.png'
import band from '../assets/brand-icons/band.png'
import thirdPartyScale from '../assets/brand-icons/third-party-scale.png'
import glucoseApp from '../assets/brand-icons/glucose-app.png'

/** key 与 shared 的 DEVICE_ICON 一一对应（去掉 .png 后缀）。 */
export const DEVICE_ICON_ASSET: Record<string, string> = {
  apple,
  'health_connect': healthConnect,
  huawei,
  xiaomi,
  oppo,
  weapp,
  'body-fat-scale': bodyFatScale,
  'nutrition-scale': nutritionScale,
  'jump-rope': jumpRope,
  band,
  'third-party-scale': thirdPartyScale,
  'glucose-app': glucoseApp,
}

export function deviceIconAsset(key: string): string {
  return DEVICE_ICON_ASSET[key] ?? ''
}
