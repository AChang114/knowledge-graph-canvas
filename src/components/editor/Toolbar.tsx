import { Layers, MousePointer2, Scissors } from 'lucide-react'
import { canvasRefs } from '../../core/canvasRefs'
import { clientToWorld } from '../../core/viewport'
import { DEFAULT_NODE_HEIGHT, DEFAULT_NODE_WIDTH, type NodeShape } from '../../types/board'
import { useEditorStore } from '../../store/editorStore'

const SHAPES: { shape: NodeShape; label: string }[] = [
  { shape: 'rect', label: '矩形' },
  { shape: 'ellipse', label: '椭圆' },
  { shape: 'parallelogram', label: '平行四边形' },
]

function ShapeIcon({ shape }: { shape: NodeShape }) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinejoin: 'round' as const,
  }
  if (shape === 'ellipse') {
    return (
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <ellipse cx="9" cy="9" rx="7.5" ry="5.5" {...common} />
      </svg>
    )
  }
  if (shape === 'parallelogram') {
    return (
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <path d="M5 4.5H16L13 13.5H2Z" {...common} />
      </svg>
    )
  }
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <rect x="2.25" y="4.5" width="13.5" height="9" rx="2.5" {...common} />
    </svg>
  )
}

export function Toolbar() {
  const tool = useEditorStore((s) => s.tool)

  const addAtCenter = (shape: NodeShape) => {
    const s = useEditorStore.getState()
    s.setTool('select')
    const canvas = canvasRefs.canvas
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const center = clientToWorld(rect, s.viewport, rect.left + rect.width / 2, rect.top + rect.height / 2)
    let x = center.x - DEFAULT_NODE_WIDTH / 2
    let y = center.y - DEFAULT_NODE_HEIGHT / 2
    // 避免与已有框完全重叠
    while (s.board?.nodes.some((n) => Math.abs(n.x - x) < 8 && Math.abs(n.y - y) < 8)) {
      x += 28
      y += 28
    }
    const id = s.addNode({ x, y, shape })
    s.setEditingNode(id)
  }

  return (
    <nav className="kg-toolbar" aria-label="工具">
      <div className="kg-toolbar__group">
        <button
          type="button"
          className={`kg-tool${tool === 'select' ? ' is-active' : ''}`}
          title="指针：左键拖动空白框选，右键空白打开菜单，空格 + 左键拖动画布"
          aria-label="指针"
          aria-pressed={tool === 'select'}
          onClick={() => useEditorStore.getState().setTool('select')}
        >
          <MousePointer2 size={18} />
        </button>
        <button
          type="button"
          className={`kg-tool${tool === 'knife' ? ' is-active' : ''}`}
          title="刀：点击下刀，拖一段切出一块，Delete 删除选中切口"
          aria-label="刀"
          aria-pressed={tool === 'knife'}
          onClick={() => {
            const s = useEditorStore.getState()
            s.setTool(s.tool === 'knife' ? 'select' : 'knife')
          }}
        >
          <Scissors size={18} />
        </button>
      </div>

      <div className="kg-toolbar__divider" />

      <div className="kg-toolbar__group">
        {SHAPES.map(({ shape, label }) => (
          <button
            key={shape}
            type="button"
            className="kg-tool"
            title={`${label}（点击添加到画布中央，或拖到画布上）`}
            aria-label={label}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/kg-shape', shape)
              e.dataTransfer.effectAllowed = 'copy'
            }}
            onClick={() => addAtCenter(shape)}
          >
            <ShapeIcon shape={shape} />
          </button>
        ))}
      </div>

      <div className="kg-toolbar__divider" />

      <div className="kg-toolbar__group">
        <button
          type="button"
          className="kg-tool"
          title="在最下方新增一条基础带"
          aria-label="新增层级"
          onClick={() => useEditorStore.getState().addBand()}
        >
          <Layers size={18} />
        </button>
      </div>
    </nav>
  )
}
