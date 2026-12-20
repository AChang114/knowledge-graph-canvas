import { useCallback, useEffect, useRef, useState } from 'react'
import { Editor } from './components/editor/Editor'
import { FileList } from './components/files/FileList'
import { SettingsPage } from './components/settings/SettingsPage'
import { boardIdFromHash, setBoardHash } from './core/boardWindow'
import {
  CLOSE_BOARD_EVENT,
  boardCardRect,
  viewportRect,
  type CardRect,
} from './core/boardTransition'
import { saveNow } from './core/persist'
import { storage } from './storage'
import { useEditorStore } from './store/editorStore'
import { applyTheme, useThemeStore } from './store/themeStore'

interface BoardAnim {
  from: CardRect
  to: CardRect
  kind: 'enter' | 'exit'
}

export function App() {
  const board = useEditorStore((s) => s.board)
  const theme = useThemeStore((s) => s.theme)
  // 带 #board= 打开时先恢复目标图谱，避免文件列表闪一下
  const [restoring, setRestoring] = useState(() => boardIdFromHash() !== null)
  const [anim, setAnim] = useState<BoardAnim | null>(null)
  const animRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  // 多开：每个窗口用 hash 记住自己的图谱，刷新后仍停在同一张图谱
  useEffect(() => {
    const id = boardIdFromHash()
    if (!id) return
    let cancelled = false
    storage
      .load(id)
      .then((loaded) => {
        if (cancelled) return
        if (loaded) useEditorStore.getState().openBoard(loaded)
        else setBoardHash(null)
      })
      .catch((err) => {
        console.error('恢复图谱失败', err)
        if (!cancelled) setBoardHash(null)
      })
      .finally(() => {
        if (!cancelled) setRestoring(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // 在已经打开的窗口里粘贴 / 修改 hash 时也要切换，而不是只有刷新才生效
  useEffect(() => {
    const onHashChange = () => {
      const id = boardIdFromHash()
      const s = useEditorStore.getState()
      const current = s.board?.id ?? null
      if (id === current) return

      if (!id) {
        saveNow()
          .then(() => s.closeBoard())
          .catch((err) => console.error('关闭图谱前保存失败', err))
        return
      }

      saveNow()
        .then(() => storage.load(id))
        .then((loaded) => {
          if (loaded) s.openBoard(loaded)
          else setBoardHash(s.board?.id ?? null)
        })
        .catch((err) => console.error('切换图谱失败', err))
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // 多开时窗口标题带上图谱名，任务栏里能区分
  useEffect(() => {
    document.title = board ? `${board.name || '未命名图谱'} · 知识图谱` : '知识图谱'
  }, [board?.name])

  const open = useCallback(async (id: string) => {
    try {
      const loaded = await storage.load(id)
      if (!loaded) return
      const card = boardCardRect(id)
      useEditorStore.getState().openBoard(loaded)
      setBoardHash(id)
      // 从首页卡片放大进场
      document.body.classList.add('kg-board-enter')
      window.setTimeout(() => document.body.classList.remove('kg-board-enter'), 320)
      if (card) setAnim({ from: card, to: viewportRect(), kind: 'enter' })
    } catch (err) {
      console.error('打开图谱失败', err)
    }
  }, [])

  const finishClose = useCallback(() => {
    document.body.classList.remove('kg-board-leave')
    setBoardHash(null)
    useEditorStore.getState().closeBoard()
  }, [])

  // 左上角返回：先播「缩回卡片」的动画，播完再真正关闭
  useEffect(() => {
    const onClose = () => {
      const id = useEditorStore.getState().board?.id ?? null
      // 没从卡片打开过（比如新建后直接进来）也给一个合理的落点，保证动画一致
      const card =
        boardCardRect(id) ?? {
          x: Math.max(24, window.innerWidth * 0.24),
          y: 168,
          width: Math.min(520, window.innerWidth * 0.44),
          height: 88,
        }
      document.body.classList.add('kg-board-leave')
      setAnim({ from: viewportRect(), to: card, kind: 'exit' })
    }
    window.addEventListener(CLOSE_BOARD_EVENT, onClose)
    return () => window.removeEventListener(CLOSE_BOARD_EVENT, onClose)
  }, [finishClose])

  // 过渡面板：卡片 → 全屏（进场）/ 全屏 → 卡片（退场）
  useEffect(() => {
    const el = animRef.current
    if (!anim || !el) return
    const { from, to, kind } = anim
    const frames: Keyframe[] = [
      {
        left: `${from.x}px`,
        top: `${from.y}px`,
        width: `${from.width}px`,
        height: `${from.height}px`,
        borderRadius: '16px',
        opacity: kind === 'enter' ? 1 : 0,
        offset: 0,
      },
      {
        left: `${to.x}px`,
        top: `${to.y}px`,
        width: `${to.width}px`,
        height: `${to.height}px`,
        borderRadius: kind === 'enter' ? '0px' : '16px',
        opacity: 1,
        offset: 0.72,
      },
      {
        left: `${to.x}px`,
        top: `${to.y}px`,
        width: `${to.width}px`,
        height: `${to.height}px`,
        borderRadius: kind === 'enter' ? '0px' : '16px',
        opacity: kind === 'enter' ? 0 : 1,
        offset: 1,
      },
    ]
    const animation = el.animate(frames, {
      duration: kind === 'enter' ? 340 : 300,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    })
    animation.onfinish = () => {
      setAnim(null)
      if (kind === 'exit') finishClose()
    }
    return () => animation.cancel()
  }, [anim, finishClose])

  if (restoring) {
    return (
      <main className="kg-files">
        <p className="kg-files__empty">正在打开图谱…</p>
      </main>
    )
  }

  return (
    <>
      {board ? <Editor /> : <FileList onOpen={open} />}
      {anim && <div className="kg-board-transition" ref={animRef} aria-hidden="true" />}
      <SettingsPage />
    </>
  )
}
