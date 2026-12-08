import { publicConfig } from './cloud'
import { DIET_LOCAL_COVER, DIET_LOCAL_THUMBS } from './dietLocal'

export function dietAssetUrl(path: string): string {
  if (!path) return ''
  if (path === '/plan-covers/custom.jpg') return DIET_LOCAL_COVER
  if (/^https?:\/\//.test(path)) return path
  return `${publicConfig.endpoint}${path.startsWith('/') ? '' : '/'}${path}`
}

export function dietFoodPhotoUrl(id: string): string {
  return DIET_LOCAL_THUMBS[id] ?? dietAssetUrl(`/food-covers/thumbs/${id}.jpg`)
}
