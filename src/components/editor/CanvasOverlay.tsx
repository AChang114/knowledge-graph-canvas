import { memo } from 'react'
import { Maximize2, Minus, Plus } from 'lucide-react'
import { canvasRefs } from '../../core/canvasRefs'
import { nodesBBox } from '../../core/geometry'
import { layoutHeight } from '../../core/levels'
import { clamp, clientToWorld, MIN_ZOOM, zoomAt } from '../../core/viewport'
import { useEditorStore, type PendingConnection } from '../../store/editorStore'
import { useSettingsStore } from '../../store/settingsStore'

export interface DropMenuState {
  /** 屏幕坐标 */
  x: number
  y: number
  pending: PendingConnection
}

interface Props {
  dropMenu: DropMenuState | null
  onCreateNodeAndEdge: () => void
  onDismissMenu: () => void
}

export const CanvasOverlay = memo(function CanvasOverlay({
  dropMenu,
  onCreateNodeAndEdge,
  onDismissMenu,
}: Props) {
  const viewport = useEditorStore((s) => s.viewport)
  const anchorDraft = useEditorStore((s) => s.anchorDraft)
  const hasPending = useEditorStore((s) => s.pending !== null)
  const tool = useEditorStore((s) => s.tool)
  const cutPreview = useEditorStore((s) => s.cutPreview)
  const showHints = useSettingsStore((s) => s.showHints)

  const rect = canvasRefs.canvas?.getBoundingClientRect()

  const zoomBy = (factor: number) => {
    const s = useEditorStore.getState()
    const el = canvasRefs.canvas
    if (!el) return
    const box = el.getBoundingClientRect()
    s.setViewport(zoomAt(s.viewport, box.width / 2, box.height / 2, s.viewport.zoom * factor))
    s.ensureExtent()
  }

  const fitToScreen = () => {
    const s = useEditorStore.getState()
    const el = canvasRefs.canvas
    if (!el || !s.board) return
    const box = el.getBoundingClientRect()
    const nodesBox = nodesBBox(s.board.nodes)
    const layout = s.board.layout
    const bbox =
      nodesBox ??
      {
        x: layout.x,
        y: layout.y,
        w: Math.max(layout.width, 1200),
        h: layoutHeight(layout),
      }
    if (bbox.w <= 0 || bbox.h <= 0) {
      s.setViewport({ x: 0, y: 0, zoom: 1 })
      return
    }
    const pad = 96
    const zoom = clamp(
      Math.min((box.width - pad * 2) / bbox.w, (box.height - pad * 2) / bbox.h),
      MIN_ZOOM,
      1.5,
    )
    s.setViewport({
      zoom,
      x: (box.width - bbox.w * zoom) / 2 - bbox.x * zoom,
      y: (box.height - bbox.h * zoom) / 2 - bbox.y * zoom,
    })
    s.ensureExtent()
  }

  const startDraftConnection = (e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    const s = useEditorStore.getState()
    const canvas = canvasRefs.canvas
    if (!canvas || !anchorDraft) return
    const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, e.clientX, e.clientY)
    s.setPending({
      from: { nodeId: anchorDraft.nodeId },
      fromSelection: true,
      start: world,
      current: world,
      hover: null,
    })
  }

  return (
    <div className="kg-overlay">
      {anchorDraft && !hasPending && rect && (
        <button
          type="button"
          className="kg-anchor-dot"
          aria-label="从这段文字连线"
          style={{ left: anchorDraft.x - rect.left + 6, top: anchorDraft.y - rect.top - 10 }}
          onPointerDown={startDraftConnection}
        />
      )}

      {dropMenu && rect && (
        <div
          className="kg-dropmenu"
          style={{ left: dropMenu.x - rect.left, top: dropMenu.y - rect.top }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button type="button" onClick={onCreateNodeAndEdge}>
            新建框并连线
          </button>
          <button type="button" className="is-quiet" onClick={onDismissMenu}>
            取消
          </button>
        </div>
      )}

      <div className="kg-zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" aria-label="缩小" onClick={() => zoomBy(1 / 1.2)}>
          <Minus size={14} />
        </button>
        <button
          type="button"
          className="kg-zoom__value"
          title="恢复 100%"
          onClick={() => {
            const s = useEditorStore.getState()
            const el = canvasRefs.canvas
            if (!el) return
            const box = el.getBoundingClientRect()
            s.setViewport(zoomAt(s.viewport, box.width / 2, box.height / 2, 1))
          }}
        >
          {Math.round(viewport.zoom * 100)}%
        </button>
        <button type="button" aria-label="放大" onClick={() => zoomBy(1.2)}>
          <Plus size={14} />
        </button>
        <button type="button" aria-label="适应屏幕" title="适应屏幕" onClick={fitToScreen}>
          <Maximize2 size={14} />
        </button>
      </div>

      {tool === 'knife' && cutPreview?.reason && (
        <div className="kg-cut-reason">{cutPreview.reason}</div>
      )}

      {showHints && (
        <div className="kg-hint">
          {tool === 'knife'
            ? '点击下刀 · 拖一段切出一块 · 拖切口调位置 · Delete 删除选中切口 · Esc 退出'
            : '左键拖动空白框选 · 右键空白打开菜单（新建框 / 粘贴 / 插入图片） · 空格 + 左键平移 · 滚轮缩放 · 拖带线 / 上下边线调高度'}
        </div>
      )}
    </div>
  )
})
