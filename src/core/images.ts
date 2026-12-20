/** 图片：压缩、识别剪贴板内容、生成正文 HTML */

export const IMAGE_MAX_SIDE = 1600
export const IMAGE_QUALITY = 0.85

export function isImageFile(file: File | null | undefined): boolean {
  return Boolean(file && file.type.startsWith('image/'))
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片解码失败'))
    img.src = src
  })
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

/**
 * 压到最长边 1600px：体积可控，看图 / 编辑都够清楚。
 * 带透明通道的 PNG 保留 PNG，其余转 JPEG。
 */
export async function compressImageFile(file: File): Promise<string> {
  const raw = await readAsDataUrl(file)
  if (!raw) throw new Error('读取图片失败')
  const img = await loadImage(raw)
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const width = Math.max(1, Math.round(img.naturalWidth * scale))
  const height = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return raw
  ctx.drawImage(img, 0, 0, width, height)
  const keepPng = file.type === 'image/png' && raw.length < 900_000
  const out = keepPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', IMAGE_QUALITY)
  // 压缩反而更大时用原图
  return out.length < raw.length ? out : raw
}

export async function compressDataUrl(src: string): Promise<string> {
  const img = await loadImage(src)
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  if (scale >= 1 && src.length < 1_500_000) return src
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return src
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', IMAGE_QUALITY)
}

/** 图片独占一段：块级元素，左右不会出现文字 */
export function imageHtml(src: string, alt = '图片'): string {
  const safeAlt = alt.replace(/"/g, '&quot;')
  return `<p><img src="${src}" alt="${safeAlt}"></p>`
}

/** 打开系统选图对话框 */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    // 用视觉隐藏而不是 display:none：某些浏览器对 display:none 的文件框不弹选择器
    input.style.cssText =
      'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none'
    input.addEventListener('change', () => {
      const file = input.files?.[0] ?? null
      input.remove()
      resolve(file)
    })
    document.body.appendChild(input)
    input.click()
  })
}

/** 删除正文里第 index 张图（连同它独占的那一段） */
export function removeImageAt(html: string, index: number): string {
  const div = document.createElement('div')
  div.innerHTML = html
  const img = div.querySelectorAll('img')[index]
  if (!img) return html
  const parent = img.parentElement
  if (parent && parent.tagName === 'P' && parent.textContent?.trim() === '' && parent.querySelectorAll('img').length === 1) {
    parent.remove()
  } else {
    img.remove()
  }
  return div.innerHTML
}

/** 把正文里第 index 张图换成新的（裁剪后替换原图） */
export function replaceImageAt(html: string, index: number, src: string): string {
  const div = document.createElement('div')
  div.innerHTML = html
  const img = div.querySelectorAll('img')[index]
  if (!img) return html
  img.setAttribute('src', src)
  return div.innerHTML
}

export interface ClipboardPayload {
  kind: 'image' | 'text'
  src?: string
  text?: string
}

/** 纯文本 → 正文 HTML（按空行分段，段内换行变 <br>） */
export function textToHtml(text: string): string {
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escape(block).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

/** 从粘贴事件里取内容：图片优先，其次纯文本 */
export async function payloadFromPaste(e: ClipboardEvent): Promise<ClipboardPayload | null> {
  const data = e.clipboardData
  if (!data) return null
  const file = Array.from(data.files ?? []).find((item) => isImageFile(item))
  if (file) return { kind: 'image', src: await compressImageFile(file) }
  const items = Array.from(data.items ?? [])
  const imageItem = items.find((item) => item.kind === 'file' && item.type.startsWith('image/'))
  if (imageItem) {
    const blob = imageItem.getAsFile()
    if (blob) return { kind: 'image', src: await compressImageFile(blob) }
  }
  const text = data.getData('text/plain')
  if (text.trim()) return { kind: 'text', text }
  return null
}

/** 右键菜单「粘贴」：读系统剪贴板（可能被浏览器拦，需要用户授权） */
export async function readClipboardPayload(): Promise<ClipboardPayload | null> {
  if (!navigator.clipboard?.read) return null
  const items = await navigator.clipboard.read()
  for (const item of items) {
    const type = item.types.find((value) => value.startsWith('image/'))
    if (type) {
      const blob = await item.getType(type)
      const file = new File([blob], 'clipboard.png', { type })
      return { kind: 'image', src: await compressImageFile(file) }
    }
  }
  for (const item of items) {
    if (item.types.includes('text/plain')) {
      const blob = await item.getType('text/plain')
      const text = await blob.text()
      if (text.trim()) return { kind: 'text', text }
    }
  }
  return null
}
