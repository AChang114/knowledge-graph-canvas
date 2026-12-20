/**
 * 自定义取色的辅助：莫兰迪色板、颜色换算、两个收藏色槽位。
 * 色板参考莫兰迪静物画的低饱和灰调，浅色 / 深色下都不刺眼。
 */

/** 第一排：偏鲜艳一点的莫兰迪色，仍是低饱和灰调 */
export const MORANDI_VIVID: string[] = [
  '#b5838d', '#8fa998', '#7f9db9', '#b9a394', '#a48fb0',
  '#c2a878', '#7fa8a3', '#b08b7c', '#9aa5b1', '#a9a06b',
]

/** 第二排：设计网站 / UI 里最常见的标准色 */
export const DESIGN_COLORS: string[] = [
  '#3b82f6', '#10b981', '#f59e0b', '#f97316', '#ef4444',
  '#ec4899', '#8b5cf6', '#06b6d4', '#84cc16', '#64748b',
]

/** 取色器两排共 20 个色：一排莫兰迪、一排常用设计色 */
export const PICKER_COLORS: string[] = [...MORANDI_VIVID, ...DESIGN_COLORS]

const STORAGE_KEY = 'kg-custom-colors'

export function isHex(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value)
}

export function normalizeHex(value: string): string | null {
  let text = value.trim()
  if (!text) return null
  if (!text.startsWith('#')) text = `#${text}`
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    text = `#${[...text.slice(1)].map((c) => c + c).join('')}`
  }
  return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : null
}

/** 把 CSS 变量 token 解析成实际颜色，取色器打开时需要一个起点 */
export function resolveColor(value: string): string {
  if (isHex(value)) return value
  const token = /var\(\s*(--[\w-]+)\s*\)/.exec(value)?.[1]
  if (token) {
    const resolved = getComputedStyle(document.documentElement)
      .getPropertyValue(token)
      .trim()
    if (isHex(resolved)) return resolved.toLowerCase()
  }
  return '#c2c7be'
}

export interface Hsv {
  h: number
  s: number
  v: number
}

export function hexToHsv(hex: string): Hsv {
  const value = normalizeHex(hex) ?? '#c2c7be'
  const r = parseInt(value.slice(1, 3), 16) / 255
  const g = parseInt(value.slice(3, 5), 16) / 255
  const b = parseInt(value.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max === 0 ? 0 : d / max, v: max }
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const c = v * s
  const hp = (((h % 360) + 360) % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let r = 0
  let g = 0
  let b = 0
  if (hp < 1) [r, g, b] = [c, x, 0]
  else if (hp < 2) [r, g, b] = [x, c, 0]
  else if (hp < 3) [r, g, b] = [0, c, x]
  else if (hp < 4) [r, g, b] = [0, x, c]
  else if (hp < 5) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const m = v - c
  const to = (n: number) =>
    Math.round(Math.min(255, Math.max(0, (n + m) * 255)))
      .toString(16)
      .padStart(2, '0')
  return `#${to(r)}${to(g)}${to(b)}`
}

/** 两个收藏槽位，未保存时为 null */
export function loadSavedColors(): (string | null)[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(raw)) return [null, null]
    return [0, 1].map((i) => {
      const value = raw[i]
      return typeof value === 'string' ? normalizeHex(value) : null
    })
  } catch {
    return [null, null]
  }
}

export function saveSavedColors(colors: (string | null)[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([colors[0] ?? null, colors[1] ?? null]))
  } catch {
    // 隐私模式下 localStorage 可能不可写，忽略即可
  }
}
