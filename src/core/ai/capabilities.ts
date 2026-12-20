import type { AiSettings, ReasoningEffort } from './types'

export type ReasoningMode =
  | 'openai-effort'
  | 'anthropic-adaptive'
  | 'anthropic-budget'
  | 'gemini-level'
  | 'gemini-budget'
  | 'fixed'
  | 'none'

export interface ModelTraits {
  mode: ReasoningMode
  /** 该模型真正支持的思考强度选项（含 off） */
  efforts: ReasoningEffort[]
  /** 支持 service_tier: priority 的快速响应 */
  fast: boolean
  /** 支持 verbosity */
  verbosity: boolean
  note: string
}

const STANDARD: ReasoningEffort[] = ['off', 'low', 'medium', 'high']
const WITH_MINIMAL: ReasoningEffort[] = ['off', 'minimal', 'low', 'medium', 'high']

const NONE: ModelTraits = {
  mode: 'none',
  efforts: ['off'],
  fast: false,
  verbosity: false,
  note: '该模型没有单独的思考强度参数',
}

/**
 * 按“厂家 + 模型”判断能力，而不是只看厂家。
 * 参考各家 2026 文档：
 * - OpenAI GPT-5：reasoning_effort（minimal/low/medium/high）、service_tier=priority、verbosity
 * - OpenAI o 系列：reasoning_effort（low/medium/high）
 * - Anthropic 4.6+ / 5：thinking.type=adaptive + output_config.effort；
 *   4.5 及更早：thinking.type=enabled + budget_tokens
 * - Gemini 3：thinkingConfig.thinkingLevel；Gemini 2.5：thinkingConfig.thinkingBudget
 * - DeepSeek reasoner：固定思考，不可调
 */
export function getModelTraits(
  settings: Pick<AiSettings, 'providerId' | 'format' | 'model'>,
): ModelTraits {
  // OpenRouter 的模型名带厂家前缀，例如 openai/gpt-5.1
  const raw = settings.model.trim().toLowerCase()
  const model = raw.replace(/^[^/]+\//, '')
  const provider = settings.providerId

  if (settings.format === 'anthropic' || /^claude/.test(model)) {
    if (/claude-(sonnet|opus|haiku)-(4-[6-9]|5)|claude-.*(4\.[6-9]|5\.\d)/.test(model)) {
      return {
        mode: 'anthropic-adaptive',
        efforts: STANDARD,
        fast: false,
        verbosity: false,
        note: '自适应思考：用 output_config.effort 控制深度',
      }
    }
    if (/claude/.test(model)) {
      return {
        mode: 'anthropic-budget',
        efforts: STANDARD,
        fast: false,
        verbosity: false,
        note: '固定预算思考：用 thinking.budget_tokens 控制深度',
      }
    }
    return NONE
  }

  if (settings.format === 'google' || /^gemini/.test(model)) {
    if (/gemini-3/.test(model)) {
      const pro = /pro/.test(model)
      return {
        mode: 'gemini-level',
        efforts: pro ? STANDARD : WITH_MINIMAL,
        fast: false,
        verbosity: false,
        note: 'Gemini 3 不能完全关闭思考，关闭时用最低档；thinkingLevel 控制深度',
      }
    }
    if (/gemini-2\.5/.test(model)) {
      return {
        mode: 'gemini-budget',
        efforts: STANDARD,
        fast: false,
        verbosity: false,
        note: 'Gemini 2.5：用 thinkingConfig.thinkingBudget 控制深度',
      }
    }
    return NONE
  }

  if (provider === 'deepseek' && /reasoner/.test(model)) {
    return {
      mode: 'fixed',
      efforts: ['off'],
      fast: false,
      verbosity: false,
      note: 'deepseek-reasoner 固定思考，强度不可调',
    }
  }

  if (/^gpt-5/.test(model)) {
    return {
      mode: 'openai-effort',
      efforts: WITH_MINIMAL,
      fast: provider === 'openai',
      verbosity: true,
      note: 'GPT-5：reasoning_effort，支持快速响应与回答详细度',
    }
  }

  if (/^o[1-9]/.test(model)) {
    return {
      mode: 'openai-effort',
      efforts: STANDARD,
      fast: false,
      verbosity: false,
      note: 'o 系列：reasoning_effort（low / medium / high）',
    }
  }

  if (provider === 'openrouter' && /(gpt-5|o[1-9]|claude|gemini-3|deepseek-r1)/.test(model)) {
    return {
      mode: 'openai-effort',
      efforts: STANDARD,
      fast: false,
      verbosity: false,
      note: 'OpenRouter：用统一的 reasoning.effort 透传',
    }
  }

  return NONE
}

/** 模型切换后，把不支持的思考强度收回到 off */
export function normalizeReasoning(
  reasoning: ReasoningEffort,
  traits: ModelTraits,
): ReasoningEffort {
  return traits.efforts.includes(reasoning) ? reasoning : 'off'
}
