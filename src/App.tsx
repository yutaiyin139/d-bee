import { useCallback, useEffect, useState } from 'react'
import { cloud } from './cloud'
import { IconChart, IconMe, IconPlan, IconToday } from './components/Icons'
import { getProfile } from './lib/api'
import type { Profile } from './types'
import type { DocId } from './content/legal'
import { readLegalFromUrl, syncLegalUrl } from './lib/legalRoute'
import { AuthScreen } from './pages/AuthScreen'
import { Dashboard } from './pages/Dashboard'
import { PlanScreen } from './pages/PlanScreen'
import { LegalPage } from './pages/LegalPage'
import { Onboarding } from './pages/Onboarding'
import { PaywallSheet } from './pages/PaywallSheet'
import { ProfileScreen } from './pages/ProfileScreen'
import { ReportScreen } from './pages/ReportScreen'
import { HealthPlanSheet } from './components/HealthPlanSheet'
import { PlanProvider } from './state/plan'
import { errText } from './lib/errmsg'
import { rescheduleIfPermitted, cancelAllNotifications } from './lib/notifications'

type Stage = 'loading' | 'auth' | 'onboarding' | 'main'
type Tab = 'today' | 'plan' | 'report' | 'me'

/** 从 URL 读取邀请码（?invite=CODE），好友分享链接落地时自动带入注册 */
function readInviteFromUrl(): string {
  try {
    const params = new URLSearchParams(location.search)
    const raw = params.get('invite') ?? ''
    return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  } catch {
    return ''
  }
}

// 法律文档 URL 路由（readLegalFromUrl / syncLegalUrl）已抽到 lib/legalRoute.ts，
// 供 App 与首启隐私门（PrivacyGate）共用单一真源 —— 详见该文件头注释。

function maskAccount(user: unknown): string {
  const u = (user ?? {}) as Record<string, unknown>
  const phone = (u.phone ?? u.phone_number) as string | undefined
  const email = u.email as string | undefined
  if (phone) {
    const digits = String(phone).replace(/\D/g, '')
    if (digits.length >= 7) return `${digits.slice(0, 3)}****${digits.slice(-4)}`
  }
  if (email && email.includes('@')) {
    const [name, domain] = email.split('@')
    return `${name.slice(0, 2)}***@${domain}`
  }
  return '已登录'
}

export default function App() {
  // 法律文档页（用户协议 / 隐私政策 / 免责声明）以整屏浮层呈现，
  // 状态放在最外层，这样登录前（首页）和登录后都能打开同一份文档。
  // 初值从 URL 解析：外部填报的隐私政策链接（/legal/privacy）可直达文档，
  // 不必先经过首页再点开——商店/备案/ASC 审核员会直接访问该 URL。
  const [legal, setLegal] = useState<DocId | null>(() => readLegalFromUrl())

  const openLegal = useCallback((id: DocId) => {
    setLegal(id)
    syncLegalUrl(id)
  }, [])

  const closeLegal = useCallback(() => {
    setLegal(null)
    syncLegalUrl(null)
  }, [])

  // 浏览器前进/后退时跟随 URL 切换文档（否则返回键会直接退出深链页）
  useEffect(() => {
    const onPop = () => setLegal(readLegalFromUrl())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  return (
    <PlanProvider>
      <AppInner onOpenLegal={openLegal} />
      <PaywallSheet onOpenLegal={openLegal} />
      {legal && <LegalPage id={legal} onBack={closeLegal} />}
    </PlanProvider>
  )
}

function AppInner({ onOpenLegal }: { onOpenLegal: (id: DocId) => void }) {
  const [stage, setStage] = useState<Stage>('loading')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [account, setAccount] = useState('')
  const [tab, setTab] = useState<Tab>('today')
  const [planFocusDay, setPlanFocusDay] = useState<number | null>(null)
  // 首次完成引导后自动展示一次所选目标的体重管理方案；老用户不经过 onDone，天然不弹
  const [introPlan, setIntroPlan] = useState(false)
  const [bootError, setBootError] = useState('')
  // 好友邀请链接带入的邀请码（?invite=CODE），仅在启动时读取一次
  const [inviteCode] = useState(() => readInviteFromUrl())

  const enterApp = useCallback(async (user: unknown) => {
    setAccount(maskAccount(user))
    // 冷启动 / 弱网时首批请求可能整体失败（模拟器实测：DNS 短暂未就绪，SDK 内部
    // 重试 3 次仍失败）。启动期读档案失败若直接落回 onboarding，会把「引导已完成」
    // 的老用户误当成新号重新走引导 —— 这里做有限次退避重试，全部失败才降级。
    let lastErr: unknown = null
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const p = await getProfile()
        if (p && p.onboarded) {
          setProfile(p)
          setStage('main')
        } else {
          setProfile(p)
          setStage('onboarding')
        }
        return
      } catch (e) {
        lastErr = e
        if (attempt < 2) await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
      }
    }
    setBootError(errText(lastErr, '读取档案失败'))
    setStage('onboarding')
  }, [])

  /** 读取当前会话并决定进入哪个阶段 */
  const checkSession = useCallback(async () => {
    const { data: session, error } = await cloud.auth.getSession()
    if (error || !session) {
      setStage('auth')
      return
    }
    await enterApp(session.user)
  }, [enterApp])

  useEffect(() => {
    let alive = true

    void (async () => {
      try {
        // 必须在任何登录守卫之前无条件执行：微信扫码回调用 code 换会话
        const cb = await cloud.auth.handleWechatWebCallback()
        if (cb.error) {
          setBootError(cb.error.message || '微信登录回调失败')
        } else if (cb.data) {
          history.replaceState(null, '', location.pathname)
        }
        if (!alive) return
        await checkSession()
      } catch (e) {
        if (!alive) return
        setBootError(errText(e, '初始化失败'))
        setStage('auth')
      }
    })()

    const off = cloud.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setProfile(null)
        setTab('today')
        setStage('auth')
        // 退出登录后清掉已排程的提醒：偏好（kv）保留，下次登录同账号自动恢复排程，
        // 但绝不能让已经退出的会话继续收到「该记录饮食啦」推送
        void cancelAllNotifications()
      }
    })

    return () => {
      alive = false
      off()
    }
  }, [checkSession])

  // 本地通知的每日重排。
  //
  // 为什么必须在这里做：饮水提醒是「按天排当天剩余时段」的一次性通知（受 9:00~21:00
  // 时间窗限制，无法用 every 表达跨天重复），昨天排的到今天已过期。
  // 若只在「我的 > 通知提醒」切开关时排程，从不进该页的用户永远收不到提醒。
  //
  // 用 rescheduleIfPermitted 而非 syncLocalNotifications：后者会在未授权时弹系统
  // 授权框，冷启动就弹违反 HIG（用户无上下文，只会直接拒绝并留下永久拒绝记录）。
  // 这里只在已授权时静默补排；首次授权仍由用户在设置页主动切开关触发。
  //
  // 触发时机：进入主界面后一次 + 每次从后台回前台（跨天时补排当天时段）。
  useEffect(() => {
    if (stage !== 'main') return
    void rescheduleIfPermitted()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void rescheduleIfPermitted()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [stage])

  async function handleSignOut() {
    try {
      await cloud.auth.signOut()
    } finally {
      setProfile(null)
      setTab('today')
      setStage('auth')
    }
  }

  if (stage === 'loading') {
    return (
      <div className="app-shell">
        <div className="page">
          <div className="page-top" />
          <div className="hero">
            <h1>
              D-Bee<span className="brand-cn">自律蜜蜂</span>
            </h1>
            <p>正在载入…</p>
          </div>
          <div className="skeleton" style={{ height: 250, borderRadius: 20, marginBottom: 14 }} />
          <div className="skeleton" style={{ height: 120, borderRadius: 20 }} />
        </div>
      </div>
    )
  }

  if (stage === 'auth') {
    return (
      <div className="app-shell">
        {bootError && (
          <div className="page" style={{ paddingBottom: 0 }}>
            <div className="page-top" />
            <div className="notice err" style={{ marginTop: 12 }}>{bootError}</div>
          </div>
        )}
        <AuthScreen
          initialInviteCode={inviteCode}
          onOpenLegal={onOpenLegal}
          onSignedIn={() => {
            setStage('loading')
            void checkSession().catch((e) => {
              setBootError(errText(e, '登录状态读取失败'))
              setStage('auth')
            })
          }}
        />
      </div>
    )
  }

  if (stage === 'onboarding') {
    return <Onboarding nickname={profile?.nickname ?? null} onDone={(p) => {
      setProfile(p)
      setTab('today')
      setStage('main')
      setIntroPlan(true)
    }} />
  }

  if (!profile) return null

  return (
    <div className="app-shell">
      {tab === 'today' && <Dashboard profile={profile} onOpenLegal={onOpenLegal} onOpenPlan={(dayIndex) => { setPlanFocusDay(dayIndex); setTab('plan') }} onOpenReport={() => setTab('report')} />}
      {tab === 'plan' && <PlanScreen profile={profile} focusDay={planFocusDay} />}
      {tab === 'report' && <ReportScreen profile={profile} onProfileChanged={setProfile} />}
      {tab === 'me' && (
        <ProfileScreen
          profile={profile}
          account={account}
          onOpenLegal={onOpenLegal}
          onProfileChanged={setProfile}
          onSignOut={handleSignOut}
          onOpenReport={() => setTab('report')}
        />
      )}

      <nav className="tabbar" aria-label="主导航">
        <button className={tab === 'today' ? 'active' : ''} aria-current={tab === 'today' ? 'page' : undefined} onClick={() => setTab('today')}>
          <IconToday active={tab === 'today'} />
          今日
        </button>
        <button className={tab === 'plan' ? 'active' : ''} aria-current={tab === 'plan' ? 'page' : undefined} onClick={() => { setPlanFocusDay(null); setTab('plan') }}>
          <IconPlan active={tab === 'plan'} />
          计划
        </button>
        <button className={tab === 'report' ? 'active' : ''} aria-current={tab === 'report' ? 'page' : undefined} onClick={() => setTab('report')}>
          <IconChart active={tab === 'report'} />
          报告
        </button>
        <button className={tab === 'me' ? 'active' : ''} aria-current={tab === 'me' ? 'page' : undefined} onClick={() => setTab('me')}>
          <IconMe active={tab === 'me'} />
          我的
        </button>
      </nav>

      {introPlan && (
        <HealthPlanSheet profile={profile} mode="intro" onClose={() => setIntroPlan(false)} />
      )}
    </div>
  )
}
