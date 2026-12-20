import { memo } from 'react'
import { useEditorStore } from '../../store/editorStore'
import { useSettingsStore } from '../../store/settingsStore'

/** 井字网格：屏幕空间，只做取模平移；密度和倾斜可在设置里调 */
export const GridBackground = memo(function GridBackground() {
  const viewport = useEditorStore((s) => s.viewport)
  const visible = useSettingsStore((s) => s.gridVisible)
  const size = useSettingsStore((s) => s.gridSize)
  const angle = useSettingsStore((s) => s.gridAngle)
  if (!visible) return null
  const x = viewport.x % size
  const y = viewport.y % size
  return (
    <div className="kg-grid">
      <div
        className="kg-grid__layer"
        style={{ transform: `translate3d(${x}px, ${y}px, 0)` }}
      >
        <div
          className="kg-grid__cells"
          style={{
            backgroundSize: `${size}px ${size}px`,
            transform: angle ? `rotate(${angle}deg) scale(1.8)` : undefined,
          }}
        />
      </div>
    </div>
  )
})
