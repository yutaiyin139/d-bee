/**
 * R2（Guideline 2.3.1 / 广告法第 4 条）· ASC 商店元数据与代码真源一致性护栏。
 *
 * ## 它堵的是哪个洞
 * 12-22 复查发现：App Store 产品页文案（描述 / 推广文本 / 三个 IAP 商品描述）
 * 在仓里存了 **4 份互相漂移的人工副本**，且已经在卖**代码里根本不存在的能力**：
 *   · Pro 清单里写着「个性化完整膳食计划与长期规划」「宏量营养素深度分析」
 *   · 免费清单里写着「完善资料可再领拍照次数」
 * `packages/shared/src/content/membership.ts` 的注释记录了撤下相关声称的原因
 * （11-13 / 11-03）：注册引导里的 generatePlan 对免费用户也跑一次、App 内没有
 * 独立的长期膳食方案入口、宏量数字在免费报告里已展示（非 Pro 专属）、
 * 完善资料实际发的是**蜜糖积分**而不是拍照次数（`src/state/plan.tsx` 的 grantHoney）。
 *
 * 商店元数据宣称 App 里没有的能力 = Guideline 2.3.1（元数据与实际不符）
 * + 《广告法》第 4 条虚假宣传 —— 与本次拒审的四条同性质，属最不该留的一类问题。
 * 同时三份文档把 ¥18/¥128/¥298 与均摊月价写进了元数据（又一组价格副本）。
 *
 * ## 修法与本项目其余护栏同一条纪律：单一真源
 *   membership.ts + packages/shared（配额常量 / PRODUCTS 档位名）
 *     ──node tools/export-membership-copy.mjs──▶ tools/membership-copy.json
 *     ──tools/check-asc-product-page.py 按挑选规则逐字组装──▶ ASC 各字段定稿
 *     ──同一脚本反向校验──▶ 三份 docs/*.md 必须与定稿逐字一致
 * 文档从「第二份副本」降级为「定稿的可读快照」，落后即报红。
 *
 * ## 本护栏钉住五件事
 *   1. `membership-copy.json` 未漂移：free/pro 条目逐字等于 TS 真源，档位名等于
 *      PRODUCTS，数字等于配额常量（证明导出脚本真跑了，不是手抄的）；
 *   2. `revoked_claims` 齐全（5 条都在，附删除日期与依据）；
 *   3. **TS 侧独立实现**扫三份文档的文案载体（裸代码块 + IAP 表格行 + 项目符号行）：
 *      零已撤销声称、零 ¥ 金额、零促销话术，且每条「· 」权益行可溯源真源；
 *   4. IAP 商品描述在 4 份载体里逐字一致（副本收敛，不再各写各的）；
 *   5. python 对账脚本自身健康：`--json` exit 0、每类校验都有 ok 记录（防「根本没跑」
 *      造成的假绿）、脚本里不再存在硬编码的 FIELDS 文案副本、禁用词正则未被改弱。
 *
 * ## 🔴 为什么第 3 条只扫「文案载体」而不扫文档全文
 * 12-22 先写了全文扫描，实测 9 条命中**全是合法叙述**：变更说明在解释
 * 「原来写过什么、为什么删」、文档在**警示**那条 404 死链、ASC 真实表单字段名
 * 「免费试用 / 推介促销｜不启用」、记录代码字段 `highlight`。
 * 这与 promo 护栏踩过的坑同类（源码里的合规声明字符串被自己的扫描判红），
 * 修法也同类：**校正断言对象，不是放宽断言**。会被照抄进 ASC 的只有文案载体，
 * 故断言对象限定为载体；「新增载体没人接线」的洞由 python 的 KNOWN_NON_COPY 登记制补。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FREE_ITEMS, PRO_ITEMS } from '../src/content/membership'
import { PRODUCTS } from '../packages/shared/src/rules/index'
import {
  AI_REDEEM_DAILY_LIMIT,
  FREE_DAILY_AI,
  FREE_REPORT_DAYS,
  PRO_REPORT_DAYS,
} from '../packages/shared/src/constants/index'

const ROOT = new URL('../', import.meta.url)
const read = (rel: string) => readFileSync(new URL(rel, ROOT), 'utf8')
const exists = (rel: string) => existsSync(new URL(rel, ROOT))

const COPY_JSON = 'tools/membership-copy.json'
const CHECK_PY = 'tools/check-asc-product-page.py'
const EXPORT_MJS = 'tools/export-membership-copy.mjs'

/** 会被照抄进 ASC 的三份文档（少一份 = 多一份会漂的副本） */
const DOCS = [
  'docs/AppStore产品页-填报包-2026-10-28.md',
  'docs/ASC表单填报答案-2026-11-07.md',
  'docs/ASC配置-建App与配商品-操作清单-2026-10-25.md',
] as const

/** 三个 IAP 商品 ID → 文档里的档位叫法 */
const TIERS = [
  { pid: 'dbee_pro_monthly', bullet: '月订阅' },
  { pid: 'dbee_pro_yearly', bullet: '年订阅' },
  { pid: 'dbee_lifetime', bullet: '终身买断' },
] as const

type Copy = {
  _meta: { revoked_claims: { text: string; removed_at: string; reason: string }[] }
  free_items: string[]
  pro_items: string[]
  products: { id: string; plan: string; name: string; months: number | null }[]
  quota: Record<string, number>
}

const loadCopy = (): Copy => JSON.parse(read(COPY_JSON)) as Copy

// ── 对外文案禁用（口径与 output/promo 促销图护栏一致）──────────────────
// 📌 不用 `\b` 收尾：JS 的 `\b` 按 `\w` 判边界，中文字符属 `\w`，
//    「10.7/月，」后面接中文标点时 `\b` 不成立 → 会漏。直接匹配字面。
const PRICING = /[¥￥]|元\s*[\/／]\s*[月年]|[\/／]\s*[月年]|约\s*\d|每月\s*\d|\d+\s*元/
const DISCOUNT = /最划算|更划算|超值|划算|打折|优惠|立减|限时|特价|首月|免费试用|买一送/

// ── 文案载体抽取（TS 侧独立实现，与 python 版交叉）─────────────────────

/** 按 `## ` 切章节 → { 标题, 正文 } */
function sections(md: string): [string, string][] {
  const parts = md.split(/^## /m).slice(1)
  return parts.map((p) => {
    const nl = p.indexOf('\n')
    return [nl >= 0 ? p.slice(0, nl).trim() : p.trim(), nl >= 0 ? p.slice(nl + 1) : '']
  })
}

/** 无语言标记的围栏代码块 = 可照抄的文案载体（```bash 等是命令，不算） */
function bareBlocks(md: string): { title: string; text: string }[] {
  const out: { title: string; text: string }[] = []
  for (const [title, body] of sections(md)) {
    for (const m of body.matchAll(/^```[ \t]*\r?\n([\s\S]*?)^```/gm)) {
      out.push({ title, text: m[1].replace(/\r?\n$/, '') })
    }
  }
  return out
}

/** IAP 描述载体：表格行（≥3 个反引号单元）或项目符号行 */
function iapDescriptions(md: string): { pid: string; display?: string; desc: string }[] {
  const out: { pid: string; display?: string; desc: string }[] = []
  for (const { pid, bullet } of TIERS) {
    const row = md.split('\n').find((ln) => ln.startsWith('|') && ln.includes(`\`${pid}\``))
    if (row) {
      const cells = [...row.matchAll(/`([^`]+)`/g)].map((m) => m[1])
      if (cells.length >= 3) {
        out.push({ pid, display: cells[1], desc: cells[2] })
        continue
      }
    }
    const bulletRow = md.match(
      new RegExp(`^[ \\t]*[-*][ \\t]*${bullet}[ \\t]*[:：][ \\t]*\`([^\`]+)\``, 'm'),
    )
    if (bulletRow) out.push({ pid, desc: bulletRow[1] })
  }
  return out
}

/**
 * 商店文案载体 = 会被照抄进 ASC 的裸代码块。
 *
 * 🔴 判定**不读 python 的输出**（12-22 改）：早先用 `PY.fields` / `PY.non_copy_blocks`
 * 做判定，结果是 python 一报红，模块级 `execFileSync` 就抛异常 → vitest 在**收集阶段**
 * 崩溃（输出 `Tests no tests`），全部断言一条都没跑，红验证把这种崩溃误判成「全绿逃逸」。
 * 现在 TS 侧自己按章节语义判定，与 python 侧形成两套独立实现互相交叉：
 *   · 章节标题含「推广文本」或「描述」→ 该章节里的裸块是商店文案；
 *   · 其余章节（渲染策略 / URL 速查 / App Review Information 审核备注）→ 非商店文案。
 * 这个口径与 python 的 KNOWN_NON_COPY 登记制等价但独立，任一侧改动都会被另一侧照出来。
 */
function storeCopyBlocks(md: string): string[] {
  return sections(md)
    .filter(([title]) => /推广文本|描述/.test(title))
    .flatMap(([, body]) => {
      const out: string[] = []
      for (const m of body.matchAll(/^```[ \t]*\r?\n([\s\S]*?)^```/gm)) {
        out.push(m[1].replace(/\r?\n$/, ''))
      }
      return out
    })
}

/** 非商店文案的章节（用于自检：这些章节里的裸块**不该**被扫成文案载体） */
const NON_COPY_SECTIONS = /App Review Information|一页速查|创意素材|字数校验复现/



describe('护栏 R2-A · membership-copy.json 是代码真源的忠实导出（未漂移）', () => {
  it('导出脚本与 JSON 都存在', () => {
    expect(exists(EXPORT_MJS), '缺少导出脚本').toBe(true)
    expect(exists(COPY_JSON), '缺少真源导出，修法：node tools/export-membership-copy.mjs').toBe(true)
  })

  it('free_items 逐字等于 membership.ts 的 FREE_ITEMS（顺序也一致）', () => {
    expect(loadCopy().free_items).toEqual(FREE_ITEMS)
  })

  it('pro_items 逐字等于 membership.ts 的 PRO_ITEMS', () => {
    expect(loadCopy().pro_items).toEqual(PRO_ITEMS)
  })

  it('products 档位名逐字来自 shared PRODUCTS（不内联手抄）', () => {
    const copy = loadCopy()
    expect(copy.products.map((p) => p.name)).toEqual(PRODUCTS.map((p) => p.name))
    expect(copy.products.map((p) => p.id)).toEqual(PRODUCTS.map((p) => p.id))
  })

  it('quota 四个数字等于配额常量（插值而非写死）', () => {
    const q = loadCopy().quota
    expect(q.FREE_DAILY_AI).toBe(FREE_DAILY_AI)
    expect(q.AI_REDEEM_DAILY_LIMIT).toBe(AI_REDEEM_DAILY_LIMIT)
    expect(q.FREE_REPORT_DAYS).toBe(FREE_REPORT_DAYS)
    expect(q.PRO_REPORT_DAYS).toBe(PRO_REPORT_DAYS)
  })

  it('JSON 的 _meta.generated_by 指向导出脚本（防手改后冒充真源）', () => {
    const meta = JSON.parse(read(COPY_JSON))._meta
    expect(meta.generated_by).toBe(EXPORT_MJS)
    expect(meta.source).toContain('membership.ts')
  })
})

describe('护栏 R2-B · revoked_claims 黑名单齐全（对外文案的对账依据）', () => {
  const REVOKED = [
    '个性化完整膳食计划',
    '长期规划',
    '宏量营养素深度分析',
    '完善资料可再领拍照次数',
    '完善资料再送拍照次数',
  ]

  it('5 条已撤销声称全部登记', () => {
    const texts = loadCopy()._meta.revoked_claims.map((x) => x.text)
    for (const r of REVOKED) expect(texts, `缺少 ${r}`).toContain(r)
  })

  it('每条都带删除日期与依据（不许是空壳黑名单）', () => {
    for (const item of loadCopy()._meta.revoked_claims) {
      expect(item.removed_at, `${item.text} 缺删除日期`).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(item.reason.length, `${item.text} 依据过短`).toBeGreaterThan(10)
    }
  })

  it('真源 membership.ts 的注释确实记载了这些删除（黑名单不是凭空造的）', () => {
    const src = read('packages/shared/src/content/membership.ts')
    expect(src).toContain('完善资料再送拍照次数')
    expect(src).toContain('宏量营养素深度分析')
    expect(src).toContain('grantHoney')
  })
})

describe('护栏 R2-C · 三份 ASC 文档的文案载体零违规（TS 侧独立扫描）', () => {
  it('三份文档都存在', () => {
    for (const d of DOCS) expect(exists(d), `缺少 ${d}`).toBe(true)
  })

  it('确实扫到了商店文案载体（否则「零违规」是假绿）', () => {
    const blocks = DOCS.flatMap((d) => storeCopyBlocks(read(d)))
    expect(blocks.length, '一个文案载体都没扫到，抽取规则失效').toBeGreaterThanOrEqual(2)
    // 两段主文案必须都在被扫之列：内容锚点，不依赖任何外部输出
    expect(
      blocks.some((t) => t.includes('【Pro 会员解锁】')),
      '没扫到「描述」载体（章节标题里没有「描述」二字？）',
    ).toBe(true)
    expect(
      blocks.some((t) => t.includes('扫条码永久不限次')),
      '没扫到「推广文本」载体（章节标题里没有「推广文本」？）',
    ).toBe(true)
  })

  it('非商店文案章节确实被排除（登记口径不是「什么都不扫」）', () => {
    const md0 = read(DOCS[0])
    const md1 = read(DOCS[1])
    const scanned = new Set(DOCS.flatMap((d) => storeCopyBlocks(read(d))))
    // 审核备注块：给审核员的登录指引，含「月/年订阅」这类会被定价正则误伤的正常表述
    const reviewNote = bareBlocks(md1)
      .filter((b) => NON_COPY_SECTIONS.test(b.title))
      .map((b) => b.text)
    expect(reviewNote.length, '没找到 App Review Information 备注块，自检口径失效').toBeGreaterThan(0)
    for (const t of reviewNote) expect(scanned.has(t), '审核备注被当成商店文案了').toBe(false)
    // 渲染策略块：viewport 换算，含 `/月` 之类会被正则误伤
    const renderNote = bareBlocks(md0).filter((b) => NON_COPY_SECTIONS.test(b.title))
    expect(renderNote.length, '没找到创意素材渲染块，自检口径失效').toBeGreaterThan(0)
    for (const b of renderNote) expect(scanned.has(b.text), '渲染策略被当成商店文案了').toBe(false)
  })

  it('载体零已撤销声称（含代码块与 IAP 描述）', () => {
    const revoked = loadCopy()._meta.revoked_claims.map((x) => x.text)
    for (const d of DOCS) {
      const md = read(d)
      const carriers: string[] = [
        ...storeCopyBlocks(md),
        ...iapDescriptions(md).map((x) => `${x.display ?? ''} ${x.desc}`),
      ]
      expect(carriers.length, `${d} 一个载体都没抽到`).toBeGreaterThan(0)
      for (const text of carriers) {
        for (const r of revoked) {
          expect(text.includes(r), `${d} 的文案载体含已撤销声称「${r}」`).toBe(false)
        }
      }
    }
  })

  it('载体零 ¥ 金额 / 零订阅单位价 / 零促销话术', () => {
    for (const d of DOCS) {
      const md = read(d)
      const carriers: string[] = [...storeCopyBlocks(md), ...iapDescriptions(md).map((x) => x.desc)]
      for (const text of carriers) {
        expect(PRICING.test(text), `${d} 的文案载体含定价信息：${text}`).toBe(false)
        expect(DISCOUNT.test(text), `${d} 的文案载体含促销话术：${text}`).toBe(false)
      }
    }
  })

  it('描述代码块里每条「· 」权益行都能逐字溯源真源', () => {
    const copy = loadCopy()
    const truth = new Set([...copy.free_items, ...copy.pro_items])
    let lines = 0
    for (const d of DOCS) {
      for (const text of storeCopyBlocks(read(d))) {
        for (const ln of text.split('\n')) {
          if (!ln.startsWith('· ')) continue
          lines++
          expect(truth.has(ln.slice(2).trim()), `${d} 无法溯源：${ln}`).toBe(true)
        }
      }
    }
    // 自检：真的扫到了东西，否则「零违规」是假绿
    expect(lines, '没扫到任何权益行，抽取规则失效').toBeGreaterThan(10)
  })

  it('Pro 真源条目全量出现在填报包描述里（不许少卖也不许多卖）', () => {
    const copy = loadCopy()
    const desc = storeCopyBlocks(read(DOCS[0])).find((t) => t.includes('【Pro 会员解锁】'))
    expect(desc, '填报包缺「描述」代码块').toBeTruthy()
    for (const item of copy.pro_items) {
      expect(desc!.includes(`· ${item}`), `描述缺 Pro 真源条目：${item}`).toBe(true)
    }
  })

  it('文案数字与配额常量一致（3 次/日、报告 7→30 天）', () => {
    const desc = storeCopyBlocks(read(DOCS[0])).find((t) => t.includes('【Pro 会员解锁】'))
    expect(desc, '填报包缺「描述」代码块').toBeTruthy()
    expect(desc!).toContain(`每日 ${FREE_DAILY_AI} 次免费 AI 拍照识别`)
    expect(desc!).toContain(`饮食报告看近 ${FREE_REPORT_DAYS} 天`)
    expect(desc!).toContain(`饮食报告扩展到 ${PRO_REPORT_DAYS} 天`)
    // 反向：真源数字不许被手写覆盖（把 3 改成 5 就必须红）
    const stale = [...desc!.matchAll(/每日 (\d+) 次/g)].map((m) => Number(m[1]))
    for (const n of stale) expect(n, `描述出现真源外的每日次数 ${n}`).toBe(FREE_DAILY_AI)
  })
})

describe('护栏 R2-D · IAP 商品描述四份载体逐字收敛', () => {
  it('三份文档抽出的 IAP 描述彼此一致（不再各写各的）', () => {
    const byPid = new Map<string, { doc: string; desc: string }[]>()
    for (const d of DOCS) {
      for (const x of iapDescriptions(read(d))) {
        byPid.set(x.pid, [...(byPid.get(x.pid) ?? []), { doc: d, desc: x.desc }])
      }
    }
    for (const { pid } of TIERS) {
      const hits = byPid.get(pid) ?? []
      expect(hits.length, `${pid} 未在任何文档里找到描述载体`).toBeGreaterThan(0)
      for (const h of hits) {
        expect(h.desc, `${h.doc} 的 ${pid} 描述与 ${hits[0].doc} 不一致`).toBe(hits[0].desc)
      }
    }
  })

  it('显示名含真源档位名（终身档允许「终身会员」这一等价叫法）', () => {
    const names = loadCopy().products.map((p) => p.name)
    for (const d of DOCS) {
      for (const x of iapDescriptions(read(d))) {
        if (!x.display) continue
        const ok =
          names.some((n) => x.display!.includes(n)) || /终身会员|终身买断/.test(x.display)
        expect(ok, `${d} 显示名「${x.display}」与真源档位名 ${names} 对不上`).toBe(true)
      }
    }
  })
})

describe('护栏 R2-E · python 对账脚本自身健康（防脚本被改弱 / 校验没跑）', () => {
  it('--json exit 0 且 ok=true', () => {
    const out = execFileSync('python', [CHECK_PY, '--json'], {
      cwd: new URL('../', import.meta.url),
      encoding: 'utf8',
    })
    const res = JSON.parse(out) as { ok: boolean; bad: number; checks: unknown[] }
    expect(res.bad, `python 侧报红 ${res.bad} 项：${out.slice(0, 600)}`).toBe(0)
    expect(res.ok).toBe(true)
    expect(res.checks.length).toBeGreaterThan(10)
  })

  it('每类校验都留下 ok 记录（「跑了且通过」≠「根本没跑」）', () => {
    const out = execFileSync('python', [CHECK_PY, '--json'], {
      cwd: new URL('../', import.meta.url),
      encoding: 'utf8',
    })
    const res = JSON.parse(out) as { checks: { group: string; ok: boolean }[] }
    const groups = new Set(res.checks.map((c) => c.group))
    for (const g of [
      '字数上限',
      '真源挑选',
      '3.1.2 六要素',
      '法务 URL',
      '已撤销声称',
      '零定价',
      '真源溯源',
      '数字对账',
      '文档同步',
      '载体完整性',
    ]) {
      expect(groups.has(g), `python 侧没有跑「${g}」这类校验`).toBe(true)
      expect(
        res.checks.some((c) => c.group === g && c.ok),
        `「${g}」没有任何通过记录（全绿时也应留 ok 条，否则无法区分未执行）`,
      ).toBe(true)
    }
  })

  it('脚本对账的文档清单覆盖三份（少一份就多一份会漂的副本）', () => {
    const py = read(CHECK_PY)
    for (const d of DOCS) {
      expect(py.includes(d.split('/').pop()!), `DOC_MDS 未登记 ${d}`).toBe(true)
    }
  })

  it('脚本里不再有硬编码的 FIELDS 文案副本（定稿必须组装而来）', () => {
    const py = read(CHECK_PY)
    expect(/^FIELDS\s*=/m.test(py), '脚本又出现写死的 FIELDS 副本').toBe(false)
    expect(py).toContain('def build_fields(')
    // 组装依据必须来自真源 JSON，而不是脚本内的第二份权益清单
    expect(py).toContain('membership-copy.json')
    expect(/FREE_PICKS\s*=\s*\(/.test(py)).toBe(true)
    expect(/IAP_PICKS\s*=\s*\(/.test(py)).toBe(true)
  })

  it('禁用词正则未被改弱（¥/￥、元每月、促销话术、已撤销声称对账都在）', () => {
    const py = read(CHECK_PY)
    expect(py).toContain('PRICING = re.compile')
    expect(py).toContain('[¥￥]')
    expect(py).toContain('DISCOUNT = re.compile')
    for (const w of ['最划算', '更划算', '优惠', '限时']) {
      expect(py.includes(w), `DISCOUNT 丢了「${w}」`).toBe(true)
    }
    expect(py).toContain('revoked_claims')
    expect(py).toContain('def check_doc_sync')
    expect(py).toContain('def check_copy_carriers')
  })

  it('🔴 三份文档不得声称脚本不具备的能力（12-22 真实踩坑：横幅写「会对三份文档做全文扫描」，而全文扫描已被移除）', () => {
    // 背景：check_doc_fulltext 于 12-22 写入又移除 —— 全文扫会把合法叙述判红（实测 9 条全是误报：
    // 变更说明解释删因、警示 404 死链、ASC 表单字段名、记录代码字段 highlight）。
    // 但我**忘了同步三份文档的横幅**，它们仍在承诺「会对本文档做全文扫描（零白名单）」。
    // 后果有两层：① 文档承诺了代码没有的能力（本身即不实陈述）；② 读者以为有兜底，
    // 于是敢在横幅里逐字复述被禁短语 —— 而复述恰恰不会被抓红，成了永久的促销话术副本。
    // 修法：凡提到「全文扫描」的行必须处于否定语境（说明它不存在），否则报红。
    const NEGATED = /不做|不扫|没有|不属|撤掉|移除|试过又撤|勿高估|不含/
    for (const doc of DOCS) {
      const lines = read(doc).split('\n')
      lines.forEach((line, i) => {
        if (!line.includes('全文扫描')) return
        expect(
          NEGATED.test(line),
          `${doc}:${i + 1} 声称脚本会做「全文扫描」，但 check_doc_fulltext 已于 12-22 移除。` +
            `文档不得承诺代码不具备的能力（且会诱使读者在横幅里复述被禁短语）。\n  → ${line.trim().slice(0, 160)}`,
        ).toBe(true)
      })
    }
  })

  it('🔴 被撤销声称与促销话术在三份文档里**零逐字复述**（全文扫描已移除，故必须靠本断言兜住）', () => {
    // 没有全文扫描兜底 → 复述不会被自动抓红 → 只能显式钉住。
    // 只查 revoked_claims 原文 + 已删除的价格/折扣短语，**不查叙述语境**
    // （解释「为什么删」是合法的，见上一条的教训）。
    const copy = loadCopy()
    // 12-22 从三份文档里删掉的促销原话（写进 ASC 元数据的那句）
    const BANNED_VERBATIM = ['约 ¥10.7', '按年更划算', '按年订阅更划算', '10.7/月']
    for (const doc of DOCS) {
      const text = read(doc)
      for (const item of copy._meta.revoked_claims) {
        expect(
          text.includes(item.text),
          `${doc} 逐字复述了已撤销声称「${item.text}」（${item.removed_at} 删）。` +
            '应指向 _meta.revoked_claims 而非抄原文 —— 抄原文就是又一份会漂的副本。',
        ).toBe(false)
      }
      for (const p of BANNED_VERBATIM) {
        expect(text.includes(p), `${doc} 逐字复述了已删除的促销话术「${p}」`).toBe(false)
      }
    }
  })

  it('描述组装保留 3.1.2 订阅披露六要素（删价格不等于删披露）', () => {
    const py = read(CHECK_PY)
    // 🔴 必须锚定 REVIEW_ESSENTIALS 那一行本身：只 `py.includes(token)` 的话，
    //    token 出现在别处（如 DESC_RESTORE 的正文）也会通过 —— 把六要素清单
    //    删到只剩两项，断言依旧全绿（红验证 V10b 抓出的漏）。
    const line = py
      .split('\n')
      .find((l) => l.startsWith('REVIEW_ESSENTIALS'))
    expect(line, '脚本丢了 REVIEW_ESSENTIALS 常量').toBeTruthy()
    for (const token of ['自动续订', '恢复购买', '管理或取消', '24 小时', '隐私政策', '用户协议']) {
      expect(line!.includes(token), `REVIEW_ESSENTIALS 丢了必备要素「${token}」`).toBe(true)
    }
    // 组装侧也必须真的写出这些披露（恢复购买按钮 / 24 小时续订 / 取消路径）
    expect(py).toContain('恢复购买')
    expect(py).toContain('24 小时内自动续订')
    expect(py).toContain('管理或取消自动续订')
  })
})
