export interface ShortcutGroup {
  title: string
  items: [string, string][]
}

/** 固定不变的手势 / 鼠标操作说明 */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '画布',
    items: [
      ['左键拖动空白', '框选'],
      ['右键空白', '新建框 / 粘贴 / 插入图片'],
      ['空格 + 左键拖动', '平移画布'],
      ['滚轮', '缩放'],
      ['Shift + 滚轮', '平移画布'],
    ],
  },
  {
    title: '层级与次层级',
    items: [
      ['双击层级 / 次层级空白', '选中该层级 / 该块和里面的框'],
      ['三击空白', '选中整条横向层级'],
      ['拖带线 / 上下边线', '调整层级高度'],
      ['拖切口', '调整块宽度'],
      ['Shift + 双击次层级', '加选相邻次层级'],
    ],
  },
]

export type ShortcutAction =
  | 'undo'
  | 'redo'
  | 'delete'
  | 'copy'
  | 'paste'
  | 'selectAll'
  | 'edit'
  | 'newNode'

export interface ShortcutBinding {
  id: ShortcutAction
  label: string
  defaultValue: string
}

/** 可以在设置页里改键的操作 */
export const SHORTCUT_BINDINGS: ShortcutBinding[] = [
  { id: 'undo', label: '撤销', defaultValue: 'mod+z' },
  { id: 'redo', label: '重做', defaultValue: 'mod+shift+z' },
  { id: 'delete', label: '删除所选', defaultValue: 'delete' },
  { id: 'copy', label: '复制', defaultValue: 'mod+c' },
  { id: 'paste', label: '粘贴', defaultValue: 'mod+v' },
  { id: 'selectAll', label: '全选', defaultValue: 'mod+a' },
  { id: 'edit', label: '编辑所选框', defaultValue: 'enter' },
  { id: 'newNode', label: '新建框', defaultValue: 'n' },
]

export type ShortcutMap = Record<ShortcutAction, string>

export const DEFAULT_SHORTCUTS: ShortcutMap = SHORTCUT_BINDINGS.reduce((acc, item) => {
  acc[item.id] = item.defaultValue
  return acc
}, {} as ShortcutMap)

const KEY_LABELS: Record<string, string> = {
  delete: 'Delete',
  enter: 'Enter',
  escape: 'Esc',
  backspace: 'Backspace',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  ' ': 'Space',
}

/** 'mod+shift+z' → 'Ctrl / ⌘ + Shift + Z' */
export function formatBinding(binding: string): string {
  if (!binding) return '未设置'
  const parts = binding.split('+').filter(Boolean)
  const key = parts[parts.length - 1]
  const mods = parts.slice(0, -1).map((part) => {
    if (part === 'mod') return 'Ctrl / ⌘'
    if (part === 'shift') return 'Shift'
    if (part === 'alt') return 'Alt'
    return part
  })
  const keyLabel = KEY_LABELS[key] ?? key.toUpperCase()
  return [...mods, keyLabel].join(' + ')
}

/** 事件是否命中某个绑定 */
export function matchesShortcut(e: KeyboardEvent, binding: string): boolean {
  if (!binding) return false
  const parts = binding.toLowerCase().split('+').filter(Boolean)
  if (parts.length === 0) return false
  const key = parts[parts.length - 1]
  const mod = e.metaKey || e.ctrlKey
  if (parts.includes('mod') !== mod) return false
  if (parts.includes('shift') !== e.shiftKey) return false
  if (parts.includes('alt') !== e.altKey) return false
  if (key === 'delete') return e.key === 'Delete' || e.key === 'Backspace'
  if (key === 'enter') return e.key === 'Enter'
  return e.key.toLowerCase() === key
}

/** 把一次按键事件转成绑定字符串；只按修饰键时返回 null */
export function bindingFromEvent(e: KeyboardEvent): string | null {
  const key = e.key
  if (['Control', 'Meta', 'Shift', 'Alt', 'CapsLock'].includes(key)) return null
  const parts: string[] = []
  if (e.metaKey || e.ctrlKey) parts.push('mod')
  if (e.shiftKey) parts.push('shift')
  if (e.altKey) parts.push('alt')
  const lower = key.toLowerCase()
  if (lower === 'backspace') parts.push('delete')
  else if (lower === 'escape') return null
  else if (lower === 'enter') parts.push('enter')
  else if (lower === ' ' || lower === 'spacebar') parts.push(' ')
  else parts.push(lower)
  return parts.join('+')
}
