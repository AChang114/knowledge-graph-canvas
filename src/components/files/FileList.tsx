import { useCallback, useEffect, useState } from 'react'
import { Copy, ExternalLink, FilePlus2, Moon, Pencil, Settings as SettingsIcon, Sun, Trash2 } from 'lucide-react'
import { openBoardInNewWindow } from '../../core/boardWindow'
import { rememberBoardCard } from '../../core/boardTransition'
import { storage } from '../../storage'
import { createEmptyBoard, type BoardMeta } from '../../types/board'
import { useSettingsStore } from '../../store/settingsStore'
import { useThemeStore } from '../../store/themeStore'

interface Props {
  onOpen: (id: string) => void
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function FileList({ onOpen }: Props) {
  const [metas, setMetas] = useState<BoardMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const theme = useThemeStore((s) => s.theme)
  const toggleTheme = useThemeStore((s) => s.toggle)

  const refresh = useCallback(async () => {
    setMetas(await storage.list())
  }, [])

  const sync = useCallback(() => {
    return refresh().catch((err) => {
      console.error('读取文件列表失败', err)
      setError('无法访问本地存储（IndexedDB）。请检查浏览器的隐私 / 沙箱设置后刷新页面。')
    })
  }, [refresh])

  useEffect(() => {
    sync().finally(() => setLoading(false))
  }, [sync])

  // 多开：切回这个窗口时重新读列表，别的窗口新建 / 改名 / 删除能及时看到
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync()
    }
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [sync])

  const create = async () => {
    try {
      const board = createEmptyBoard(`未命名图谱 ${metas.length + 1}`)
      await storage.save(board)
      onOpen(board.id)
    } catch (err) {
      console.error('新建图谱失败', err)
      setError('无法写入本地存储（IndexedDB）。请检查浏览器的隐私 / 沙箱设置。')
    }
  }

  const duplicate = async (id: string) => {
    await storage.duplicate(id)
    await refresh()
  }

  const remove = async (id: string) => {
    await storage.remove(id)
    // 图谱删掉后，对应图谱的 AI 对话也一起清掉，避免留下无主数据
    localStorage.removeItem(`kg-ai-conv:${id}`)
    setConfirmDeleteId(null)
    await refresh()
  }

  const rename = async (id: string, name: string) => {
    setRenamingId(null)
    if (!name.trim()) return
    await storage.rename(id, name.trim())
    await refresh()
  }

  return (
    <main className="kg-files">
      <header className="kg-files__header">
        <div>
          <h1>知识图谱</h1>
          <p>把学到的东西以网状记下来：框里写标题和正文，框与框、文字与框之间连成网。</p>
        </div>
        <div className="kg-files__actions">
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
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              toggleTheme({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
            }}
          >
            {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
          </button>
          <button type="button" className="kg-btn kg-btn--primary" onClick={create}>
            <FilePlus2 size={16} />
            新建图谱
          </button>
        </div>
      </header>

      {error && <p className="kg-files__error">{error}</p>}

      {loading ? (
        <p className="kg-files__empty">正在读取…</p>
      ) : metas.length === 0 ? (
        <div className="kg-files__empty">
          <p>还没有图谱。</p>
          <button type="button" className="kg-btn kg-btn--primary" onClick={create}>
            <FilePlus2 size={16} />
            新建第一个图谱
          </button>
        </div>
      ) : (
        <ul className="kg-files__list">
          {metas.map((meta) => (
            <li key={meta.id} className="kg-files__item">
              {renamingId === meta.id ? (
                <input
                  className="kg-input"
                  autoFocus
                  defaultValue={meta.name}
                  onBlur={(e) => rename(meta.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') setRenamingId(null)
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="kg-files__open"
                  title="点击打开；Ctrl / ⌘ 点击或鼠标中键在新窗口打开"
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey) openBoardInNewWindow(meta.id)
                    else {
                      rememberBoardCard(meta.id, e.currentTarget.closest('li'))
                      onOpen(meta.id)
                    }
                  }}
                  onAuxClick={(e) => {
                    if (e.button === 1) openBoardInNewWindow(meta.id)
                  }}
                  onMouseDown={(e) => {
                    if (e.button === 1) e.preventDefault()
                  }}
                >
                  <span className="kg-files__name">{meta.name}</span>
                  <span className="kg-files__meta">
                    {meta.nodeCount} 个框 · {meta.edgeCount} 条连线 · {formatTime(meta.updatedAt)}
                  </span>
                </button>
              )}

              <div className="kg-files__item-actions">
                <button
                  type="button"
                  className="kg-iconbtn"
                  aria-label="在新窗口打开"
                  title="在新窗口打开（可多张图谱并排）"
                  onClick={() => openBoardInNewWindow(meta.id)}
                >
                  <ExternalLink size={15} />
                </button>
                <button
                  type="button"
                  className="kg-iconbtn"
                  aria-label="重命名"
                  title="重命名"
                  onClick={() => setRenamingId(meta.id)}
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  className="kg-iconbtn"
                  aria-label="复制"
                  title="复制一份"
                  onClick={() => duplicate(meta.id)}
                >
                  <Copy size={15} />
                </button>
                {confirmDeleteId === meta.id ? (
                  <button
                    type="button"
                    className="kg-btn kg-btn--danger"
                    onClick={() => remove(meta.id)}
                    onBlur={() => setConfirmDeleteId(null)}
                  >
                    确认删除
                  </button>
                ) : (
                  <button
                    type="button"
                    className="kg-iconbtn"
                    aria-label="删除"
                    title="删除"
                    onClick={() => setConfirmDeleteId(meta.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
