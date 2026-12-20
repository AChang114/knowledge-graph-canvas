/** AI 对话的数据模型：设置、消息、会话 */

export type AiFormat = 'openai' | 'anthropic' | 'google'
export type ReasoningEffort = 'off' | 'minimal' | 'low' | 'medium' | 'high'
export type Verbosity = 'default' | 'low' | 'medium' | 'high'

export interface AiSettings {
  providerId: string
  /** 接口格式：OpenAI 兼容 / Anthropic Messages / Google Gemini */
  format: AiFormat
  baseURL: string
  apiKey: string
  model: string
  /** 上下文窗口（tokens） */
  contextLimit: number
  /** 上下文策略：自动按模型窗口算；手动按轮数 / 字数上限裁剪 */
  contextMode: 'auto' | 'manual'
  /** 每次请求最多带最近多少轮对话（1 轮 = 一问一答） */
  historyTurns: number
  /** 单次请求最多带多少字（字符数，中文按字算） */
  maxInputChars: number
  /** 最多输出 tokens */
  maxOutputTokens: number
  /** 思考强度；会按具体模型映射到不同参数，不支持的模型不发 */
  reasoning: ReasoningEffort
  /** 快速响应（OpenAI GPT-5 系列的 priority 服务层级） */
  fast: boolean
  /** 回答详细度（GPT-5 系列的 verbosity） */
  verbosity: Verbosity
  /** 框内文本整理单独指定的模型；留空表示跟随对话模型 */
  transformModel: string
  /** 整理时是否连标题一起处理 */
  transformIncludeTitle: boolean
  /** 优化口语表达时是否保留原有分段 */
  transformKeepParagraphs: boolean
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** 推理模型的思考过程（可折叠显示） */
  reasoning?: string
  createdAt: number
  /** 请求失败时保留错误说明 */
  error?: boolean
}

export interface ChatConversation {
  id: string
  title: string
  messages: ChatMessage[]
  createdAt: number
  updatedAt: number
}

export interface ChatUiState {
  open: boolean
  width: number
}

export const CHAT_MIN_WIDTH = 300
export const CHAT_MAX_WIDTH = 560
export const CANVAS_MIN_WIDTH = 360
export const INSPECTOR_WIDTH = 264
export const SYSTEM_PROMPT = [
  '你是「知识图谱」本地编辑器里的学习助手。当前对话不会自动读取画布内容；',
  '如果用户问“这张图 / 这些框 / 我写的笔记”，先说明你看不到画布，请对方粘贴标题或正文，再基于粘贴内容回答。',
  '',
  '回答要求：',
  '1. 用用户使用的语言回答，默认中文；先给结论，再给必要解释，不要复述问题。',
  '2. 结构清晰：短段落、Markdown 列表、小标题；代码用带语言标记的 ``` 代码块；',
  '   不要输出表格、图片或 HTML。',
  '3. 不确定就明确说明不确定，并给出验证方法；不要编造来源、链接或数据。',
  '4. 用户要把内容整理进图谱时，给出可直接落成「框标题 + 正文 + 关系词」的结构；',
  '   关系词尽量短，如“导致 / 包含 / 对比 / 反例 / 前提”。',
  '5. 除非用户要求展开，否则保持精炼，优先给一个可执行的下一步。',
].join('\n')
