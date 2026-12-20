export interface Swatch {
  id: string
  label: string
  /** CSS 变量 token，随浅色/深色主题自动切换 */
  value: string
}

export const FILL_SWATCHES: Swatch[] = [
  { id: 'default', label: '默认', value: 'var(--kg-fill-default)' },
  { id: 'gray', label: '灰', value: 'var(--kg-fill-gray)' },
  { id: 'blue', label: '蓝', value: 'var(--kg-fill-blue)' },
  { id: 'green', label: '绿', value: 'var(--kg-fill-green)' },
  { id: 'yellow', label: '黄', value: 'var(--kg-fill-yellow)' },
  { id: 'orange', label: '橙', value: 'var(--kg-fill-orange)' },
  { id: 'red', label: '红', value: 'var(--kg-fill-red)' },
  { id: 'purple', label: '紫', value: 'var(--kg-fill-purple)' },
]

export const STROKE_SWATCHES: Swatch[] = [
  { id: 'default', label: '默认', value: 'var(--kg-stroke-default)' },
  { id: 'gray', label: '灰', value: 'var(--kg-stroke-gray)' },
  { id: 'blue', label: '蓝', value: 'var(--kg-stroke-blue)' },
  { id: 'green', label: '绿', value: 'var(--kg-stroke-green)' },
  { id: 'yellow', label: '黄', value: 'var(--kg-stroke-yellow)' },
  { id: 'orange', label: '橙', value: 'var(--kg-stroke-orange)' },
  { id: 'red', label: '红', value: 'var(--kg-stroke-red)' },
  { id: 'purple', label: '紫', value: 'var(--kg-stroke-purple)' },
]

export const TEXT_SWATCHES: Swatch[] = [
  { id: 'default', label: '默认', value: 'var(--kg-text-default)' },
  { id: 'gray', label: '灰', value: 'var(--kg-text-gray)' },
  { id: 'blue', label: '蓝', value: 'var(--kg-text-blue)' },
  { id: 'green', label: '绿', value: 'var(--kg-text-green)' },
  { id: 'orange', label: '橙', value: 'var(--kg-text-orange)' },
  { id: 'red', label: '红', value: 'var(--kg-text-red)' },
  { id: 'purple', label: '紫', value: 'var(--kg-text-purple)' },
]

export const HIGHLIGHT_SWATCHES: Swatch[] = [
  { id: 'yellow', label: '黄', value: 'var(--kg-mark-yellow)' },
  { id: 'green', label: '绿', value: 'var(--kg-mark-green)' },
  { id: 'blue', label: '蓝', value: 'var(--kg-mark-blue)' },
  { id: 'pink', label: '粉', value: 'var(--kg-mark-pink)' },
]

export const FONT_SIZES = ['12px', '14px', '16px', '18px', '22px', '28px']
