import { memo, useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { canvasRefs } from '../../core/canvasRefs'
import { cx } from '../../core/cx'
import {
  bandBoundarySegments,
  bandIndexAtY,
  bandInfos,
  boundaryX,
  extraOrderLabel,
  findExtra,
  layoutExtras,
  layoutHeight,
  renderRange,
  verticalSegments,
} from '../../core/levels'
import { clientToWorld } from '../../core/viewport'
import { FOLLOW_DAMP } from '../../core/motion'
import { useEditorStore } from '../../store/editorStore'

/** 层级区域：无限横向的基础带 + 切口切出的有限块 + 切口预览 */
export const LevelLayout = memo(function LevelLayout() {
  const layout = useEditorStore((s) => s.board?.layout)
  const viewport = useEditorStore((s) => s.viewport)
  const dragLevelIds = useEditorStore((s) => s.dragLevelIds)
  const selectedBoundaryId = useEditorStore((s) => s.selectedBoundaryId)
  const cutPreview = useEditorStore((s) => s.cutPreview)
  const scopeSelection = useEditorStore((s) => s.scopeSelection)
  const selectedScopes = useEditorStore((s) => s.selectedScopes)
  const [hint, setHint] = useState<string | null>(null)
  const [editingLevel, setEditingLevel] = useState<{ id: string; value: string } | null>(
    null,
  )
  // 画布宽度要在挂载后量一次并跟随窗口 / 侧栏变化：首帧拿不到 ref，
  // 直接用 window.innerWidth 会把标签和右侧加号算到可见区外面。
  const [canvasWidth, setCanvasWidth] = useState(0)
  useEffect(() => {
    const el = canvasRefs.canvas
    if (!el) return
    const update = () => setCanvasWidth(el.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const commitLevelName = () => {
    if (!editingLevel) return
    const value = editingLevel.value.trim()
    if (value) useEditorStore.getState().renameLevel(editingLevel.id, value)
    setEditingLevel(null)
  }

  const bands = useMemo(() => (layout ? bandInfos(layout) : []), [layout])
  const extras = useMemo(() => (layout ? layoutExtras(layout) : []), [layout])
  // 每条层级分界线（含最上 / 最下）一条记录，加号按这个表摆放，插入点与加号位置一致
  const boundaryRows = useMemo(() => {
    if (!layout) return []
    const rows: {
      key: string
      y: number
      title: string
      kind: 'top' | 'bottom' | 'mid'
      bandId?: string
    }[] = [{ key: 'top', y: 0, title: '在最上方增加一层', kind: 'top' }]
    let top = 0
    for (let i = 0; i < layout.bands.length - 1; i++) {
      top += layout.bands[i].height
      rows.push({
        key: `mid-${layout.bands[i].id}`,
        y: top,
        title: `在「${layout.bands[i].name}」下方增加一层`,
        kind: 'mid',
        bandId: layout.bands[i].id,
      })
    }
    top += layout.bands[layout.bands.length - 1]?.height ?? 0
    rows.push({ key: 'bottom', y: top, title: '在最下方增加一层', kind: 'bottom' })
    return rows
  }, [layout])
  const horizontal = useMemo(
    () => (layout ? layout.bands.slice(0, -1).flatMap((_, i) => bandBoundarySegments(layout, i)) : []),
    [layout],
  )
  const vertical = useMemo(() => (layout ? verticalSegments(layout) : []), [layout])
  // 切出来的块：只高亮切口之间的那一段（多选时可能好几个）
  const pieceRects = useMemo(() => {
    if (!layout) return []
    const pieces = selectedScopes.filter((item) => item.type === 'piece')
    if (pieces.length === 0 && scopeSelection?.type === 'piece') pieces.push(scopeSelection)
    return pieces.flatMap((scope) => {
      const index = layout.bands.findIndex((band) => band.id === scope.bandId)
      if (index < 0) return []
      let top = layout.y
      for (let i = 0; i < index; i++) top += layout.bands[i].height
      const left = scope.leftBoundaryId ? boundaryX(layout, scope.leftBoundaryId) : layout.x
      const right = scope.rightBoundaryId
        ? boundaryX(layout, scope.rightBoundaryId)
        : layout.x + layout.width
      return [
        {
          key: `${scope.bandId}-${scope.leftBoundaryId ?? ''}-${scope.rightBoundaryId ?? ''}`,
          x: left,
          y: top,
          width: Math.max(0, right - left),
          height: layout.bands[index].height,
        },
      ]
    })
  }, [layout, scopeSelection, selectedScopes])

  if (!layout) return null
  const height = layoutHeight(layout)
  const range = renderRange(layout)
  const rangeWidth = range.right - range.left
  const zoom = viewport.zoom || 1
  // 热区保持约 12 屏幕像素
  const hit = 12 / zoom
  const gripWidth = 48 / zoom
  const gripHeight = 10 / zoom

  const canvasPixels = canvasWidth || window.innerWidth
  const visibleLeft = canvasPixels > 0 ? -viewport.x / zoom : range.left
  // 左侧浮动工具栏会盖住最左边的一列文字，标签统一往右让开它
  const labelInset = 64 / zoom
  const labelBase = Math.min(
    range.right - 180,
    Math.max(range.left + 12, visibleLeft + labelInset),
  )
  // 首尾两条层级线右侧的「加号」贴住可见区域右边
  const visibleRight =
    canvasPixels > 0 ? (canvasPixels - viewport.x) / zoom : range.right
  const edgePlusX =
    Math.min(range.right - 26, Math.max(range.left + 26, visibleRight - 26)) - range.left

  const showHint = (text: string) => {
    setHint(text)
    window.setTimeout(() => setHint(null), 1400)
  }

  const worldPoint = (clientX: number, clientY: number) => {
    const st = useEditorStore.getState()
    const canvas = canvasRefs.canvas
    if (!canvas) return { x: 0, y: 0 }
    return clientToWorld(canvas.getBoundingClientRect(), st.viewport, clientX, clientY)
  }

  /** 和拖框同款的阻尼：指针只更新目标，rAF 里缓动逼近，避免边界一抖一抖地跳 */
  const startDamped = (
    getTarget: (client: { x: number; y: number }) => number,
    apply: (value: number) => void,
    onStop: (moved: boolean) => void,
  ) => {
    let client = { x: 0, y: 0 }
    let target: number | null = null
    let visual: number | null = null
    let frame = 0
    let moved = false
    const step = () => {
      frame = 0
      if (target === null) return
      if (visual === null) visual = target
      visual += (target - visual) * FOLLOW_DAMP
      if (Math.abs(target - visual) < 0.5) visual = target
      apply(visual)
      if (visual !== target) frame = requestAnimationFrame(step)
    }
    const onMove = (ev: PointerEvent) => {
      moved = true
      client = { x: ev.clientX, y: ev.clientY }
      target = getTarget(client)
      if (!frame) frame = requestAnimationFrame(step)
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      if (target !== null) apply(target)
      onStop(moved)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
  }

  const startBandDrag = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return
    if (document.body.classList.contains('kg-space-held')) return
    e.stopPropagation()
    e.preventDefault()
    useEditorStore.getState().beginTransaction()
    const startHeight = useEditorStore.getState().board?.layout.bands[index]?.height ?? 0
    startDamped(
      (client) => worldPoint(client.x, client.y).y,
      (y) => useEditorStore.getState().resizeBandBoundary(index, y, { history: false }),
      (moved) => {
        const st = useEditorStore.getState()
        const endHeight = st.board?.layout.bands[index]?.height ?? 0
        if (moved && Math.abs(endHeight - startHeight) < 0.5) showHint('被框挡住，带线停住了')
        st.syncLevels()
        st.commitTransaction()
        st.ensureExtent()
      },
    )
  }

  const startOuterDrag = (e: React.PointerEvent, side: 'top' | 'bottom') => {
    if (e.button !== 0) return
    if (document.body.classList.contains('kg-space-held')) return
    e.stopPropagation()
    e.preventDefault()
    useEditorStore.getState().beginTransaction()
    const startY = side === 'top' ? layout.y : layout.y + height
    startDamped(
      (client) => worldPoint(client.x, client.y).y,
      (y) => {
        const st = useEditorStore.getState()
        if (side === 'top') st.resizeTopBoundary(y, { history: false })
        else st.resizeBottomBoundary(y, { history: false })
      },
      (moved) => {
        const st = useEditorStore.getState()
        const endY =
          side === 'top'
            ? st.board?.layout.y ?? 0
            : st.board
              ? st.board.layout.y + layoutHeight(st.board.layout)
              : 0
        if (moved && Math.abs(endY - startY) < 0.5) showHint('被框挡住，边线停住了')
        st.syncLevels()
        st.commitTransaction()
        st.ensureExtent()
      },
    )
  }

  const startVerticalDrag = (e: React.PointerEvent, boundaryId: string) => {
    if (e.button !== 0) return
    if (document.body.classList.contains('kg-space-held')) return
    e.stopPropagation()
    e.preventDefault()
    const st0 = useEditorStore.getState()
    st0.setSelectedBoundary(boundaryId)
    const startX = st0.board?.layout.boundaries.find((item) => item.id === boundaryId)?.x ?? 0
    st0.beginTransaction()
    let client = { x: e.clientX, y: e.clientY }
    let raf = 0
    let moved = false
    const apply = () => {
      raf = 0
      const st = useEditorStore.getState()
      if (!st.board) return
      const world = worldPoint(client.x, client.y)
      st.resizeVerticalBoundary(boundaryId, world.x, { history: false })
    }
    const onMove = (ev: PointerEvent) => {
      moved = true
      client = { x: ev.clientX, y: ev.clientY }
      if (!raf) raf = requestAnimationFrame(apply)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (raf) {
        cancelAnimationFrame(raf)
        apply()
      }
      const st = useEditorStore.getState()
      const endX = st.board?.layout.boundaries.find((item) => item.id === boundaryId)?.x ?? 0
      if (moved && Math.abs(endX - startX) < 0.5) showHint('被框挡住，切口停住了')
      st.syncLevels()
      st.commitTransaction()
      st.ensureExtent()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  /** 拖额外竖条的上 / 下边：跨整条基础带 */
  const startRangeDrag = (e: React.PointerEvent, extraId: string, side: 'top' | 'bottom') => {
    if (e.button !== 0) return
    if (document.body.classList.contains('kg-space-held')) return
    e.stopPropagation()
    e.preventDefault()
    useEditorStore.getState().beginTransaction()
    let client = { x: e.clientX, y: e.clientY }
    let raf = 0

    const apply = () => {
      raf = 0
      for (let step = 0; step < 8; step++) {
        const st = useEditorStore.getState()
        if (!st.board) return
        const world = worldPoint(client.x, client.y)
        const target = bandIndexAtY(st.board.layout, world.y)
        const info = findExtra(st.board.layout, extraId)
        if (!info) return
        if (side === 'top') {
          if (target < info.from) st.extendExtra(extraId, 'up', { history: false })
          else if (target > info.from && info.bandIds.length > 1) {
            st.shrinkExtra(extraId, 'up', { history: false })
          } else return
        } else if (target > info.to) {
          st.extendExtra(extraId, 'down', { history: false })
        } else if (target < info.to && info.bandIds.length > 1) {
          st.shrinkExtra(extraId, 'down', { history: false })
        } else return
      }
    }
    const onMove = (ev: PointerEvent) => {
      client = { x: ev.clientX, y: ev.clientY }
      if (!raf) raf = requestAnimationFrame(apply)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (raf) {
        cancelAnimationFrame(raf)
        apply()
      }
      const st = useEditorStore.getState()
      st.syncLevels()
      st.commitTransaction()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const previewBand = cutPreview
    ? bands.find((band) => cutPreview.bandIds.includes(band.id)) ?? null
    : null
  const isRange = Boolean(cutPreview && Math.abs(cutPreview.x2 - cutPreview.x1) > 0.5)

  return (
    <div
      className="kg-layout"
      style={{ left: range.left, top: layout.y, width: rangeWidth, height }}
    >
      {bands.map((band) => {
        const covered = extras.some(
          (extra) =>
            extra.bandIds.includes(band.id) &&
            extra.rect.x <= labelBase &&
            extra.rect.x + extra.rect.width >= labelBase,
        )
        return (
          <div
            key={band.id}
            className={cx(
              'kg-band',
              band.index % 2 === 1 && 'is-alt',
              dragLevelIds.includes(band.id) && 'is-drop',
              selectedScopes.some((item) => item.type === 'band' && item.bandId === band.id) &&
                'is-scope-selected',
            )}
            data-level-id={band.id}
            style={{
              left: 0,
              top: band.rect.y - layout.y,
              width: rangeWidth,
              height: band.rect.height,
            }}
          >
            {!covered &&
              (editingLevel?.id === band.id ? (
                <input
                  className="kg-level-name-input"
                  autoFocus
                  value={editingLevel.value}
                  style={{ left: labelBase - range.left }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    setEditingLevel({ id: band.id, value: e.target.value })
                  }
                  onBlur={commitLevelName}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') commitLevelName()
                    if (e.key === 'Escape') setEditingLevel(null)
                  }}
                />
              ) : (
                <div className="kg-band__head" style={{ left: labelBase - range.left }}>
                  <span
                    className="kg-band__label"
                    onPointerDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      setEditingLevel({ id: band.id, value: band.name })
                    }}
                  >
                    {band.name}
                  </span>
                  <button
                    type="button"
                    className="kg-band-add"
                    title="在这一层下方增加一层"
                    aria-label={`在${band.name}下方增加一层`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      useEditorStore.getState().addBandRelative(band.id, 'below')
                    }}
                  >
                    <Plus size={18} />
                  </button>
                </div>
              ))}
            {dragLevelIds.includes(band.id) && (
              <span className="kg-level-drop-badge">将归入 {band.name}</span>
            )}
          </div>
        )
      })}

      {extras.map((extra) => {
        const labelX = Math.max(extra.rect.x + 10, visibleLeft + labelInset)
        const label = extraOrderLabel(layout, extra.id)
        const labelLeft = Math.max(
          8,
          Math.min(Math.max(8, extra.rect.width - 24), labelX - extra.rect.x),
        )
        // 次层级的顶边正好落在某条带线上时，它会和带名贴在同一处；
        // 往下让一行，两个名字就不会叠成两个。
        const sharesBandTop = bands.some(
          (band) => Math.abs(band.rect.y - extra.rect.y) <= 2,
        )
        const collidesWithBandName = labelX < labelBase + 150
        const labelTop = sharesBandTop && collidesWithBandName ? 26 : 8
        return (
          <div
            key={extra.id}
            className={cx(
              'kg-extra',
              dragLevelIds.includes(extra.id) && 'is-drop',
              selectedScopes.some(
                (item) => item.type === 'extra' && item.extraIds.includes(extra.id),
              ) && 'is-scope-selected',
            )}
            data-level-id={extra.id}
            style={{
              left: extra.rect.x - range.left,
              top: extra.rect.y - layout.y,
              width: extra.rect.width,
              height: extra.rect.height,
            }}
          >
            {editingLevel?.id === extra.id ? (
              <input
                className="kg-level-name-input"
                autoFocus
                value={editingLevel.value}
                style={{ left: labelLeft, top: labelTop - 2 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) =>
                  setEditingLevel({ id: extra.id, value: e.target.value })
                }
                onBlur={commitLevelName}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') commitLevelName()
                  if (e.key === 'Escape') setEditingLevel(null)
                }}
              />
            ) : (
              <span
                className="kg-extra__label"
                style={{
                  left: labelLeft,
                  top: labelTop,
                  maxWidth: Math.max(24, extra.rect.width - labelLeft - 8),
                }}
                title={label}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  setEditingLevel({ id: extra.id, value: label })
                }}
              >
                {label}
              </span>
            )}
            {dragLevelIds.includes(extra.id) && (
              <span className="kg-level-drop-badge">将归入 {label}</span>
            )}
          </div>
        )
      })}

      <div className="kg-band-line" style={{ left: 0, top: 0, width: rangeWidth }} />
      <div className="kg-band-line" style={{ left: 0, top: height, width: rangeWidth }} />

      {horizontal.map((segment) => (
        <div
          key={`h-${segment.index}-${segment.x1}`}
          className="kg-band-line"
          style={{
            left: segment.x1 - range.left,
            top: segment.y - layout.y,
            width: segment.x2 - segment.x1,
          }}
        />
      ))}

      {vertical.map((segment) => (
        <div
          key={`v-${segment.boundaryId}-${segment.bandId}`}
          className={cx('kg-vline', selectedBoundaryId === segment.boundaryId && 'is-selected')}
          style={{
            left: segment.x - range.left,
            top: segment.y - layout.y,
            height: segment.height,
          }}
        />
      ))}

      {cutPreview && previewBand && (
        <>
          {isRange && (
            <div
              className={cx(
                'kg-cut-preview__region',
                cutPreview.valid ? 'is-valid' : 'is-invalid',
              )}
              style={{
                left: cutPreview.x1 - range.left,
                top: previewBand.rect.y - layout.y,
                width: Math.max(1, cutPreview.x2 - cutPreview.x1),
                height: previewBand.rect.height,
              }}
            />
          )}
          <div
            className={cx('kg-cut-preview', cutPreview.valid ? 'is-valid' : 'is-invalid')}
            style={{
              left: cutPreview.x1 - range.left,
              top: previewBand.rect.y - layout.y,
              height: previewBand.rect.height,
            }}
          />
          {isRange && (
            <div
              className={cx('kg-cut-preview', cutPreview.valid ? 'is-valid' : 'is-invalid')}
              style={{
                left: cutPreview.x2 - range.left,
                top: previewBand.rect.y - layout.y,
                height: previewBand.rect.height,
              }}
            />
          )}
        </>
      )}

      {horizontal.map((segment) => (
        <div
          key={`hh-${segment.index}-${segment.x1}`}
          className="kg-band-hit"
          style={{
            left: segment.x1 - range.left,
            top: segment.y - layout.y - hit / 2,
            width: segment.x2 - segment.x1,
            height: hit,
          }}
          onPointerDown={(e) => startBandDrag(e, segment.index)}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      ))}

      <div
        className="kg-band-hit"
        title="向上/向下拖动：调整层级 1 的高度"
        style={{ left: 0, top: -hit / 2, width: rangeWidth, height: hit }}
        onPointerDown={(e) => startOuterDrag(e, 'top')}
        onDoubleClick={(e) => e.stopPropagation()}
      />
      <div
        className="kg-band-hit"
        title="向上/向下拖动：调整最后一条层级的高度"
        style={{ left: 0, top: height - hit / 2, width: rangeWidth, height: hit }}
        onPointerDown={(e) => startOuterDrag(e, 'bottom')}
        onDoubleClick={(e) => e.stopPropagation()}
      />

      {vertical.map((segment) => (
        <div
          key={`vh-${segment.boundaryId}-${segment.bandId}`}
          className={cx('kg-vhit', selectedBoundaryId === segment.boundaryId && 'is-selected')}
          data-cut-id={segment.boundaryId}
          style={{
            left: segment.x - range.left - hit / 2,
            top: segment.y - layout.y,
            width: hit,
            height: segment.height,
          }}
          onPointerDown={(e) => startVerticalDrag(e, segment.boundaryId)}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      ))}

      {extras.map((extra) => (
        <div key={`grip-${extra.id}`}>
          {extra.from > 0 && (
            <div
              className="kg-extra-grip kg-extra-grip--top"
              title="拖到相邻基础带：向上跨带"
              style={{
                left: extra.rect.x - range.left + extra.rect.width / 2 - gripWidth / 2,
                top: extra.rect.y - layout.y - gripHeight / 2,
                width: gripWidth,
                height: gripHeight,
              }}
              onPointerDown={(e) => startRangeDrag(e, extra.id, 'top')}
              onDoubleClick={(e) => e.stopPropagation()}
            />
          )}
          {extra.to < layout.bands.length - 1 && (
            <div
              className="kg-extra-grip kg-extra-grip--bottom"
              title="拖到相邻基础带：向下跨带"
              style={{
                left: extra.rect.x - range.left + extra.rect.width / 2 - gripWidth / 2,
                top: extra.rect.y - layout.y + extra.rect.height - gripHeight / 2,
                width: gripWidth,
                height: gripHeight,
              }}
              onPointerDown={(e) => startRangeDrag(e, extra.id, 'bottom')}
              onDoubleClick={(e) => e.stopPropagation()}
            />
          )}
        </div>
      ))}

      {pieceRects.map((rect) => (
        <div
          key={rect.key}
          className="kg-piece is-scope-selected"
          style={{
            left: rect.x - range.left,
            top: rect.y - layout.y,
            width: rect.width,
            height: rect.height,
          }}
        />
      ))}

      {/* 每条层级分界线右端一个加号：点哪条线，就在那条线处插入一层 */}
      {boundaryRows.map((row) => (
        <button
          key={row.key}
          type="button"
          className="kg-band-add kg-band-add--edge"
          style={{ left: edgePlusX, top: Math.max(2, Math.min(height - 36, row.y - 17)) }}
          title={row.title}
          aria-label={row.title}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            const store = useEditorStore.getState()
            if (row.kind === 'top') store.addBandAt('top')
            else if (row.kind === 'bottom') store.addBandAt('bottom')
            else if (row.bandId) store.addBandRelative(row.bandId, 'below')
          }}
        >
          <Plus size={18} />
        </button>
      ))}

      {hint && (
        <div
          className="kg-level-hint"
          style={{
            left: canvasPixels / zoom / 2 + (visibleLeft - range.left),
            top: -viewport.y / zoom - layout.y + 12 / zoom,
          }}
        >
          {hint}
        </div>
      )}
    </div>
  )
})
