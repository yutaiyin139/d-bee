/**
 * 小程序月报长图：与网页 / App 共用 drawMonthPoster，生成后交给微信转发。
 */
import Taro from '@tarojs/taro'
import { drawMonthPoster, type MonthPoster, type PosterDrawCanvas } from '@dbee/shared'

function isCancel(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String((e as { errMsg?: string } | null)?.errMsg ?? e ?? '')
  return /cancel/i.test(msg)
}

function createCanvas(): PosterDrawCanvas {
  const api = Taro as unknown as {
    createOffscreenCanvas?: (opts: { type: '2d'; width: number; height: number }) => PosterDrawCanvas
  }
  if (typeof api.createOffscreenCanvas !== 'function') {
    throw new Error('当前微信版本暂不支持生成长图，请更新微信后再试。')
  }
  return api.createOffscreenCanvas({ type: '2d', width: 720, height: 400 })
}

function toTempFile(canvas: PosterDrawCanvas): Promise<string> {
  return new Promise((resolve, reject) => {
    const api = Taro as unknown as {
      canvasToTempFilePath: (opts: {
        canvas: PosterDrawCanvas
        fileType: 'png'
        success: (res: { tempFilePath: string }) => void
        fail: (err: { errMsg?: string }) => void
      }) => void
    }
    api.canvasToTempFilePath({
      canvas,
      fileType: 'png',
      success: (res) => resolve(res.tempFilePath),
      fail: (err) => reject(new Error(err.errMsg || '生成图片失败')),
    })
  })
}

/** 画出月报长图并打开微信的图片转发。返回给页面展示的一句结果。 */
export async function shareMonthPoster(poster: MonthPoster): Promise<string> {
  const canvas = createCanvas()
  drawMonthPoster(canvas, poster)
  const path = await toTempFile(canvas)
  const menu = (Taro as unknown as {
    showShareImageMenu?: (opts: { path: string }) => Promise<unknown>
  }).showShareImageMenu
  if (typeof menu !== 'function') {
    await Taro.previewImage({ urls: [path], current: path })
    return '月报长图已生成，长按图片可以保存或转发。'
  }
  try {
    await menu({ path })
    return '月报长图已生成。'
  } catch (e) {
    if (isCancel(e)) return '已取消。'
    await Taro.previewImage({ urls: [path], current: path })
    return '月报长图已生成，长按图片可以保存或转发。'
  }
}
