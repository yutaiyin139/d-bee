/**
 * 蜜糖积分中心（对齐主工程 src/pages/InviteCenter.tsx）。
 *
 * 四块：邀请码 / 积分余额 / 兑换商城 / 成就墙 + 流水。
 * 差异点（小程序端能力诚实降级）：
 *  - 分享卡片（canvas 绘制）→ 降级为「复制邀请口令」
 *  - 徽章分享卡 → 降级为「复制徽章名」
 *  - 会员兑换（pro1Day/pro30Day）在小程序端暂不支持支付，仍走 redeem_honey RPC
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, Button } from '@tarojs/components'
import Taro, { useDidShow, useShareAppMessage, useShareTimeline } from '@tarojs/taro'
import { BADGES } from '../../lib/badge'
import { checkStatBadges } from '../../lib/badgeCheck'
import {
  expireStaleHoney, getHoneyBalance, getMyInviteCode, getEntitlement,
  listHoneyLedger, listInvitees, listMyBadges, redeemHoney,
  type HoneyBalance, type HoneyLedger, type Badge,
} from '../../lib/api'
import { HONEY_PRICE, formatHoneyTime, REASON_LABEL } from '../../lib/invite'
import {
  HONEY_REWARD_KINDS, HONEY_REWARD_LABELS, HONEY_RULE_NOTE, honeyExpiringSoon,
  honeyExpiringSoonText, honeyRedeemBlock, type Entitlement, type HoneyRewardKind,
} from '@dbee/shared'
import { copyText } from '../../lib/clipboard'
import './invite.scss'

const INVITE_SHARE_TITLE = '我在用「自律蜜蜂」记录饮食、自律打卡，一起变自律吧！'

export default function InvitePage() {
  const [code, setCode] = useState('')
  const [balance, setBalance] = useState<HoneyBalance | null>(null)
  const [ledger, setLedger] = useState<HoneyLedger[]>([])
  const [badges, setBadges] = useState<Badge[]>([])
  const [invitees, setInvitees] = useState(0)
  const [settled, setSettled] = useState(0)
  const [redeeming, setRedeeming] = useState<HoneyRewardKind | null>(null)
  const redeemingRef = useRef(false)
  const [redeemMsg, setRedeemMsg] = useState('')
  const [shareMsg, setShareMsg] = useState('')
  const [coreLoading, setCoreLoading] = useState(true)
  const [extraLoading, setExtraLoading] = useState(true)
  const [showAllLedger, setShowAllLedger] = useState(false)
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null)
  // 到期前 7 天提示：与余额共用 shared 的 FEFO 摊销口径，只算还没花掉的批次剩余。
  // 明细行不再逐笔显示「有效期至」，避免长文案把列表挤乱（2026-12-14 用户拍板）。
  const expiringText = useMemo(() => honeyExpiringSoonText(honeyExpiringSoon(ledger)), [ledger])

  useEffect(() => {
    let alive = true
    const loadEntitlement = getEntitlement().then((ent) => {
      if (alive) setEntitlement(ent)
    }).catch(() => undefined)
    void (async () => {
      try {
        const [c, inv] = await Promise.all([
          getMyInviteCode(), listInvitees(), expireStaleHoney(),
        ])
        const b = await getHoneyBalance()
        if (!alive) return
        setCode(c)
        setBalance(b)
        setInvitees(inv.invitees)
        setSettled(inv.settled)
      } catch {
        /* 静默 */
      } finally {
        await loadEntitlement
        if (alive) setCoreLoading(false)
      }
    })()
    void (async () => {
      try {
        await expireStaleHoney()
        const [l, g] = await Promise.all([listHoneyLedger(200), listMyBadges()])
        if (!alive) return
        setLedger(l)
        setBadges(g)
        // 打开积分中心时批量检查统计类徽章（对齐主工程，幂等）
        void checkStatBadges().then((fresh) => {
          if (!alive || fresh.length === 0) return
          void listMyBadges().then((updated) => {
            if (alive) setBadges(updated)
          })
        })
      } catch {
        /* 静默 */
      } finally {
        if (alive) setExtraLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  function refreshRewards() {
    return Promise.allSettled([
      getHoneyBalance().then(setBalance),
      listHoneyLedger(200).then(setLedger),
      getEntitlement().then(setEntitlement),
    ])
  }

  // 页面留在栈中时，从其他页面返回也要刷新；首次进入由首屏加载负责。
  useDidShow(() => {
    if (!coreLoading && !redeemingRef.current) void refreshRewards()
  })

  async function handleRedeem(kind: HoneyRewardKind) {
    if (redeemingRef.current || coreLoading) return
    redeemingRef.current = true
    setRedeeming(kind)
    setRedeemMsg('')
    try {
      const block = honeyRedeemBlock(kind, entitlement)
      if (block) {
        setRedeemMsg(block.message)
        return
      }
      const bal = await getHoneyBalance().catch(() => null)
      if (bal && bal.balance < HONEY_PRICE[kind]) {
        setRedeemMsg('积分不足')
        return
      }
      const res = await redeemHoney(kind)
      if (res.ok) {
        setRedeemMsg('兑换成功！')
        await refreshRewards()
      } else {
        setRedeemMsg(res.message)
      }
    } catch {
      setRedeemMsg('兑换失败，请稍后重试')
    } finally {
      redeemingRef.current = false
      setRedeeming(null)
    }
  }

  const unlockedKeys = useMemo(() => {
    const s = new Set<string>()
    for (const b of badges) s.add(b.badge_key)
    return s
  }, [badges])

  // 小程序右上角「转发」与「分享到朋友圈」基础适配（P0-4）
  useShareAppMessage(() => {
    const path = code ? `/pages/index/index?invite=${encodeURIComponent(code)}` : '/pages/index/index'
    return { title: INVITE_SHARE_TITLE, path }
  })

  useShareTimeline(() => {
    const query = code ? `invite=${encodeURIComponent(code)}` : ''
    return { title: INVITE_SHARE_TITLE, query }
  })

  const copyCode = useCallback(async () => {
    if (!code) {
      setShareMsg('邀请码加载中，请稍候')
      return
    }
    const ok = await copyText(code)
    setShareMsg(ok ? '邀请码已复制' : '复制失败，请长按邀请码手动复制')
  }, [code])

  const shareInvite = useCallback(async () => {
    if (!code) {
      setShareMsg('邀请码加载中，请稍候')
      return
    }
    const text = `${INVITE_SHARE_TITLE} 邀请码：${code}`
    setShareMsg('')
    const ok = await copyText(text)
    setShareMsg(ok ? '邀请口令已复制，去粘贴给好友吧' : '复制失败，请长按邀请码手动复制')
  }, [code])

  const shareBadge = useCallback(async (key: string) => {
    const b = BADGES.find((x) => x.key === key)
    if (!b) return
    const ok = await copyText(`我在「自律蜜蜂」解锁了「${b.name}」！`)
    setShareMsg(ok ? `「${b.name}」分享文案已复制` : '复制失败')
  }, [])

  return (
    <View className='page invite'>
      <View className='hero'>
        <Text className='hero-title'>蜜糖积分</Text>
      </View>

      {coreLoading ? (
        <View className='skeleton' style={{ height: 200 }} />
      ) : (
        <>
          {/* 邀请码 */}
          <View className='card'>
            <Text className='card-label'>我的邀请码</Text>
            <View className='code-row'>
              <Button className='invite-code' onClick={() => void copyCode()}>{code || '———'}</Button>
              <Text className='code-hint'>点击复制</Text>
            </View>
            {shareMsg ? <View className='notice'><Text>{shareMsg}</Text></View> : null}
            <Button className='btn' onClick={() => void shareInvite()}>🐝 邀请好友</Button>
            <Text className='helper'>
              已邀请 {invitees} 人{settled > 0 ? `（${settled} 人已达标）` : ''}
            </Text>
          </View>

          {/* 积分余额 */}
          <View className='card'>
            <View className='balance-row'>
              <Text className='balance-label'>可用积分</Text>
              <Text className='balance-num'>{balance?.balance ?? 0}</Text>
            </View>
            <Text className='helper'>
              累计获得 {balance?.totalEarned ?? 0} · 已消耗 {balance?.totalSpent ?? 0} · 积分不可提现，仅平台内兑换
            </Text>
            <Text className='rule-note'>{HONEY_RULE_NOTE}</Text>
          </View>

          {/* 临期提示：到期前 7 天，无临期批次时不渲染 */}
          {expiringText ? (
            <View className='notice expiring'><Text>{expiringText}</Text></View>
          ) : null}

          {/* 兑换商城 */}
          <View className='section-title'><Text>兑换</Text></View>
          <View className='card'>
            {HONEY_REWARD_KINDS.map((kind) => {
              const block = honeyRedeemBlock(kind, entitlement)
              return (
                <View className='list-line' key={kind}>
                  <Text className='line-label'>{HONEY_REWARD_LABELS[kind]}</Text>
                  <Button
                    className={`btn-text ${block ? 'btn-lifetime' : ''}`}
                    disabled={coreLoading || redeeming !== null || !!block}
                    onClick={() => void handleRedeem(kind)}
                  >
                    {block?.label ?? (redeeming === kind ? '兑换中…' : `${HONEY_PRICE[kind]} 积分`)}
                  </Button>
                </View>
              )
            })}
            {redeemMsg ? <View className='notice'><Text>{redeemMsg}</Text></View> : null}
          </View>

          {/* 成就墙 */}
          <View className='section-title'>
            <Text>成就</Text>
            <Text className='hint'>点亮后点击可分享</Text>
          </View>
          {extraLoading ? (
            <View className='skeleton' style={{ height: 120 }} />
          ) : (
            <View className='badge-grid'>
              {BADGES.map((b) => {
                const unlocked = unlockedKeys.has(b.key)
                return (
                  <Button
                    key={b.key}
                    className={`badge-item ${unlocked ? 'unlocked' : ''}`}
                    onClick={() => unlocked && void shareBadge(b.key)}
                  >
                    <View className='badge-circle'>{unlocked ? '🐝' : '·'}</View>
                    <Text className='badge-name'>{b.name}</Text>
                  </Button>
                )
              })}
            </View>
          )}
        </>
      )}

      {/* 积分流水 */}
      {!extraLoading && ledger.length > 0 ? (
        <>
          <View className='section-title'>
            <Text>积分明细</Text>
            <Text className='hint'>
              <Text className='gain'>+ 获得</Text>
              <Text className='spend'>− 消耗</Text>
            </Text>
          </View>
          <View className='card'>
            {(showAllLedger ? ledger : ledger.slice(0, 20)).map((l) => (
              <View className='list-line' key={l.id}>
                <Text className='ledger-time'>{formatHoneyTime(l.created_at)}</Text>
                <Text className='ledger-reason'>{REASON_LABEL[l.reason] ?? l.reason}</Text>
                <Text className={`ledger-amount ${l.amount >= 0 ? 'gain' : 'spend'}`}>
                  {l.amount >= 0 ? `+${l.amount}` : `${l.amount}`}
                </Text>
              </View>
            ))}
            {!showAllLedger && ledger.length > 20 ? (
              <Button className='btn-text' onClick={() => setShowAllLedger(true)}>更早的记录</Button>
            ) : null}
          </View>
        </>
      ) : null}

      <View className='bottom-space' />
    </View>
  )
}
