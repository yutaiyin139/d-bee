/**
 * R1（Guideline 2.3.14）· IAP 促销图（创意素材）护栏。
 *
 * ## 它堵的是哪个洞
 * 2026-10-25 首版促销图把 `¥18 / ¥128 / ¥298`、单位 `/ 月`、`/ 年` 与「最划算」徽章
 * **硬编码进像素**，作为 ASC「App 内购买项目促销图」（创意素材）提交 → Apple 以 2.3.14
 * 拒审（创意素材不得含「具体定价或折扣定价信息」）。像素里的文字 grep 不到、
 * 代码审查看不见、typecheck 与业务护栏全绿 —— 只有针对产物本身的检查才能发现。
 *
 * ## 🔴 促销图口径 ≠ App 截屏口径，两套禁用词不可混用
 * `output/review-assets/final-v5` 的 hardBanned 把「会员/订阅/购买/Pro」全禁，那是
 * **App 截屏**口径（截屏须展示功能本身、不得像广告）。本文件管的是**创意素材**，
 * 按整改方案 §69 R1 必须能说清「这是什么档位、买了有什么」，故保留档位名（含「订阅」）
 * 与权益要点，只禁**定价与折扣信息**。误用截屏口径会把合规的促销图判红。
 *
 * ## 本护栏钉住四件事
 *   1. 三张促销图齐备、规格合规（1024×1024 / RGB 无透明 / 与清单 sha256 逐字一致）；
 *   2. 图未过期：清单 copy_sha256 == 当前 promo-copy.json 哈希（权益文案一改就必须重出图）；
 *   3. 水印区无残留：右下角 AI 生成水印被完整覆盖（防「WORKE」笔画回归）；
 *   4. 出图脚本与文案真源零价格：make_promo.py 不得再出现价格字面量，
 *      promo-copy.json 必须逐字来自 membership.ts 真源（不内联手抄副本）。
 *
 * ## 🔴 像素级检查为什么必须做
 * 第 3 条是 Node 端解码 PNG（zlib inflate + 反滤波）后逐像素统计实现的确定性检查，
 * 不依赖 OCR、不依赖外部二进制。OCR 侧的价格文字校验另见
 * `tools/check-promo-assets.py`（出图后必跑，脚本内说明为何不进 vitest）。
 */
import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { PRO_ITEMS } from '../src/content/membership'
import { PRODUCTS } from '../packages/shared/src/rules/index'

const PROMODIR = new URL('../output/promo/', import.meta.url)
const read = (rel: string) => readFileSync(new URL(rel, PROMODIR), 'utf8')
const readBin = (rel: string) => readFileSync(new URL(rel, PROMODIR))
const exists = (rel: string) => existsSync(new URL(rel, PROMODIR))

const TIERS = ['monthly', 'yearly', 'lifetime'] as const

// ── PNG 解码（Node 端确定性实现：签名 → chunk 遍历 → IDAT inflate → 逐行反滤波）──
type Png = { width: number; height: number; bitDepth: number; colorType: number; rgb: Uint8Array }

/** Paeth 预测器（PNG 规范 filter type 4） */
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

function decodePng(buf: Buffer): Png {
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let i = 0; i < SIG.length; i++) if (buf[i] !== SIG[i]) throw new Error('不是合法 PNG（签名不符）')

  let off = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = -1
  let interlace = 0
  const idat: Buffer[] = []

  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
      interlace = data[12]
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(data))
    } else if (type === 'IEND') {
      break
    }
    off += 12 + len
  }
  if (!width || !height || idat.length === 0) throw new Error('PNG 缺少 IHDR 或 IDAT')
  if (interlace !== 0) throw new Error(`不支持隔行扫描（interlace=${interlace}）`)
  if (bitDepth !== 8) throw new Error(`仅支持 8bit（bitDepth=${bitDepth}）`)
  if (colorType !== 2 && colorType !== 6) throw new Error(`仅支持 RGB/RGBA（colorType=${colorType}）`)

  const bpp = colorType === 2 ? 3 : 4
  const stride = width * bpp
  const raw = inflateSync(Buffer.concat(idat))
  if (raw.length !== height * (stride + 1)) throw new Error('IDAT 解压长度与 IHDR 不符')

  const rgb = new Uint8Array(width * height * 3)
  // 反滤波：每行首字节为 filter type，其余为本行像素；参考上一行重建
  const cur = new Uint8Array(stride)
  let prev = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1)
    const ft = raw[rowStart]
    for (let x = 0; x < stride; x++) {
      const v = raw[rowStart + 1 + x]
      const a = x >= bpp ? cur[x - bpp] : 0
      const b = prev[x]
      const c = x >= bpp ? prev[x - bpp] : 0
      let out: number
      switch (ft) {
        case 0: out = v; break
        case 1: out = v + a; break
        case 2: out = v + b; break
        case 3: out = v + ((a + b) >> 1); break
        case 4: out = v + paeth(a, b, c); break
        default: throw new Error(`未知 filter type ${ft}（第 ${y} 行）`)
      }
      cur[x] = out & 0xff
    }
    for (let x = 0; x < width; x++) {
      rgb[y * width * 3 + x * 3] = cur[x * bpp]
      rgb[y * width * 3 + x * 3 + 1] = cur[x * bpp + 1]
      rgb[y * width * 3 + x * 3 + 2] = cur[x * bpp + 2]
    }
    prev = Uint8Array.from(cur)
  }
  return { width, height, bitDepth, colorType, rgb }
}

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex')

describe('IAP 促销图 · 齐备性与规格合规（ASC 创意素材）', () => {
  it('三张促销图与产物清单都存在', () => {
    for (const t of TIERS) expect(exists(`dbee-promo-${t}-1024.png`), `${t} 促销图缺失`).toBe(true)
    expect(exists('_promo-manifest.json'), '产物清单缺失（须由 make_promo.py 生成）').toBe(true)
    expect(exists('promo-copy.json'), '文案真源导出缺失（须由 tools/export-promo-copy.mjs 生成）').toBe(true)
  })

  it('三张图均为 1024×1024 RGB 无透明（促销图规格）', () => {
    for (const t of TIERS) {
      const p = decodePng(readBin(`dbee-promo-${t}-1024.png`))
      expect(p.width, `${t} 宽`).toBe(1024)
      expect(p.height, `${t} 高`).toBe(1024)
      // colorType 2 = RGB 无 alpha；6 = RGBA（含透明通道，促销图不接受）
      expect(p.colorType, `${t} 不得含透明通道`).toBe(2)
    }
  })

  it('清单记录的 sha256 与磁盘文件逐一一致（防「清单是新的、图是旧的」）', () => {
    const man = JSON.parse(read('_promo-manifest.json'))
    expect(man.images.map((i: { tier: string }) => i.tier).sort()).toEqual([...TIERS].sort())
    for (const img of man.images) {
      const bin = readBin(`${img.file.split('/').pop()}`)
      expect(sha256(bin), `${img.tier} 图与清单哈希不符 → 未重出图或清单未更新`).toBe(img.sha256)
      expect(bin.length, `${img.tier} 字节数不符`).toBe(img.bytes)
    }
  })
})

describe('IAP 促销图 · 文案未漂移（真源一改必须重出图）', () => {
  it('清单 copy_sha256 等于当前 promo-copy.json 的哈希', () => {
    const man = JSON.parse(read('_promo-manifest.json'))
    const cur = sha256(readBin('promo-copy.json'))
    expect(
      man._meta.copy_sha256,
      '权益文案真源已变更但促销图未重出 → 图上的权益与 App 实际不符（广告法第 4 条风险）。\n' +
        '   🔴 修法：node tools/export-promo-copy.mjs && python output/promo/make_promo.py',
    ).toBe(cur)
  })

  it('promo-copy.json 的权益要点逐字来自 membership.ts 真源（无手抄副本）', () => {
    const copy = JSON.parse(read('promo-copy.json'))
    expect(copy.benefits.length).toBe(3)
    for (const b of copy.benefits) {
      expect(PRO_ITEMS, `促销图权益「${b}」不在 membership.ts PRO_ITEMS 真源里 → 属手抄副本或已过期文案`).toContain(b)
    }
  })

  it('档位名逐字来自 shared PRODUCTS 真源', () => {
    const copy = JSON.parse(read('promo-copy.json'))
    const names = PRODUCTS.map((p) => p.name)
    for (const t of TIERS) {
      expect(names, `${copy.tiers[t].label} 不是真源档位名`).toContain(copy.tiers[t].label)
    }
  })
})

describe('IAP 促销图 · 像素级检查（Node 解码，不依赖 OCR）', () => {
  /**
   * 🔴 水印残留检查（2026-12-22 抓到真实缺陷后新增）。
   * lifetime 底图右下角有 AI 生成水印两行：「AI生成」y[961,999] +「WORKBUDD>」y[998,1018]。
   * 旧版 remove_watermark 的 mask 底部内缩 11px（只覆盖到 y≈1013）→ 第二行下缘露出，
   * 产物右下角残留「WORKE」笔画（实测该处亮度 39–75，背景仅 ~32，肉眼可见），
   * 且会随创意素材提交进 ASC。已修 mask 构造（下/右边缘与图像边界重合处必须全覆盖）。
   *
   * 判定口径：水印区（x≥880, y≥955）的亮度标准差必须很小 —— 该区在文字层之下
   * 只剩平滑背景（去水印后 lifetime std=0.4）。任何残留笔画都会显著抬高离散度。
   */
  const WATERMARK_BOX = { x0: 880, y0: 955, x1: 1024, y1: 1024 }
  const MAX_STD = 12

  it('右下角 AI 水印被完整覆盖，无残留笔画', () => {
    for (const t of TIERS) {
      const p = decodePng(readBin(`dbee-promo-${t}-1024.png`))
      const lums: number[] = []
      for (let y = WATERMARK_BOX.y0; y < WATERMARK_BOX.y1; y += 2) {
        for (let x = WATERMARK_BOX.x0; x < WATERMARK_BOX.x1; x += 2) {
          const i = (y * p.width + x) * 3
          lums.push((p.rgb[i] + p.rgb[i + 1] + p.rgb[i + 2]) / 3)
        }
      }
      const mean = lums.reduce((s, v) => s + v, 0) / lums.length
      const std = Math.sqrt(lums.reduce((s, v) => s + (v - mean) ** 2, 0) / lums.length)
      expect(
        std,
        `${t} 右下角水印区离散度 ${std.toFixed(1)} > ${MAX_STD} → 疑似 AI 水印残留（旧版曾因 mask 底部内缩 11px 漏出「WORKBUDD>」下缘）`,
      ).toBeLessThan(MAX_STD)
    }
  })

  /**
   * 文字裁切与可见性检查。
   *
   * 🔴 判据演进（2026-12-22 连续踩两个坑后定稿）：
   *
   * 坑①「最底 8 行亮度离散度 < 12」→ yearly 报 22.9。但那不是文字，是**底图插画自身**
   *    在右下边缘的深色元素（实测该区亮度 137–167，文字墨色亮度仅 ~54）。
   *    用亮度离散度判「有没有文字」必然被底图纹理干扰。
   *
   * 坑②「只认墨色像素，并按匹配数多者自动判定该图用色」→ lifetime 报「上侧边距 0px」。
   *    根因：lifetime 底图是**渐变深棕**，渐变中段恰好落在 INK_LIGHT_BG(74,44,10) 的
   *    容差内，实测匹配 52967 px，比真实文字墨色 INK_DARK_BG 的 28733 px 还多 →
   *    启发式必然选错墨色，选错后包围盒变成底图铺满全幅的 x[0,1023] y[0,767]。
   *    「猜」永远不可靠：底图换一张，猜的结果就变。
   *
   * 定稿口径：**墨色取单一真源，不猜**。
   *    · 用色由 make_promo.py 的 jobs 映射决定 → 出图时写进清单 `ink` 字段；
   *      护栏读清单，并反向交叉校验「清单 ink == 脚本 INK_* 常量」且
   *      「tier→ink 映射与脚本 jobs 一致」，任一处漂移即红（不给第二份副本留空间）；
   *    · 只统计该墨色像素的包围盒，四边须留 ≥ EDGE_MARGIN 安全边距（触边即裁切）；
   *    · 像素数须达门槛（文字过淡/缺失会被抓：首版落款用 62% 浓度色，OCR 都读不出）；
   *    · 包围盒下缘须落进落款带（证明品牌落款确实画上去了，而不是只剩上半部分文字）。
   */
  const EDGE_MARGIN = 6
  const MIN_INK_PIXELS = 1000
  const TOL = 6

  /** 从 make_promo.py 解析墨色常量与 tier→ink 映射（单一真源，本文件不写第二份副本） */
  const py = read('make_promo.py')
  const parseInk = (name: string): [number, number, number] => {
    const m = py.match(new RegExp(`${name}\\s*=\\s*\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)\\s*\\)`))
    if (!m) throw new Error(`make_promo.py 里找不到墨色常量 ${name}`)
    return [Number(m[1]), Number(m[2]), Number(m[3])]
  }
  const INK_CONSTS: Record<string, [number, number, number]> = {
    INK_LIGHT_BG: parseInk('INK_LIGHT_BG'),
    INK_DARK_BG: parseInk('INK_DARK_BG'),
  }
  /** jobs 里的 `('monthly', 'dbee-promo-monthly-1024.png', INK_LIGHT_BG),` → { monthly: 'INK_LIGHT_BG' } */
  const scriptInkByTier = Object.fromEntries(
    [...py.matchAll(/\(\s*'(monthly|yearly|lifetime)'\s*,\s*'[^']*'\s*,\s*(INK_\w+)\s*\)/g)].map((m) => [m[1], m[2]]),
  )

  it('清单记录的墨色与出图脚本单一真源一致（不给副本留空间）', () => {
    const man = JSON.parse(read('_promo-manifest.json'))
    expect(Object.keys(scriptInkByTier).sort()).toEqual([...TIERS].sort())
    for (const img of man.images) {
      const constName = scriptInkByTier[img.tier]
      expect(constName, `${img.tier} 在脚本 jobs 里找不到墨色映射`).toBeTruthy()
      expect(img.ink, `${img.tier} 清单 ink 与脚本 ${constName} 不符 → 图不是当前脚本产出`).toEqual(INK_CONSTS[constName])
    }
  })

  it('文字层未触边被裁切，且墨色文字确实可见', () => {
    const man = JSON.parse(read('_promo-manifest.json'))
    for (const img of man.images) {
      const t = img.tier as (typeof TIERS)[number]
      const p = decodePng(readBin(`dbee-promo-${t}-1024.png`))
      const ink = img.ink as [number, number, number]

      let count = 0
      let minx = Number.MAX_SAFE_INTEGER
      let miny = Number.MAX_SAFE_INTEGER
      let maxx = -1
      let maxy = -1
      for (let y = 0; y < p.height; y++) {
        for (let x = 0; x < p.width; x++) {
          const i = (y * p.width + x) * 3
          if (
            Math.abs(p.rgb[i] - ink[0]) <= TOL &&
            Math.abs(p.rgb[i + 1] - ink[1]) <= TOL &&
            Math.abs(p.rgb[i + 2] - ink[2]) <= TOL
          ) {
            count++
            if (x < minx) minx = x
            if (x > maxx) maxx = x
            if (y < miny) miny = y
            if (y > maxy) maxy = y
          }
        }
      }
      expect(count, `${t} 墨色文字像素仅 ${count} → 文字缺失或配色过淡不可见`).toBeGreaterThan(MIN_INK_PIXELS)

      const margins = { 上: miny, 下: p.height - 1 - maxy, 左: minx, 右: p.width - 1 - maxx }
      for (const [side, m] of Object.entries(margins)) {
        expect(
          m,
          `${t} 文字${side}侧边距仅 ${m}px（包围盒 y[${miny},${maxy}] x[${minx},${maxx}]）→ 触边会被画布裁切`,
        ).toBeGreaterThanOrEqual(EDGE_MARGIN)
      }

      // 品牌落款顶边 BRAND_Y=964、字号 36 → 文字下缘应在 990 以下且距底 ≥ EDGE_MARGIN。
      // 抓两类回归：落款被删/过淡（下缘上移），或版面下移导致落款触底被裁。
      expect(maxy, `${t} 文字下缘仅到 y=${maxy} → 品牌落款（BRAND_Y=964）未画上或不可见`).toBeGreaterThanOrEqual(990)
    }
  })
})

describe('IAP 促销图 · 出图脚本与文案源零定价（2.3.14 R1）', () => {
  /**
   * 🔴 检测对象演进（2026-12-22 踩坑后修）：首版直接扫 make_promo.py 源码全文，
   *    结果被 manifest 的 compliance 字段命中「约¥」——而那是一句**合规声明**
   *    （「图内不含任何 ¥ 金额、折扣比较（最划算 / 约¥X/月）」），正是整改要求写明的口径。
   *    扫源码必然把「说明禁止什么」误判成「违反禁止」，与膳食计划整改中
   *    「整文件 includes 误判 evidence 辟谣语境」是同一类错误。
   *
   * 修法（两条腿）：
   *    ① 真实上屏文案：校验 manifest 的 drawn_texts（出图脚本实际绘制的全部文本），
   *       这才是用户与审核员真正看到的内容；
   *    ② 脚本结构：剥离注释、文档串与**字符串字面量**后，剩余代码里不得出现
   *       price_big/price_small/badge 等价格与徽章参数（旧版的缺陷形态），
   *       也不得出现 ¥/￥ 字面量。散文性说明留在字符串与注释里，不参与判定。
   *
   * 🔴 口径提示：本清单是**创意素材口径**，不含「订阅/会员」等档位名用词（R1 明确允许
   *    保留档位名）。App 截屏口径（final-v5 hardBanned）禁止这些词，两套不可混用。
   */
  const PRICING = /¥\s*\d|￥\s*\d|元\s*[\/／]\s*[月年]|约\s*¥|\/\s*月|\/\s*年/
  const DISCOUNT = /最划算|更划算|折扣|优惠|原价|限时|特价|立减|首月|仅需|秒杀|促销价/
  const CODE_PRICE_PARAMS = /price_big|price_small|badge|¥|￥/

  /** 剥掉 Python 文档串、行注释与字符串字面量，只留下真正的代码 */
  const stripPythonProse = (py: string) =>
    py
      .replace(/"""[\s\S]*?"""/g, '')      // 模块/函数文档串
      .replace(/'''[\s\S]*?'''/g, '')
      .split('\n')
      .map((l) => l.replace(/#.*$/, ''))    // 行注释
      .join('\n')
      .replace(/'(?:[^'\\]|\\.)*'/g, "''")  // 单引号字符串
      .replace(/"(?:[^"\\]|\\.)*"/g, '""')  // 双引号字符串

  it('出图脚本实际绘制的文本零定价、零折扣比较（用户真正看到的内容）', () => {
    const man = JSON.parse(read('_promo-manifest.json'))
    const brand = (JSON.parse(read('promo-copy.json')) as { brand: string }).brand
    for (const img of man.images) {
      expect(Array.isArray(img.drawn_texts), `${img.tier} 清单缺 drawn_texts → 须重跑 make_promo.py`).toBe(true)
      // R1 三要素齐备：档位名 + 3 条权益 + 品牌落款
      expect(img.drawn_texts.length, `${img.tier} 绘制的文本条数异常`).toBe(5)
      for (const s of img.drawn_texts as string[]) {
        expect(s.match(new RegExp(PRICING.source, 'g')) ?? [], `${img.tier} 上屏文本「${s}」含定价信息`).toEqual([])
        expect(s.match(new RegExp(DISCOUNT.source, 'g')) ?? [], `${img.tier} 上屏文本「${s}」含折扣比较`).toEqual([])
      }
      // 档位名必须与真源一致，且图上确实画了品牌落款
      expect(img.drawn_texts[0], `${img.tier} 首条应为档位名`).toBe(img.label)
      expect(img.drawn_texts.includes(brand), `${img.tier} 缺品牌落款「${brand}」`).toBe(true)
    }
  })

  it('make_promo.py 代码里不含价格参数与折扣徽章（旧版缺陷形态）', () => {
    const code = stripPythonProse(read('make_promo.py'))
    expect(code.match(new RegExp(CODE_PRICE_PARAMS.source, 'g')) ?? [], '脚本代码里仍有价格/徽章参数或 ¥ 字面量').toEqual([])
    // 签名必须是「档位名 + 权益 + 落款」，不得再接受价格参数
    const sig = read('make_promo.py').match(/def make_promo\(([^)]*)\)/)
    expect(sig, '找不到 make_promo 定义').not.toBeNull()
    expect(sig![1].match(/price|badge|discount/) ?? [], `make_promo 签名仍含价格类参数：${sig![1]}`).toEqual([])
    expect(sig![1]).toContain('label')
    expect(sig![1]).toContain('benefits')
    expect(sig![1]).toContain('brand')
  })

  it('promo-copy.json 的对外文案字段不含任何 ¥ 符号、订阅单位与折扣比较', () => {
    const copy = JSON.parse(read('promo-copy.json'))
    // 🔴 只校验对外文案字段。_meta.principle / _meta.compliance 里刻意写明了
    //    「禁止 ¥ 金额、折扣比较（最划算 / 约¥X/月）」等口径说明 —— 那是整改依据，
    //    扫全文件必然把「说明禁止什么」误判成「违反禁止」（首版就因此误报过）。
    const visible: string[] = [copy.brand, ...copy.benefits, ...TIERS.map((t) => copy.tiers[t].label)]
    expect(visible.length).toBe(1 + 3 + TIERS.length)
    for (const s of visible) {
      expect(s.match(new RegExp(PRICING.source, 'g')) ?? [], `促销图文案「${s}」含定价信息`).toEqual([])
      expect(s.match(new RegExp(DISCOUNT.source, 'g')) ?? [], `促销图文案「${s}」含折扣比较`).toEqual([])
      // 比 PRICING 更严：对外文案里连 ¥ 符号都不该出现（价格由 App Store 本地化展示）
      expect(/[¥￥]/.test(s), `促销图文案「${s}」出现货币符号`).toBe(false)
      // 档位名可含「订阅」（创意素材口径），但不得附带单位价格形态
      expect(/\/\s*[月年]/.test(s), `促销图文案「${s}」出现订阅单位`).toBe(false)
    }
  })

  it('权益要点不含未上线能力的夸大表述（与真源纪律一致）', () => {
    const copy = JSON.parse(read('promo-copy.json'))
    // membership.ts 注释记载：曾把「个性化完整膳食计划」「宏量营养素深度分析」写进 PRO 清单，
    // 因实际未独立门控而删除（卖空头支票）。促销图沿用同一真源，故这些表述不得出现。
    const OVERCLAIM = /完整膳食计划|长期 AI 膳食规划|宏量营养素深度分析|个性化定制/
    for (const b of copy.benefits) {
      expect(OVERCLAIM.test(b), `促销图权益「${b}」属未上线能力的夸大表述`).toBe(false)
    }
  })

  it('有价旧图已隔离在 _priced-bak/，不在可上传路径', () => {
    // 旧版三张含 ¥ 金额的图必须留在备份目录，且清单不得引用它们 ——
    // 防止误把有价旧图上传到 ASC「创意素材」槽位（正是本次拒审的直接原因）。
    const man = JSON.parse(read('_promo-manifest.json'))
    for (const img of man.images) {
      expect(img.file.startsWith('output/promo/dbee-promo-'), '清单引用了非标准产物路径').toBe(true)
      expect(img.file.includes('_priced-bak'), '清单不得引用有价旧版备份').toBe(false)
    }
    expect(exists('_priced-bak/make_promo.py'), '有价旧版脚本应留档以便追溯').toBe(true)
  })
})
