/**
 * 「AI生成」显式标识（《人工智能生成合成内容标识办法》第四条（一），2025-09-01 施行）。
 * 对齐主工程 src/components/AiLabel.tsx，Taro 版实现（View/Text，无 DOM 依赖）。
 *
 * 微信小程序「深度合成-AI问答」审核要求页面显著出现「AI生成」「人工智能生成」。
 * 小程序端 AI 生成内容（问问小蜜、报告解读、拍照/文字识别、计划建议）统一走本组件。
 *
 * 两种形态：
 *   · <AiLabel />            —— 角标，文案固定为「AI生成」
 *   · <AiLabel inline />     —— 整行显著说明，同时写出「AI生成」与「人工智能生成」
 *
 * 微信审核正面示例要求页面固定出现「本服务为AI生成内容，结果仅供参考」，
 * 输入框旁出现「内容由 AI 生成，仅供参考」。两句都含「AI生成」同等含义，
 * 并与角标「人工智能生成」同时出现。
 */
import { View, Text } from '@tarojs/components'
import './AiLabel.scss'

export const AI_SERVICE_NOTICE = '本服务为AI生成内容，结果仅供参考'
export const AI_INPUT_NOTICE = 'AI生成 · 人工智能生成 · 内容由 AI 生成，仅供参考'

interface AiLabelProps {
  /** 整行显著说明（AI 生成页面使用）；默认是角标 */
  inline?: boolean
  /** 角标旁或说明下方的补充句（不替代「AI生成」「人工智能生成」） */
  text?: string
}

export function AiLabel({ inline, text }: AiLabelProps) {
  if (inline) {
    return (
      <View className='ai-gen-note'>
        <Text className='ai-badge'>AI生成</Text>
        <Text className='ai-gen-kind'>人工智能生成</Text>
        <Text className='ai-gen-text'>{text ?? '可能存在误差，仅供参考，请核对后再作决定。'}</Text>
      </View>
    )
  }
  return <Text className='ai-badge'>AI生成</Text>
}
