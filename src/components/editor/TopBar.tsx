import { useEffect, useState } from 'react'
import { ArrowLeft, Download, ExternalLink, MessageSquare, Moon, Redo2, Settings as SettingsIcon, Sun, Undo2 } from 'lucide-react'
import { canvasRefs } from '../../core/canvasRefs'
import { cx } from '../../core/cx'
import { openBoardInNewWindow } from '../../core/boardWindow'
import { requestCloseBoard } from '../../core/boardTransition'
import { exportBoardPng } from '../../core/exportPng'
import { saveNow } from '../../core/persist'
import { useChatStore } from '../../store/chatStore'
import { useEditorStore } from '../../store/editorStore'
import { useSettingsStore } from '../../store/settingsStore'
import { useThemeStore } from '../../store/themeStore'

export function TopBar() {
  const name = useEditorStore((s) => s.board?.name ?? '')
  const boardId = useEditorStore((s) => s.board?.id ?? null)
  const canUndo = useEditorStore((s) => s.past.length > 0)
  const canRedo = useEditorStore((s) => s.future.length > 0)
  const dirty = useEditorStore((s) => s.dirty)
  const lastSavedAt = useEditorStore((s) => s.lastSavedAt)
  const theme = useThemeStore((s) => s.theme)
  const toggleTheme = useThemeStore((s) => s.toggle)
  const chatOpen = useChatStore((s) => s.open)
  const [status, setStatus] = useState<string>('')

  useEffect(() => {
    if (dirty) setStatus('正在保存…')
    else if (lastSavedAt) setStatus('已保存')
  }, [dirty, lastSavedAt])

  const back = async () => {
    await saveNow()
    // 交给 App 播「缩回首页卡片」的动画，播完再关闭
    requestCloseBoard()
  }

  const openInNewWindow = async () => {
    if (!boardId) return
    await saveNow()
    openBoardInNewWindow(boardId)
  }

  const exportPng = async () => {
    const s = useEditorStore.getState()
    const world = canvasRefs.world
    if (!s.board || !world) return
    setStatus('正在导出…')
    try {
      await exportBoardPng(world, s.board.nodes, s.board.layout, s.board.name)
      setStatus('已导出 PNG')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '导出失败')
    }
  }

  return (
    <header className="kg-topbar">
      <button type="button" className="kg-iconbtn" aria-label="返回文件列表" title="返回文件列表" onClick={back}>
        <ArrowLeft size={17} />
      </button>

      <input
        className="kg-topbar__name"
        value={name}
        placeholder="未命名图谱"
        onChange={(e) => useEditorStore.getState().setBoardName(e.target.value)}
      />
      <span className="kg-topbar__status">{status}</span>

      <div className="kg-topbar__spacer" />

      <button
        type="button"
        className="kg-iconbtn"
        aria-label="撤销"
        title="撤销 ⌘Z"
        disabled={!canUndo}
        onClick={() => useEditorStore.getState().undo()}
      >
        <Undo2 size={17} />
      </button>
      <button
        type="button"
        className="kg-iconbtn"
        aria-label="重做"
        title="重做 ⇧⌘Z"
        disabled={!canRedo}
        onClick={() => useEditorStore.getState().redo()}
      >
        <Redo2 size={17} />
      </button>

      <div className="kg-topbar__divider" />

      <button type="button" className="kg-btn" onClick={exportPng}>
        <Download size={15} />
        导出 PNG
      </button>

      <button
        type="button"
        className="kg-iconbtn"
        aria-label="在新窗口打开"
        title="在新窗口打开（可并排对照）"
        onClick={openInNewWindow}
      >
        <ExternalLink size={16} />
      </button>

      <button
        type="button"
        className={cx('kg-iconbtn', chatOpen && 'is-active')}
        aria-label="AI 对话"
        title="AI 对话"
        onClick={() => useChatStore.getState().setOpen(!chatOpen)}
      >
        <MessageSquare size={17} />
      </button>

      <button
        type="button"
        className="kg-iconbtn"
        aria-label="设置"
        title="设置"
        onClick={() => useSettingsStore.getState().setSettingsOpen(true)}
      >
        <SettingsIcon size={17} />
      </button>

      <button
        type="button"
        className="kg-iconbtn"
        aria-label="切换主题"
        title="切换浅色/深色"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          toggleTheme({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
        }}
      >
        {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
      </button>
    </header>
  )
}
