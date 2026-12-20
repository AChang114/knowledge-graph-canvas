import type { AiSettings } from './types'
import { streamChat } from './client'
import { cryptoId } from '../../types/board'

/** 框内右下角菜单里的两个动作 */
export type TransformKind = 'polish' | 'layout'

export interface TransformOption {
  kind: TransformKind
  label: string
  hint: string
}

export const TRANSFORM_OPTIONS: TransformOption[] = [
  {
    kind: 'polish',
    label: '优化口语表达',
    hint: '删语气词、修标点、去掉说错后反悔的旧说法',
  },
  {
    kind: 'layout',
    label: '重新排版',
    hint: '不删内容，只调整内容顺序与分段结构',
  },
]

const SYSTEM =
  '你是知识图谱编辑器里的文本整理助手。只输出整理结果本身：不要解释、不要寒暄、不要写“以下是”，不要用代码块包裹。'

const POLISH_RULES = [
  '任务：清理口语输入留下的痕迹，只做删减与标点修正。',
  '',
  '允许做：',
  '1. 删除语气词、口癖和填充词，例如：嗯、呃、啊、哦、唉、那个、就是、就是说、然后呢、这个这个、你知道吧。',
  '2. 删除明显的叠词口误（例如“这个这个”“我们我们”只保留一个）。',
  '3. 修正明显不合理的标点：补齐句末标点；把连写的问号 / 感叹号收敛成一个；删掉句首多余的逗号或空格；理顺句中乱断的逗号。',
  '4. 说话人中途反悔时（例如先讲一件事，紧接着说“不行不行 / 不对 / 我重说”，然后给出新说法），删掉被否定的旧说法，只保留最后一次的说法。',
  '',
  '禁止做：',
  '- 不许改写、润色、替换任何词语或句式；',
  '- 不许调整内容的先后顺序；',
  '- 不许合并或拆分段落（反悔删句导致段落空了除外），不许新增任何信息，不许加小标题；',
  '- 拿不准该不该删时，保留原文。',
]

const LAYOUT_RULES = [
  '任务：在不删除任何信息的前提下，优化内容的组织顺序与排版。',
  '',
  '允许做：',
  '1. 调整内容顺序：同一主题、同一层级的信息放在一起；结论、前提、例子、补充说明按阅读顺序重排。',
  '2. 调整排版：合理分段；并列项每行以「- 」开头做成列表；必要时可以加非常简短的小标题（小标题只能概括原文用词，不得引入新信息）。',
  '3. 为了衔接可以微调连接词（例如把“然后”改成“其次”），但不得改变原句意思。',
  '',
  '禁止做：',
  '- 不许删除任何信息点、例子、限定条件或数据；',
  '- 不许新增原文没有的事实、结论或例子；',
  '- 不许把具体内容改写成更概括的说法。',
]

export function transformSettings(settings: AiSettings): AiSettings {
  const model = settings.transformModel.trim()
  return model ? { ...settings, model } : settings
}

function buildPrompt(
  kind: TransformKind,
  input: { title: string; body: string },
  settings: AiSettings,
): string {
  const rules = kind === 'polish' ? [...POLISH_RULES] : [...LAYOUT_RULES]
  if (kind === 'polish') {
    rules.push(
      settings.transformKeepParagraphs
        ? '5. 保留原有分段：原文的段落划分不要合并或拆开。'
        : '5. 可以按语义重新分段，但不许调整句子先后顺序。',
    )
  }
  const parts = [rules.join('\n'), '']
  if (settings.transformIncludeTitle && input.title.trim()) {
    parts.push(
      '标题也要一起处理（规则同上），并按下面的格式输出，标记之外不要有任何内容：',
      '<标题>',
      '处理后的标题',
      '</标题>',
      '<正文>',
      '处理后的正文',
      '</正文>',
      '',
      '【原标题】',
      input.title,
      '',
    )
  } else {
    parts.push('只输出正文纯文本，段落之间空一行，不要输出标题。', '')
  }
  parts.push('【原文】', input.body)
  return parts.join('\n')
}

/** 去掉模型偶尔包上的代码块围栏 */
function stripFence(text: string): string {
  const trimmed = text.trim()
  const fence = /^```[a-zA-Z]*\n([\s\S]*?)\n```$/.exec(trimmed)
  return fence ? fence[1].trim() : trimmed
}

export interface TransformResult {
  title?: string
  body: string
}

/** 调一次模型做文本整理；返回纯文本结果 */
export async function runTransform(
  settings: AiSettings,
  kind: TransformKind,
  input: { title: string; body: string },
  signal: AbortSignal,
): Promise<TransformResult> {
  const prompt = buildPrompt(kind, input, settings)
  let text = ''
  await streamChat(
    transformSettings(settings),
    [{ id: cryptoId(), role: 'user', content: prompt, createdAt: Date.now() }],
    signal,
    {
      onText: (delta) => {
        text += delta
      },
      onReasoning: () => {},
    },
    SYSTEM,
  )

  const clean = stripFence(text)
  const title = /<标题>([\s\S]*?)<\/标题>/.exec(clean)?.[1]?.trim()
  const body = /<正文>([\s\S]*?)<\/正文>/.exec(clean)?.[1]?.trim()
  if (body) return { title: title || undefined, body }
  // 没按格式返回时整段当正文，标题保持不动
  return { body: clean.replace(/<\/?(标题|正文)>/g, '').trim() }
}

const BLOCK_TAGS = /^(p|div|li|h[1-6]|blockquote|section|article)$/

/** 富文本正文 → 纯文本（列表转「- 」） */
export function plainTextFromHtml(html: string): string {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const root = doc.body.firstElementChild ?? doc.body
  let out = ''
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? ''
      return
    }
    if (!(node instanceof HTMLElement)) return
    const tag = node.tagName.toLowerCase()
    if (tag === 'br') {
      out += '\n'
      return
    }
    if (tag === 'li') out += '- '
    for (const child of Array.from(node.childNodes)) walk(child)
    if (BLOCK_TAGS.test(tag)) out += '\n'
  }
  walk(root)
  return out
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function inlineHtml(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
}

/** 纯文本 → 正文 HTML：空行分段、`- ` 变列表、`**粗体**` 保留 */
export function htmlFromPlainText(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: string[] = []
  let paragraph: string[] = []
  let list: string[] = []
  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(`<p>${paragraph.map(inlineHtml).join('<br>')}</p>`)
      paragraph = []
    }
  }
  const flushList = () => {
    if (list.length) {
      blocks.push(`<ul>${list.map((item) => `<li>${inlineHtml(item)}</li>`).join('')}</ul>`)
      list = []
    }
  }
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) {
      flushParagraph()
      flushList()
      continue
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line)
    if (bullet) {
      flushParagraph()
      list.push(bullet[1])
      continue
    }
    flushList()
    paragraph.push(line)
  }
  flushParagraph()
  flushList()
  return blocks.join('')
}
