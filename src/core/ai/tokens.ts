import type { AiSettings, ChatMessage } from './types'
import { SYSTEM_PROMPT } from './types'

const CJK =
  /[\u1100-\u11ff\u2e80-\u2eff\u3040-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/

/**
 * 粗略估算 tokens：中日韩字符按 1 token/字，其他字符按 4 字符/token。
 * 只用于上下文进度条和费用预估，真实用量以服务商返回的 usage 为准。
 */
export function estimateTokens(text: string): number {
  if (!text) return 0
  let cjk = 0
  let other = 0
  for (const ch of text) {
    if (CJK.test(ch)) cjk += 1
    else other += 1
  }
  return Math.ceil(cjk + other / 4)
}

export function estimateMessagesTokens(messages: ChatMessage[]): number {
  // 每条消息有少量角色 / 分隔开销
  return messages.reduce((sum, m) => sum + estimateTokens(m.content) + 4, 0)
}

export interface PromptPlan {
  messages: ChatMessage[]
  inputTokens: number
  inputChars: number
  dropped: number
  truncated: boolean
}

/** 按上下文长度 / 输入字数裁剪历史，保留最新消息 */
export function planPrompt(messages: ChatMessage[], settings: AiSettings): PromptPlan {
  const usable = Math.max(256, settings.contextLimit - settings.maxOutputTokens)
  // 失败提示不是模型回答，不能当作上下文发回去
  let list = messages.filter((m) => !m.error && m.content.trim())
  let dropped = 0
  let truncated = false

  // 手动模式按「最近 N 轮」截断历史；自动模式只看模型窗口，能带多少带多少
  const auto = settings.contextMode !== 'manual'
  const maxMessages = Math.max(2, Math.round(settings.historyTurns) * 2)
  if (!auto && list.length > maxMessages) {
    dropped += list.length - maxMessages
    list = list.slice(-maxMessages)
  }
  // Anthropic 要求对话从 user 开始；裁剪后残留的 assistant 开头要去掉
  while (list.length > 0 && list[0].role === 'assistant') {
    list = list.slice(1)
    dropped += 1
  }
  const charCount = () => list.reduce((n, m) => n + m.content.length, 0)

  const over = () =>
    estimateMessagesTokens(list) + estimateTokens(SYSTEM_PROMPT) > usable ||
    (!auto && charCount() > settings.maxInputChars)

  while (list.length > 1 && over()) {
    // 一次丢一轮（用户 + 助手），避免留下孤立的助手消息
    const cut = list[0].role === 'user' && list[1]?.role === 'assistant' ? 2 : 1
    list = list.slice(cut)
    dropped += 1
  }

  // 只剩最后一条还超长时，截断它的开头，保证请求能发出去
  if (list.length > 0 && charCount() > settings.maxInputChars && !auto) {
    const last = list[list.length - 1]
    const keep = Math.max(200, settings.maxInputChars)
    list = [
      ...list.slice(0, -1),
      { ...last, content: last.content.slice(-keep) },
    ]
    truncated = true
  }

  return {
    messages: list,
    inputTokens: estimateMessagesTokens(list) + estimateTokens(SYSTEM_PROMPT),
    inputChars: list.reduce((n, m) => n + m.content.length, 0),
    dropped,
    truncated,
  }
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
  return String(Math.max(0, Math.round(value)))
}
