import { create } from 'zustand'
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_BINDINGS,
  type ShortcutMap,
} from '../core/shortcuts'

export interface AppSettings {
  /** 是否显示背景网格 */
  gridVisible: boolean
  /** 网格密度：屏幕像素 */
  gridSize: number
  /** 网格倾斜角度 */
  gridAngle: number
  /** 是否显示底部操作提示 */
  showHints: boolean
  /** 自动保存防抖时间（毫秒） */
  autosaveDelay: number
  /** 选中的文件储存文件夹名称（实际句柄存在 IndexedDB） */
  storageDirName: string
  /** 自动保存后是否把当前图谱备份成 JSON 文件 */
  autoBackup: boolean
  /** 可自定义的快捷键绑定 */
  shortcuts: ShortcutMap
  /** 语音输入语言：中文 / 英文 */
  speechLang: 'zh-CN' | 'en-US'
  /** 波形使用的麦克风设备 id；空字符串 = 系统默认 */
  micDeviceId: string
}

const STORAGE_KEY = 'kg-app-settings'

const DEFAULTS: AppSettings = {
  gridVisible: true,
  gridSize: 32,
  gridAngle: 0,
  showHints: true,
  autosaveDelay: 600,
  storageDirName: '',
  autoBackup: false,
  shortcuts: { ...DEFAULT_SHORTCUTS },
  speechLang: 'zh-CN',
  micDeviceId: '',
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function load(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULTS }
    const saved = JSON.parse(raw) as Partial<AppSettings>
    return {
      gridVisible: typeof saved.gridVisible === 'boolean' ? saved.gridVisible : DEFAULTS.gridVisible,
      gridSize:
        typeof saved.gridSize === 'number'
          ? clamp(saved.gridSize, 12, 80)
          : DEFAULTS.gridSize,
      gridAngle:
        typeof saved.gridAngle === 'number'
          ? clamp(saved.gridAngle, -60, 60)
          : DEFAULTS.gridAngle,
      showHints: typeof saved.showHints === 'boolean' ? saved.showHints : DEFAULTS.showHints,
      autosaveDelay:
        typeof saved.autosaveDelay === 'number'
          ? clamp(saved.autosaveDelay, 200, 5000)
          : DEFAULTS.autosaveDelay,
      storageDirName:
        typeof saved.storageDirName === 'string'
          ? saved.storageDirName
          : DEFAULTS.storageDirName,
      autoBackup:
        typeof saved.autoBackup === 'boolean' ? saved.autoBackup : DEFAULTS.autoBackup,
      shortcuts: SHORTCUT_BINDINGS.reduce((acc, item) => {
        const value = saved.shortcuts?.[item.id]
        acc[item.id] = typeof value === 'string' ? value : item.defaultValue
        return acc
      }, {} as ShortcutMap),
      speechLang: saved.speechLang === 'en-US' ? 'en-US' : 'zh-CN',
      micDeviceId: typeof saved.micDeviceId === 'string' ? saved.micDeviceId : '',
    }
  } catch {
    return { ...DEFAULTS, shortcuts: { ...DEFAULT_SHORTCUTS } }
  }
}

interface SettingsState extends AppSettings {
  settingsOpen: boolean
  setSettingsOpen: (open: boolean) => void
  update: (patch: Partial<AppSettings>) => void
  reset: () => void
}

export const useSettingsStore = create<SettingsState>((set) => ({
  ...load(),
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  update: (patch) =>
    set((s) => {
      const next = { ...s, ...patch }
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          gridVisible: next.gridVisible,
          gridSize: next.gridSize,
          gridAngle: next.gridAngle,
          showHints: next.showHints,
          autosaveDelay: next.autosaveDelay,
          storageDirName: next.storageDirName,
          autoBackup: next.autoBackup,
          shortcuts: next.shortcuts,
          speechLang: next.speechLang,
          micDeviceId: next.micDeviceId,
        } satisfies AppSettings),
      )
      return patch
    }),
  reset: () => {
    localStorage.removeItem(STORAGE_KEY)
    set({ ...DEFAULTS, shortcuts: { ...DEFAULT_SHORTCUTS } })
  },
}))
