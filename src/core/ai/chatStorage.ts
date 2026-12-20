import { DEFAULT_SETTINGS, findProvider } from './providers'
import { getModelTraits, normalizeReasoning } from './capabilities'
import type { AiSettings, ChatConversation, ChatUiState } from './types'
import { CHAT_MIN_WIDTH } from './types'
import { cryptoId } from '../../types/board'

const SETTINGS_KEY = 'kg-ai-settings'
const UI_KEY = 'kg-ai-ui'
const CONVERSATIONS_PREFIX = 'kg-ai-conv:'

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 隐私模式 / 空间不足时静默失败，聊天功能仍可用，只是不持久化
  }
}

export function loadSettings(): AiSettings {
  const raw = readJson<Partial<AiSettings>>(SETTINGS_KEY) ?? {}
  const providerId =
    typeof raw.providerId === 'string' && findProvider(raw.providerId)
      ? raw.providerId
      : DEFAULT_SETTINGS.providerId
  const provider = findProvider(providerId)
  const format =
    raw.format === 'openai' || raw.format === 'anthropic' || raw.format === 'google'
      ? raw.format
      : provider?.format ?? DEFAULT_SETTINGS.format
  const settings: AiSettings = {
    providerId,
    format,
    baseURL: typeof raw.baseURL === 'string' ? raw.baseURL : (provider?.baseURL ?? ''),
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    model: typeof raw.model === 'string' ? raw.model : (provider?.models[0] ?? ''),
    contextLimit: clampNumber(raw.contextLimit, DEFAULT_SETTINGS.contextLimit, 1000, 10_000_000),
    contextMode: raw.contextMode === 'manual' ? 'manual' : 'auto',
    historyTurns: clampNumber(raw.historyTurns, DEFAULT_SETTINGS.historyTurns, 1, 50),
    maxInputChars: clampNumber(raw.maxInputChars, DEFAULT_SETTINGS.maxInputChars, 200, 2_000_000),
    maxOutputTokens: clampNumber(raw.maxOutputTokens, DEFAULT_SETTINGS.maxOutputTokens, 64, 200_000),
    reasoning:
      raw.reasoning === 'off' ||
      raw.reasoning === 'minimal' ||
      raw.reasoning === 'low' ||
      raw.reasoning === 'medium' ||
      raw.reasoning === 'high'
        ? raw.reasoning
        : 'off',
    fast: Boolean(raw.fast),
    verbosity:
      raw.verbosity === 'low' || raw.verbosity === 'medium' || raw.verbosity === 'high'
        ? raw.verbosity
        : 'default',
    transformModel: typeof raw.transformModel === 'string' ? raw.transformModel : '',
    transformIncludeTitle: Boolean(raw.transformIncludeTitle),
    transformKeepParagraphs:
      raw.transformKeepParagraphs === undefined
        ? DEFAULT_SETTINGS.transformKeepParagraphs
        : Boolean(raw.transformKeepParagraphs),
  }
  settings.reasoning = normalizeReasoning(settings.reasoning, getModelTraits(settings))
  return settings
}

export function saveSettings(settings: AiSettings): void {
  writeJson(SETTINGS_KEY, settings)
}

export function loadChatUi(): ChatUiState {
  const raw = readJson<Partial<ChatUiState>>(UI_KEY) ?? {}
  return {
    open: raw.open !== false,
    width: clampNumber(raw.width, 340, CHAT_MIN_WIDTH, 560),
  }
}

export function saveChatUi(ui: ChatUiState): void {
  writeJson(UI_KEY, ui)
}

export function loadConversations(boardId: string): ChatConversation[] {
  const raw = readJson<ChatConversation[]>(CONVERSATIONS_PREFIX + boardId)
  if (!Array.isArray(raw)) return []
  return raw
    .filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages))
    .map((c) => ({
      id: c.id,
      title: typeof c.title === 'string' ? c.title : '新对话',
      createdAt: Number(c.createdAt) || Date.now(),
      updatedAt: Number(c.updatedAt) || Date.now(),
      messages: c.messages
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m) => ({
          id: String(m.id ?? cryptoId()),
          role: m.role,
          content: m.content,
          reasoning: typeof m.reasoning === 'string' ? m.reasoning : undefined,
          error: Boolean(m.error),
          createdAt: Number(m.createdAt) || Date.now(),
        })),
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export function saveConversations(boardId: string, conversations: ChatConversation[]): void {
  writeJson(
    CONVERSATIONS_PREFIX + boardId,
    // 只保留最近 50 轮对话，避免 localStorage 膨胀
    conversations.slice(0, 50),
  )
}
