import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { createPortal } from 'react-dom'
import { Copy, ImagePlus, Loader2, Mic, Pencil, Scissors, Sparkles, Square, Trash2 } from 'lucide-react'
import { startSpeech } from '../../core/speech'
import { startMicMeter, type MicMeter } from '../../core/audioMeter'
import { useSettingsStore } from '../../store/settingsStore'
import { TRANSFORM_OPTIONS } from '../../core/ai/transform'
import {
  compressImageFile,
  imageHtml,
  pickImageFile,
  readClipboardPayload,
  textToHtml,
} from '../../core/images'
import { usePasteStore } from '../../store/pasteStore'
import { FOLLOW_DAMP, LONG_PRESS_MS, clampMenuPosition } from '../../core/motion'
import {
  LEVEL_PADDING,
  MIN_NODE_HEIGHT,
  MIN_NODE_WIDTH,
  type KgNode,
  type LevelLayout,
} from '../../types/board'
import { canvasRefs } from '../../core/canvasRefs'
import { cx } from '../../core/cx'
import { nodeHandles, shapeInsets, shapePath, skewOf } from '../../core/geometry'
import {
  layoutHeight,
  nodeBoxLimits,
  nodeDragLimits,
  nodeRegion,
  resolveNodeLevel,
  snapNodeToLevelBoundary,
} from '../../core/levels'
import { captureSelectionRange, clearCapturedRange, isBodyEmpty, sanitizeHtml } from '../../core/richText'
import { clientToWorld } from '../../core/viewport'
import { useEditorStore } from '../../store/editorStore'

type Corner = 'nw' | 'ne' | 'sw' | 'se'
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se']

interface DragElement {
  el: HTMLElement
  id: string
  x: number
  y: number
  w: number
  h: number
  levelId: string | null
}

interface DragState {
  startX: number
  startY: number
  ids: string[]
  moved: boolean
  totalDx: number
  totalDy: number
  /** 阻尼跟随后真正画到屏幕上的位移 */
  visualDx: number
  visualDy: number
  /** 受框 / 边界约束后的目标位移：阻尼只朝它逼近，不参与吸附判断 */
  targetScreenDx: number
  targetScreenDy: number
  flushedDx: number
  flushedDy: number
  raf: number
  elements: DragElement[]
  zoom: number
  layout: LevelLayout | null
  others: KgNode[]
  /** 拖动中松手后会换到的层级（多选时可能不止一个） */
  targetLevelIds: string[]
}

interface Props {
  node: KgNode
}

export const NodeView = memo(function NodeView({ node }: Props) {
  const selected = useEditorStore((s) => s.selection.nodeIds.includes(node.id))
  const editing = useEditorStore((s) => s.editingNodeId === node.id)
  const zoom = useEditorStore((s) =>
    s.selection.nodeIds.includes(node.id) ? s.viewport.zoom : 1,
  )
  const isConnectTarget = useEditorStore(
    (s) => Boolean(s.pending?.hover && s.pending.hover.nodeId === node.id && !s.pending.hover.anchorId),
  )

  const titleRef = useRef<HTMLInputElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const endDragRef = useRef<(x: number, y: number) => void>(() => {})
  const focusTitleRef = useRef(false)
  const dragEditOnUpRef = useRef(false)
  const pendingCaretRef = useRef<{ x: number; y: number } | null>(null)
  const wasEditingRef = useRef(false)
  const [aiMenuOpen, setAiMenuOpen] = useState(false)
  const [boxMenu, setBoxMenu] = useState<{ x: number; y: number } | null>(null)
  const [boxNote, setBoxNote] = useState('')
  const [listening, setListening] = useState(false)
  const [voiceNote, setVoiceNote] = useState('')
  const [bands, setBands] = useState<number[]>([])
  const speechRef = useRef<{ stop: () => void } | null>(null)
  const meterRef = useRef<MicMeter | null>(null)
  const aiJob = useEditorStore((s) =>
    s.aiTransform && s.aiTransform.nodeId === node.id ? s.aiTransform : null,
  )

  // 点画布别处时收起「文本整理」菜单
  useEffect(() => {
    if (!aiMenuOpen) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.kg-node__ai-wrap')) {
        setAiMenuOpen(false)
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [aiMenuOpen])

  // 框内右键菜单：点别处收起
  useEffect(() => {
    if (!boxMenu) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.kg-box-menu')) {
        setBoxMenu(null)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBoxMenu(null)
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [boxMenu])

  // 进入 / 退出编辑：同步 HTML、清理选区草稿
  useLayoutEffect(() => {
    if (!editing) return
    const el = editorRef.current
    if (!el) return
    if (el.innerHTML !== node.body) el.innerHTML = node.body
  }, [editing, node.body])

  useEffect(() => {
    if (editing) {
      wasEditingRef.current = true
      return
    }
    if (!wasEditingRef.current) return
    wasEditingRef.current = false
    clearCapturedRange()
    const s = useEditorStore.getState()
    if (s.anchorDraft?.nodeId === node.id) s.setAnchorDraft(null)
    // 退出编辑时做一次清洗，避免把浏览器产生的杂项标签写进正文
    const clean = sanitizeHtml(node.body)
    if (clean !== node.body) s.updateNode(node.id, { body: clean }, { history: false })
  }, [editing, node.id, node.body])

  // 进入编辑后聚焦：标题 / 点击位置 / 末尾
  useEffect(() => {
    if (!editing) return
    const el = editorRef.current
    if (!el) return
    const raf = requestAnimationFrame(() => {
      if (focusTitleRef.current) {
        focusTitleRef.current = false
        titleRef.current?.focus()
        titleRef.current?.select()
        return
      }
      el.focus({ preventScroll: true })
      const caret = pendingCaretRef.current
      pendingCaretRef.current = null
      let range: Range | null = null
      const doc = document as Document & {
        caretRangeFromPoint?: (x: number, y: number) => Range | null
      }
      if (caret && doc.caretRangeFromPoint) {
        const found = doc.caretRangeFromPoint(caret.x, caret.y)
        if (found && el.contains(found.startContainer)) range = found
      }
      if (!range) {
        range = document.createRange()
        range.selectNodeContents(el)
        range.collapse(false)
      }
      const selection = document.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    })
    return () => cancelAnimationFrame(raf)
  }, [editing])

  // 选中正文文字时，记录选区并显示锚点 / 格式条
  useEffect(() => {
    if (!editing) return
    const onSelectionChange = () => {
      const s = useEditorStore.getState()
      const el = editorRef.current
      const selection = document.getSelection()
      const active = document.activeElement
      // 点格式条里的字号下拉时编辑区会失焦，别把刚选中的文字草稿清掉
      const fromToolbar = active instanceof HTMLElement && Boolean(active.closest('.kg-formatbar'))
      if (!el || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
        if (!fromToolbar && s.anchorDraft?.nodeId === node.id) s.setAnchorDraft(null)
        return
      }
      const range = selection.getRangeAt(0)
      if (!el.contains(range.commonAncestorContainer)) {
        if (!fromToolbar && s.anchorDraft?.nodeId === node.id) s.setAnchorDraft(null)
        return
      }
      const rect = range.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) return
      captureSelectionRange(node.id, range)
      s.setAnchorDraft({ nodeId: node.id, x: rect.right, y: rect.top })
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [editing, node.id])

  // 自动撑开：按形状计算内边距，量出内容高度；内边距依赖高度，做几轮不动点迭代
  const measure = useCallback(() => {
    const el = contentRef.current
    const s = useEditorStore.getState()
    const current = s.board?.nodes.find((n) => n.id === node.id)
    if (!el || !current) return

    let h = current.h
    let natural = h
    for (let i = 0; i < 3; i++) {
      const ins = shapeInsets(current.shape, current.w, h)
      el.style.padding = `${ins.top}px ${ins.right}px ${ins.bottom}px ${ins.left}px`
      natural = el.offsetHeight
      if (Math.abs(natural - h) < 0.5) break
      h = natural
    }

    let next = natural
    if (current.shape === 'ellipse') next = Math.max(next, Math.round(current.w * 0.55))
    next = Math.max(MIN_NODE_HEIGHT, Math.round(next))
    // 空框保持新建时的默认高度，别一落地就缩成一小条
    if (!current.title.trim() && isBodyEmpty(current.body)) {
      next = Math.max(next, current.h)
    }

    const boxHeight = current.autoSize ? next : current.h
    el.style.top =
      current.shape === 'ellipse'
        ? `${Math.max(0, Math.round((boxHeight - natural) * 0.32))}px`
        : '0px'

    if (current.autoSize && Math.abs(next - current.h) >= 2) {
      s.updateNode(current.id, { h: next }, { history: false })
    }
  }, [node.id])

  useLayoutEffect(() => {
    measure()
  }, [measure, node.w, node.h, node.shape, node.title, node.body, node.autoSize, node.style.align, editing])

  useEffect(() => {
    const el = contentRef.current
    if (!el) return
    const observer = new ResizeObserver(() => measure())
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    if (document.body.classList.contains('kg-space-held')) return
    const s0 = useEditorStore.getState()
    // 层级 / 次层级整体选中时，拖动选中的框交给画布做整体移动（切出来的块除外）
    if (
      s0.scopeSelection &&
      s0.scopeSelection.type !== 'piece' &&
      s0.selection.nodeIds.includes(node.id)
    ) {
      return
    }
    if (s0.tool === 'knife') {
      // 刀模式下框不参与拖动；点击框不落刀，空白处才落刀
      e.stopPropagation()
      return
    }
    e.stopPropagation()
    const s = s0
    if (s.editingNodeId === node.id) return // 编辑态：交给正文
    if (s.editingNodeId) s.setEditingNode(null)

    const wasSelected =
      !e.shiftKey &&
      s.selection.nodeIds.length === 1 &&
      s.selection.nodeIds[0] === node.id

    let ids: string[]
    if (e.shiftKey) {
      ids = s.selection.nodeIds.includes(node.id)
        ? s.selection.nodeIds.filter((id) => id !== node.id)
        : [...s.selection.nodeIds, node.id]
      s.setSelection({ nodeIds: ids, edgeIds: [] })
      if (!ids.includes(node.id)) return
    } else if (s.selection.nodeIds.includes(node.id)) {
      ids = s.selection.nodeIds
      s.setSelection({ edgeIds: [] })
    } else {
      ids = [node.id]
      s.setSelection({ nodeIds: ids, edgeIds: [] })
    }

    const world = canvasRefs.world
    const elements: DragElement[] = []
    for (const id of ids) {
      const n = s.board?.nodes.find((x) => x.id === id)
      const el = world?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(id)}"]`)
      if (n && el) {
        delete el.dataset.invalid
        elements.push({
          el,
          id,
          x: n.x,
          y: n.y,
          w: n.w,
          h: n.h,
          levelId: n.levelId,
        })
      }
    }

    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      ids,
      moved: false,
      totalDx: 0,
      totalDy: 0,
      visualDx: 0,
      visualDy: 0,
      targetScreenDx: 0,
      targetScreenDy: 0,
      flushedDx: 0,
      flushedDy: 0,
      raf: 0,
      elements,
      zoom: s.viewport.zoom,
      layout: s.board?.layout ?? null,
      others: s.board?.nodes.filter((item) => !ids.includes(item.id)) ?? [],
      targetLevelIds: [],
    }
    dragEditOnUpRef.current = wasSelected
    e.currentTarget.setPointerCapture(e.pointerId)
    // 兜底：指针在画布外/面板上松开时也能正常结束拖动并做安全距离回落
    window.addEventListener(
      'pointerup',
      (ev) => endDragRef.current(ev.clientX, ev.clientY),
      { once: true },
    )
  }

  /** 把指针目标换算成合法位移：框互阻、上下边界、带线 / 切口吸附都在这里判定 */
  const constrainDrag = useCallback((d: DragState, screenDx: number, screenDy: number) => {
    const z = d.zoom || 1
    let dx = screenDx / z
    let dy = screenDy / z

    if (d.layout) {
      const movingIds = new Set(d.ids)
      const layoutMinY = d.layout.y + LEVEL_PADDING
      const layoutMaxY = d.layout.y + layoutHeight(d.layout) - LEVEL_PADDING
      let dxMin = Number.NEGATIVE_INFINITY
      let dxMax = Number.POSITIVE_INFINITY
      let dyMin = Number.NEGATIVE_INFINITY
      let dyMax = Number.POSITIVE_INFINITY

      // 多选时所有框共用同一个位移，保持相对位置；
      // 任一框碰到其它框 / 上下边界，整组一起停。
      for (const item of d.elements) {
        const boxLimits = nodeBoxLimits(
          d.others,
          movingIds,
          item,
          item.x + dx,
          item.y + dy,
        )
        dxMin = Math.max(dxMin, boxLimits.minX - item.x)
        dxMax = Math.min(dxMax, boxLimits.maxX - item.x)
        dyMin = Math.max(dyMin, boxLimits.minY - item.y, layoutMinY - item.y)
        dyMax = Math.min(dyMax, boxLimits.maxY - item.y, layoutMaxY - item.h - item.y)
      }
      dx = dxMin <= dxMax ? Math.min(dxMax, Math.max(dxMin, dx)) : 0
      dy = dyMin <= dyMax ? Math.min(dyMax, Math.max(dyMin, dy)) : 0

      // 靠近边界先停 16px；整组里任一框超过阈值才放行
      let snappedDx = dx
      let snappedDy = dy
      for (const item of d.elements) {
        const snap = snapNodeToLevelBoundary(d.layout, item, dx, dy)
        if (dx > 0) snappedDx = Math.min(snappedDx, snap.dx)
        else if (dx < 0) snappedDx = Math.max(snappedDx, snap.dx)
        if (dy > 0) snappedDy = Math.min(snappedDy, snap.dy)
        else if (dy < 0) snappedDy = Math.max(snappedDy, snap.dy)
      }
      dx = snappedDx
      dy = snappedDy

      // 每个框各自计算松手后归属；换层的目标一起高亮
      const targets = new Set<string>()
      for (const item of d.elements) {
        const target = resolveNodeLevel(
          d.layout,
          item.x + dx,
          item.y + dy,
          item.w,
          item.h,
          item.levelId,
        )
        if (target && target !== item.levelId) targets.add(target)
      }
      d.targetLevelIds = [...targets]
    }

    d.targetScreenDx = dx * z
    d.targetScreenDy = dy * z
  }, [])

  /** 按给定位移把框画到屏幕上（位移已经过约束，这里不再判断） */
  const applyDragTransform = useCallback((d: DragState, screenDx: number, screenDy: number) => {
    const z = d.zoom || 1
    const dx = screenDx / z
    const dy = screenDy / z
    d.visualDx = dx * z
    d.visualDy = dy * z
    for (const item of d.elements) {
      item.el.style.transform = `translate3d(${item.x + dx}px, ${item.y + dy}px, 0)`
    }
  }, [])

  // store 更新触发的重渲染可能把旧位置写回 transform；每帧渲染后在 paint 前再同步一次，
  // 拖动就始终贴着指针，不会慢半拍。
  useLayoutEffect(() => {
    const d = dragRef.current
    if (!d || !d.moved) return
    applyDragTransform(d, d.visualDx, d.visualDy)
  })

  const flushDrag = useCallback((d: DragState) => {
    const dx = (d.visualDx - d.flushedDx) / d.zoom
    const dy = (d.visualDy - d.flushedDy) / d.zoom
    if (dx === 0 && dy === 0) return
    d.flushedDx = d.visualDx
    d.flushedDy = d.visualDy
    // flushSync 让连线层和框在同一个 React 提交里更新，线不会慢一帧
    flushSync(() => {
      const s = useEditorStore.getState()
      s.moveNodesBy(d.ids, dx, dy)
      const after = useEditorStore.getState()
      const next = d.targetLevelIds
      const prev = after.dragLevelIds
      if (next.length !== prev.length || next.some((id, i) => id !== prev[i])) {
        after.setDragLevelIds(next)
      }
    })
  }, [])

  const runDragFrame = useCallback(
    (d: DragState) => {
      if (dragRef.current !== d) {
        d.raf = 0
        return
      }
      // 先按指针目标算合法位移（吸附阈值按原始拖动距离判断），再让框阻尼地逼近它
      constrainDrag(d, d.totalDx, d.totalDy)
      const targetX = d.targetScreenDx
      const targetY = d.targetScreenDy
      const beforeX = d.visualDx
      const beforeY = d.visualDy
      const nextX = beforeX + (targetX - beforeX) * FOLLOW_DAMP
      const nextY = beforeY + (targetY - beforeY) * FOLLOW_DAMP
      applyDragTransform(d, nextX, nextY)
      flushDrag(d)
      const settled =
        Math.abs(targetX - d.visualDx) < 0.5 && Math.abs(targetY - d.visualDy) < 0.5
      if (settled) {
        applyDragTransform(d, targetX, targetY)
        flushDrag(d)
      }
      const progressed =
        Math.abs(d.visualDx - beforeX) > 0.05 || Math.abs(d.visualDy - beforeY) > 0.05
      if (!settled && progressed) {
        d.raf = requestAnimationFrame(() => runDragFrame(d))
      } else {
        d.raf = 0
      }
    },
    [applyDragTransform, constrainDrag, flushDrag],
  )

  /** 松手：取消抬升，以抓取点为原点柔和回落，带一点弹性但不硬 */
  const finishDrop = useCallback((elements: DragElement[]) => {
    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const item of elements) {
      item.el.classList.remove('is-lifted')
      if (reduce || typeof item.el.animate !== 'function') continue
      const outline = item.el.querySelector<SVGElement>('.kg-node__outline')
      if (!outline || typeof outline.animate !== 'function') continue
      const anim = outline.animate(
        [
          { scale: '1.055' },
          { scale: '0.997', offset: 0.56 },
          { scale: '1.008', offset: 0.78 },
          { scale: '1' },
        ],
        { duration: 480, easing: 'cubic-bezier(0.22, 1.18, 0.36, 1)' },
      )
      anim.onfinish = () => {
        outline.style.scale = ''
      }
      anim.oncancel = () => {
        outline.style.scale = ''
      }
    }
  }, [])

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d) return
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return
      d.moved = true
      useEditorStore.getState().beginTransaction()
      document.body.classList.add('kg-is-dragging')
      for (const item of d.elements) {
        // 直接改 style/class：图表层重渲染会重写 className，不能依赖 React 状态
        item.el.classList.add('is-lifted')
        item.el.style.willChange = 'transform, scale'
        item.el.style.cursor = 'grabbing'
      }
    }
    d.totalDx = e.clientX - d.startX
    d.totalDy = e.clientY - d.startY
    // 阻尼跟随：指针只更新目标，真正的位移在 rAF 里缓动逼近
    if (!d.raf) d.raf = requestAnimationFrame(() => runDragFrame(d))
  }

  /** 标题在未编辑时 pointer-events: none，只能按坐标判断是否点在标题区域 */
  const clickedTitle = (x: number, y: number) => {
    const rect = titleRef.current?.getBoundingClientRect()
    return Boolean(rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
  }

  const animateSafeSnap = useCallback((ids: string[], done: () => void) => {
    const board = useEditorStore.getState().board
    if (!board) {
      done()
      return
    }
    const targets: Record<string, { x: number; y: number }> = {}
    const from = new Map<string, { x: number; y: number }>()
    for (const id of ids) {
      const node = board.nodes.find((item) => item.id === id)
      if (!node) continue
      const region = nodeRegion(board.layout, node)
      if (!region) continue
      const minX = region.rect.x + LEVEL_PADDING
      const maxX = region.rect.x + region.rect.width - node.w - LEVEL_PADDING
      const minY = region.rect.y + LEVEL_PADDING
      const maxY = region.rect.y + region.rect.height - node.h - LEVEL_PADDING
      const x = maxX >= minX ? Math.min(maxX, Math.max(minX, node.x)) : node.x
      const y = maxY >= minY ? Math.min(maxY, Math.max(minY, node.y)) : node.y
      if (Math.abs(x - node.x) > 0.5 || Math.abs(y - node.y) > 0.5) {
        targets[id] = { x, y }
        from.set(id, { x: node.x, y: node.y })
      }
    }
    if (Object.keys(targets).length === 0) {
      done()
      return
    }
    const start = performance.now()
    const duration = 160
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const ease = 1 - Math.pow(1 - t, 3)
      const positions: Record<string, { x: number; y: number }> = {}
      for (const [id, target] of Object.entries(targets)) {
        const source = from.get(id)
        if (!source) continue
        positions[id] = {
          x: source.x + (target.x - source.x) * ease,
          y: source.y + (target.y - source.y) * ease,
        }
      }
      flushSync(() => useEditorStore.getState().moveNodesTo(positions))
      if (t < 1) requestAnimationFrame(step)
      else done()
    }
    requestAnimationFrame(step)
  }, [])

  const endDrag = (clientX: number, clientY: number) => {
    const d = dragRef.current
    if (!d) return
    dragRef.current = null
    document.body.classList.remove('kg-is-dragging')
    if (d.raf) {
      cancelAnimationFrame(d.raf)
      d.raf = 0
    }
    if (d.moved) {
      for (const item of d.elements) {
        item.el.style.willChange = ''
        item.el.style.cursor = ''
        delete item.el.dataset.invalid
      }
      // 松手先落到最终指针位置（含吸附判定），再把骑线的框用短动画回落到 16px 安全距离
      constrainDrag(d, d.totalDx, d.totalDy)
      applyDragTransform(d, d.targetScreenDx, d.targetScreenDy)
      flushDrag(d)
      finishDrop(d.elements)
      const s = useEditorStore.getState()
      s.syncLevels()
      animateSafeSnap(d.ids, () => {
        const state = useEditorStore.getState()
        state.syncLevels()
        state.commitTransaction()
        state.setDragLevelIds([])
        state.ensureExtent()
      })
      return
    }
    if (dragEditOnUpRef.current) {
      dragEditOnUpRef.current = false
      focusTitleRef.current = clickedTitle(clientX, clientY)
      pendingCaretRef.current = { x: clientX, y: clientY }
      useEditorStore.getState().setEditingNode(node.id)
    }
  }
  endDragRef.current = endDrag

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    endDragRef.current(e.clientX, e.clientY)
  }

  /** 往正文里插入内容：编辑中插在光标处，否则追加到末尾 */
  const insertHtmlIntoBody = (html: string) => {
    const s = useEditorStore.getState()
    const root = editing ? editorRef.current : null
    if (root) {
      root.focus()
      document.execCommand('insertHTML', false, html)
      s.updateNode(node.id, { body: root.innerHTML }, { coalesceKey: `text:${node.id}` })
      return
    }
    s.beginTransaction()
    s.updateNode(node.id, { body: node.body + html }, { history: false })
    s.commitTransaction()
  }

  const onNodeContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target instanceof Element ? e.target : null
    const root = editing ? editorRef.current : contentRef.current
    if (target instanceof HTMLImageElement) {
      e.preventDefault()
      e.stopPropagation()
      const images = Array.from(root?.querySelectorAll('img') ?? [])
      usePasteStore.getState().openImageMenu({
        nodeId: node.id,
        src: target.getAttribute('src') ?? '',
        index: Math.max(0, images.indexOf(target)),
        x: e.clientX,
        y: e.clientY,
      })
      return
    }
    e.preventDefault()
    e.stopPropagation()
    setBoxNote('')
    const pos = clampMenuPosition(e.clientX, e.clientY, 190, 220)
    setBoxMenu(pos)
  }

  const pasteIntoBox = async () => {
    try {
      const payload = await readClipboardPayload()
      if (!payload) {
        setBoxNote('剪贴板里没有图片或文字，或浏览器未授权')
        return
      }
      insertHtmlIntoBody(
        payload.kind === 'image'
          ? imageHtml(payload.src ?? '')
          : textToHtml(payload.text ?? ''),
      )
      setBoxMenu(null)
    } catch {
      setBoxNote('读取剪贴板失败，可直接按 Ctrl+V')
    }
  }

  const insertImageIntoBox = async () => {
    const file = await pickImageFile()
    if (!file) return
    const src = await compressImageFile(file)
    insertHtmlIntoBody(imageHtml(src, file.name))
    setBoxMenu(null)
  }

  /** 停止录音 + 波形 */
  const stopVoice = () => {
    speechRef.current?.stop()
    speechRef.current = null
    meterRef.current?.stop()
    meterRef.current = null
    setListening(false)
    setBands([])
  }

  /** 语音输入：用浏览器内置识别，边说边把文字插到光标处 */
  const toggleVoice = () => {
    if (listening) {
      stopVoice()
      return
    }
    const root = editorRef.current
    if (!root) return
    setVoiceNote('')
    root.focus({ preventScroll: true })
    const selection = document.getSelection()
    if (!selection || selection.rangeCount === 0 || !root.contains(selection.anchorNode)) {
      const range = document.createRange()
      range.selectNodeContents(root)
      range.collapse(false)
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    const handle = startSpeech({
      lang: useSettingsStore.getState().speechLang,
      onText: (text) => {
        root.focus({ preventScroll: true })
        document.execCommand('insertText', false, text)
        useEditorStore
          .getState()
          .updateNode(node.id, { body: root.innerHTML }, { coalesceKey: `text:${node.id}` })
        setVoiceNote('')
      },
      onInterim: (text) => setVoiceNote(text),
      onError: (message) => {
        setVoiceNote(message)
        stopVoice()
      },
      onEnd: () => {
        stopVoice()
      },
    })
    if (!handle) {
      setVoiceNote('当前浏览器不支持内置语音识别，请用 Chrome / Edge')
      return
    }
    speechRef.current = handle
    setListening(true)
    // 波形用设置里选的设备；拿不到就保持静态条
    const deviceId = useSettingsStore.getState().micDeviceId
    void startMicMeter(deviceId, setBands)
      .then((meter) => {
        if (!meter) return
        if (!speechRef.current) {
          meter.stop()
          return
        }
        meterRef.current = meter
      })
      .catch(() => setBands([]))
  }

  // 退出编辑或卸载时停止录音
  useEffect(() => {
    if (editing) return
    stopVoice()
    setVoiceNote('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])
  useEffect(() => () => stopVoice(), [])

  // 长按图片拖动：把图片搬到正文里任意位置（仍然独占一段）
  useEffect(() => {
    if (!editing) return
    const root = editorRef.current
    if (!root) return
    let timer = 0
    let dragging: HTMLImageElement | null = null
    let indicator: HTMLDivElement | null = null
    const clearIndicator = () => {
      indicator?.remove()
      indicator = null
    }
    const onDown = (e: PointerEvent) => {
      const img = (e.target as Element | null)?.closest('img')
      if (!(img instanceof HTMLImageElement)) return
      const startX = e.clientX
      const startY = e.clientY
      timer = window.setTimeout(() => {
        dragging = img
        img.classList.add('is-dragging-img')
        const line = document.createElement('div')
        line.className = 'kg-img-drop-line'
        document.body.appendChild(line)
        indicator = line
      }, LONG_PRESS_MS)
      const onMove = (ev: PointerEvent) => {
        if (!dragging) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) clearTimeout(timer)
          return
        }
        ev.preventDefault()
        const range = document.caretRangeFromPoint?.(ev.clientX, ev.clientY)
        if (!range || !root.contains(range.startContainer)) {
          clearIndicator()
          return
        }
        const rect = range.getBoundingClientRect()
        if (indicator) {
          indicator.style.left = `${rect.left}px`
          indicator.style.top = `${rect.top + rect.height}px`
          indicator.style.width = `${Math.max(24, rect.width)}px`
        }
      }
      const onUp = (ev: PointerEvent) => {
        window.clearTimeout(timer)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        if (!dragging) return
        const imgEl = dragging
        dragging = null
        imgEl.classList.remove('is-dragging-img')
        clearIndicator()
        const range = document.caretRangeFromPoint?.(ev.clientX, ev.clientY)
        if (!range || !root.contains(range.startContainer)) return
        const wrapper = document.createElement('p')
        wrapper.appendChild(imgEl)
        range.insertNode(wrapper)
        useEditorStore
          .getState()
          .updateNode(node.id, { body: root.innerHTML }, { coalesceKey: `text:${node.id}` })
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    }
    root.addEventListener('pointerdown', onDown)
    return () => {
      root.removeEventListener('pointerdown', onDown)
      window.clearTimeout(timer)
      clearIndicator()
    }
  }, [editing, node.id])

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (useEditorStore.getState().tool === 'knife') return
    focusTitleRef.current = clickedTitle(e.clientX, e.clientY)
    const s = useEditorStore.getState()
    s.setSelection({ nodeIds: [node.id], edgeIds: [] })
    s.setEditingNode(node.id)
  }

  const startConnection = (e: React.PointerEvent) => {
    if (document.body.classList.contains('kg-space-held')) return
    e.stopPropagation()
    e.preventDefault()
    const s = useEditorStore.getState()
    const canvas = canvasRefs.canvas
    if (!canvas) return
    const world = clientToWorld(canvas.getBoundingClientRect(), s.viewport, e.clientX, e.clientY)
    s.setPending({ from: { nodeId: node.id }, start: world, current: world, hover: null })
  }

  const startResize = (e: React.PointerEvent, corner: Corner) => {
    if (document.body.classList.contains('kg-space-held')) return
    e.stopPropagation()
    e.preventDefault()
    const start = { x: e.clientX, y: e.clientY, w: node.w, h: node.h, nx: node.x, ny: node.y }
    const board = useEditorStore.getState().board
    const limits = board ? nodeDragLimits(board.layout, node) : null
    const limitRight = limits ? limits.maxX + node.w : Number.POSITIVE_INFINITY
    const limitBottom = limits ? limits.maxY + node.h : Number.POSITIVE_INFINITY
    const limitLeft = limits ? limits.minX : Number.NEGATIVE_INFINITY
    const limitTop = limits ? limits.minY : Number.NEGATIVE_INFINITY
    useEditorStore.getState().beginTransaction()
    let raf = 0
    let resized = false
    let latest: { dx: number; dy: number } | null = null

    const apply = () => {
      raf = 0
      if (!latest) return
      resized = true
      const s = useEditorStore.getState()
      const z = s.viewport.zoom
      const dx = latest.dx / z
      const dy = latest.dy / z
      latest = null
      let w = start.w
      let h = start.h
      let x = start.nx
      let y = start.ny
      if (corner.includes('e')) {
        w = Math.min(
          Math.max(MIN_NODE_WIDTH, limitRight - x),
          Math.max(MIN_NODE_WIDTH, start.w + dx),
        )
      }
      if (corner.includes('s')) {
        h = Math.min(
          Math.max(MIN_NODE_HEIGHT, limitBottom - y),
          Math.max(MIN_NODE_HEIGHT, start.h + dy),
        )
      }
      if (corner.includes('w')) {
        w = Math.max(MIN_NODE_WIDTH, start.w - dx)
        x = start.nx + (start.w - w)
        if (x < limitLeft) {
          w = Math.max(MIN_NODE_WIDTH, start.nx + start.w - limitLeft)
          x = start.nx + start.w - w
        }
      }
      if (corner.includes('n')) {
        h = Math.max(MIN_NODE_HEIGHT, start.h - dy)
        y = start.ny + (start.h - h)
        if (y < limitTop) {
          h = Math.max(MIN_NODE_HEIGHT, start.ny + start.h - limitTop)
          y = start.ny + start.h - h
        }
      }
      s.updateNode(node.id, { x, y, w, h, autoSize: false }, { history: false })
    }

    const onMove = (ev: PointerEvent) => {
      latest = { dx: ev.clientX - start.x, dy: ev.clientY - start.y }
      if (!raf) raf = requestAnimationFrame(apply)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (raf) {
        cancelAnimationFrame(raf)
        apply()
      }
      const s = useEditorStore.getState()
      if (resized) s.syncLevels()
      s.commitTransaction()
      s.ensureExtent()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const ins = shapeInsets(node.shape, node.w, node.h)
  const path = shapePath(node.shape, node.w, node.h)
  const skewPct = (skewOf(node.w, node.h) / node.w) * 100
  const contentClipPath =
    node.shape === 'parallelogram' && node.autoSize
      ? `polygon(${skewPct}% 0, 100% 0, ${100 - skewPct}% 100%, 0 100%)`
      : undefined

  const gradientId = `kg-fill-grad-${node.id}`
  const isDefaultFill =
    node.style.fill === 'var(--kg-fill-default)' || node.style.fill === 'var(--kg-tone-default)'
  const fillTop = isDefaultFill
    ? 'var(--kg-fill-default-hi)'
    : `color-mix(in srgb, ${node.style.fill} var(--kg-fill-mix-top, 26%), var(--kg-fill-base))`
  const fillBottom = isDefaultFill
    ? 'var(--kg-fill-default)'
    : `color-mix(in srgb, ${node.style.fill} var(--kg-fill-mix-bottom, 11%), var(--kg-fill-base))`

  return (
    <div
      className={cx(
        'kg-node',
        `kg-node--${node.shape}`,
        selected && 'is-selected',
        editing && 'is-editing',
        isConnectTarget && 'is-connect-target',
      )}
      data-node-id={node.id}
      style={{
        transform: `translate3d(${node.x}px, ${node.y}px, 0)`,
        width: node.w,
        height: node.h,
        zIndex: editing ? 3 : selected ? 2 : undefined,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onContextMenu={onNodeContextMenu}
    >
      <svg
        className="kg-node__shape"
        width={node.w}
        height={node.h}
        style={{ opacity: node.style.opacity }}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="kg-stop" style={{ stopColor: fillTop }} />
            <stop offset="100%" className="kg-stop" style={{ stopColor: fillBottom }} />
          </linearGradient>
        </defs>
        <path
          d={path}
          className={cx('kg-node__fill', node.style.shadow && 'has-shadow')}
          fill={`url(#${gradientId})`}
          style={{
            stroke: node.style.stroke,
            strokeWidth: node.style.strokeWidth,
            strokeDasharray: node.style.dashed ? '6 4' : undefined,
          }}
        />
      </svg>

      <svg className="kg-node__invalid" width={node.w} height={node.h}>
        <path d={path} />
      </svg>

      {(selected || isConnectTarget) && (
        <svg className="kg-node__outline" width={node.w} height={node.h}>
          <path d={path} />
        </svg>
      )}

      <div
        ref={contentRef}
        className={cx('kg-node__content', !node.autoSize && 'is-fixed')}
        style={{
          padding: `${ins.top}px ${ins.right}px ${ins.bottom}px ${ins.left}px`,
          textAlign: node.style.align,
          clipPath: contentClipPath,
        }}
      >
        <input
          ref={titleRef}
          className="kg-node__title"
          value={node.title}
          placeholder={editing ? '标题' : undefined}
          readOnly={!editing}
          tabIndex={editing ? 0 : -1}
          style={{ pointerEvents: editing ? 'auto' : 'none' }}
          onChange={(e) =>
            useEditorStore
              .getState()
              .updateNode(node.id, { title: e.target.value }, { coalesceKey: `title:${node.id}` })
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              editorRef.current?.focus()
            }
          }}
        />
        <div
          className="kg-node__body-wrap"
          onPointerDown={(e) => {
            if (!editing) e.preventDefault()
          }}
          onMouseDown={(e) => {
            if (!editing) e.preventDefault()
          }}
        >
          {editing ? (
            <div
              ref={editorRef}
              className="kg-node__body kg-node__rich"
              contentEditable
              suppressContentEditableWarning
              spellCheck={false}
              role="textbox"
              aria-multiline="true"
              onInput={(e) =>
                useEditorStore
                  .getState()
                  .updateNode(
                    node.id,
                    { body: e.currentTarget.innerHTML },
                    { coalesceKey: `text:${node.id}` },
                  )
              }
              onPaste={(e) => {
                e.preventDefault()
                const text = e.clipboardData.getData('text/plain')
                document.execCommand('insertText', false, text)
              }}
            />
          ) : (
            <div
              className="kg-node__body kg-node__rich"
              dangerouslySetInnerHTML={{ __html: node.body }}
            />
          )}
          {editing && isBodyEmpty(node.body) && <div className="kg-node__placeholder">正文</div>}
        </div>
      </div>

      {!editing && (
        <div className="kg-node__ai-wrap">
          <button
            type="button"
            className={cx('kg-node__ai', aiJob && 'is-busy')}
            title="用模型整理这个框的正文"
            aria-label="用模型整理正文"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              setAiMenuOpen((v) => !v)
            }}
          >
            {aiJob?.status === 'running' ? (
              <Loader2 size={20} className="kg-spin" />
            ) : (
              <Sparkles size={20} />
            )}
          </button>
          {aiMenuOpen && (
            <div
              className="kg-node__ai-menu"
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <p className="kg-node__ai-caption">用当前接入的模型整理正文</p>
              {TRANSFORM_OPTIONS.map((option) => (
                <button
                  key={option.kind}
                  type="button"
                  className="kg-node__ai-item"
                  onClick={(e) => {
                    e.stopPropagation()
                    setAiMenuOpen(false)
                    useEditorStore.getState().startAiTransform(node.id, option.kind)
                  }}
                >
                  <span>{option.label}</span>
                  <em>{option.hint}</em>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {selected && !editing && (
        <>
          {nodeHandles(node).map((p, i) => (
            <button
              key={`c${i}`}
              type="button"
              className="kg-node__handle kg-node__handle--connect"
              aria-label="从这里连线"
              style={{
                left: p.x - node.x,
                top: p.y - node.y,
                transform: `translate(-50%, -50%) scale(${1 / zoom})`,
              }}
              onPointerDown={(e) => startConnection(e)}
            />
          ))}
          {CORNERS.map((c) => (
            <button
              key={c}
              type="button"
              className={`kg-node__handle kg-node__handle--resize kg-node__handle--${c}`}
              aria-label="调整大小"
              style={{
                left: c.includes('w') ? 0 : node.w,
                top: c.includes('n') ? 0 : node.h,
                transform: `translate(-50%, -50%) scale(${1 / zoom})`,
              }}
              onPointerDown={(e) => startResize(e, c)}
              onDoubleClick={(e) => {
                e.stopPropagation()
                useEditorStore.getState().updateNode(node.id, { autoSize: true })
              }}
            />
          ))}
        </>
      )}

      {editing &&
        createPortal(
          <div className={cx('kg-voice-dock', listening && 'is-listening')}>
            {voiceNote && <span className="kg-voice-note">{voiceNote}</span>}
            <div className="kg-voice-wave" aria-hidden="true">
              {Array.from({ length: 7 }).map((_, index) => (
                <span
                  key={index}
                  style={{ height: `${5 + Math.round((bands[index] ?? 0) * 30)}px` }}
                />
              ))}
            </div>
            <button
              type="button"
              className={cx('kg-voice-btn', listening && 'is-listening')}
              title={listening ? '停止语音输入' : '语音输入（中文 / English）'}
              aria-label={listening ? '停止语音输入' : '语音输入'}
              aria-pressed={listening}
              onClick={toggleVoice}
            >
              {listening ? <Square size={18} fill="currentColor" /> : <Mic size={24} />}
            </button>
            <span className="kg-voice-label">
              {listening ? '正在听… 点击结束' : '点击说话'}
            </span>
          </div>,
          document.body,
        )}

      {boxMenu &&
        createPortal(
          <div
            className="kg-box-menu"
            style={{ left: boxMenu.x, top: boxMenu.y }}
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <button type="button" className="kg-menu-item" onClick={() => void pasteIntoBox()}>
              <Scissors size={15} />
              <span>粘贴</span>
            </button>
            <button type="button" className="kg-menu-item" onClick={() => void insertImageIntoBox()}>
              <ImagePlus size={15} />
              <span>插入图片</span>
            </button>
            <div className="kg-menu-sep" />
            <button
              type="button"
              className="kg-menu-item"
              onClick={() => {
                setBoxMenu(null)
                useEditorStore.getState().setEditingNode(node.id)
              }}
            >
              <Pencil size={15} />
              <span>编辑正文</span>
            </button>
            <button
              type="button"
              className="kg-menu-item"
              onClick={() => {
                setBoxMenu(null)
                const s = useEditorStore.getState()
                s.setSelection({ nodeIds: [node.id], edgeIds: [] })
                s.copySelection()
              }}
            >
              <Copy size={15} />
              <span>复制这个框</span>
            </button>
            <button
              type="button"
              className="kg-menu-item is-danger"
              onClick={() => {
                setBoxMenu(null)
                const s = useEditorStore.getState()
                s.setSelection({ nodeIds: [node.id], edgeIds: [] })
                s.deleteSelection()
              }}
            >
              <Trash2 size={15} />
              <span>删除这个框</span>
            </button>
            {boxNote && <p className="kg-menu-note">{boxNote}</p>}
          </div>,
          document.body,
        )}
    </div>
  )
})
