/**
 * 旧版正文是 TipTap 的 JSON 文档。当前版本把正文改成了轻量 HTML，
 * 这里负责把旧数据一次性转换成 HTML，避免老图谱打不开。
 */
interface LegacyMark {
  type: string
  attrs?: Record<string, unknown>
}

interface LegacyNode {
  type?: string
  text?: string
  marks?: LegacyMark[]
  attrs?: Record<string, unknown>
  content?: LegacyNode[]
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => {
    if (ch === '&') return '&amp;'
    if (ch === '<') return '&lt;'
    if (ch === '>') return '&gt;'
    return '&quot;'
  })
}

function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/'/g, '&#39;')
}

function renderText(node: LegacyNode): string {
  let html = escapeHtml(node.text ?? '')
  let style = ''
  let anchor: string | null = null
  let bold = false
  let italic = false
  let strike = false
  let code = false

  for (const mark of node.marks ?? []) {
    if (mark.type === 'bold') bold = true
    else if (mark.type === 'italic') italic = true
    else if (mark.type === 'strike') strike = true
    else if (mark.type === 'code') code = true
    else if (mark.type === 'anchor' && typeof mark.attrs?.id === 'string') anchor = mark.attrs.id
    else if (mark.type === 'highlight' && typeof mark.attrs?.color === 'string') {
      style += `background-color: ${mark.attrs.color};`
    } else if (mark.type === 'textStyle') {
      const color = mark.attrs?.color
      const fontSize = mark.attrs?.fontSize
      if (typeof color === 'string' && color) style += `color: ${color};`
      if (typeof fontSize === 'string' && fontSize) style += `font-size: ${fontSize};`
    }
  }

  if (code) html = `<code>${html}</code>`
  if (strike) html = `<s>${html}</s>`
  if (italic) html = `<em>${html}</em>`
  if (bold) html = `<strong>${html}</strong>`
  if (style) html = `<span style="${escapeAttr(style)}">${html}</span>`
  if (anchor && /^[\w-]+$/.test(anchor)) html = `<span data-anchor-id="${anchor}">${html}</span>`
  return html
}

function inlineHtml(nodes: LegacyNode[] | undefined): string {
  return (nodes ?? []).map((node) => (node.type === 'text' ? renderText(node) : blockHtml(node))).join('')
}

function blockHtml(node: LegacyNode): string {
  const children = node.content ?? []
  switch (node.type) {
    case 'text':
      return renderText(node)
    case 'hardBreak':
      return '<br>'
    case 'horizontalRule':
      return '<hr>'
    case 'paragraph':
      return `<p>${inlineHtml(children) || '<br>'}</p>`
    case 'heading': {
      const text = inlineHtml(children)
      return `<p><strong>${text || '<br>'}</strong></p>`
    }
    case 'bulletList':
      return `<ul>${children.map(blockHtml).join('')}</ul>`
    case 'orderedList':
      return `<ol>${children.map(blockHtml).join('')}</ol>`
    case 'listItem':
      return `<li>${children.map(blockHtml).join('') || '<p><br></p>'}</li>`
    case 'blockquote':
      return `<blockquote>${children.map(blockHtml).join('')}</blockquote>`
    case 'codeBlock': {
      const text = children.map((child) => child.text ?? '').join('\n')
      return `<pre><code>${escapeHtml(text)}</code></pre>`
    }
    case 'doc':
      return children.map(blockHtml).join('')
    default:
      return children.length ? children.map(blockHtml).join('') : ''
  }
}

/** 把任意旧版正文（对象 / 空值 / 已是字符串）转成 HTML */
export function legacyBodyToHtml(body: unknown): string {
  if (typeof body === 'string') return body
  if (!body || typeof body !== 'object') return ''
  return blockHtml(body as LegacyNode)
}
