import { create } from 'zustand'
import { flushSync } from 'react-dom'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'kg-theme'
let changeTimer: number | undefined

function initialTheme(): Theme {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** 切换前先打开「颜色过渡」开关，让两套主题之间是渐变而不是硬跳（不支持圆形扩散时的兜底） */
function beginThemeTransition(): void {
  const root = document.documentElement
  root.dataset.themeChanging = '1'
  window.clearTimeout(changeTimer)
  changeTimer = window.setTimeout(() => {
    delete root.dataset.themeChanging
  }, 620)
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> }
}

interface ThemeState {
  theme: Theme
  /** origin：切换按钮的中心点，圆形扩散从这里展开 */
  toggle: (origin?: { x: number; y: number }) => void
  setTheme: (theme: Theme) => void
}

export const useThemeStore = create<ThemeState>((set) => ({
  theme: initialTheme(),
  setTheme: (theme) => {
    localStorage.setItem(STORAGE_KEY, theme)
    document.documentElement.dataset.theme = theme
    set({ theme })
  },
  toggle: (origin) => {
    const next: Theme =
      useThemeStore.getState().theme === 'light' ? 'dark' : 'light'

    const apply = () => {
      localStorage.setItem(STORAGE_KEY, next)
      document.documentElement.dataset.theme = next
      flushSync(() => set({ theme: next }))
    }

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const doc = document as ViewTransitionDocument
    if (!origin || reduce || typeof doc.startViewTransition !== 'function') {
      beginThemeTransition()
      apply()
      return
    }

    const root = document.documentElement
    const radius = Math.hypot(
      Math.max(origin.x, window.innerWidth - origin.x),
      Math.max(origin.y, window.innerHeight - origin.y),
    )
    const cleanup = () => {
      delete root.dataset.themeRipple
      root.style.removeProperty('--kg-theme-x')
      root.style.removeProperty('--kg-theme-y')
      root.style.removeProperty('--kg-theme-r')
    }
    root.style.setProperty('--kg-theme-x', `${origin.x}px`)
    root.style.setProperty('--kg-theme-y', `${origin.y}px`)
    root.style.setProperty('--kg-theme-r', `${Math.ceil(radius)}px`)
    root.dataset.themeRipple = '1'

    try {
      const transition = doc.startViewTransition(apply)
      transition.finished.finally(cleanup)
    } catch {
      // 个别环境里 View Transition 会被策略禁用，退回普通颜色渐变
      cleanup()
      beginThemeTransition()
      apply()
    }
  },
}))

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
}
