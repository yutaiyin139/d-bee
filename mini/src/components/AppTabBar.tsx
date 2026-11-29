import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { IconChart, IconMe, IconPlan, IconToday } from './Icons'
import './AppTabBar.scss'

const TABS = [
  { id: 'today', label: '今日', url: '/pages/index/index', icon: IconToday },
  { id: 'plan', label: '计划', url: '/pages/plan/plan', icon: IconPlan },
  { id: 'report', label: '报告', url: '/pages/report/report', icon: IconChart },
  { id: 'me', label: '我的', url: '/pages/profile/profile', icon: IconMe },
] as const

export function AppTabBar({ active }: { active: (typeof TABS)[number]['id'] }) {
  return (
    <View className='tabbar app-tabbar'>
      {TABS.map((tab) => {
        const Icon = tab.icon
        const on = active === tab.id
        return (
          <View
            key={tab.id}
            className={`tab-item ${on ? 'is-active' : ''}`}
            onClick={() => { if (!on) void Taro.reLaunch({ url: tab.url }) }}
          >
            <Icon active={on} size={20} />
            <Text className='tab-label'>{tab.label}</Text>
          </View>
        )
      })}
    </View>
  )
}
