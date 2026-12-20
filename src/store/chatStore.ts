import { create } from 'zustand'
import { findProvider } from '../core/ai/providers'
import {
  loadChatUi,
  loadConversations,
  loadSettings,
  saveChatUi,
  saveConversations,
  saveSettings,
} from '../core/ai/chatStorage'
import { streamChat, isConfigured, listModels } from '../core/ai/client'
import { getModelTraits, normalizeReasoning } from '../core/ai/capabilities'
import { planPrompt } from '../core/ai/tokens'
import type { AiSettings, ChatConversation, ChatMessage } from '../core/ai/types'
import { CHAT_MAX_WIDTH, CHAT_MIN_WIDTH } from '../core/ai/types'
import { cryptoId } from '../types/board'

let abortController: AbortController | null = null
let activeRun: { convId: string; assistantId: string } | null = null
let runSeq = 0
let saveTimer: number | undefined

function newId(): string {
  return cryptoId()
}

function now(): number {
  return Date.now()
}

function persistConversations(): void {
  const s = useChatStore.getState()
  if (s.boardId) saveConversations(s.boardId, s.conversations)
}

function schedulePersist(): void {
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(persistConversations, 600)
}

/** 停止生成时，把还没吐出任何内容的空助手气泡删掉 */
function dropEmptyAssistant(): void {
  const run = activeRun
  activeRun = null
  if (!run) return
  useChatStore.setState((s) => ({
    conversations: s.conversations.map((c) =>
      c.id === run.convId
        ? {
            ...c,
            messages: c.messages.filter(
              (m) => m.id !== run.assistantId || m.content.trim() || m.reasoning?.trim(),
            ),
          }
        : c,
    ),
  }))
}

const ui = loadChatUi()

export interface ChatState {
  open: boolean
  width: number
  settings: AiSettings
  settingsOpen: boolean
  boardId: string | null
  conversations: ChatConversation[]
  activeId: string | null
  streaming: boolean
  error: string | null
  /** 测试连通性取回的模型列表 */
  models: string[]
  testing: boolean
  tested: boolean
  testError: string | null

  loadBoard: (boardId: string) => void
  setOpen: (open: boolean) => void
  setWidth: (width: number) => void
  setSettingsOpen: (open: boolean) => void
  updateSettings: (patch: Partial<AiSettings>) => void
  applyProvider: (id: string) => void
  testConnection: () => Promise<void>
  newConversation: () => string
  selectConversation: (id: string) => void
  renameConversation: (id: string, title: string) => void
  deleteConversation: (id: string) => void
  setError: (error: string | null) => void
  send: (text: string) => Promise<void>
  stop: () => void
}

export const useChatStore = create<ChatState>((set, get) => ({
  open: ui.open,
  width: ui.width,
  settings: loadSettings(),
  settingsOpen: false,
  boardId: null,
  conversations: [],
  activeId: null,
  streaming: false,
  error: null,
  models: [],
  testing: false,
  tested: false,
  testError: null,

  loadBoard: (boardId) => {
    if (get().boardId === boardId) return
    if (get().streaming) get().stop()
    // 切换图谱前先把上一张的对话落盘，避免防抖计时器写到新图谱名下
    window.clearTimeout(saveTimer)
    const prev = get()
    if (prev.boardId) saveConversations(prev.boardId, prev.conversations)
    runSeq += 1
    abortController = null
    const conversations = loadConversations(boardId)
    set({
      boardId,
      conversations,
      activeId: conversations[0]?.id ?? null,
      streaming: false,
      error: null,
      settingsOpen: false,
    })
  },

  setOpen: (open) => {
    set({ open })
    saveChatUi({ open, width: get().width })
  },

  setWidth: (width) => {
    const clamped = Math.min(CHAT_MAX_WIDTH, Math.max(CHAT_MIN_WIDTH, Math.round(width)))
    set({ width: clamped })
    window.clearTimeout(saveTimer)
    // 拖拽过程中只更新状态，稍后再落盘，避免每帧写 localStorage
    saveTimer = window.setTimeout(() => {
      const s = useChatStore.getState()
      saveChatUi({ open: s.open, width: s.width })
    }, 200)
  },

  setSettingsOpen: (open) => set({ settingsOpen: open }),

  updateSettings: (patch) => {
    const prev = get().settings
    const settings = { ...prev, ...patch }
    settings.reasoning = normalizeReasoning(settings.reasoning, getModelTraits(settings))
    const endpointChanged =
      (patch.baseURL !== undefined && patch.baseURL !== prev.baseURL) ||
      (patch.format !== undefined && patch.format !== prev.format) ||
      (patch.providerId !== undefined && patch.providerId !== prev.providerId)
    set({
      settings,
      ...(endpointChanged ? { models: [], tested: false, testError: null } : {}),
    })
    saveSettings(settings)
  },

  applyProvider: (id) => {
    const preset = findProvider(id)
    if (!preset) return
    const settings: AiSettings = {
      ...get().settings,
      providerId: preset.id,
      format: preset.format,
      baseURL: preset.baseURL,
      model: preset.models[0] ?? '',
      contextLimit: preset.contextLimit,
    }
    settings.reasoning = normalizeReasoning(settings.reasoning, getModelTraits(settings))
    set({ settings, models: [], tested: false, testError: null })
    saveSettings(settings)
  },

  testConnection: async () => {
    const s = get()
    if (s.testing) return
    set({ testing: true, testError: null })
    try {
      const models = await listModels(s.settings)
      const settings = { ...s.settings }
      if (!settings.model.trim() && models[0]) settings.model = models[0]
      settings.reasoning = normalizeReasoning(settings.reasoning, getModelTraits(settings))
      set({ models, tested: true, testing: false, settings })
      saveSettings(settings)
    } catch (err) {
      const message =
        err instanceof TypeError
          ? '网络请求失败：检查 Base URL、网络或跨域限制（CORS）'
          : err instanceof Error
            ? err.message
            : '测试失败'
      set({ testing: false, tested: false, testError: message })
    }
  },

  newConversation: () => {
    if (get().streaming) get().stop()
    const conversation: ChatConversation = {
      id: newId(),
      title: '新对话',
      messages: [],
      createdAt: now(),
      updatedAt: now(),
    }
    set((s) => ({
      conversations: [conversation, ...s.conversations],
      activeId: conversation.id,
      error: null,
    }))
    persistConversations()
    return conversation.id
  },

  selectConversation: (id) => {
    if (!get().conversations.some((c) => c.id === id)) return
    if (get().streaming && get().activeId !== id) get().stop()
    set({ activeId: id, error: null })
  },

  renameConversation: (id, title) => {
    const clean = title.trim()
    if (!clean) return
    set((s) => ({
      conversations: s.conversations.map((c) =>
        c.id === id ? { ...c, title: clean.slice(0, 40), updatedAt: now() } : c,
      ),
    }))
    schedulePersist()
  },

  deleteConversation: (id) => {
    if (get().streaming && activeRun?.convId === id) get().stop()
    const s = get()
    const conversations = s.conversations.filter((c) => c.id !== id)
    set({
      conversations,
      activeId: s.activeId === id ? (conversations[0]?.id ?? null) : s.activeId,
      error: null,
    })
    persistConversations()
  },

  setError: (error) => set({ error }),

  stop: () => {
    dropEmptyAssistant()
    abortController?.abort()
    abortController = null
    set({ streaming: false })
    persistConversations()
  },

  send: async (text) => {
    const content = text.trim()
    if (!content) return
    const s = get()
    if (s.streaming) return
    if (!s.boardId) {
      set({ error: '请先打开一张图谱' })
      return
    }
    if (!s.settings.model.trim() || !s.settings.baseURL.trim()) {
      set({ error: '先去设置里选择服务商、模型并填写 API Key', settingsOpen: true })
      return
    }
    if (!isConfigured(s.settings)) {
      set({ error: '先完成 AI 接入设置（Base URL / 模型 / API Key）', settingsOpen: true })
      return
    }

    // 没有会话时先建一个；标题取第一句话
    let conversation = s.conversations.find((c) => c.id === s.activeId)
    let conversations = s.conversations
    if (!conversation) {
      conversation = {
        id: newId(),
        title: content.slice(0, 24),
        messages: [],
        createdAt: now(),
        updatedAt: now(),
      }
      conversations = [conversation, ...conversations]
    }

    const userMessage: ChatMessage = {
      id: newId(),
      role: 'user',
      content,
      createdAt: now(),
    }
    const assistantMessage: ChatMessage = {
      id: newId(),
      role: 'assistant',
      content: '',
      createdAt: now(),
    }
    const history = [...conversation.messages, userMessage]
    const convId = conversation.id
    const assistantId = assistantMessage.id

    set({
      conversations: conversations.map((c) =>
        c.id === convId
          ? {
              ...c,
              title: c.messages.length === 0 ? content.slice(0, 24) : c.title,
              messages: [...c.messages, userMessage, assistantMessage],
              updatedAt: now(),
            }
          : c,
      ),
      activeId: convId,
      streaming: true,
      error: null,
    })
    persistConversations()

    const run = ++runSeq
    abortController = new AbortController()
    activeRun = { convId, assistantId }
    const plan = planPrompt(history, s.settings)

    const updateAssistant = (patch: (m: ChatMessage) => ChatMessage) => {
      if (run !== runSeq) return
      set((state) => ({
        conversations: state.conversations.map((c) =>
          c.id === convId
            ? {
                ...c,
                messages: c.messages.map((m) => (m.id === assistantId ? patch(m) : m)),
                updatedAt: now(),
              }
            : c,
        ),
      }))
      schedulePersist()
    }

    try {
      await streamChat(s.settings, plan.messages, abortController.signal, {
        onText: (delta) => updateAssistant((m) => ({ ...m, content: m.content + delta })),
        onReasoning: (delta) =>
          updateAssistant((m) => ({ ...m, reasoning: (m.reasoning ?? '') + delta })),
      })
      const after = useChatStore.getState()
      const message = after.conversations
        .find((c) => c.id === convId)
        ?.messages.find((m) => m.id === assistantId)
      if (!message?.content.trim() && !message?.reasoning?.trim()) {
        updateAssistant((m) => ({ ...m, content: '模型没有返回内容。', error: true }))
      }
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === 'AbortError'
      if (aborted) {
        if (run === runSeq) dropEmptyAssistant()
      } else {
        const message =
          err instanceof TypeError
            ? '网络请求失败：检查 Base URL、网络或跨域限制（CORS）'
            : err instanceof Error
              ? err.message
              : '请求失败'
        set({ error: message })
        updateAssistant((m) =>
          m.content.trim()
            ? m
            : { ...m, content: `请求失败：${message}`, error: true },
        )
      }
    } finally {
      if (run === runSeq) {
        set({ streaming: false })
        abortController = null
        activeRun = null
        persistConversations()
      }
    }
  },
}))
