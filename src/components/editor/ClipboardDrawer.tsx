import { useEffect, useRef, useState } from 'react'
import { Image as ImageIcon, X } from 'lucide-react'
import { canvasRefs } from '../../core/canvasRefs'
import { imageHtml, textToHtml } from '../../core/images'
import { clientToWorld } from '../../core/viewport'
import { DEFAULT_NODE_HEIGHT, DEFAULT_NODE_WIDTH } from '../../types/board'
import { useEditorStore } from '../../store/editorStore'
import { usePasteStore } from '../../store/pasteStore'

/** 没选中任何东西时粘贴出来的框：停在左上角抽屉里，拖到画布上落成真框 */
export function ClipboardDrawer() {
  const draft = usePasteStore((s) => s.draft)
  const setDraft = usePasteStore((s) => s.setDraft)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const startRef = useRef({ x: 0, y: 0 })
  const activeRef = useRef(false)

  useEffect(() => {
    if (!draft) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDraft(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [draft, setDraft])

  if (!draft) return null

  const html = draft.kind === 'image' ? imageHtml(draft.src ?? '') : textToHtml(draft.text ?? '')

  const dropAt = (clientX: number, clientY: number) => {
    const canvas = canvasRefs.canvas
    const s = useEditorStore.getState()
    if (!canvas || !s.board) return
    const rect = canvas.getBoundingClientRect()
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      return
    }
    const world = clientToWorld(rect, s.viewport, clientX, clientY)
    const id = s.addNode({
      x: world.x - DEFAULT_NODE_WIDTH / 2,
      y: world.y - DEFAULT_NODE_HEIGHT / 2,
    })
    s.updateNode(id, { body: html }, { history: false })
    s.setSelection({ nodeIds: [id], edgeIds: [] })
    s.syncLevels()
    s.ensureExtent()
    setDraft(null)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    activeRef.current = true
    startRef.current = { x: e.clientX, y: e.clientY }
    const onMove = (ev: PointerEvent) => {
      if (!activeRef.current) return
      if (Math.hypot(ev.clientX - startRef.current.x, ev.clientY - startRef.current.y) > 4) {
        setDrag({ x: ev.clientX, y: ev.clientY })
      }
    }
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      activeRef.current = false
      const moved =
        Math.hypot(ev.clientX - startRef.current.x, ev.clientY - startRef.current.y) > 4
      setDrag(null)
      if (moved) dropAt(ev.clientX, ev.clientY)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <>
      <div className={`kg-paste-drawer${drag ? ' is-dragging' : ''}`}>
        <header className="kg-paste-drawer__head">
          <span>{draft.kind === 'image' ? '粘贴的图片' : '粘贴的文字'}</span>
          <button type="button" className="kg-iconbtn" aria-label="丢弃" onClick={() => setDraft(null)}>
            <X size={14} />
          </button>
        </header>
        <div
          className="kg-paste-drawer__card"
          onPointerDown={onPointerDown}
          title="按住拖到画布上"
        >
          {draft.kind === 'image' ? (
            <img src={draft.src} alt="剪贴板图片" draggable={false} />
          ) : (
            <p>{(draft.text ?? '').slice(0, 120)}</p>
          )}
        </div>
        <p className="kg-paste-drawer__hint">
          {draft.kind === 'image' ? '拖到画布即可放置' : '拖到画布即可新建框'}
        </p>
      </div>

      {drag && (
        <div
          className="kg-paste-ghost"
          style={{ left: drag.x, top: drag.y }}
          aria-hidden="true"
        >
          {draft.kind === 'image' ? (
            draft.src ? <img src={draft.src} alt="" /> : <ImageIcon size={20} />
          ) : (
            <span>{draft.kind === 'text' ? '文字' : ''}</span>
          )}
        </div>
      )}
    </>
  )
}
