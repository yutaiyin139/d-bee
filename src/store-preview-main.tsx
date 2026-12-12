import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { cloud } from './cloud'
import { IconChart, IconMe, IconPlan, IconToday } from './components/Icons'
import { Dashboard } from './pages/Dashboard'
import { CoachSheet } from './pages/CoachSheet'
import { LogSheet } from './pages/LogSheet'
import { PaywallSheet } from './pages/PaywallSheet'
import { PlanScreen } from './pages/PlanScreen'
import { ProfileScreen } from './pages/ProfileScreen'
import { ReportScreen } from './pages/ReportScreen'
import { PlanProvider, usePlan } from './state/plan'
import type { DocId } from './content/legal'
import type { CoachContext } from './lib/ai'
import type { DetectedFood } from './types'
import { DEMO, DEMO_PROFILE, mockFrom, type Chain } from './preview-mock'
import './styles.css'

/**
 * 商店截图专用入口（本地使用，不进正式构建）。
 *
 * 与 `preview.html` 的差别：
 *   1. 渲染完整 App 骨架（三个 tab + tabbar），而非只有首页；
 *   2. 配合 `store-preview.html` 里的 Capacitor 桩跑在**模拟 iOS 环境**下，
 *      使付费墙呈现 App Store 要求的形态（隐藏第三方支付与兑换码、显示「恢复购买」）；
 *   3. 用 `?screen=` 切换画面、`?full=1` 解除 480px 宽度上限（供 iPad 槽位使用）。
 *
 * 数据全部来自 `preview-mock.ts` 的演示数据，与 `preview.html` 同源，避免两处漂移。
 * ⚠️ 演示数据是示意值，不是任何真实用户的记录。
 */

const params = new URLSearchParams(window.location.search)
const SCREEN = params.get('screen') ?? 'today'
const FULL_WIDTH = params.get('full') === '1'

// 拦截数据库访问；auth 保持真实（未登录时不会发请求）
;(cloud.database as unknown as { from: (t: string) => Chain }).from = mockFrom

/**
 * 报告页走 RPC `list_meals_between`（不是 db.from），只 mock 数据库会拿到
 * 「未登录或登录已过期」——这种截图不能提交。这里把该 RPC 接到同一份演示数据。
 */
;(cloud.database as unknown as {
  rpc: (name: string, params: Record<string, unknown>) => PromiseLike<{ data: unknown; error: null }>
}).rpc = (name: string, params: Record<string, unknown>) => {
  if (name === 'list_meals_between') {
    const start = String(params.p_start ?? '')
    const end = String(params.p_end ?? '')
    const rows = (DEMO.meal_entries ?? []).filter(
      (r) => String(r.log_date) >= start && String(r.log_date) <= end,
    )
    return Promise.resolve({ data: rows, error: null })
  }
  return Promise.resolve({ data: [], error: null })
}

const noop = () => undefined
const openLegal = (_id: DocId) => undefined

/** full 模式：解除 .app-shell / .tabbar 的 480px 上限，让 iPad 槽位铺满画面 */
if (FULL_WIDTH) {
  const s = document.createElement('style')
  s.textContent = '.app-shell,.tabbar{max-width:none !important}'
  document.head.appendChild(s)
}

/** 挂载即打开付费墙（PaywallSheet 由 usePlan 的 paywall.open 控制） */
function AutoOpenPaywall({ reason }: { reason: string }) {
  const { openPaywall } = usePlan()
  useEffect(() => {
    openPaywall(reason)
  }, [openPaywall, reason])
  return null
}

/** 「记一餐」抽屉：直接渲染 LogSheet，不经过 Dashboard 的点击流程 */
function LogScreen({ seed }: { seed?: DetectedFood[] }) {
  const today = new Date()
  const logDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate(),
  ).padStart(2, '0')}`
  return (
    <LogSheet
      logDate={logDate}
      initialMeal="lunch"
      budget={520}
      budgetText="今天还剩 520 千卡，这一餐建议控制在 520 千卡以内"
      seed={seed}
      onClose={noop}
      onSaved={noop}
    />
  )
}

/**
 * 「识别页」预置结果：一次餐盘识别的典型输出。
 * 刻意不带 confidence —— 餐盘识别本来就没有置信度（只有包装识别有），
 * 带上反而会渲染出「营养表识别较可靠」这种错位文案。
 */
const SEED_PHOTO: DetectedFood[] = [
  { food_name: '香煎鸡胸肉', quantity_text: '1 份（约 150g）', grams: 150, calories: 200, protein_g: 30, carb_g: 0, fat_g: 7.5, health_score: 92 },
  { food_name: '糙米饭', quantity_text: '1 碗（约 180g）', grams: 180, calories: 215, protein_g: 5, carb_g: 45, fat_g: 1.7, health_score: 84 },
  { food_name: '清炒西兰花', quantity_text: '1 小盘（约 120g）', grams: 120, calories: 65, protein_g: 3.6, carb_g: 6, fat_g: 3.2, health_score: 88 },
]

/** 传给 AI 助手的实时状态（与 Dashboard 的 coachCtx 同构，数值取自演示数据） */
const COACH_CTX: CoachContext = {
  goal: 'lose',
  targetKcal: 1520,
  eatenKcal: 1120,
  burnedKcal: 264,
  proteinTarget: 99,
  proteinEaten: 71,
  waterMl: 750,
  waterTarget: 1760,
  topFoods: ['油条', '全麦面包', '鸡胸肉（熟）', '藜麦饭（熟）', '薯片'],
  barriers: [],
}

/** 「AI 页」预置一段已完成的问答（数值与 COACH_CTX 自洽，不调模型） */
const SEED_COACH = [
  { role: 'user' as const, text: '晚上十点有点饿，能吃点什么？' },
  {
    role: 'coach' as const,
    text: '你今天已摄入约 1120 千卡，目标 1520 千卡，还剩约 400 千卡；蛋白质 71g，距目标 99g 还差 28g，所以优先补蛋白。建议无糖希腊酸奶 150g（约 90 千卡、蛋白质 15g）配一小把蓝莓（约 45 千卡），饱腹感好、也不影响入睡。今晚尽量避开薯片、饼干这类高油零食 —— 你早餐的油条已经占了 13g 脂肪。',
  },
]

function Screen() {
  switch (SCREEN) {
    case 'report':
      return <ReportScreen profile={DEMO_PROFILE} />
    case 'me':
      return (
        <ProfileScreen
          profile={DEMO_PROFILE}
          account="138****6688"
          onOpenLegal={openLegal}
          onProfileChanged={noop}
          onSignOut={noop}
          onOpenReport={noop}
        />
      )
    case 'log':
      return (
        <>
          <Dashboard profile={DEMO_PROFILE} onOpenLegal={openLegal} onOpenReport={() => undefined} />
          <LogScreen />
        </>
      )
    case 'plan':
      return <PlanScreen profile={DEMO_PROFILE} />
    case 'scan':
      return (
        <>
          <Dashboard profile={DEMO_PROFILE} onOpenLegal={openLegal} />
          <LogScreen seed={SEED_PHOTO} />
        </>
      )
    case 'coach':
      return (
        <>
          <Dashboard profile={DEMO_PROFILE} onOpenLegal={openLegal} />
          <CoachSheet ctx={COACH_CTX} seed={SEED_COACH} onClose={noop} />
        </>
      )
    case 'paywall':
      return (
        <>
          <Dashboard profile={DEMO_PROFILE} onOpenLegal={openLegal} onOpenReport={() => undefined} />
          <AutoOpenPaywall reason="升级 Pro，解锁全部功能" />
        </>
      )
    case 'today':
    default:
      return <Dashboard profile={DEMO_PROFILE} onOpenLegal={openLegal} onOpenReport={() => undefined} />
  }
}

type TabKey = 'today' | 'plan' | 'report' | 'me'

function Tabbar({ active }: { active: TabKey }) {
  // 还原 App.tsx 的 tabbar 结构与类名（含真实图标组件），
  // 不直接引入 App：它需要登录态与云会话，截图页跑的是 mock 数据。
  return (
    <nav className="tabbar">
      <button type="button" className={active === 'today' ? 'active' : ''}>
        <IconToday active={active === 'today'} />
        今日
      </button>
      <button type="button" className={active === 'plan' ? 'active' : ''}>
        <IconPlan active={active === 'plan'} />
        计划
      </button>
      <button type="button" className={active === 'report' ? 'active' : ''}>
        <IconChart active={active === 'report'} />
        报告
      </button>
      <button type="button" className={active === 'me' ? 'active' : ''}>
        <IconMe active={active === 'me'} />
        我的
      </button>
    </nav>
  )
}

const TAB_OF: Record<string, TabKey> = {
  today: 'today',
  log: 'today',
  scan: 'today',
  coach: 'today',
  paywall: 'today',
  plan: 'plan',
  report: 'report',
  me: 'me',
}

const el = document.getElementById('root')
if (!el) throw new Error('root element not found')

createRoot(el).render(
  <div className="app-shell">
    <PlanProvider>
      <Screen />
      <PaywallSheet onOpenLegal={openLegal} />
      <Tabbar active={TAB_OF[SCREEN] ?? 'today'} />
    </PlanProvider>
  </div>,
)
