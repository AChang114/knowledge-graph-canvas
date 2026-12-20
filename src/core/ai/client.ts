import type { AiSettings, ChatMessage, ReasoningEffort } from './types'
import { SYSTEM_PROMPT } from './types'
import { getModelTraits, normalizeReasoning } from './capabilities'

export interface StreamHandlers {
  onText: (delta: string) => void
  onReasoning: (delta: string) => void
}

function trimBase(base: string): string {
  return base.trim().replace(/\/+$/, '')
}

export function isLocalEndpoint(baseURL: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(
    baseURL.trim(),
  )
}

export function isConfigured(settings: AiSettings): boolean {
  if (!settings.baseURL.trim() || !settings.model.trim()) return false
  return Boolean(settings.apiKey.trim()) || isLocalEndpoint(settings.baseURL)
}

function openaiEndpoint(baseURL: string): string {
  const base = trimBase(baseURL)
  if (!base) throw new Error('请先在设置里填写 Base URL')
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
}

function anthropicEndpoint(baseURL: string): string {
  const base = trimBase(baseURL) || 'https://api.anthropic.com'
  if (base.endsWith('/messages')) return base
  if (/\/v\d+(?:beta)?$/i.test(base)) return `${base}/messages`
  return `${base}/v1/messages`
}

function googleEndpoint(baseURL: string, model: string): string {
  const base = trimBase(baseURL) || 'https://generativelanguage.googleapis.com'
  const root = /\/v\d+(?:beta)?$/i.test(base) ? base : `${base}/v1beta`
  return `${root}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
}

function openaiModelsEndpoint(baseURL: string): string {
  const base = trimBase(baseURL).replace(/\/chat\/completions$/i, '')
  if (!base) throw new Error('请先在设置里填写 Base URL')
  return base.endsWith('/models') ? base : `${base}/models`
}

function anthropicModelsEndpoint(baseURL: string): string {
  const base = trimBase(baseURL) || 'https://api.anthropic.com'
  if (base.endsWith('/models')) return base
  if (/\/v\d+(?:beta)?$/i.test(base)) return `${base}/models`
  return `${base}/v1/models`
}

function googleModelsEndpoint(baseURL: string): string {
  const base = trimBase(baseURL) || 'https://generativelanguage.googleapis.com'
  const root = /\/v\d+(?:beta)?$/i.test(base) ? base : `${base}/v1beta`
  return `${root}/models?pageSize=200`
}

/** 测试连通性并取回模型列表（只读，不产生推理费用） */
export async function listModels(settings: AiSettings): Promise<string[]> {
  if (!settings.baseURL.trim()) throw new Error('请先填写 Base URL')
  if (!settings.apiKey.trim() && !isLocalEndpoint(settings.baseURL)) {
    throw new Error('请先填写 API Key')
  }

  const headers: Record<string, string> = {}
  let url: string
  if (settings.format === 'anthropic') {
    url = anthropicModelsEndpoint(settings.baseURL)
    headers['x-api-key'] = settings.apiKey.trim()
    headers['anthropic-version'] = '2023-06-01'
    headers['anthropic-dangerous-direct-browser-access'] = 'true'
  } else if (settings.format === 'google') {
    url = googleModelsEndpoint(settings.baseURL)
    headers['x-goog-api-key'] = settings.apiKey.trim()
  } else {
    url = openaiModelsEndpoint(settings.baseURL)
    if (settings.apiKey.trim()) headers.authorization = `Bearer ${settings.apiKey.trim()}`
    if (/openrouter\.ai/i.test(settings.baseURL)) {
      headers['HTTP-Referer'] = location.origin
      headers['X-Title'] = '知识图谱'
    }
  }

  const res = await fetch(url, { headers })
  await assertOk(res)
  let json: {
    data?: { id?: string }[]
    models?: { name?: string; supportedGenerationMethods?: string[] }[]
  }
  try {
    json = (await res.json()) as typeof json
  } catch {
    throw new Error('接口返回的不是 JSON，可能不是模型列表地址')
  }

  let models: string[]
  if (settings.format === 'google') {
    models = (json.models ?? [])
      .filter(
        (m) =>
          !m.supportedGenerationMethods ||
          m.supportedGenerationMethods.includes('generateContent'),
      )
      .map((m) => String(m.name ?? '').replace(/^models\//, ''))
  } else {
    models = (json.data ?? []).map((m) => String(m.id ?? ''))
  }
  models = [...new Set(models.filter(Boolean))]
  // 列表里常混着 embedding / 语音模型，能过滤就过滤，但不过滤到空
  const chatModels = models.filter(
    (m) => !/embed|whisper|tts|dall-e|moderation|rerank/i.test(m),
  )
  if (chatModels.length > 0) models = chatModels
  models.sort((a, b) => a.localeCompare(b))
  if (models.length === 0) throw new Error('接口可访问，但没有返回可用模型')
  return models
}

/** 把 HTTP 错误尽量翻译成可读的文案 */
async function assertOk(res: Response): Promise<void> {
  if (res.ok) return
  let detail = ''
  try {
    const text = await res.text()
    try {
      const json = JSON.parse(text) as {
        error?: { message?: string } | string
        message?: string
      }
      const err = json.error
      detail = typeof err === 'string' ? err : (err?.message ?? json.message ?? '')
    } catch {
      detail = text.slice(0, 300)
    }
  } catch {
    // 忽略读取失败
  }
  throw new Error(`请求失败（${res.status}）${detail ? `：${detail}` : ''}`)
}

async function* sseData(res: Response): AsyncGenerator<string> {
  if (!res.body) throw new Error('接口没有返回流式内容')
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index).replace(/\r$/, '')
      buffer = buffer.slice(index + 1)
      if (line.startsWith('data:')) {
        const data = line.slice(5).trim()
        if (data) yield data
      }
      index = buffer.indexOf('\n')
    }
  }
  const rest = buffer.trim()
  if (rest.startsWith('data:')) {
    const data = rest.slice(5).trim()
    if (data) yield data
  }
}

function contentText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value
      .map((part) =>
        part && typeof part === 'object' && 'text' in part
          ? String((part as { text?: unknown }).text ?? '')
          : '',
      )
      .join('')
  }
  return ''
}

function thinkingBudget(effort: ReasoningEffort): number {
  if (effort === 'low') return 1024
  if (effort === 'medium') return 4096
  if (effort === 'high') return 8192
  return 0
}

function googleThinkingBudget(effort: ReasoningEffort): number {
  if (effort === 'low') return 1024
  if (effort === 'medium') return 8192
  if (effort === 'high') return 24576
  return 0
}

async function streamOpenAI(
  settings: AiSettings,
  messages: ChatMessage[],
  signal: AbortSignal,
  handlers: StreamHandlers,
  system: string,
): Promise<void> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (settings.apiKey.trim()) headers.authorization = `Bearer ${settings.apiKey.trim()}`
  if (/openrouter\.ai/i.test(settings.baseURL)) {
    headers['HTTP-Referer'] = location.origin
    headers['X-Title'] = '知识图谱'
  }

  const body: Record<string, unknown> = {
    model: settings.model.trim(),
    stream: true,
    messages: [
      { role: 'system', content: system },
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ],
  }
  const bare = settings.model.trim().toLowerCase().replace(/^[^/]+\//, '')
  const reasoningModel = /^(o[1-9]|gpt-5)/i.test(bare)
  if (reasoningModel) body.max_completion_tokens = settings.maxOutputTokens
  else body.max_tokens = settings.maxOutputTokens

  const traits = getModelTraits(settings)
  const effort = normalizeReasoning(settings.reasoning, traits)
  const openrouter = /openrouter\.ai/i.test(settings.baseURL)
  if (effort !== 'off' && traits.mode === 'openai-effort') {
    // OpenRouter 用统一的 reasoning.effort，直连 OpenAI 用 reasoning_effort
    if (openrouter) body.reasoning = { effort }
    else body.reasoning_effort = effort
  }
  if (traits.fast && settings.fast) body.service_tier = 'priority'
  if (traits.verbosity && settings.verbosity !== 'default') {
    body.verbosity = settings.verbosity
  }

  const res = await fetch(openaiEndpoint(settings.baseURL), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  })
  await assertOk(res)

  for await (const data of sseData(res)) {
    if (data === '[DONE]') break
    let json: {
      choices?: { delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown } }[]
      error?: { message?: string } | string
    }
    try {
      json = JSON.parse(data)
    } catch {
      continue
    }
    if (json.error) {
      throw new Error(
        typeof json.error === 'string' ? json.error : (json.error.message ?? '接口返回了错误'),
      )
    }
    const delta = json.choices?.[0]?.delta
    if (!delta) continue
    const text = contentText(delta.content)
    if (text) handlers.onText(text)
    const reasoning = contentText(delta.reasoning_content ?? delta.reasoning)
    if (reasoning) handlers.onReasoning(reasoning)
  }
}

async function streamAnthropic(
  settings: AiSettings,
  messages: ChatMessage[],
  signal: AbortSignal,
  handlers: StreamHandlers,
  system: string,
): Promise<void> {
  const traits = getModelTraits(settings)
  const effort = normalizeReasoning(settings.reasoning, traits)
  const budget = effort === 'off' ? 0 : thinkingBudget(effort)
  const maxTokens = budget > 0 ? Math.max(settings.maxOutputTokens, budget + 1024) : settings.maxOutputTokens
  const body: Record<string, unknown> = {
    model: settings.model.trim(),
    system,
    max_tokens: maxTokens,
    stream: true,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  }
  if (effort !== 'off' && traits.mode === 'anthropic-adaptive') {
    body.thinking = { type: 'adaptive' }
    body.output_config = { effort }
  } else if (budget > 0 && traits.mode === 'anthropic-budget') {
    body.thinking = { type: 'enabled', budget_tokens: budget }
  }

  const res = await fetch(anthropicEndpoint(settings.baseURL), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': settings.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(body),
    signal,
  })
  await assertOk(res)

  for await (const data of sseData(res)) {
    let json: {
      type?: string
      delta?: { type?: string; text?: string; thinking?: string }
      error?: { message?: string }
    }
    try {
      json = JSON.parse(data)
    } catch {
      continue
    }
    if (json.type === 'error') {
      throw new Error(json.error?.message ?? 'Anthropic 返回了错误')
    }
    if (json.type !== 'content_block_delta' || !json.delta) continue
    if (json.delta.type === 'text_delta' && json.delta.text) handlers.onText(json.delta.text)
    if (json.delta.type === 'thinking_delta' && json.delta.thinking) {
      handlers.onReasoning(json.delta.thinking)
    }
  }
}

async function streamGoogle(
  settings: AiSettings,
  messages: ChatMessage[],
  signal: AbortSignal,
  handlers: StreamHandlers,
  system: string,
): Promise<void> {
  const traits = getModelTraits(settings)
  const effort = normalizeReasoning(settings.reasoning, traits)
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: settings.maxOutputTokens,
  }
  if (traits.mode === 'gemini-level') {
    // Gemini 3 不能完全关闭思考：off 取它能给的最低档
    const level =
      effort === 'off' ? (traits.efforts.includes('minimal') ? 'minimal' : 'low') : effort
    generationConfig.thinkingConfig = { thinkingLevel: level }
  } else if (traits.mode === 'gemini-budget') {
    const budget = googleThinkingBudget(effort)
    if (budget > 0) {
      generationConfig.thinkingConfig = { thinkingBudget: budget }
    } else if (/flash/.test(settings.model.toLowerCase())) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 }
    }
  }

  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    generationConfig,
  }

  const res = await fetch(googleEndpoint(settings.baseURL, settings.model.trim()), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': settings.apiKey.trim(),
    },
    body: JSON.stringify(body),
    signal,
  })
  await assertOk(res)

  for await (const data of sseData(res)) {
    let json: {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]
      error?: { message?: string }
    }
    try {
      json = JSON.parse(data)
    } catch {
      continue
    }
    if (json.error) throw new Error(json.error.message ?? 'Gemini 返回了错误')
    const parts = json.candidates?.[0]?.content?.parts ?? []
    for (const part of parts) {
      if (typeof part.text !== 'string' || !part.text) continue
      if (part.thought) handlers.onReasoning(part.text)
      else handlers.onText(part.text)
    }
  }
}

/** 统一的流式入口：按接口格式分发；system 可覆盖默认的对话系统提示 */
export async function streamChat(
  settings: AiSettings,
  messages: ChatMessage[],
  signal: AbortSignal,
  handlers: StreamHandlers,
  system: string = SYSTEM_PROMPT,
): Promise<void> {
  if (!settings.baseURL.trim()) throw new Error('请先在设置里填写 Base URL')
  if (!settings.model.trim()) throw new Error('请先在设置里填写模型名')
  if (!settings.apiKey.trim() && !isLocalEndpoint(settings.baseURL)) {
    throw new Error('请先在设置里填写 API Key')
  }
  if (messages.length === 0) throw new Error('没有可发送的内容')

  if (settings.format === 'anthropic') {
    await streamAnthropic(settings, messages, signal, handlers, system)
  } else if (settings.format === 'google') {
    await streamGoogle(settings, messages, signal, handlers, system)
  } else {
    await streamOpenAI(settings, messages, signal, handlers, system)
  }
}
