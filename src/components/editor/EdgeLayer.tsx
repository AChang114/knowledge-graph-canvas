import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, TriangleAlert } from 'lucide-react'
import { canvasRefs } from '../../core/canvasRefs'
import { cx } from '../../core/cx'
import { computeEdgeGeometry, type EdgeGeometry } from '../../core/edges'
import { clientRectToWorld } from '../../core/viewport'
import { useEditorStore } from '../../store/editorStore'

function toggleAnchorClass(anchorId: string, className: string, on: boolean): void {
  const els = document.querySelectorAll<HTMLElement>(`[data-anchor-id="${CSS.escape(anchorId)}"]`)
  els.forEach((el) => el.classList.toggle(className, on))
}

interface CacheEntry {
  key: string
  geometry: EdgeGeometry
}

export const EdgeLayer = memo(function EdgeLayer() {
  const board = useEditorStore((s) => s.board)
  const layoutVersion = useEditorStore((s) => s.layoutVersion)
  const viewport = useEditorStore((s) => s.viewport)
  const selectedEdgeIds = useEditorStore((s) => s.selection.edgeIds)
  const pending = useEditorStore((s) => s.pending)
  const hoverEdgeId = useEditorStore((s) => s.pending?.hoverEdge ?? null)
  const editingNodeId = useEditorStore((s) => s.editingNodeId)
  const [tick, setTick] = useState(0)
  const [labelEditId, setLabelEditId] = useState<string | null>(null)
  const cacheRef = useRef(new Map<string, CacheEntry>())

  // 文字或节点几何变化后，等 DOM 提交完再重新测量文字锚点。
  // 只有存在文字锚点的连线才需要这一步，避免拖动时多渲染一轮。
  const hasAnchors = Boolean(
    board?.edges.some((e) => e.from.anchorId || e.to.anchorId),
  )
  useEffect(() => {
    if (!hasAnchors) return
    const id = requestAnimationFrame(() => setTick((t) => t + 1))
    return () => cancelAnimationFrame(id)
  }, [board, viewport, hasAnchors, editingNodeId])

  // 首次挂载时 canvasRef 还是 null，几何会算成空；下一帧补一次
  useEffect(() => {
    const id = requestAnimationFrame(() => setTick((t) => t + 1))
    return () => cancelAnimationFrame(id)
  }, [])

  const geometries = useMemo<EdgeGeometry[]>(() => {
    const canvas = canvasRefs.canvas
    if (!board || !canvas) return []
    const rect = canvas.getBoundingClientRect()
    const toWorld = (r: DOMRect) => clientRectToWorld(rect, viewport, r)

    const nodeById = new Map(board.nodes.map((n) => [n.id, n]))
    const geomKey = (id: string) => {
      const n = nodeById.get(id)
      return n ? `${n.x},${n.y},${n.w},${n.h}` : 'missing'
    }
    // 文字锚点用屏幕坐标测量，平移/缩放后必须重算
    const vpKey = `${viewport.x},${viewport.y},${viewport.zoom}`

    const out: EdgeGeometry[] = []
    const next = new Map<string, CacheEntry>()
    for (const edge of board.edges) {
      // 端点几何、版本号、线型都没变 → 直接复用，拖动时只重算被拖动框相关的连线；
      // 文字锚点还要带上 tick：正文 DOM 提交后锚点才存在，必须强制重测一次
      const anchored = Boolean(edge.from.anchorId || edge.to.anchorId)
      const key = `${layoutVersion}|${geomKey(edge.from.nodeId)}|${geomKey(edge.to.nodeId)}|${edge.kind}|${edge.dashed}|${anchored ? `${vpKey}|${tick}` : ''}`
      const cached = cacheRef.current.get(edge.id)
      if (cached && cached.key === key) {
        out.push(cached.geometry)
        next.set(edge.id, cached)
        continue
      }
      const geometry = computeEdgeGeometry(board, edge, toWorld)
      if (!geometry) continue
      out.push(geometry)
      next.set(edge.id, { key, geometry })
    }
    cacheRef.current = next
    return out
    // tick 用来在 DOM 提交后触发一次重新测量
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, layoutVersion, viewport, tick])

  // 选中连线 / 拖拽连线时，高亮对应的文字锚点
  useEffect(() => {
    document
      .querySelectorAll('.kg-anchor--active, .kg-anchor--hover')
      .forEach((el) => el.classList.remove('kg-anchor--active', 'kg-anchor--hover'))
    if (!board) return
    for (const id of selectedEdgeIds) {
      const edge = board.edges.find((e) => e.id === id)
      if (!edge) continue
      if (edge.from.anchorId) toggleAnchorClass(edge.from.anchorId, 'kg-anchor--active', true)
      if (edge.to.anchorId) toggleAnchorClass(edge.to.anchorId, 'kg-anchor--active', true)
    }
    const hoverAnchor = pending?.hover?.anchorId
    if (hoverAnchor) toggleAnchorClass(hoverAnchor, 'kg-anchor--hover', true)
  }, [board, selectedEdgeIds, pending?.hover?.anchorId])

  return (
    <div className="kg-edges">
      <svg className="kg-edges__svg" width="1" height="1">
        {geometries.map((g) => {
          const selected = selectedEdgeIds.includes(g.edge.id)
          const broken = g.brokenFrom || g.brokenTo
          return (
            <g
              key={g.edge.id}
              className={cx(
                'kg-edge',
                selected && 'is-selected',
                broken && 'is-broken',
                g.edge.dashed && 'is-dashed',
                hoverEdgeId === g.edge.id && 'is-drop-target',
              )}
            >
              <path
                className="kg-edge__hit"
                d={g.linePath}
                data-edge-id={g.edge.id}
                onPointerDown={(e) => {
                  if (e.button !== 0) return
                  if (document.body.classList.contains('kg-space-held')) return
                  e.stopPropagation()
                  useEditorStore.getState().setSelection({ nodeIds: [], edgeIds: [g.edge.id] })
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  setLabelEditId(g.edge.id)
                }}
              />
              <path className="kg-edge__line" d={g.linePath} />
              {g.insidePath && <path className="kg-edge__line kg-edge__inside" d={g.insidePath} />}
              {g.arrowAtA && <path className="kg-edge__arrow" d={g.arrowAtA} />}
              {g.arrowAtB && <path className="kg-edge__arrow" d={g.arrowAtB} />}
              {g.insideArrowAtA && (
                <path className="kg-edge__arrow is-inside" d={g.insideArrowAtA} />
              )}
              {g.insideArrowAtB && (
                <path className="kg-edge__arrow is-inside" d={g.insideArrowAtB} />
              )}
            </g>
          )
        })}
        {pending && (
          <path
            className="kg-edge__pending"
            d={`M ${pending.start.x} ${pending.start.y} L ${pending.current.x} ${pending.current.y}`}
          />
        )}
      </svg>

      {geometries.map((g) => (
        <EdgeLabel
          key={`label-${g.edge.id}`}
          geometry={g}
          editing={labelEditId === g.edge.id}
          onStartEdit={() => setLabelEditId(g.edge.id)}
          onEndEdit={() => setLabelEditId(null)}
        />
      ))}

      {/* 选中连线后，中点浮出「插入节点」按钮：插入的节点会留在原位，可继续连线 */}
      {geometries.map((g) =>
        selectedEdgeIds.includes(g.edge.id) ? (
          <button
            key={`add-${g.edge.id}`}
            type="button"
            className="kg-edge__add"
            style={{ left: g.mid.x, top: g.mid.y - 16 }}
            title="点：在连线中间插入一个框；拖：从这里再拉一条连线"
            aria-label="在连线中间插入框，或拖出新连线"
            onPointerDown={(e) => {
              if (e.button !== 0) return
              if (document.body.classList.contains('kg-space-held')) return
              e.stopPropagation()
              // 按下就在中点落一个框，并从这个新框拉出一条连线：
              // 松手在框上 → 连过去；松手在空白 → 再新建一个框并连上；只是点一下则停在原处
              const st = useEditorStore.getState()
              st.beginTransaction()
              const nodeId = st.insertNodeOnEdge(g.edge.id, g.mid, {
                history: false,
                focus: false,
              })
              if (!nodeId) {
                st.commitTransaction()
                return
              }
              st.commitTransaction()
              const state = useEditorStore.getState()
              state.setPending({
                from: { nodeId },
                start: { x: g.mid.x, y: g.mid.y },
                current: { x: g.mid.x, y: g.mid.y },
                hover: null,
                fromEdgeAdd: true,
              })
            }}
            onClick={(e) => {
              if (document.body.classList.contains('kg-space-held')) return
              e.stopPropagation()
            }}
          >
            <Plus size={13} />
          </button>
        ) : null,
      )}
    </div>
  )
})

interface LabelProps {
  geometry: EdgeGeometry
  editing: boolean
  onStartEdit: () => void
  onEndEdit: () => void
}

function EdgeLabel({ geometry, editing, onStartEdit, onEndEdit }: LabelProps) {
  const { edge, mid } = geometry
  const broken = geometry.brokenFrom || geometry.brokenTo
  if (!editing && !broken && !edge.label) return null

  return (
    <div
      className={cx('kg-edge__label', broken && 'is-broken')}
      data-edge-id={edge.id}
      style={{ left: mid.x, top: mid.y }}
      title={broken ? '原文字已被修改或删除，这条连线失效了' : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        if (document.body.classList.contains('kg-space-held')) return
        e.stopPropagation()
        useEditorStore.getState().setSelection({ nodeIds: [], edgeIds: [edge.id] })
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        onStartEdit()
      }}
    >
      {broken && <TriangleAlert size={14} className="kg-edge__warn" />}
      {editing ? (
        <input
          autoFocus
          value={edge.label}
          placeholder="关系词"
          style={{ width: `${Math.max(4, edge.label.length * 1.15 + 2)}em` }}
          onChange={(e) =>
            useEditorStore
              .getState()
              .updateEdge(edge.id, { label: e.target.value }, { coalesceKey: `label:${edge.id}` })
          }
          onBlur={onEndEdit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') {
              e.stopPropagation()
              onEndEdit()
            }
          }}
        />
      ) : (
        edge.label && <span>{edge.label}</span>
      )}
    </div>
  )
}
