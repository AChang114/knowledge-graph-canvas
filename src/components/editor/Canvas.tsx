import { useCallback, useEffect, useRef, useState } from 'react'
import { canvasRefs } from '../../core/canvasRefs'
import { cx } from '../../core/cx'
import { detectEdgeAt, detectEndpoint } from '../../core/hitTest'
import {
  bandIndexAtY,
  bandInfos,
  cutPreviewAt,
  cutRangePreview,
  growExtent,
  regionAtPoint,
  scopeMoveKind,
  type ScopeSelection,
} from '../../core/levels'
import {
  clearCapturedRange,
  findAnchorIdInRange,
  getCapturedRange,
  wrapRangeWithAnchor,
} from '../../core/richText'
import { clientToWorld, zoomAt } from '../../core/viewport'
import { DEFAULT_NODE_HEIGHT, DEFAULT_NODE_WIDTH, type EdgeEndpoint, type NodeShape } from '../../types/board'
import { imageHtml, payloadFromPaste, textToHtml } from '../../core/images'
import { usePasteStore } from '../../store/pasteStore'
import { useEditorStore, type PendingConnection } from '../../store/editorStore'
import { CanvasOverlay, type DropMenuState } from './CanvasOverlay'
import { EdgeLayer } from './EdgeLayer'
import { GridBackground } from './GridBackground'
import { LevelLayout } from './LevelLayout'
import { ClipboardDrawer } from './ClipboardDrawer'
import { BlankMenu, ImageMenu } from './ImageMenus'
import { ImageCropModal } from './ImageCropModal'
import { NodeAiTransform } from './NodeAiTransform'
import { NodeView } from './NodeView'

function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
}

export function Canvas() {
  const board = useEditorStore((s) => s.board)
  const viewport = useEditorStore((s) => s.viewport)
  const marquee = useEditorStore((s) => s.marquee)
  const [dropMenu, setDropMenu] = useState<DropMenuState | null>(null)
  const [spaceDown, setSpaceDown] = useState(false)
  const hasPending = useEditorStore((s) => s.pending !== null)
  const tool = useEditorStore((s) => s.tool)
  const knifeRef = useRef<{ bandId: string; startX: number } | null>(null)
  const [blankMenu, setBlankMenu] = useState<{ x: number; y: number } | null>(null)
  const hintTimer = useRef<number | undefined>(undefined)
  const [canvasHint, setCanvasHint] = useState<string | null>(null)

  // 空格：按住后用左键拖动画布
  useEffect(() => {
    const setHeld = (held: boolean) => {
      setSpaceDown(held)
      if (held) document.body.classList.add('kg-space-held')
      else document.body.classList.remove('kg-space-held')
    }
    const onDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isTextTarget(e.target)) {
        e.preventDefault()
        setHeld(true)
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setHeld(false)
    }
    const onBlur = () => setHeld(false)
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', onBlur)
      document.body.classList.remove('kg-space-held')
    }
  }, [])

  // 滚轮：平移；Ctrl/⌘ + 滚轮（或触控板捏合）：以指针为中心缩放
  useEffect(() => {
    const el = canvasRefs.canvas
    if (!el) return
    const onScroll = () => {
      // 兜底：老浏览器不支持 overflow: clip 时，聚焦元素可能把画布滚走
      el.scrollLeft = 0
      el.scrollTop = 0
    }
    el.addEventListener('scroll', onScroll)
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  // 滚轮：以指针为中心缩放；Shift + 滚轮平移画布
  useEffect(() => {
    const el = canvasRefs.canvas
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      // 正在拖框时缩放会让拖动距离和指针错位，先不响应
      if (document.body.classList.contains('kg-is-dragging')) return
      const s = useEditorStore.getState()
      const rect = el.getBoundingClientRect()
      if (e.shiftKey) {
        s.setViewport({ x: s.viewport.x - e.deltaX, y: s.viewport.y - e.deltaY })
        s.ensureExtent()
        return
      }
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      // 鼠标滚轮一格常见 deltaY ≈ 100：限制单次缩放幅度，避免一格就从 100% 掉到 55%
      const raw = Math.exp(-e.deltaY * 0.0012)
      const factor = Math.min(1.18, Math.max(0.85, raw))
      s.setViewport(zoomAt(s.viewport, px, py, s.viewport.zoom * factor))
      s.ensureExtent()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // 连线拖拽：跟随指针，松开时落点
  useEffect(() => {
    if (!hasPending) return

    const onMove = (e: PointerEvent) => {
      const s = useEditorStore.getState()
      const p = s.pending
      const canvas = canvasRefs.canvas
      if (!p || !canvas) return
      const current = clientToWorld(canvas.getBoundingClientRect(), s.viewport, e.clientX, e.clientY)
      const hover = detectEndpoint(e.clientX, e.clientY)
      // 没落在框上时再看是否落在别的连线上，给一个「可以接上去」的反馈
      s.setPending({
        ...p,
        current,
        hover,
        hoverEdge: hover ? null : detectEdgeAt(e.clientX, e.clientY),
      })
    }

    const onUp = (e: PointerEvent) => {
      const s = useEditorStore.getState()
      const p = s.pending
      if (!p) return
      s.setPending(null)
      s.setAnchorDraft(null)

      const target = p.hover
      const sameAsSource =
        !p.fromSelection &&
        target !== null &&
        target.nodeId === p.from.nodeId &&
        (target.anchorId ?? null) === (p.from.anchorId ?? null)

      if (target && !sameAsSource) {
        connect(p, target)
        return
      }
      // 从连线上的加号拉出来的：几乎没动就是普通点击，保留中点那个框即可
      if (p.fromEdgeAdd) {
        const moved =
          Math.hypot(p.current.x - p.start.x, p.current.y - p.start.y) * (s.viewport.zoom || 1)
        if (moved < 4) return
        const canvas = canvasRefs.canvas
        if (!canvas) return
        // 空白处松手：直接新建一个框，并把新框连到这个中点框
        const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, e.clientX, e.clientY)
        s.beginTransaction()
        const id = s.addNode(
          { x: world.x - DEFAULT_NODE_WIDTH / 2, y: world.y - DEFAULT_NODE_HEIGHT / 2 },
          { history: false },
        )
        s.addEdge(p.from, { nodeId: id }, { history: false })
        s.setSelection({ nodeIds: [id], edgeIds: [] })
        s.commitTransaction()
        return
      }
      if (!target) {
        // 落在另一条连线上：在交点插一个节点，把新连线接过去，相当于两条线连起来
        const edgeId = detectEdgeAt(e.clientX, e.clientY)
        const canvas = canvasRefs.canvas
        if (edgeId && canvas) {
          const world = clientToWorld(
            canvas.getBoundingClientRect(),
            s.viewport,
            e.clientX,
            e.clientY,
          )
          s.beginTransaction()
          const nodeId = s.insertNodeOnEdge(edgeId, world, { history: false, focus: false })
          if (nodeId) {
            const from = anchorEndpoint(p) ?? p.from
            s.addEdge(from, { nodeId }, { history: false })
            s.setSelection({ nodeIds: [nodeId], edgeIds: [] })
          }
          s.commitTransaction()
          clearCapturedRange()
          return
        }
        setDropMenu({ x: e.clientX, y: e.clientY, pending: p })
      }
    }

    // 窗口失焦（切走 / 拖到浏览器外）时取消连线，避免留一条跟随鼠标的虚线
    const onBlur = () => {
      const s = useEditorStore.getState()
      if (!s.pending) return
      s.setPending(null)
      s.setAnchorDraft(null)
      clearCapturedRange()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('blur', onBlur)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPending])

  // 落点菜单打开时，Esc 关闭
  useEffect(() => {
    if (!dropMenu) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropMenu(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dropMenu])

  /** 起点是「刚选中的文字」时，先把选区包成锚点，返回带 anchorId 的端点 */
  const anchorEndpoint = (p: PendingConnection): EdgeEndpoint | null => {
    if (!p.fromSelection) return p.from
    const range = getCapturedRange(p.from.nodeId)
    if (!range) return null
    const existing = findAnchorIdInRange(range)
    if (existing) return { nodeId: p.from.nodeId, anchorId: existing }
    const wrapped = wrapRangeWithAnchor(range)
    if (!wrapped) return null
    useEditorStore
      .getState()
      .updateNode(p.from.nodeId, { body: wrapped.html }, { history: false })
    return { nodeId: p.from.nodeId, anchorId: wrapped.id }
  }

  const connect = (p: PendingConnection, target: EdgeEndpoint) => {
    const s = useEditorStore.getState()
    if (!p.fromSelection) {
      s.addEdge(p.from, target)
      return
    }
    s.beginTransaction()
    const from = anchorEndpoint(p)
    if (!from) {
      s.commitTransaction()
      return
    }
    s.addEdge(from, target, { history: false })
    s.commitTransaction()
    clearCapturedRange()
  }

  const createNodeAndEdge = useCallback(() => {
    const menu = dropMenu
    const canvas = canvasRefs.canvas
    if (!menu || !canvas) return
    const s = useEditorStore.getState()
    const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, menu.x, menu.y)

    s.beginTransaction()
    const nodeId = s.addNode(
      { x: world.x - DEFAULT_NODE_WIDTH / 2, y: world.y - DEFAULT_NODE_HEIGHT / 2 },
      { history: false },
    )
    const from = anchorEndpoint(menu.pending) ?? menu.pending.from
    s.addEdge(from, { nodeId }, { history: false })
    s.commitTransaction()
    clearCapturedRange()
    s.setEditingNode(nodeId)
    setDropMenu(null)
  }, [dropMenu])

  const dismissMenu = useCallback(() => {
    clearCapturedRange()
    setDropMenu(null)
  }, [])

  const showCanvasHint = (text: string) => {
    setCanvasHint(text)
    window.clearTimeout(hintTimer.current)
    hintTimer.current = window.setTimeout(() => setCanvasHint(null), 1200)
  }

  const bandAtWorldY = (worldY: number) => {
    const s = useEditorStore.getState()
    if (!s.board) return null
    const info = bandInfos(s.board.layout)[bandIndexAtY(s.board.layout, worldY)]
    if (!info) return null
    if (worldY < info.rect.y || worldY > info.rect.y + info.rect.height) return null
    return info
  }

  const previewCut = (bandId: string, worldX: number, startX?: number) => {
    const s = useEditorStore.getState()
    if (!s.board) return
    const base = s.board.layout
    if (startX === undefined) {
      // 预览时先把软边界虚拟地长出去，落刀时再真正写入数据
      const layout = growExtent(base, worldX - 800, worldX + 800) ?? base
      const check = cutPreviewAt(layout, bandId, worldX, s.board.nodes)
      s.setCutPreview({
        bandIds: [bandId],
        x1: check.x,
        x2: check.x,
        valid: check.valid,
        reason: check.reason,
      })
      return
    }
    const layout =
      growExtent(
        base,
        Math.min(startX, worldX) - 800,
        Math.max(startX, worldX) + 800,
      ) ?? base
    const check = cutRangePreview(layout, bandId, startX, worldX, s.board.nodes)
    s.setCutPreview({
      bandIds: [bandId],
      x1: check.x1,
      x2: check.x2,
      valid: check.valid,
      reason: check.reason,
    })
  }

  const hoverKnife = (clientX: number, clientY: number) => {
    const s = useEditorStore.getState()
    const canvas = canvasRefs.canvas
    if (!s.board || !canvas || knifeRef.current) return
    const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, clientX, clientY)
    const info = bandAtWorldY(world.y)
    if (!info) {
      s.setCutPreview(null)
      return
    }
    previewCut(info.id, world.x)
  }

  const startKnife = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = useEditorStore.getState()
    const canvas = canvasRefs.canvas
    if (!s.board || !canvas) return
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, e.clientX, e.clientY)
    const info = bandAtWorldY(world.y)
    if (!info) return
    knifeRef.current = { bandId: info.id, startX: world.x }
    previewCut(info.id, world.x)

    const onMove = (ev: PointerEvent) => {
      const drag = knifeRef.current
      if (!drag) return
      const st = useEditorStore.getState()
      const cv = canvasRefs.canvas
      if (!cv) return
      const point = clientToWorld(cv.getBoundingClientRect(), st.viewport, ev.clientX, ev.clientY)
      const isRange = Math.abs(point.x - drag.startX) * st.viewport.zoom >= 4
      previewCut(drag.bandId, point.x, isRange ? drag.startX : undefined)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKey)
    }
    const onUp = () => {
      cleanup()
      const drag = knifeRef.current
      knifeRef.current = null
      if (!drag) return
      const st = useEditorStore.getState()
      const preview = st.cutPreview
      st.setCutPreview(null)
      if (!preview?.valid) return
      if (Math.abs(preview.x2 - preview.x1) > 0.5) {
        st.addCutRange(drag.bandId, preview.x1, preview.x2)
      } else {
        st.addCut(drag.bandId, preview.x1)
      }
    }
    const onBlur = () => {
      cleanup()
      knifeRef.current = null
      useEditorStore.getState().setCutPreview(null)
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      cleanup()
      knifeRef.current = null
      useEditorStore.getState().setCutPreview(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKey)
  }

  const startScopeDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    scope: ScopeSelection,
  ) => {
    const startBoard = useEditorStore.getState().board
    if (!startBoard) return
    useEditorStore.getState().beginTransaction()
    const start = { x: e.clientX, y: e.clientY }
    let raf = 0
    let moved = false
    let latest = { dx: 0, dy: 0 }
    const apply = () => {
      raf = 0
      const st = useEditorStore.getState()
      const z = st.viewport.zoom || 1
      st.applyScopeDrag(startBoard, scope, latest.dx / z, latest.dy / z)
    }
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x
      const dy = ev.clientY - start.y
      if (!moved && Math.hypot(dx, dy) < 3) return
      moved = true
      latest = { dx, dy }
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
      st.ensureExtent()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startGroupDrag = (e: React.PointerEvent<HTMLDivElement>, ids: string[]) => {
    if (!ids.length) return
    const s0 = useEditorStore.getState()
    s0.beginTransaction()
    const start = { x: e.clientX, y: e.clientY }
    let raf = 0
    let moved = false
    let latest = { x: 0, y: 0 }
    let applied = { x: 0, y: 0 }
    const apply = () => {
      raf = 0
      const st = useEditorStore.getState()
      const z = st.viewport.zoom || 1
      const targetX = latest.x / z
      const targetY = latest.y / z
      const dx = targetX - applied.x
      const dy = targetY - applied.y
      if (dx === 0 && dy === 0) return
      applied = { x: targetX, y: targetY }
      st.moveNodesBy(ids, dx, dy)
    }
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x
      const dy = ev.clientY - start.y
      if (!moved && Math.hypot(dx, dy) < 3) return
      moved = true
      latest = { x: dx, y: dy }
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
      st.ensureExtent()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dropMenu) setDropMenu(null)
    if (e.button === 2) {
      handleRightClick(e)
      return
    }
    if (e.button !== 0) return
    const spaceHeld = spaceDown || document.body.classList.contains('kg-space-held')
    if (spaceHeld) e.preventDefault()
    const s = useEditorStore.getState()
    if (s.tool === 'knife' && !spaceHeld && !e.shiftKey) {
      startKnife(e)
      return
    }
    const wasEditing = Boolean(s.editingNodeId)
    s.setEditingNode(null)
    // 退出编辑时同时取消选中，避免手柄先渲染一帧再消失（闪烁）
    if (wasEditing) s.clearSelection()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()

    const pan = spaceHeld
    const scopes = s.selectedScopes.length
      ? s.selectedScopes
      : s.scopeSelection
        ? [s.scopeSelection]
        : []
    if (!pan && s.board && scopes.length) {
      const canvas = canvasRefs.canvas
      if (canvas) {
        const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, e.clientX, e.clientY)
        const region = regionAtPoint(s.board.layout, world.x, world.y)
        const inside = scopes.some((scope) => {
          if (!region) return false
          if (scope.type === 'band') return region.type === 'band' && region.bandId === scope.bandId
          if (scope.type === 'extra') {
            return region.type === 'extra' && scope.extraIds.includes(region.id)
          }
          return (
            region.type === 'band' &&
            region.bandId === scope.bandId &&
            (region.leftBoundaryId ?? undefined) === scope.leftBoundaryId &&
            (region.rightBoundaryId ?? undefined) === scope.rightBoundaryId
          )
        })
        if (inside) {
          if (scopes.length > 1) {
            // 多选层级 / 块：整体拖动它们里面的框
            e.preventDefault()
            startGroupDrag(e, s.selection.nodeIds)
            return
          }
          const scope = scopes[0]
          const kind = scopeMoveKind(s.board.layout, scope)
          if (kind === 'none') {
            showCanvasHint(
              scope.type === 'band'
                ? '跨带块暂时不能整体上下移动'
                : '这组次层级不相邻，不能一起移动',
            )
            return
          }
          e.preventDefault()
          startScopeDrag(e, scope)
          return
        }
      }
    }
    const mode = pan ? 'pan' : 'marquee'
    const start = { x: e.clientX, y: e.clientY }
    const vpStart = { ...s.viewport }
    let moved = false
    let raf = 0
    let latest: { x: number; y: number } | null = null

    const apply = () => {
      raf = 0
      if (!latest) return
      const point = latest
      latest = null
      const st = useEditorStore.getState()
      const canvas = canvasRefs.canvas
      if (!canvas) return
      if (mode === 'pan') {
        st.setViewport({ x: vpStart.x + (point.x - start.x), y: vpStart.y + (point.y - start.y) })
        st.ensureExtent()
      } else {
        const rect = canvas.getBoundingClientRect()
        const a = clientToWorld(rect, vpStart, start.x, start.y)
        const b = clientToWorld(rect, st.viewport, point.x, point.y)
        st.setMarquee({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
      }
    }

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 3) return
      if (!moved && mode === 'pan' && canvasRefs.world) {
        canvasRefs.world.style.willChange = 'transform'
      }
      moved = true
      latest = { x: ev.clientX, y: ev.clientY }
      if (!raf) raf = requestAnimationFrame(apply)
    }

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (raf) {
        cancelAnimationFrame(raf)
        apply()
      }
      if (mode === 'pan' && canvasRefs.world) canvasRefs.world.style.willChange = ''
      const st = useEditorStore.getState()
      // 按住 Ctrl / ⌘ 时不要清空已有选择，否则双击多选会被「第一次点击」吃掉
      const additive = ev.ctrlKey || ev.metaKey
      if (mode === 'marquee') {
        const m = st.marquee
        st.setMarquee(null)
        if (m && st.board) {
          const x1 = Math.min(m.x1, m.x2)
          const x2 = Math.max(m.x1, m.x2)
          const y1 = Math.min(m.y1, m.y2)
          const y2 = Math.max(m.y1, m.y2)
          const hit = st.board.nodes
            .filter((n) => n.x < x2 && n.x + n.w > x1 && n.y < y2 && n.y + n.h > y1)
            .map((n) => n.id)
          const ids = additive ? [...new Set([...st.selection.nodeIds, ...hit])] : hit
          if (ids.length > 0 || !additive) st.setSelection({ nodeIds: ids, edgeIds: [] })
        } else if (!moved && !additive) {
          st.clearSelection()
        }
      } else if (!moved && !additive) {
        st.clearSelection()
      }
      if (mode === 'pan') st.ensureExtent()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const onBlankClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.detail !== 2 && e.detail !== 3) return
    const target = e.target instanceof Element ? e.target : null
    if (
      target?.closest(
        'input, textarea, [contenteditable="true"], [data-node-id], .kg-edge__hit, .kg-edge__label, .kg-vhit, .kg-band-hit, .kg-extra-grip, .kg-overlay, .kg-band__label, .kg-extra__label, .kg-level-name-input, .kg-band-add',
      )
    ) {
      return
    }
    const s = useEditorStore.getState()
    const canvas = canvasRefs.canvas
    if (!s.board || !canvas) return
    const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, e.clientX, e.clientY)
    if (e.detail === 2) {
      // Ctrl / ⌘ 双击多选层级或块；Shift 也兼容
      s.selectScopeAt(world.x, world.y, e.ctrlKey || e.metaKey || e.shiftKey)
    } else {
      s.selectBandAt(world.x, world.y)
    }
  }

  const handleRightClick = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target instanceof Element ? e.target : null
    // 输入框 / 正文保留浏览器原生右键菜单
    if (target?.closest('input, textarea, [contenteditable="true"]')) return
    if (tool !== 'select') return
    if (
      target?.closest(
        '[data-node-id], .kg-edge__hit, .kg-edge__label, .kg-edge__add, .kg-vhit, .kg-band-hit, .kg-extra-grip, .kg-overlay, .kg-blank-menu',
      )
    ) {
      return
    }
    const s = useEditorStore.getState()
    if (!s.board) return
    e.preventDefault()
    s.clearSelection()
    setBlankMenu({ x: e.clientX, y: e.clientY })
  }

  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target instanceof Element ? e.target : null
    if (target?.closest('input, textarea, [contenteditable="true"]')) return
    e.preventDefault()
  }

  // 系统剪贴板粘贴：有内部框就走原来的粘贴，否则按文字 / 图片处理
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const s = useEditorStore.getState()
      if (!s.board || s.editingNodeId) return
      if (s.clipboard?.nodes.length) {
        e.preventDefault()
        s.pasteClipboard()
        return
      }
      const payload = await payloadFromPaste(e)
      if (!payload) return
      e.preventDefault()
      const html =
        payload.kind === 'image' ? imageHtml(payload.src ?? '') : textToHtml(payload.text ?? '')
      const selectedId =
        s.selection.nodeIds.length === 1 ? s.selection.nodeIds[0] : null
      const node = selectedId ? s.board.nodes.find((item) => item.id === selectedId) : null
      if (node) {
        s.beginTransaction()
        s.updateNode(node.id, { body: node.body + html }, { history: false })
        s.commitTransaction()
        return
      }
      usePasteStore.getState().setDraft(payload)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const shape = e.dataTransfer.getData('application/kg-shape') as NodeShape
    if (!shape || tool === 'knife') return
    e.preventDefault()
    const s = useEditorStore.getState()
    const canvas = canvasRefs.canvas
    if (!canvas) return
    const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, e.clientX, e.clientY)
    const id = s.addNode({
      x: world.x - DEFAULT_NODE_WIDTH / 2,
      y: world.y - DEFAULT_NODE_HEIGHT / 2,
      shape,
    })
    s.setEditingNode(id)
  }

  return (
    <div
      className={cx('kg-canvas', spaceDown && 'is-panning', tool === 'knife' && 'is-knife')}
      ref={(el) => {
        canvasRefs.canvas = el
      }}
      onPointerDown={onPointerDown}
      onPointerMove={(e) => {
        if (tool === 'knife' && !spaceDown && !document.body.classList.contains('kg-space-held')) {
          hoverKnife(e.clientX, e.clientY)
        }
      }}
      onPointerLeave={() => {
        if (tool === 'knife' && !knifeRef.current) useEditorStore.getState().setCutPreview(null)
      }}
      onClick={onBlankClick}
      onContextMenu={onContextMenu}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <GridBackground />

      <div
        className="kg-world"
        ref={(el) => {
          canvasRefs.world = el
        }}
        style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }}
      >
        <LevelLayout />
        {board?.nodes.map((node) => (
          <NodeView key={node.id} node={node} />
        ))}
        <EdgeLayer />
        {marquee && (
          <div
            className="kg-marquee"
            style={{
              left: Math.min(marquee.x1, marquee.x2),
              top: Math.min(marquee.y1, marquee.y2),
              width: Math.abs(marquee.x2 - marquee.x1),
              height: Math.abs(marquee.y2 - marquee.y1),
            }}
          />
        )}
      </div>

      <CanvasOverlay
        dropMenu={dropMenu}
        onCreateNodeAndEdge={createNodeAndEdge}
        onDismissMenu={dismissMenu}
      />

      <NodeAiTransform />
      <ClipboardDrawer />
      <ImageMenu />
      <ImageCropModal />
      {blankMenu && (
        <BlankMenu x={blankMenu.x} y={blankMenu.y} onClose={() => setBlankMenu(null)} />
      )}

      {canvasHint && <div className="kg-canvas-hint">{canvasHint}</div>}
    </div>
  )
}
