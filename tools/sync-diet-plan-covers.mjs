/**
 * 把 84 份计划封面恢复成原型里的宣传图。
 * 一张图对应一份计划，是整份食谱的宣传照片，不是某一种食材的特写。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sources = JSON.parse(readFileSync(join(root, 'tools', 'diet-plan-cover-sources.json'), 'utf8'))
if (sources.length !== 84) throw new Error(`封面记录不是 84 份：${sources.length}`)
const unique = new Set(sources.map((item) => item.source))
if (unique.size !== 84) throw new Error(`宣传图地址有重复：${unique.size}`)

const dir = join(root, 'public', 'plan-covers')
mkdirSync(dir, { recursive: true })

async function download(item) {
  const res = await fetch(item.source, {
    redirect: 'follow',
    headers: { 'user-agent': 'd-bee-cover-sync' },
  })
  if (!res.ok) throw new Error(`${item.id} HTTP ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8
  if (!jpeg || bytes.length < 8000) throw new Error(`${item.id} 不是可用图片，${bytes.length} 字节`)
  writeFileSync(join(dir, `${item.id}.jpg`), bytes)
  return item.id
}

const saved = []
for (let i = 0; i < sources.length; i += 6) {
  const batch = sources.slice(i, i + 6)
  saved.push(...await Promise.all(batch.map(download)))
  console.log(`covers ${saved.length}/84`)
}
console.log(`saved ${saved.length} covers`)
