import type { AiFormat, AiSettings } from './types'

export interface ProviderPreset {
  id: string
  name: string
  /** 接口格式，决定请求体与流式解析方式 */
  format: AiFormat
  baseURL: string
  models: string[]
  /** 默认上下文长度（tokens） */
  contextLimit: number
  note?: string
}

/**
 * 主流厂家 / 本地服务的预设。
 * 做法参考 LobeChat、Chatbox、LibreChat 的端点配置：先选厂家带出 baseURL 与格式，
 * 再允许手动覆盖成任意 OpenAI 兼容地址。
 */
export const PROVIDERS: ProviderPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    format: 'openai',
    baseURL: 'https://api.openai.com/v1',
    models: ['gpt-5.1', 'gpt-5', 'gpt-4o'],
    contextLimit: 128000,
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    format: 'anthropic',
    baseURL: 'https://api.anthropic.com',
    models: ['claude-sonnet-4-6', 'claude-opus-4-6', 'claude-haiku-4-5'],
    contextLimit: 200000,
  },
  {
    id: 'google',
    name: 'Google Gemini',
    format: 'google',
    baseURL: 'https://generativelanguage.googleapis.com',
    models: ['gemini-3.1-pro-preview', 'gemini-3-flash', 'gemini-2.5-flash'],
    contextLimit: 1000000,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    format: 'openai',
    baseURL: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    contextLimit: 64000,
  },
  {
    id: 'moonshot',
    name: 'Moonshot Kimi',
    format: 'openai',
    baseURL: 'https://api.moonshot.cn/v1',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
    contextLimit: 128000,
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    format: 'openai',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4-plus', 'glm-4-air', 'glm-z1-air'],
    contextLimit: 128000,
  },
  {
    id: 'qwen',
    name: '通义千问',
    format: 'openai',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
    contextLimit: 128000,
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    format: 'openai',
    baseURL: 'https://api.siliconflow.cn/v1',
    models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
    contextLimit: 64000,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    format: 'openai',
    baseURL: 'https://openrouter.ai/api/v1',
    models: ['openai/gpt-4o', 'anthropic/claude-3.7-sonnet', 'google/gemini-2.0-flash-001'],
    contextLimit: 128000,
  },
  {
    id: 'ollama',
    name: 'Ollama（本地）',
    format: 'openai',
    baseURL: 'http://localhost:11434/v1',
    models: ['qwen2.5:7b', 'llama3.1:8b'],
    contextLimit: 32000,
    note: '本地服务通常不需要 API Key',
  },
  {
    id: 'lmstudio',
    name: 'LM Studio（本地）',
    format: 'openai',
    baseURL: 'http://localhost:1234/v1',
    models: ['local-model'],
    contextLimit: 32000,
    note: '本地服务通常不需要 API Key',
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 兼容接口',
    format: 'openai',
    baseURL: '',
    models: [],
    contextLimit: 128000,
  },
]

export const DEFAULT_PROVIDER_ID = 'deepseek'

export function findProvider(id: string): ProviderPreset | undefined {
  return PROVIDERS.find((p) => p.id === id)
}

export const DEFAULT_SETTINGS: AiSettings = {
  providerId: DEFAULT_PROVIDER_ID,
  format: findProvider(DEFAULT_PROVIDER_ID)?.format ?? 'openai',
  baseURL: findProvider(DEFAULT_PROVIDER_ID)?.baseURL ?? '',
  apiKey: '',
  model: findProvider(DEFAULT_PROVIDER_ID)?.models[0] ?? '',
  contextLimit: findProvider(DEFAULT_PROVIDER_ID)?.contextLimit ?? 128000,
  contextMode: 'auto',
  historyTurns: 6,
  maxInputChars: 6000,
  maxOutputTokens: 2048,
  reasoning: 'off',
  fast: false,
  verbosity: 'default',
  transformModel: '',
  transformIncludeTitle: false,
  transformKeepParagraphs: true,
}
