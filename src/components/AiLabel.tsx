/**
 * 「AI生成」显式标识（《人工智能生成合成内容标识办法》第四条（一），2025-09-01 施行）。
 *
 * 全站 AI 生成内容（问问小蜜、本期解读、拍照/文字/包装识别结果、计划建议）统一走本组件。
 * 角标固定为「AI生成」；整行说明同时写出「AI生成」与「人工智能生成」，与小程序审核口径一致。
 *
 * 两种形态：
 *   · <AiLabel />            —— 角标，文案固定为「AI生成」
 *   · <AiLabel inline />     —— 整行显著说明，同时写出「AI生成」与「人工智能生成」
 */
interface AiLabelProps {
  /** 整行显著说明（AI 生成页面使用）；默认是角标 */
  inline?: boolean
  /** 说明下方的补充句（不替代「AI生成」「人工智能生成」） */
  text?: string
  style?: React.CSSProperties
}

export function AiLabel({ inline, text, style }: AiLabelProps) {
  if (inline) {
    return (
      <div className="ai-gen-note" style={style}>
        <span className="ai-badge">AI生成</span>
        <span className="ai-gen-kind">人工智能生成</span>
        <span className="ai-gen-text">{text ?? '可能存在误差，仅供参考，请核对后再作决定。'}</span>
      </div>
    )
  }
  return (
    <span className="ai-badge" style={style} title="人工智能生成，仅供参考">
      AI生成
    </span>
  )
}
