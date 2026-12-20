import { cryptoId } from '../types/board'

/**
 * 轻量富文本：正文直接存 HTML，编辑用 contenteditable。
 * 这里集中处理 HTML 清洗、文字锚点、字号包裹、选区记忆。
 */

const ALLOWED_TAGS = new Set([
  'P', 'DIV', 'BR', 'STRONG', 'B', 'EM', 'I', 'S', 'STRIKE', 'SPAN',
  'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'H1', 'H2', 'H3', 'HR',
  'IMG',
])
const ALLOWED_STYLES = new Set([
  'color', 'background-color', 'font-size', 'font-weight', 'font-style',
])

function cleanStyle(style: string): string {
  const probe = document.createElement('span')
  probe.style.cssText = style
  const out: string[] = []
  for (let i = 0; i < probe.style.length; i++) {
    const name = probe.style[i]
    if (ALLOWED_STYLES.has(name)) out.push(`${name}: ${probe.style.getPropertyValue(name)}`)
  }
  return out.join('; ')
}

function cleanNode(node: Node): Node[] {
  if (node.nodeType === Node.TEXT_NODE) return [document.createTextNode(node.textContent ?? '')]
  if (!(node instanceof Element)) return []

  const children = Array.from(node.childNodes).flatMap(cleanNode)
  const tag = node.tagName

  // execCommand / 旧内容可能产生 <font>，统一转成 span
  if (tag === 'FONT') {
    const span = document.createElement('span')
    const color = node.getAttribute('color')
    const size = Number(node.getAttribute('size'))
    if (color) span.style.color = color
    if (size >= 1 && size <= 7) span.style.fontSize = `${[0, 11, 12, 14, 16, 18, 22, 28][size]}px`
    span.append(...children)
    return [span]
  }

  if (!ALLOWED_TAGS.has(tag)) return children

  const el = document.createElement(tag.toLowerCase())
  if (tag === 'IMG') {
    // 图片只接受内嵌 data URL / blob / https，其它来源直接丢掉
    const src = node.getAttribute('src') ?? ''
    if (!/^(data:image\/|blob:|https?:)/i.test(src)) return []
    el.setAttribute('src', src)
    const alt = node.getAttribute('alt')
    if (alt) el.setAttribute('alt', alt)
    return [el]
  }
  const anchorId = node.getAttribute('data-anchor-id')
  if (anchorId && /^[\w-]+$/.test(anchorId)) el.setAttribute('data-anchor-id', anchorId)
  const style = node.getAttribute('style')
  if (style) {
    const clean = cleanStyle(style)
    if (clean) el.setAttribute('style', clean)
  }
  el.append(...children)
  return [el]
}

/** 只保留安全的标签 / 行内样式 / 锚点 id，粘贴和旧数据都经过这里 */
export function sanitizeHtml(html: string): string {
  if (!html) return ''
  const template = document.createElement('template')
  template.innerHTML = html
  const root = document.createElement('div')
  root.append(...Array.from(template.content.childNodes).flatMap(cleanNode))
  return root.innerHTML
}

export function isBodyEmpty(html: string): boolean {
  if (!html) return true
  const div = document.createElement('div')
  div.innerHTML = html
  return !(div.textContent ?? '').trim()
}

function editorRootOf(range: Range): HTMLElement | null {
  const node = range.commonAncestorContainer
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
  return el?.closest<HTMLElement>('[contenteditable="true"]') ?? null
}

function textNodesInRange(range: Range): Text[] {
  const root = editorRootOf(range)
  if (!root) return []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const out: Text[] = []
  let node = walker.nextNode()
  while (node) {
    try {
      if (range.intersectsNode(node)) out.push(node as Text)
    } catch {
      // 选区已被 DOM 变化破坏，直接放弃
      return []
    }
    node = walker.nextNode()
  }
  return out
}

/** 按文本节点切开选区并逐个包 wrapper；返回包好的元素 */
function wrapRange(range: Range, make: () => HTMLElement): HTMLElement[] {
  const wrappers: HTMLElement[] = []
  for (const original of textNodesInRange(range)) {
    let node = original
    const start = node === range.startContainer ? range.startOffset : 0
    const end = node === range.endContainer ? range.endOffset : node.length
    if (start >= end) continue
    if (end < node.length) node.splitText(end)
    if (start > 0) node = node.splitText(start)
    const wrapper = make()
    node.parentNode?.insertBefore(wrapper, node)
    wrapper.appendChild(node)
    wrappers.push(wrapper)
  }
  return wrappers
}

function selectWrappers(wrappers: HTMLElement[]): void {
  if (wrappers.length === 0) return
  const selection = document.getSelection()
  if (!selection) return
  const range = document.createRange()
  range.setStartBefore(wrappers[0])
  range.setEndAfter(wrappers[wrappers.length - 1])
  selection.removeAllRanges()
  selection.addRange(range)
}

/** 选区内已有锚点时直接复用（一个文字区间只保留一个锚点 id） */
export function findAnchorIdInRange(range: Range): string | null {
  const start =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement
  const closest = start?.closest('[data-anchor-id]')?.getAttribute('data-anchor-id')
  if (closest) return closest
  const fragment = range.cloneContents()
  return fragment.querySelector('[data-anchor-id]')?.getAttribute('data-anchor-id') ?? null
}

/** 给选区打锚点，返回新的锚点 id 和编辑区 HTML */
export function wrapRangeWithAnchor(range: Range): { id: string; html: string } | null {
  const root = editorRootOf(range)
  if (!root) return null
  const existing = findAnchorIdInRange(range)
  if (existing) return { id: existing, html: root.innerHTML }

  const id = cryptoId()
  const wrappers = wrapRange(range, () => {
    const span = document.createElement('span')
    span.setAttribute('data-anchor-id', id)
    return span
  })
  if (wrappers.length === 0) return null
  selectWrappers(wrappers)
  return { id, html: root.innerHTML }
}

/** 给选区套一层带样式的 span（颜色 / 高亮 / 字号），样式值可以是 CSS 变量 */
export function wrapRangeWithStyle(range: Range, style: Record<string, string>): string | null {
  const root = editorRootOf(range)
  if (!root) return null
  const wrappers = wrapRange(range, () => {
    const span = document.createElement('span')
    for (const [name, value] of Object.entries(style)) span.style.setProperty(name, value)
    return span
  })
  if (wrappers.length === 0) return null
  selectWrappers(wrappers)
  return root.innerHTML
}

export function wrapRangeWithFontSize(range: Range, size: string): string | null {
  return wrapRangeWithStyle(range, { 'font-size': size })
}

/** 去掉选区内某个行内样式（颜色 / 高亮 / 字号），保留 DOM 结构以免选区失效 */
export function removeStyleFromSelection(range: Range, property: string): string | null {
  const root = editorRootOf(range)
  if (!root) return null
  const targets = Array.from(root.querySelectorAll<HTMLElement>('[style]')).filter((el) => {
    if (!el.style.getPropertyValue(property)) return false
    try {
      return range.intersectsNode(el)
    } catch {
      return false
    }
  })
  for (const el of targets) {
    el.style.removeProperty(property)
    if (!el.getAttribute('style') && !el.hasAttribute('data-anchor-id')) {
      el.removeAttribute('style')
    }
  }
  return root.innerHTML
}

export function getAnchorClientRects(anchorId: string): DOMRect[] {
  const escaped =
    typeof CSS !== 'undefined' && CSS.escape
      ? CSS.escape(anchorId)
      : anchorId.replace(/["\\]/g, '\\$&')
  const out: DOMRect[] = []
  document.querySelectorAll<HTMLElement>(`[data-anchor-id="${escaped}"]`).forEach((el) => {
    for (const rect of Array.from(el.getClientRects())) out.push(rect)
  })
  return out
}

/** 复制节点时重写正文里的锚点 id，返回 旧 id → 新 id 映射 */
export function remapAnchorIds(html: string): { html: string; map: Map<string, string> } {
  const map = new Map<string, string>()
  const template = document.createElement('template')
  template.innerHTML = html
  template.content.querySelectorAll('[data-anchor-id]').forEach((el) => {
    const oldId = el.getAttribute('data-anchor-id')
    if (!oldId) return
    let next = map.get(oldId)
    if (!next) {
      next = cryptoId()
      map.set(oldId, next)
    }
    el.setAttribute('data-anchor-id', next)
  })
  return { html: template.innerHTML, map }
}

/* ---------- 跨组件共享的选区（不能放进 store，Range 不是可序列化状态） ---------- */

let captured: { nodeId: string; range: Range } | null = null

export function captureSelectionRange(nodeId: string, range: Range): void {
  captured = { nodeId, range: range.cloneRange() }
}

export function getCapturedRange(nodeId: string): Range | null {
  return captured?.nodeId === nodeId ? captured.range : null
}

export function clearCapturedRange(): void {
  captured = null
}

/** 当前正在编辑的正文元素（同一时间只允许一个节点编辑） */
export function getEditingBody(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.kg-node.is-editing .kg-node__body[contenteditable="true"]')
}

export function focusEditingBody(nodeId: string): void {
  const escaped = CSS.escape(nodeId)
  document
    .querySelector<HTMLElement>(`.kg-node[data-node-id="${escaped}"] .kg-node__body[contenteditable="true"]`)
    ?.focus({ preventScroll: true })
}
