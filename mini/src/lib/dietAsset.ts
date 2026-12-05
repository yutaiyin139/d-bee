import { publicConfig } from './cloud'

export function dietAssetUrl(path: string): string {
  if (!path) return ''
  if (/^https?:\/\//.test(path)) return path
  return `${publicConfig.endpoint}${path.startsWith('/') ? '' : '/'}${path}`
}

export function dietFoodPhotoUrl(id: string): string {
  return dietAssetUrl(`/food-covers/thumbs/${id}.jpg`)
}
