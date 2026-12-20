import { useEffect, useState } from 'react'
import { BoxSelect, Crop, Image as ImageIcon, ImagePlus, Plus, Scissors, Trash2, Undo2 } from 'lucide-react'
import { canvasRefs } from '../../core/canvasRefs'
import { clampMenuPosition } from '../../core/motion'
import {
  compressImageFile,
  imageHtml,
  pickImageFile,
  readClipboardPayload,
  removeImageAt,
  textToHtml,
} from '../../core/images'
import { clientToWorld } from '../../core/viewport'
import { DEFAULT_NODE_HEIGHT, DEFAULT_NODE_WIDTH } from '../../types/board'
import { useEditorStore } from '../../store/editorStore'
import { usePasteStore } from '../../store/pasteStore'

/** 右键空白：新建框 / 粘贴 / 插入图片 */
export function BlankMenu({
  x,
  y,
  onClose,
}: {
  x: number
  y: number
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const canUndo = useEditorStore((s) => s.past.length > 0)
  const pos = clampMenuPosition(x, y, 190, 250)

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.kg-blank-menu')) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const createAt = (body?: string) => {
    const canvas = canvasRefs.canvas
    const s = useEditorStore.getState()
    if (!canvas || !s.board) return
    const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, x, y)
    const id = s.addNode({
      x: world.x - DEFAULT_NODE_WIDTH / 2,
      y: world.y - DEFAULT_NODE_HEIGHT / 2,
    })
    if (body) s.updateNode(id, { body }, { history: false })
    s.setSelection({ nodeIds: [id], edgeIds: [] })
    s.setEditingNode(body ? null : id)
    onClose()
  }

  const paste = async () => {
    setBusy(true)
    setNote('')
    try {
      const payload = await readClipboardPayload()
      if (!payload) {
        setNote('剪贴板里没有文字或图片，或浏览器未授权读取')
        return
      }
      createAt(
        payload.kind === 'image'
          ? imageHtml(payload.src ?? '')
          : textToHtml(payload.text ?? ''),
      )
    } catch {
      setNote('读取剪贴板失败，可以直接按 Ctrl+V')
    } finally {
      setBusy(false)
    }
  }

  const insertImage = async () => {
    const file = await pickImageFile()
    if (!file) return
    setBusy(true)
    try {
      const src = await compressImageFile(file)
      createAt(imageHtml(src, file.name))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="kg-blank-menu" style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="kg-menu-item" onClick={() => createAt()}>
        <Plus size={15} />
        <span>新建框</span>
      </button>
      <button type="button" className="kg-menu-item" disabled={busy} onClick={() => void paste()}>
        <Scissors size={15} />
        <span>粘贴</span>
      </button>
      <button type="button" className="kg-menu-item" disabled={busy} onClick={() => void insertImage()}>
        <ImagePlus size={15} />
        <span>插入图片</span>
      </button>
      <div className="kg-menu-sep" />
      <button
        type="button"
        className="kg-menu-item"
        onClick={() => {
          useEditorStore.getState().selectAll()
          onClose()
        }}
      >
        <BoxSelect size={15} />
        <span>全选</span>
      </button>
      <button
        type="button"
        className="kg-menu-item"
        disabled={!canUndo}
        onClick={() => {
          useEditorStore.getState().undo()
          onClose()
        }}
      >
        <Undo2 size={15} />
        <span>撤销</span>
      </button>
      {note && <p className="kg-menu-note">{note}</p>}
    </div>
  )
}

/** 右键图片：删除 / 裁剪 */
export function ImageMenu() {
  const target = usePasteStore((s) => s.imageMenu)
  const openMenu = usePasteStore((s) => s.openImageMenu)
  const openCrop = usePasteStore((s) => s.openCrop)

  useEffect(() => {
    if (!target) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.kg-image-menu')) openMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') openMenu(null)
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [target, openMenu])

  if (!target) return null
  const pos = clampMenuPosition(target.x ?? 0, target.y ?? 0, 180, 140)

  const remove = () => {
    const s = useEditorStore.getState()
    const node = s.board?.nodes.find((item) => item.id === target.nodeId)
    if (!node) return
    s.beginTransaction()
    s.updateNode(target.nodeId, { body: removeImageAt(node.body, target.index) }, { history: false })
    s.commitTransaction()
    openMenu(null)
  }

  return (
    <div className="kg-image-menu" style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="kg-menu-item" onClick={() => openCrop(target)}>
        <Crop size={15} />
        <span>裁剪</span>
      </button>
      <button type="button" className="kg-menu-item is-danger" onClick={remove}>
        <Trash2 size={15} />
        <span>删除图片</span>
      </button>
      <p className="kg-menu-note">
        <ImageIcon size={12} /> 图片始终独占一段
      </p>
    </div>
  )
}
