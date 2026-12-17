import { useEffect, useMemo, useRef, useState } from 'react'
import { deleteMeal, deleteRecipe, getHoneyBalance, getProfile, listMealsByDate, listRecentMeals, listRecipes, saveRecipe } from '../lib/api'
import { OutboxPhotoError, readOutbox, saveMealsOrKeep } from '../lib/outboxQueue'
import { compressImage, identifyPackagedFood, parseFoodFromText, recognizeFoodFromImage } from '../lib/ai'
import { lookupBarcode } from '../lib/off'
import {
  categoryOf,
  FOOD_CATEGORIES,
  FOOD_SORTS,
  foodInsight,
  FOODS,
  listFoods,
  lookupFood,
  satiety,
  type FoodItem,
  type FoodSort,
} from '../lib/foods'
import { analyzeProfile, LEVEL_LABELS, levelOfScore, summarizeEntries } from '../lib/foodInsight'
import { fmtNum, roundTo } from '../lib/numfmt'
import { applyPersonalDefault, applyRememberedPortion, foodItemFromPersonal, matchPersonalText, personalFoodsFromRecipes, preferPersonalSearch, rememberedGrams, REMEMBERED_PORTION_NOTE, type PortionHistoryRow } from '@dbee/shared'
import { quotaExhaustedReason, photoInviteOrPayReason, AI_REDEEM_DAILY_LIMIT, MANUAL_LOG_FREE_HINT } from '../lib/entitlement'
import { HONEY_PRICE } from '../lib/invite'
import {
  photoLadderHint,
  isDuplicatePhoto,
  summarizePhoto,
  FREE_DAILY_AI,
  type PhotoSummary,
} from '../lib/photoGuard'
import { getTodayPhotoCount, getPhotoQuota } from '../lib/api'
import { dismissUpsell, markUpsellShown, shouldShowUpsell } from '../lib/upsell'
import { takePhoto, primeCamera } from '../lib/capture'
import { isNative } from '../lib/platform'
import {
  FOOD_KEYWORD_RULE,
  GRAMS_LIMIT,
  MEAL_HINT_RULE,
  MEAL_TEXT_RULE,
  RECIPE_NAME_RULE,
} from '../lib/validate'
import { FoodTagList } from '../components/FoodTags'
import { Scanner } from '../components/Scanner'
import { AiConsent } from '../components/AiConsent'
import { AiLabel } from '../components/AiLabel'
import { useModalA11y } from '../components/useModalA11y'
import { grantAiConsent, hasAiConsent } from '../lib/aiConsent'
import type { Profile } from '../types'
import { usePlan } from '../state/plan'
import { MEAL_LABELS, MEAL_ORDER } from '../types'
import type { DetectedFood, MealEntry, MealType, Recipe, RecordSource } from '../types'
import { errText } from '../lib/errmsg'

interface DraftItem {
  key: string
  food_name: string
  quantity_text: string
  grams: number
  /** 创建时的份量，用于判断用户是否改过（改过则原份量描述失效） */
  origGrams: number
  kcalPerG: number
  pPerG: number
  cPerG: number
  fPerG: number
  /** 钠 mg/100g */
  naPerG: number
  /** 膳食纤维 g/100g */
  fbPerG: number
  /** 添加糖 g/100g */
  asPerG: number
  source: RecordSource
  note?: string
  health_score?: number
  /** AI 识别给的置信度 0–100（包装识别有，餐盘识别无） */
  confidence?: number
}

/** 最近吃过：从历史记录聚合出的「一键复记」项 */
interface RecentFood {
  name: string
  grams: number
  count: number
  lastEaten: string
}

type Mode = 'photo' | 'text' | 'barcode' | 'manual'

interface LogSheetProps {
  logDate: string
  initialMeal: MealType
  onClose: () => void
  onSaved: () => void
  /** 今日剩余热量下这一餐的建议额度，仅作提示 */
  budget?: number | null
  budgetText?: string
  /** 打开蜜糖积分中心（额度用尽、有积分时的兑换引导入口） */
  onOpenInviteCenter?: () => void
  /** 仅供本地预览/商店截图：预置一次「AI 拍照识别」的结果，免于真调相机与模型。
   *  默认不传，正式运行行为不变。晚饭草稿也走这里，来源用 seedSource。 */
  seed?: DetectedFood[]
  /** 晚饭草稿用 manual，避免被标成 AI 估算；商店预览保持默认 photo */
  seedSource?: RecordSource
}

let keySeq = 0
const nextKey = () => `d${++keySeq}`

/**
 * 拍照额度缓存有效期。
 * 只用于「明确有额度时跳过一次网络预检」，绝不用于拦截；真闸门是
 * handleFile 里的 claimAiQuota()（服务端原子占用，跨设备一致）。
 */
const QUOTA_CACHE_TTL_MS = 60_000

function toDraft(d: DetectedFood, source: RecordSource): DraftItem {
  const g = Math.max(d.grams, 1)
  const conf = (d as DetectedFood & { confidence?: number }).confidence
  return {
    key: nextKey(),
    food_name: d.food_name,
    quantity_text: d.quantity_text,
    grams: g,
    origGrams: g,
    kcalPerG: d.calories / g,
    pPerG: d.protein_g / g,
    cPerG: d.carb_g / g,
    fPerG: d.fat_g / g,
    naPerG: (d.sodium_mg ?? 0) / g,
    fbPerG: (d.fiber_g ?? 0) / g,
    asPerG: (d.added_sugar_g ?? 0) / g,
    source,
    note: d.note,
    health_score: d.health_score,
    confidence: typeof conf === 'number' && Number.isFinite(conf) ? Math.round(conf) : undefined,
  }
}

function catalogDraft(f: FoodItem, history: readonly PortionHistoryRow[]): DraftItem {
  const remembered = rememberedGrams(f.name, history, f.portionG)
  const draft = fromFood(f, remembered.grams)
  if (remembered.applied) draft.note = REMEMBERED_PORTION_NOTE
  return draft
}

function fromFood(f: FoodItem, grams?: number): DraftItem {
  const g = grams ?? f.portionG
  return {
    key: nextKey(),
    food_name: f.name,
    quantity_text: `${g} 克`,
    grams: g,
    origGrams: g,
    kcalPerG: f.kcal / 100,
    pPerG: f.protein / 100,
    cPerG: f.carb / 100,
    fPerG: f.fat / 100,
    naPerG: (f.sodium ?? 0) / 100,
    fbPerG: (f.fiber ?? 0) / 100,
    asPerG: (f.addedSugar ?? 0) / 100,
    source: 'manual',
  }
}

/** 从历史记录聚合「最近吃过」：按食物名去重，取最近一次份量，按频次排序 */
function aggregateRecent(list: { food_name: string; grams: number | null; created_at?: string }[]): RecentFood[] {
  const map = new Map<string, RecentFood>()
  for (const m of list) {
    const name = (m.food_name || '').trim()
    if (!name) continue
    const prev = map.get(name)
    if (prev) {
      prev.count += 1
      if ((m.created_at ?? '') > prev.lastEaten) {
        prev.lastEaten = m.created_at ?? ''
        if (m.grams) prev.grams = m.grams
      }
    } else {
      map.set(name, {
        name,
        grams: m.grams ?? 100,
        count: 1,
        lastEaten: m.created_at ?? '',
      })
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.count - a.count || (b.lastEaten > a.lastEaten ? 1 : -1))
    .slice(0, 12)
}

/** 份量快捷档：按当前克数给出「半份 / 整份 / 双份」三个常见档位 */
function portionPresets(it: DraftItem): { label: string; grams: number }[] {
  const base = it.origGrams || it.grams || 100
  return [
    { label: '半份', grams: Math.max(1, Math.round(base / 2)) },
    { label: '整份', grams: base },
    { label: '双份', grams: base * 2 },
  ]
}

/**
 * 该条目是否由 AI 生成/合成（《人工智能生成合成内容标识办法》第四条判定）。
 * photo/text 全量走大模型；barcode 里只有「AI 读包装营养表」带 confidence，
 * 纯扫码命中商品库的数据不是 AI 生成，不标识。
 */
function isAiDraft(it: DraftItem): boolean {
  return it.source === 'photo' || it.source === 'text' || (it.source === 'barcode' && it.confidence !== undefined)
}

/** AI 估算的偏差提示：让用户知道这数字是「约数」，可一键修正 */
function estimateHint(it: DraftItem): string {
  // 有置信度的（包装识别）优先用置信度，没有的（餐盘识别）给统一口径
  if (it.confidence !== undefined) {
    if (it.confidence >= 80) return '营养表识别较可靠'
    if (it.confidence >= 60) return '营养表可能不够清晰，请核对'
    return '营养表识别置信度低，建议手动核对'
  }
  return 'AI 估算，份量请按实际核对'
}

/** 由 Open Food Facts 的「每 100g」数据构造待记录项 */
function fromPackaged(
  name: string,
  grams: number,
  per100g: { kcal: number; protein: number; carb: number; fat: number; sodium?: number; fiber?: number; sugar?: number },
  quantityText: string,
  note: string,
): DraftItem {
  const g = Math.max(grams, 1)
  return {
    key: nextKey(),
    food_name: name,
    quantity_text: quantityText,
    grams: g,
    origGrams: g,
    kcalPerG: per100g.kcal / 100,
    pPerG: per100g.protein / 100,
    cPerG: per100g.carb / 100,
    fPerG: per100g.fat / 100,
    naPerG: (per100g.sodium ?? 0) / 100,
    fbPerG: (per100g.fiber ?? 0) / 100,
    asPerG: (per100g.sugar ?? 0) / 100,
    source: 'barcode',
    note,
  }
}

/* 🔴 这里的值会写进数据库，所以是「计算层」而非「展示层」：
   用 roundTo 而不是 Math.round(x * 10) / 10 —— 后者在大数时乘法溢出精度
   （1e21 → 999999999999999900000），且 NaN 会原样写库。
   克数类营养素保留 2 位小数，与 AI 识别 / 条码 / 食物库换算同一口径；
   热量与钠（mg）按惯例取整。 */
const calc = (it: DraftItem) => ({
  kcal: roundTo(it.kcalPerG * it.grams, 0),
  p: roundTo(it.pPerG * it.grams, 2),
  c: roundTo(it.cPerG * it.grams, 2),
  f: roundTo(it.fPerG * it.grams, 2),
  na: roundTo(it.naPerG * it.grams, 0),
  fb: roundTo(it.fbPerG * it.grams, 2),
  as: roundTo(it.asPerG * it.grams, 2),
})

/** 从自定义食谱的一餐构造待记录项（营养已是实际摄入量，回算每克值） */
function fromRecipeItem(it: Recipe['items'][number]): DraftItem {
  const g = Math.max(Number(it.grams) || 1, 1)
  return {
    key: nextKey(),
    food_name: it.food_name,
    quantity_text: it.quantity_text || `${g} 克`,
    grams: g,
    origGrams: g,
    kcalPerG: (Number(it.calories) || 0) / g,
    pPerG: (Number(it.protein_g) || 0) / g,
    cPerG: (Number(it.carb_g) || 0) / g,
    fPerG: (Number(it.fat_g) || 0) / g,
    naPerG: (Number(it.sodium_mg) || 0) / g,
    fbPerG: (Number(it.fiber_g) || 0) / g,
    asPerG: (Number(it.added_sugar_g) || 0) / g,
    source: 'manual',
  }
}

/** 待记录项的风险 / 益处画像（每克值换算回每 100g 后交给规则引擎） */
const draftInsight = (it: DraftItem) =>
  analyzeProfile(
    {
      name: it.food_name,
      category: categoryOf(it.food_name),
      kcal: it.kcalPerG * 100,
      protein: it.pPerG * 100,
      carb: it.cPerG * 100,
      fat: it.fPerG * 100,
      sodium: it.naPerG * 100,
      fiber: it.fbPerG * 100,
      addedSugar: it.asPerG * 100,
    },
    it.health_score ?? null,
  )

/**
 * 落库时的份量文字。
 * 优先保留「1 碗」「1 包（50 克）」这类可读描述 —— 此前这里被硬写成「N 克」，
 * 把 AI 与商品库给出的份量描述整段丢掉了，记录列表里只剩一个干巴巴的克数。
 */
function portionText(it: DraftItem): string {
  const q = (it.quantity_text || '').trim()
  if (!q) return `${it.grams} 克`
  // 用户手动改过份量，原描述已经不对，改用克数避免误导
  if (it.grams !== it.origGrams) return `${it.grams} 克`
  if (/克|ml|毫升|g\b/.test(q)) return q
  return `${q}（${it.grams} 克）`
}

/**
 * 保存前的「这一餐体检」即时反馈。
 * 复用与首页「饮食体检」同一套规则引擎（summarizeEntries），纯本地、不消耗 AI。
 * 自律茄子与 Cal AI 都只在「识别」层面给数字，不给即时健康判断——这里补上。
 */
function MealCheckup({ items }: { items: DraftItem[] }) {
  const insight = useMemo(() => {
    const pseudo = items.map((it) => ({
      log_date: '',
      quantity_text: it.quantity_text ?? null,
      food_name: it.food_name,
      grams: it.grams,
      calories: calc(it).kcal,
      protein_g: calc(it).p,
      carb_g: calc(it).c,
      fat_g: calc(it).f,
      sodium_mg: calc(it).na,
      fiber_g: calc(it).fb,
      added_sugar_g: calc(it).as,
      health_score: it.health_score,
      meal_type: 'snack' as const,
      source: it.source,
    }))
    return summarizeEntries(pseudo as MealEntry[], categoryOf)
  }, [items])

  if (insight.scanned === 0) return null
  const level = insight.avgScore === null ? null : levelOfScore(insight.avgScore)
  const tone = level === 'great' || level === 'good' ? 'is-good' : level === 'ok' ? 'is-ok' : 'is-warn'

  return (
    <div className="card checkup" style={{ marginBottom: 14, padding: '14px 16px' }}>
      <div className="checkup-verdict">
        {level && insight.avgScore !== null && (
          <span className={`cu-score ${tone}`}>{insight.avgScore}</span>
        )}
        <span className="cu-main">
          {level && <span className={`cu-level ${tone}`}>{LEVEL_LABELS[level]}</span>}
          <span className="cu-text">{insight.verdict || '这一餐看起来挺均衡。'}</span>
        </span>
      </div>
      {insight.risks.length > 0 && (
        <div className="checkup-group" style={{ marginTop: 10 }}>
          <div className="cg-title risk">建议留意</div>
          {insight.risks.slice(0, 2).map((t) => (
            <div className="cg-row" key={t.key}>
              <span className="cg-label">{t.label}</span>
              <span className="cg-items">{t.items.join('、')}</span>
            </div>
          ))}
        </div>
      )}
      {insight.benefits.length > 0 && (
        <div className="checkup-group" style={{ marginTop: 8 }}>
          <div className="cg-title good">值得肯定</div>
          {insight.benefits.slice(0, 2).map((t) => (
            <div className="cg-row" key={t.key}>
              <span className="cg-label">{t.label}</span>
              <span className="cg-items">{t.items.join('、')}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function LogSheet({ logDate, initialMeal, onClose, onSaved, budget, budgetText, onOpenInviteCenter, seed, seedSource = 'photo' }: LogSheetProps) {
  const { claimAiQuota, refundAiQuota, aiRemaining, openPaywall, pro } = usePlan()
  // 弹层无障碍（焦点圈定/Escape/焦点归还）；handleClose 为函数声明已提升，可在此引用
  const { dialogRef, closeRef } = useModalA11y(handleClose)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [aiConsentOpen, setAiConsentOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('photo')
  const [meal, setMeal] = useState<MealType>(initialMeal)
  const [items, setItems] = useState<DraftItem[]>(() =>
    (seed ?? []).map((d) => toDraft(d, seedSource)),
  )
  const [busy, setBusy] = useState(false)
  // 相机正在打开：iOS 首次有系统授权弹窗 + 相机冷启动，期间必须给即时反馈并防连点，
  // 否则连点会重复 present UIImagePickerController（首次尤其容易卡住）。
  const [openingCamera, setOpeningCamera] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  // 拍照分流提示：redeem=积分兑换 / inviteOrPro=拉人+Pro / pro=直接Pro
  // degraded=配额服务不可用（fail-closed 拒绝，不是用户额度用尽，故不引导付费）
  const [quotaHint, setQuotaHint] = useState<
    { kind: 'redeem' | 'inviteOrPro' | 'pro' | 'degraded'; text: string } | null
  >(null)
  // 当日已成功拍照次数（本地计数，驱动阶梯提示）
  const [todayPhotoCount, setTodayPhotoCount] = useState(0)
  // 上一次成功识别的结果摘要（用于反复拍照判定）
  const lastPhotoSummaryRef = useRef<PhotoSummary | null>(null)
  // 拍照额度预取缓存：录入层挂载时后台拉一次，点击「拍照」时若明确有额度且新鲜，
  // 直接放行，省掉一次网络往返（原本这段 RPC 串行排在调起相机之前）。
  const quotaCacheRef = useRef<{ remaining: number; at: number } | null>(null)
  // 反复拍照提示
  const [dupHint, setDupHint] = useState<string | null>(null)
  // 覆盖确认：识别结果自动保存前，发现该餐次当天已有记录时弹确认
  const [overrideConfirm, setOverrideConfirm] = useState<{ open: boolean; count: number }>({ open: false, count: 0 })
  // 冲突横幅定位：DOM 引用 + 闪烁计数（计数变化经 key 重建横幅节点，重放高亮动画）
  const overrideBannerRef = useRef<HTMLDivElement | null>(null)
  const [overridePulse, setOverridePulse] = useState(0)
  // 保存按钮就近提示：点保存撞上冲突待决时短暂提示「请先选择覆盖或追加」
  const [saveNudge, setSaveNudge] = useState<string | null>(null)
  // 份量输入框的编辑草稿（key → 字符串）：支持清空后重新输入，失焦时 clamp 回 [min,max] 并提交。
  // 直接绑 it.grams 会让「删空」瞬间回弹旧值，用户改不动重量（「重量没实时刷新」的观感来源）。
  const [gramDraft, setGramDraft] = useState<Record<string, string>>({})

  const [text, setText] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [hint, setHint] = useState('')
  const [keyword, setKeyword] = useState('')
  const [category, setCategory] = useState<string>('全部')
  const [sort, setSort] = useState<FoodSort>('default')

  // 扫码相关：scanKey 变化会重建取景组件，用于「重新扫码」
  const [scanKey, setScanKey] = useState(0)
  const [scanMsg, setScanMsg] = useState<{ kind: 'ok' | 'info' | 'err'; text: string } | null>(null)
  const [missCode, setMissCode] = useState('')

  // 转化钩子：免费用户用完第 3 次拍照后轻提示升级（每周最多 1 次、可永久关闭）
  const [upsellVisible, setUpsellVisible] = useState(false)

  // 最近吃过：进入「食物库」页时拉一次历史，聚合出「一键复记」项
  const [recentFoods, setRecentFoods] = useState<RecentFood[]>([])
  const portionHistoryRef = useRef<PortionHistoryRow[]>([])
  const [eatenNames, setEatenNames] = useState<string[]>([])

  // 我的食谱：进入「食物库」页时拉一次，展示自定义食谱模板
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const recipesRef = useRef<Recipe[]>([])
  const recipesReadyRef = useRef(false)
  const recipesLoadRef = useRef<Promise<Recipe[]> | null>(null)
  const [saveRecipeOpen, setSaveRecipeOpen] = useState(false)
  const [recipeName, setRecipeName] = useState('')
  const [savingRecipe, setSavingRecipe] = useState(false)

  // 挂载时读 profile 与当日已成功拍照次数
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const p = await getProfile()
        if (alive) setProfile(p)
      } catch {
        // ignore
      }
      const n = await getTodayPhotoCount()
      if (alive) setTodayPhotoCount(n)
    })()
    // iOS 首次拍照提速：把「额度预检」与「原生相机插件冷启动」移出点击路径。
    // 两者都 fire-and-forget，不阻塞弹层渲染；失败静默，点击时原路径兜底。
    // Pro 无限次，无需预取额度；免费用户才预取，省掉一次无用 RPC。
    if (!pro) {
      void getPhotoQuota().then((q) => {
        if (alive) quotaCacheRef.current = { remaining: q.totalRemaining, at: Date.now() }
      }).catch(() => {
        // 预取失败：checkPhotoQuota 会照常查网络，额度正确性不受影响
      })
    }
    void primeCamera()
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const [list, box] = await Promise.all([
          listRecentMeals(30, 200),
          readOutbox().catch(() => []),
        ])
        if (!alive) return
        const pending = box.flatMap((item) => (
          item.kind === 'meal' ? [{ food_name: item.foodName, grams: item.grams }] : []
        ))
        portionHistoryRef.current = [
          ...pending,
          ...list.map((m) => ({ food_name: m.food_name, grams: m.grams })),
        ]
        setRecentFoods(aggregateRecent(list))
        setEatenNames(Array.from(new Set(list.map((m) => (m.food_name || '').trim()).filter(Boolean))))
      } catch {
        // 拉不到历史不阻塞，静默降级为无「最近吃过」条
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    recipesRef.current = recipes
  }, [recipes])

  function ensureRecipes(): Promise<Recipe[]> {
    if (recipesReadyRef.current) return Promise.resolve(recipesRef.current)
    if (!recipesLoadRef.current) {
      recipesLoadRef.current = listRecipes()
        .then((list) => {
          recipesRef.current = list
          setRecipes(list)
          return list
        })
        .catch(() => recipesRef.current)
        .finally(() => {
          recipesReadyRef.current = true
        })
    }
    return recipesLoadRef.current
  }

  useEffect(() => {
    void ensureRecipes()
  }, [])

  const totals = useMemo(
    () =>
      items.reduce(
        (acc, it) => {
          const v = calc(it)
          acc.kcal += v.kcal
          acc.p += v.p
          acc.c += v.c
          acc.f += v.f
          return acc
        },
        { kcal: 0, p: 0, c: 0, f: 0 },
      ),
    [items],
  )

  const eatenSet = useMemo(() => new Set(eatenNames), [eatenNames])
  const manualList = useMemo(() => {
    const base = keyword.trim() ? FOODS : listFoods(category, sort, 60)
    const personal = personalFoodsFromRecipes(recipes).map(foodItemFromPersonal) as FoodItem[]
    return preferPersonalSearch(keyword, personal, base, 60, eatenNames)
  }, [keyword, category, sort, recipes, eatenNames])

  /**
   * 「AI 拍照识别」专用闸门：占用的是「识别」额度，不是「拍照」额度。
   * 计次口径：识别成功（照片里识别出食物并展示结果）才算一次；识别失败（模糊/非食物/报错）
   * 由 handleFile 的 catch 退还，拍照但没识别不算。文字解析、包装识别、条码、手动录入不计。
   */

  /**
   * 只读额度预检（点击「拍照」按钮时先调）：额度用完 → 提示兑换/Pro 并返回 false，
   * 调用方应直接中止（不调相机/选图），避免用户拍完照才被拦（白拍一次）。
   */
  async function checkPhotoQuota(): Promise<boolean> {
    if (pro) return true
    setQuotaHint(null)
    setDupHint(null)

    // 🔴 缓存只用于「明确有额度」时的快速放行；额度为 0、缓存缺失或过期一律仍走网络
    //    确认。绝不用过期缓存拦截拍照（白拍一张比多等一次 RPC 严重得多）。
    //    真闸门始终是 handleFile 里的 claimAiQuota()：服务端原子占用，跨设备一致。
    const cached = quotaCacheRef.current
    if (cached && cached.remaining > 0 && Date.now() - cached.at < QUOTA_CACHE_TTL_MS) {
      return true
    }

    const quota = await getPhotoQuota().catch(() => null)
    if (quota) quotaCacheRef.current = { remaining: quota.totalRemaining, at: Date.now() }
    const totalRemaining = quota ? quota.totalRemaining : (aiRemaining ?? FREE_DAILY_AI)
    if (totalRemaining > 0) return true

    // 确实没有额度了，才按阶梯引导「兑换」或「升级 Pro」
    const bal = await getHoneyBalance().catch(() => null)
    const balance = bal ? bal.balance : 0
    const ladder = photoLadderHint(todayPhotoCount, balance)
    if (ladder.kind === 'redeem') {
      setQuotaHint({
        kind: 'redeem',
        text: `今日 ${FREE_DAILY_AI} 次免费识别已用完，可用 ${HONEY_PRICE.ai1Scan} 积分兑 1 次（每日最多兑 ${AI_REDEEM_DAILY_LIMIT} 次），你还有 ${balance} 积分。`,
      })
    } else if (ladder.kind === 'inviteOrPro') {
      setQuotaHint({
        kind: 'inviteOrPro',
        text: photoInviteOrPayReason(),
      })
    } else {
      setQuotaHint({ kind: 'pro', text: quotaExhaustedReason() })
    }
    return false
  }

  /**
   * 原子占用一次识别额度（consume_photo_quota 先扣当天免费次数，再扣积分兑换次数）。
   * 额度已由 checkPhotoQuota 预检，这里只做占用；仍兜底处理并发下额度被抢空的情况。
   *
   * 🔴 区分两种拒绝（P0-2 fail-closed 配套）：
   *   · degraded=true：配额 RPC 不可用，属基础设施故障。此时**不弹付费墙**——
   *     把服务不可用说成「你该付费了」既误导用户，也会在故障期造成投诉。
   *     改为如实提示稍后重试，且不消耗额度（服务端 fail-closed，本来就没扣）。
   *   · degraded=false：今日额度确实用尽，按原逻辑引导升级 Pro。
   */
  async function guardAiQuota(): Promise<{ ok: boolean; remaining: number | null }> {
    const q = await claimAiQuota()
    if (!q.allowed) {
      if (q.degraded) {
        setQuotaHint({
          kind: 'degraded',
          text: '识别服务暂时不可用（额度校验失败）。本次未消耗额度，请稍后重试；若持续如此请联系客服。',
        })
        return { ok: false, remaining: null }
      }
      setQuotaHint({ kind: 'pro', text: quotaExhaustedReason() })
      openPaywall(quotaExhaustedReason())
      return { ok: false, remaining: null }
    }
    return { ok: true, remaining: q.remaining }
  }

  async function handleFile(file: File) {
    setError('')
    setBusy(true)
    let claimed = false
    try {
      const guard = await guardAiQuota()
      if (!guard.ok) return
      claimed = true
      // 用服务端原子占用返回的权威剩余额度刷新缓存：连拍时下一次也无需再查网络，
      // 且避免「刚用完额度但缓存仍显示有」造成白拍。
      quotaCacheRef.current = guard.remaining == null
        ? null
        : { remaining: guard.remaining, at: Date.now() }
      const dataUrl = await compressImage(file)
      setPreview(dataUrl)
      const res = await recognizeFoodFromImage(dataUrl, hint.trim() || undefined)
      const drafts = res.map((d) => toDraft(d, 'photo'))
      const summary = summarizePhoto(drafts)

      // 反复拍照判定：与上一次成功识别结果比对，基本一致则提示并退还本次额度
      if (lastPhotoSummaryRef.current && isDuplicatePhoto(lastPhotoSummaryRef.current, summary)) {
        await refundAiQuota()
        setDupHint('识别结果与上一次几乎一致，疑似重复拍照。本次额度已退还，如需保留请继续，否则请更换照片。')
        return
      }

      lastPhotoSummaryRef.current = summary
      const personal = personalFoodsFromRecipes(await ensureRecipes())
      const personalized = res.map((d) => applyRememberedPortion(applyPersonalDefault(d, personal).item, portionHistoryRef.current).item)
      const saving = personalized.map((d) => toDraft(d, 'photo'))
      // 识别成功 → 自动保存到当前餐次（若该餐次已有记录则弹覆盖确认），解决「保存按钮靠下漏点」问题
      void getTodayPhotoCount().then((n) => setTodayPhotoCount(n))
      void autoSaveRecognized(saving)

      // 转化钩子：免费用户本次拍照后用尽额度 → 轻提示升级（克制：每周 1 次 + 可永久关闭）
      void (async () => {
        const show = await shouldShowUpsell(pro, guard.remaining)
        if (show) {
          await markUpsellShown()
          setUpsellVisible(true)
        }
      })()
    } catch (e) {
      if (claimed) await refundAiQuota()
      setError(errText(e, '识别失败，请重试'))
    } finally {
      setBusy(false)
    }
  }

  // 拍餐盘照片：先预检 AI 同意 + 识别额度（用完直接提示兑换/Pro，不调相机），有额度才调相机/选图。
  // 原生走 @capacitor/camera（绕开华为 WebView 对 <input capture> 的兼容问题），web 走 pickWithInput。
  async function handlePickMealPhoto() {
    if (openingCamera) return
    setError('')
    setOpeningCamera(true)
    try {
      if (!hasAiConsent(profile)) {
        setAiConsentOpen(true)
        return
      }
      if (!(await checkPhotoQuota())) return
      const f = await takePhoto({ preferCamera: true })
      if (f) void handleFile(f)
    } finally {
      setOpeningCamera(false)
    }
  }

  async function handleTextParse() {
    if (!text.trim()) return
    setError('')
    setBusy(true)
    try {
      // 文字描述解析不计入拍照额度（只有 AI 拍照识别才消耗次数）
      const personal = personalFoodsFromRecipes(await ensureRecipes())
      const remembered = matchPersonalText(text.trim(), personal)
      if (remembered) {
        setItems((prev) => [...prev, fromRecipeItem(remembered)])
        setText('')
        return
      }
      const res = await parseFoodFromText(text.trim())
      const personalized = res.map((d) => applyRememberedPortion(applyPersonalDefault(d, personal).item, portionHistoryRef.current).item)
      setItems((prev) => [...prev, ...personalized.map((d) => toDraft(d, 'text'))])
      setText('')
    } catch (e) {
      setError(errText(e, '解析失败，请重试'))
    } finally {
      setBusy(false)
    }
  }

  /** 扫到条码 → 查 Open Food Facts；查不到就把条码留住，引导走拍包装的兜底 */
  async function handleBarcode(code: string) {
    setError('')
    setScanMsg(null)
    setMissCode('')
    setBusy(true)
    try {
      const res = await lookupBarcode(code)
      if (res.status === 'found') {
        const p = res.product
        const label = p.brand ? `${p.brand} ${p.name}` : p.name
        setItems((prev) => [
          ...prev,
          fromPackaged(
            label,
            p.servingG,
            p.per100g,
            p.servingLabel,
            `条码识别 · 每 100g ${p.per100g.kcal} kcal`,
          ),
        ])
        setScanMsg({
          kind: 'ok',
          text: `已加入「${label}」，按每 100g ${p.per100g.kcal} kcal 折算，可在下方调整份量。`,
        })
      } else if (res.status === 'not_found') {
        setMissCode(code)
        setScanMsg({
          kind: 'info',
          text: `商品库里没有条码 ${code}（国产食品覆盖较少，属正常）。可以拍一张包装正面，我读营养表。`,
        })
      } else {
        setMissCode(code)
        setScanMsg({ kind: 'err', text: `${res.message}。可以拍包装照片让我直接读营养表。` })
      }
    } catch (e) {
      setError(errText(e, '查询商品库失败'))
    } finally {
      setBusy(false)
    }
  }

  /** 兜底：拍包装正面照片，交给视觉模型读营养表 */
  async function handlePackagePhoto(file: File) {
    if (!hasAiConsent(profile)) {
      setAiConsentOpen(true)
      return
    }
    setError('')
    setBusy(true)
    try {
      // 包装识别是条码兜底，不计入拍照额度（只有「拍餐盘照片」才消耗次数）
      const dataUrl = await compressImage(file)
      const res = await identifyPackagedFood(dataUrl, missCode || undefined)
      setItems((prev) => [...prev, ...res.map((d) => toDraft(d, 'barcode'))])
      setScanMsg({ kind: 'ok', text: '已按包装上的营养表识别，请核对份量是否与实物一致。' })
      setMissCode('')
    } catch (e) {
      setError(errText(e, '识别包装失败，请重试'))
    } finally {
      setBusy(false)
    }
  }

  // 原生端拍包装正面：走 @capacitor/camera（同 handlePickMealPhoto）
  async function handlePickPackagePhoto() {
    if (openingCamera) return
    setOpeningCamera(true)
    try {
      const f = await takePhoto({ preferCamera: true })
      if (f) void handlePackagePhoto(f)
    } finally {
      setOpeningCamera(false)
    }
  }

  function updateGrams(key: string, grams: number) {
    // 统一 clamp 到 [GRAMS_LIMIT.min, GRAMS_LIMIT.max]（≤2000）：chips「双份」等预设
    // 可能算出 >2000 的值，这里兜底夹到边界，保证所有入口（输入框/预设）都不越界。
    const g = Number.isFinite(grams) ? Math.min(GRAMS_LIMIT.max, Math.max(GRAMS_LIMIT.min, Math.round(grams))) : GRAMS_LIMIT.min
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, grams: g } : it)))
  }

  function removeItem(key: string) {
    setItems((prev) => prev.filter((it) => it.key !== key))
  }

  /** 把待记录项转成落库行（meal 用 targetMeal，便于覆盖/自动保存复用） */
  function buildRows(list: DraftItem[], targetMeal: MealType): Omit<MealEntry, 'id'>[] {
    return list.map((it) => {
      const v = calc(it)
      return {
        log_date: logDate,
        meal_type: targetMeal,
        food_name: it.food_name,
        quantity_text: portionText(it),
        grams: it.grams,
        calories: v.kcal,
        protein_g: v.p,
        carb_g: v.c,
        fat_g: v.f,
        sodium_mg: v.na || null,
        fiber_g: v.fb || null,
        added_sugar_g: v.as || null,
        source: it.source,
        image_url: null,
        ai_note: it.note ?? null,
        health_score: it.health_score ?? null,
      }
    })
  }

  /** 手动保存：草稿未保存时走 settleDraft（统一覆盖/追加判断） */
  function handleSave() {
    if (items.length === 0) return
    // 冲突横幅已打开 → 不再静默重查库，直接把用户带回横幅选择「覆盖 / 追加」
    if (overrideConfirm.open) {
      nudgeSave('请先选择「覆盖」或「追加」，再保存')
      focusOverrideBanner()
      return
    }
    void settleDraft(items, 'manual')
  }

  // 防重入：settleDraft 异步查库 + 落库，避免识别自动保存与关闭兜底并发触发两次
  const settlingRef = useRef(false)

  /**
   * 把草稿落库到当前餐次（核心：识别成功即自动保存，消除「漏点保存导致额度白扣」）：
   *  - 该餐当天无记录 → 直接自动保存并关闭刷新
   *  - 该餐已有记录 → 弹「覆盖 / 追加 / 取消」；由保存按钮触发时自动滚动定位到横幅，
   *    避免横幅在滚动容器顶部静默重渲染、用户误以为「保存没反应」
   */
  async function settleDraft(list: DraftItem[], source: 'auto' | 'manual' | 'close' = 'auto') {
    if (settlingRef.current) return
    settlingRef.current = true
    setOverrideConfirm({ open: false, count: 0 })
    try {
      let sameMealCount = 0
      try {
        const existing = await listMealsByDate(logDate)
        sameMealCount = existing.filter((m) => m.meal_type === meal).length
      } catch {
        // 查不到按无记录处理，直接自动保存
      }
      if (sameMealCount === 0) {
        setSaving(true)
        setError('')
        try {
          await saveMealsOrKeep(buildRows(list, meal))
          onSaved()
        } catch (e) {
          setError(e instanceof OutboxPhotoError ? e.message : errText(e, '保存失败，请重试'))
        } finally {
          setSaving(false)
        }
        return
      }
      setOverrideConfirm({ open: true, count: sameMealCount })
      if (source === 'manual') {
        // 用户点了保存却撞上冲突：滚动定位到横幅 + 闪烁高亮 + 就近文案提示
        nudgeSave('该餐已有记录，请选择「覆盖」或「追加」后再保存')
        focusOverrideBanner()
      } else {
        // 识别自动保存触发的冲突：仅闪烁一次，不强制滚动，避免打断用户当前浏览位置
        setOverridePulse((n) => n + 1)
      }
    } finally {
      settlingRef.current = false
    }
  }

  /** 把冲突横幅带回视野：平滑滚动定位 + 重放闪烁高亮（等横幅渲染完成后再滚动） */
  function focusOverrideBanner() {
    setOverridePulse((n) => n + 1)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        overrideBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
    })
  }

  // 保存按钮就近提示：点保存却需先决冲突时，短暂提示「请先选择覆盖或追加」
  const saveNudgeTimer = useRef<number | null>(null)
  function nudgeSave(msg: string) {
    setSaveNudge(msg)
    if (saveNudgeTimer.current) window.clearTimeout(saveNudgeTimer.current)
    saveNudgeTimer.current = window.setTimeout(() => setSaveNudge(null), 2600)
  }
  useEffect(() => () => { if (saveNudgeTimer.current) window.clearTimeout(saveNudgeTimer.current) }, [])

  /** 识别成功后：结果进草稿区，自动走 settleDraft */
  function autoSaveRecognized(drafts: DraftItem[]) {
    setItems(drafts)
    void settleDraft(drafts)
  }

  /** 覆盖：删除当天该餐次旧记录，再保存新草稿 */
  async function confirmOverride() {
    setOverrideConfirm({ open: false, count: 0 })
    setSaveNudge(null)
    setSaving(true)
    setError('')
    try {
      const existing = await listMealsByDate(logDate)
      const sameMeal = existing.filter((m) => m.meal_type === meal)
      if (sameMeal.length > 0) await Promise.all(sameMeal.filter((m) => m.id != null).map((m) => deleteMeal(m.id!)))
      await saveMealsOrKeep(buildRows(items, meal))
      onSaved()
    } catch (e) {
      setError(e instanceof OutboxPhotoError ? e.message : errText(e, '覆盖保存失败，请重试'))
    } finally {
      setSaving(false)
    }
  }

  /** 追加：直接保存新草稿，保留该餐次已有记录 */
  async function confirmAppend() {
    setOverrideConfirm({ open: false, count: 0 })
    setSaveNudge(null)
    setSaving(true)
    setError('')
    try {
      await saveMealsOrKeep(buildRows(items, meal))
      onSaved()
    } catch (e) {
      setError(e instanceof OutboxPhotoError ? e.message : errText(e, '保存失败，请重试'))
    } finally {
      setSaving(false)
    }
  }

  /** 取消覆盖/追加：保留草稿，用户可手动编辑后点保存 */
  function cancelOverride() {
    setOverrideConfirm({ open: false, count: 0 })
    setSaveNudge(null)
  }

  /** 关闭兜底：有未保存草稿时，无记录自动保存、有记录弹确认；否则直接关闭 */
  function handleClose() {
    if (items.length === 0 || overrideConfirm.open || settlingRef.current) {
      onClose()
      return
    }
    void settleDraft(items)
  }

  /** 把当前待记录项存成自定义食谱模板 */
  async function handleSaveRecipe() {
    const name = recipeName.trim()
    if (!name) return
    setSavingRecipe(true)
    setError('')
    try {
      const recipeItems = items.map((it) => {
        const v = calc(it)
        return {
          food_name: it.food_name,
          quantity_text: portionText(it),
          grams: it.grams,
          calories: v.kcal,
          protein_g: v.p,
          carb_g: v.c,
          fat_g: v.f,
          sodium_mg: v.na || null,
          fiber_g: v.fb || null,
          added_sugar_g: v.as || null,
        }
      })
      const saved = await saveRecipe(name, recipeItems)
      setRecipes((prev) => {
        const next = [saved, ...prev]
        recipesRef.current = next
        return next
      })
      setRecipeName('')
      setSaveRecipeOpen(false)
    } catch (e) {
      setError(errText(e, '保存食谱失败，请重试'))
    } finally {
      setSavingRecipe(false)
    }
  }

  async function handleDeleteRecipe(id?: number) {
    if (!id) return
    setError('')
    try {
      await deleteRecipe(id)
      setRecipes((prev) => {
        const next = prev.filter((r) => r.id !== id)
        recipesRef.current = next
        return next
      })
    } catch (e) {
      setError(errText(e, '删除食谱失败'))
    }
  }

  return (
    <div className="sheet-mask" onClick={handleClose} role="presentation">
      <div
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="记录饮食"
      >
        <div className="sheet-head">
          <h2>记录饮食</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {mode !== 'manual' && aiRemaining !== null && (
              <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>今日免费识别还剩 {aiRemaining} 次</span>
            )}
            <button className="sheet-close" onClick={handleClose} ref={closeRef} aria-label="关闭">×</button>
          </div>
        </div>

        <div className="sheet-body">
          <div className="field" style={{ marginBottom: 14 }}>
            <label>计入哪一餐</label>
            <div className="chips">
              {MEAL_ORDER.map((m) => (
                <button key={m} className={`chip ${meal === m ? 'active' : ''}`} onClick={() => setMeal(m)}>
                  {MEAL_LABELS[m]}
                </button>
              ))}
            </div>
          </div>

          {error && <div className="notice err">{error}</div>}

          {dupHint && (
            <div className="notice info" style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
              <span style={{ flex: 1 }}>{dupHint}</span>
              <button className="btn-text" style={{ fontSize: 13, flexShrink: 0 }} onClick={() => setDupHint(null)}>
                知道了
              </button>
            </div>
          )}

          {overrideConfirm.open && (
            <div
              key={`override-${overridePulse}`}
              ref={overrideBannerRef}
              className="notice warn notice-pulse"
              style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}
            >
              <span style={{ flex: 1 }}>
                {MEAL_LABELS[meal]}今天已记录 {overrideConfirm.count} 项。本次识别结果要「覆盖」还是「追加」到这一餐？
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button className="btn-text" style={{ fontSize: 13 }} disabled={saving} onClick={() => void confirmOverride()}>
                  {saving ? '覆盖中…' : '覆盖'}
                </button>
                <button className="btn-text" style={{ fontSize: 13 }} disabled={saving} onClick={() => void confirmAppend()}>
                  追加
                </button>
                <button className="btn-text" style={{ fontSize: 13 }} disabled={saving} onClick={cancelOverride}>
                  取消
                </button>
              </span>
            </div>
          )}

          {quotaHint && (
            <div
              className={quotaHint.kind === 'degraded' ? 'notice warn' : 'notice info'}
              style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}
            >
              <span style={{ flex: 1 }}>{quotaHint.text}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {quotaHint.kind === 'redeem' && (
                  <button
                    className="btn-text"
                    style={{ fontSize: 13 }}
                    onClick={() => {
                      setQuotaHint(null)
                      if (onOpenInviteCenter) onOpenInviteCenter()
                    }}
                  >
                    去兑换
                  </button>
                )}
                {quotaHint.kind === 'inviteOrPro' && (
                  <button
                    className="btn-text"
                    style={{ fontSize: 13 }}
                    onClick={() => {
                      setQuotaHint(null)
                      if (onOpenInviteCenter) onOpenInviteCenter()
                    }}
                  >
                    去邀请
                  </button>
                )}
                {quotaHint.kind === 'degraded' ? (
                  <button className="btn-text" style={{ fontSize: 13 }} onClick={() => setQuotaHint(null)}>
                    知道了
                  </button>
                ) : (
                  <button className="btn-text" style={{ fontSize: 13 }} onClick={() => { setQuotaHint(null); openPaywall() }}>
                    升级 Pro
                  </button>
                )}
              </span>
            </div>
          )}

          {upsellVisible && (
            <div className="notice info" style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
              <span style={{ flex: 1 }}>今天拍得顺手吗？升级 Pro 可无限次拍照识别、解锁完整报告。</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button className="btn-text" style={{ fontSize: 13 }} onClick={() => { setUpsellVisible(false); openPaywall() }}>
                  去看看
                </button>
                <button
                  className="btn-text"
                  style={{ fontSize: 13, color: 'var(--ink-3)' }}
                  onClick={() => { setUpsellVisible(false); void dismissUpsell() }}
                >
                  不再提醒
                </button>
              </span>
            </div>
          )}

          {budgetText && (
            <div className={`budget-hint ${budget === null ? 'is-over' : ''}`}>
              <span className="bh-label">卡路里追踪</span>
              <span>{budgetText}</span>
            </div>
          )}

          <div className="segment">
            <button className={mode === 'photo' ? 'active' : ''} onClick={() => setMode('photo')}>
              拍照识别
            </button>
            <button className={mode === 'barcode' ? 'active' : ''} onClick={() => setMode('barcode')}>
              扫条码
            </button>
            <button className={mode === 'text' ? 'active' : ''} onClick={() => setMode('text')}>
              文字描述
            </button>
            <button className={mode === 'manual' ? 'active' : ''} onClick={() => setMode('manual')}>
              食物库
            </button>
          </div>

          {mode === 'photo' && (
            <>
              <AiLabel inline text="识别结果可能存在误差，请核对份量后再保存。" />
              {preview ? (
                <img src={preview} alt="这一餐的照片" className="preview-img" />
              ) : (
                <button
                  className="dropzone"
                  style={{ display: 'block', width: '100%', cursor: 'pointer', font: 'inherit' }}
                  disabled={openingCamera}
                  onClick={() => void handlePickMealPhoto()}
                >
                  <strong>拍一张这一餐的照片</strong>
                  AI 会自动识别食物并估算热量
                </button>
              )}

              {openingCamera && (
                <div className="notice info" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="spinner" style={{ borderColor: 'rgba(107,74,8,.3)', borderTopColor: '#6b4a08' }} />
                  {isNative() ? '正在打开相机，首次使用需允许相机权限…' : '正在打开相机，请稍候…'}
                </div>
              )}

              {busy && (
                <div className="notice info" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="spinner" style={{ borderColor: 'rgba(107,74,8,.3)', borderTopColor: '#6b4a08' }} />
                  正在识别食物，大约需要几秒…
                </div>
              )}

              {preview && !busy && (
                <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                  <button className="btn btn-ghost" style={{ flex: 1 }} disabled={openingCamera} onClick={() => void handlePickMealPhoto()}>
                    换一张照片
                  </button>
                </div>
              )}

              <div className="field" style={{ marginTop: 14 }}>
                <label htmlFor="hint">补充说明（可选）</label>
                <input
                  id="hint"
                  placeholder="例如：半份、少油、加了两个蛋"
                  maxLength={MEAL_HINT_RULE.max}
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                />
              </div>
            </>
          )}

          {mode === 'barcode' && (
            <>
              <Scanner key={scanKey} onDetected={handleBarcode} busy={busy} />

              {scanMsg && (
                <div className={`notice ${scanMsg.kind === 'ok' ? 'ok' : scanMsg.kind === 'err' ? 'err' : 'info'}`} style={{ marginTop: 12 }}>
                  {scanMsg.text}
                </div>
              )}

              {missCode && (
                <>
                  <AiLabel inline text="营养表读取结果可能存在误差，请核对后再保存。" />
                  <button
                    className="btn btn-ghost"
                    style={{ marginTop: 12, display: 'block', width: '100%', textAlign: 'center' }}
                    onClick={() => void handlePickPackagePhoto()}
                  >
                    {busy ? '正在识别包装…' : '拍包装正面，读营养表'}
                  </button>
                </>
              )}

              <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                <button
                  className="btn btn-ghost"
                  style={{ flex: 1 }}
                  disabled={busy}
                  onClick={() => {
                    setScanMsg(null)
                    setMissCode('')
                    setScanKey((k) => k + 1)
                  }}
                >
                  重新扫码
                </button>
              </div>

              <div className="helper" style={{ marginTop: 12, lineHeight: 1.7 }}>
                中国包装食品在公开商品库里覆盖较少，扫不到时会自动改为读包装上的营养成分表。
                AI 估算与商品库数据都可能有偏差，请以包装标注为准。
              </div>
            </>
          )}

          {mode === 'text' && (
            <>
              <AiLabel inline text="识别结果可能存在误差，请核对后再保存。" />
              <div className="field">
                <label htmlFor="meal-text">描述你吃了什么</label>
                <textarea
                  id="meal-text"
                  placeholder="例如：一碗牛肉面，加了两个鸡蛋，还有一杯无糖豆浆"
                  maxLength={MEAL_TEXT_RULE.max}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </div>
              <button className="btn" disabled={busy || !text.trim()} onClick={handleTextParse}>
                {busy ? <span className="spinner" /> : '分析这一餐'}
              </button>
            </>
          )}

          {mode === 'manual' && (
            <>
              <div className="helper" style={{ marginBottom: 10 }}>{MANUAL_LOG_FREE_HINT}</div>
              {recentFoods.length > 0 && !keyword.trim() && (
                <div style={{ marginBottom: 14 }}>
                  <div className="section-title" style={{ marginBottom: 8 }}>
                    最近吃过
                    <span className="hint">点一下就记上 · 复用不扣次数</span>
                  </div>
                  <div className="chips chips-scroll">
                    {recentFoods.map((r) => (
                      <button
                        key={r.name}
                        className="chip recent-chip"
                        onClick={() => {
                          void (async () => {
                          const remembered = applyPersonalDefault(
                            {
                              food_name: r.name,
                              grams: r.grams,
                              calories: 0,
                              protein_g: 0,
                              carb_g: 0,
                              fat_g: 0,
                              quantity_text: `${r.grams} 克`,
                            },
                            personalFoodsFromRecipes(await ensureRecipes()),
                          )
                          if (remembered.applied) {
                            setItems((prev) => [...prev, fromRecipeItem(remembered.item)])
                            return
                          }
                          const f = lookupFood(r.name)
                          setItems((prev) => [
                            ...prev,
                            fromFood(
                              f ?? {
                                name: r.name,
                                category: '其他',
                                kcal: 0,
                                protein: 0,
                                carb: 0,
                                fat: 0,
                                portionG: r.grams,
                                portionLabel: `${r.grams} 克`,
                              },
                              r.grams,
                            ),
                          ])
                          })()
                        }}
                      >
                        {r.name}
                        {r.count > 1 && <span className="rc-count">{r.count}次</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {recipes.length > 0 && !keyword.trim() && (
                <div style={{ marginBottom: 14 }}>
                  <div className="section-title" style={{ marginBottom: 8 }}>
                    我的食谱
                    <span className="hint">一键记一餐</span>
                  </div>
                  <div className="recipe-list">
                    {recipes.map((r) => {
                      const totalKcal = r.items.reduce((s, it) => s + (Number(it.calories) || 0), 0)
                      return (
                        <div key={r.id ?? r.name} className="recipe-row">
                          <button
                            className="recipe-main"
                            onClick={() => setItems((prev) => [...prev, ...r.items.map(fromRecipeItem)])}
                          >
                            <span className="recipe-name">{r.name}</span>
                            <span className="recipe-sub">
                              {r.items.length} 项 · 约 {Math.round(totalKcal)} kcal
                            </span>
                          </button>
                          <button className="entry-del" onClick={() => void handleDeleteRecipe(r.id)} aria-label="删除食谱">
                            ×
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="field">
                <input
                  placeholder="搜索食物，如「米饭」「鸡胸肉」"
                  maxLength={FOOD_KEYWORD_RULE.max}
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
              </div>
              {!keyword.trim() && (
                <>
                  <div className="chips" style={{ marginBottom: 10 }}>
                    {['全部', ...FOOD_CATEGORIES].map((c) => (
                      <button key={c} className={`chip ${category === c ? 'active' : ''}`} onClick={() => setCategory(c)}>
                        {c}
                      </button>
                    ))}
                  </div>
                  <div className="chips" style={{ marginBottom: 14 }}>
                    {FOOD_SORTS.map((s) => (
                      <button
                        key={s.key}
                        className={`chip ${sort === s.key ? 'active' : ''}`}
                        style={{ fontSize: 12, padding: '6px 11px' }}
                        onClick={() => setSort(s.key)}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="card card-tight" style={{ padding: '4px 16px' }}>
                {manualList.length === 0 && <div className="empty-state">没有找到这个食物，试试用文字描述记录</div>}
                {manualList.map((f, idx) => (
                  <div key={`${f.category}-${f.name}-${idx}`} className="food-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="nm">{f.name}{eatenSet.has(f.name) ? <span className="food-often">常吃</span> : null}</div>
                      <div className="sub">
                        {f.kcal} kcal / 100g · 蛋白 {f.protein}g · {f.portionLabel}
                        {sort === 'satiety_desc' && ` · 饱腹感 ${satiety(f)}`}
                        {sort === 'healthy_desc' && ` · 友好度 ${foodInsight(f).score}`}
                      </div>
                      <FoodTagList tags={foodInsight(f).tags.slice(0, 2)} />
                    </div>
                    <button className="btn-text" onClick={() => setItems((prev) => [...prev, catalogDraft(f, portionHistoryRef.current)])}>
                      添加
                    </button>
                  </div>
                ))}
              </div>
              <div className="helper" style={{ marginTop: 10, lineHeight: 1.7 }}>
                风险与益处标签由营养成分与烹调方式推算，不消耗 AI 次数、断网也能用，仅供参考。
              </div>
            </>
          )}

          {items.length > 0 && (
            <>
              <div className="section-title">
                本次将记录 {items.length} 项
                {items.some(isAiDraft) && <AiLabel />}
                <span className="hint">
                  共 {totals.kcal} kcal
                  {items.length >= 2 && (
                    <button className="btn-text" style={{ marginLeft: 10, color: 'var(--honey-dark)' }} onClick={() => setSaveRecipeOpen(true)}>
                      存为食谱
                    </button>
                  )}
                </span>
              </div>
              {saveNudge && (
                <div className="notice warn" style={{ marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ flex: 1 }}>{saveNudge}</span>
                  <button className="btn-text" style={{ fontSize: 13, flexShrink: 0 }} onClick={focusOverrideBanner}>
                    去选择
                  </button>
                </div>
              )}
              <button
                className={`btn${overrideConfirm.open ? ' btn-hint' : ''}`}
                style={{ marginBottom: 12 }}
                disabled={saving}
                onClick={handleSave}
              >
                {saving ? <span className="spinner" /> : overrideConfirm.open ? `请先选择「覆盖」或「追加」` : `保存到${MEAL_LABELS[meal]}`}
              </button>
              <MealCheckup items={items} />
              <div className="card card-tight">
                {items.map((it) => {
                  const v = calc(it)
                  const ins = draftInsight(it)
                  const presets = portionPresets(it)
                  return (
                    <div key={it.key} className="food-row" style={{ flexDirection: 'column', alignItems: 'stretch', padding: '12px 0' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="nm">
                            {it.food_name}
                            {/* 《标识办法》第四条（一）：AI 识别条目的显式标识（商品库/手动条目不标） */}
                            {isAiDraft(it) && <AiLabel style={{ marginLeft: 6 }} />}
                          </div>
                          <div className="sub">
                            {v.kcal} kcal · 蛋 {v.p}g · 碳 {v.c}g · 脂 {v.f}g
                          </div>
                          {(v.na > 0 || v.fb > 0 || v.as > 0) && (
                            <div className="sub" style={{ color: 'var(--ink-3)' }}>
                              {v.na > 0 && `钠 ${v.na}mg`}
                              {v.fb > 0 && ` · 纤维 ${v.fb}g`}
                              {v.as > 0 && ` · 添加糖 ${v.as}g`}
                            </div>
                          )}
                          {it.note && (
                            <div className="sub" style={{ color: 'var(--honey-dark)' }}>{it.note}</div>
                          )}
                          <FoodTagList tags={ins.tags.slice(0, 2)} />
                        </div>
                        <button className="entry-del" onClick={() => removeItem(it.key)} aria-label="移除">
                          ×
                        </button>
                      </div>

                      <div className="sub" style={{ marginTop: 6, color: 'var(--ink-3)' }}>
                        {estimateHint(it)}
                      </div>

                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8 }}>
                        {presets.map((p) => (
                          <button
                            key={p.label}
                            className={`chip ${Math.round(it.grams) === p.grams ? 'active' : ''}`}
                            style={{ fontSize: 12, padding: '5px 11px' }}
                            onClick={() => {
                              updateGrams(it.key, p.grams)
                              // 同步清掉该条目的输入草稿，避免输入框停留在旧的编辑值
                              setGramDraft((prev) => {
                                const next = { ...prev }
                                delete next[it.key]
                                return next
                              })
                            }}
                          >
                            {p.label}
                          </button>
                        ))}
                        <div className="stepper" style={{ marginLeft: 'auto', flexShrink: 0 }}>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={GRAMS_LIMIT.min}
                            max={GRAMS_LIMIT.max}
                            value={gramDraft[it.key] ?? String(Math.round(it.grams))}
                            onChange={(e) => {
                              const raw = e.target.value
                              // 允许空串（清空后重新输入），先记入草稿不立即提交，避免受控回弹
                              setGramDraft((prev) => ({ ...prev, [it.key]: raw }))
                              if (raw === '') return
                              const n = Number(raw)
                              if (Number.isFinite(n)) {
                                updateGrams(it.key, Math.min(GRAMS_LIMIT.max, Math.max(GRAMS_LIMIT.min, Math.round(n))))
                              }
                            }}
                            onBlur={() => {
                              // 失焦时 clamp 到合法范围并提交，同时清草稿回到受控展示
                              const raw = gramDraft[it.key]
                              const g = raw === '' || raw === undefined
                                ? Math.round(it.grams)
                                : Math.min(GRAMS_LIMIT.max, Math.max(GRAMS_LIMIT.min, Math.round(Number(raw) || GRAMS_LIMIT.min)))
                              updateGrams(it.key, Number.isFinite(g) ? g : GRAMS_LIMIT.min)
                              setGramDraft((prev) => {
                                const next = { ...prev }
                                delete next[it.key]
                                return next
                              })
                            }}
                          />
                          <span className="unit">g</span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="stat-grid" style={{ marginBottom: 16 }}>
                <div className="stat">
                  <div className="l">蛋白质</div>
                  <div className="v">{fmtNum(totals.p, 2)}<small>g</small></div>
                </div>
                <div className="stat">
                  <div className="l">碳水 / 脂肪</div>
                  <div className="v">
                    {fmtNum(totals.c, 2)}<small>g</small> / {fmtNum(totals.f, 2)}<small>g</small>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* 存为食谱：给这顿饭起个名字，下次一键记入 */}
          {saveRecipeOpen && (
            <div className="recipe-save" style={{ marginTop: 16 }}>
              <div className="section-title" style={{ marginBottom: 8 }}>存为食谱</div>
              <div className="field">
                <input
                  autoFocus
                  placeholder="例如：我的减脂午餐"
                  maxLength={RECIPE_NAME_RULE.max}
                  value={recipeName}
                  onChange={(e) => setRecipeName(e.target.value)}
                />
              </div>
              <div className="helper" style={{ marginBottom: 10, lineHeight: 1.6 }}>
                会把当前 {items.length} 项食物一起存成模板，下次在「食物库 → 我的食谱」一键记入。
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn" style={{ flex: 1 }} disabled={savingRecipe || !recipeName.trim()} onClick={handleSaveRecipe}>
                  {savingRecipe ? <span className="spinner" /> : '保存食谱'}
                </button>
                <button className="btn btn-ghost" onClick={() => { setSaveRecipeOpen(false); setRecipeName('') }}>
                  取消
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {aiConsentOpen && (
        <AiConsent
          kind="photo"
          onAgree={async () => {
            await grantAiConsent(profile)
            setProfile((p) => (p ? { ...p, ai_consented: true } : p))
            setAiConsentOpen(false)
          }}
          onDecline={() => setAiConsentOpen(false)}
        />
      )}
    </div>
  )
}
