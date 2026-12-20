import { create } from 'zustand'
import {
  cryptoId,
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_STYLE,
  DEFAULT_NODE_WIDTH,
  EMPTY_BODY,
  LEFT_BOUNDARY_ID,
  RIGHT_BOUNDARY_ID,
  normalizeBoard,
  type Board,
  type EdgeEndpoint,
  type KgEdge,
  type KgNode,
  type NodeShape,
  type Viewport,
} from '../types/board'
import { canvasRefs } from '../core/canvasRefs'
import { isConfigured } from '../core/ai/client'
import {
  htmlFromPlainText,
  plainTextFromHtml,
  runTransform,
  transformSettings,
  type TransformKind,
} from '../core/ai/transform'
import { useChatStore } from './chatStore'
import { remapAnchorIds, sanitizeHtml } from '../core/richText'
import {
  addBand as appendBand,
  addBandAt as addBandAtLayout,
  addBandRelative as addBandRelativeLayout,
  boundaryX,
  addCut as addCutLayout,
  addCutRange as addCutRangeLayout,
  extendExtra as extendExtraLayout,
  growExtent,
  layoutLevels,
  mergeExtras as mergeExtrasLayout,
  movePiecesHorizontal,
  nodeIdsInBand,
  nodeIdsInExtra,
  placeNodeInLayout,
  regionAtPoint,
  removeBand as removeBandLayout,
  removeCut as removeCutLayout,
  removeExtra as removeExtraLayout,
  renameLevel as renameLevelLayout,
  reorderBand,
  resizeBandBoundary as resizeBandBoundaryLayout,
  resizeBottomBoundary as resizeBottomBoundaryLayout,
  resizeTopBoundary as resizeTopBoundaryLayout,
  resizeVerticalBoundary as resizeVerticalBoundaryLayout,
  resolveAllNodes,
  scopeMoveKind,
  shrinkExtra as shrinkExtraLayout,
  splitExtra as splitExtraLayout,
  targetBandIndex,
  type ScopeSelection,
} from '../core/levels'

export interface Selection {
  nodeIds: string[]
  edgeIds: string[]
}

/** 框内右下角「文本整理」的一次运行 */
export interface AiTransformJob {
  nodeId: string
  kind: TransformKind
  status: 'running' | 'done' | 'error'
  title: string
  /** 原文纯文本，用于预览对比 */
  original: string
  resultTitle?: string
  result: string
  error?: string
}

let aiAbort: AbortController | null = null

export interface PendingConnection {
  from: EdgeEndpoint
  /** 起点是「刚选中的文字」：落点确定后再给这段文字生成锚点 */
  fromSelection?: boolean
  start: { x: number; y: number }
  current: { x: number; y: number }
  hover: EdgeEndpoint | null
  /** 指针停在某条连线上：松手会在交点插入节点并把新连线接过去 */
  hoverEdge?: string | null
  /** 从连线上的加号拉出来的：松手在空白处直接建一个框并连上 */
  fromEdgeAdd?: boolean
}

export interface AnchorDraft {
  nodeId: string
  /** 屏幕坐标 */
  x: number
  y: number
}

export interface Marquee {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface Clipboard {
  nodes: KgNode[]
  edges: KgEdge[]
}

export type Tool = 'select' | 'knife'

export interface CutPreview {
  bandIds: string[]
  x1: number
  x2: number
  valid: boolean
  reason?: string
}

interface HistoryEntry {
  board: Board
  /** 相同 key 且间隔很短的变化合并成一条历史（连续打字） */
  key?: string
  at: number
}

interface MutationOptions {
  history?: boolean
  coalesceKey?: string
}

export interface EditorState {
  board: Board | null
  selection: Selection
  viewport: Viewport
  tool: Tool
  selectedBoundaryId: string | null
  cutPreview: CutPreview | null
  scopeSelection: ScopeSelection | null
  /** Ctrl 双击多选出来的全部范围（单选时就是 scopeSelection 一个） */
  selectedScopes: ScopeSelection[]
  editingNodeId: string | null
  pending: PendingConnection | null
  anchorDraft: AnchorDraft | null
  marquee: Marquee | null
  clipboard: Clipboard | null
  /** 拖动节点时，节点中心所在的层级（用于高亮） */
  dragLevelIds: string[]
  /** 每次节点几何或文字变化都会 +1，连线层据此重新测量文字锚点 */
  layoutVersion: number
  /** 框内文本整理的运行状态：先预览，确认后才写回 */
  aiTransform: AiTransformJob | null
  past: HistoryEntry[]
  future: Board[]
  txSnapshot: Board | null
  dirty: boolean
  lastSavedAt: number | null

  openBoard: (board: Board) => void
  closeBoard: () => void
  setBoardName: (name: string) => void
  setViewport: (patch: Partial<Viewport>) => void
  setTool: (tool: Tool) => void
  setSelectedBoundary: (id: string | null) => void
  setCutPreview: (preview: CutPreview | null) => void
  /** 双击层级 / 次层级空白：选中它的范围 */
  selectScopeAt: (x: number, y: number, extend?: boolean) => boolean
  /** 三击空白：选中鼠标所在的整条横向层级 */
  selectBandAt: (x: number, y: number) => boolean
  /** 拖动选中的层级 / 次层级：从 startBoard 重新计算，避免累积误差 */
  applyScopeDrag: (startBoard: Board, scope: ScopeSelection, dx: number, dy: number) => void
  /** 在顶部 / 底部插入一条基础带 */
  addBandAt: (position: 'top' | 'bottom') => void
  /** 在当前层级上方 / 下方插入一条基础带 */
  addBandRelative: (bandId: string, direction: 'above' | 'below') => void
  setSelection: (sel: { nodeIds?: string[]; edgeIds?: string[] }) => void
  selectAll: () => void
  clearSelection: () => void
  setEditingNode: (id: string | null) => void
  setPending: (pending: PendingConnection | null) => void
  setAnchorDraft: (draft: AnchorDraft | null) => void
  setMarquee: (marquee: Marquee | null) => void
  setDragLevelIds: (ids: string[]) => void

  addNode: (
    input: { x: number; y: number; shape?: NodeShape; title?: string; levelId?: string; width?: number },
    opts?: MutationOptions,
  ) => string
  updateNode: (id: string, patch: Partial<KgNode>, opts?: MutationOptions) => void
  moveNodesBy: (ids: string[], dx: number, dy: number) => void
  /** 拖拽结束后的安全距离回落动画：按绝对坐标写回 */
  moveNodesTo: (positions: Record<string, { x: number; y: number }>) => void
  deleteSelection: () => void
  copySelection: () => void
  pasteClipboard: () => void

  addEdge: (from: EdgeEndpoint, to: EdgeEndpoint, opts?: MutationOptions) => string | null
  updateEdge: (id: string, patch: Partial<KgEdge>, opts?: MutationOptions) => void
  removeEdge: (id: string) => void
  /** 在连线中间插入一个节点，把原连线拆成两段（新节点可继续连形状 / 连线） */
  insertNodeOnEdge: (
    edgeId: string,
    mid?: { x: number; y: number },
    opts?: { history?: boolean; focus?: boolean },
  ) => string | null

  addNodeToLevel: (levelId: string) => string | null
  moveNodeToLevel: (nodeId: string, levelId: string | null) => void
  /** 最下方新增一条基础带 */
  addBand: () => void
  removeBand: (id: string) => void
  /** 在基础带里下一条切口 */
  addCut: (bandId: string, x: number) => boolean
  /** 拖一段，一次两条切口，切出一块 */
  addCutRange: (bandId: string, x1: number, x2: number) => boolean
  /** 删除切口，两边块合并 */
  removeCut: (boundaryId: string) => boolean
  /** 把软边界长到内容 / 视口之外 */
  ensureExtent: () => void
  /** 把一条额外竖条再左右切一刀 */
  splitExtra: (extraId: string) => boolean
  /** 拖基础带之间的水平线 */
  resizeBandBoundary: (index: number, y: number, opts?: MutationOptions) => void
  /** 拖最上面那条横线 */
  resizeTopBoundary: (y: number, opts?: MutationOptions) => void
  /** 拖最下面那条横线 */
  resizeBottomBoundary: (y: number, opts?: MutationOptions) => void
  /** 拖共享竖边 */
  resizeVerticalBoundary: (boundaryId: string, x: number, opts?: MutationOptions) => void
  /** 额外竖条向上 / 向下跨一整条基础带 */
  extendExtra: (id: string, direction: 'up' | 'down', opts?: MutationOptions) => void
  /** 额外竖条向上 / 向下收一整条基础带 */
  shrinkExtra: (id: string, direction: 'up' | 'down', opts?: MutationOptions) => void
  /** 合并上下相邻、宽度一致的两条额外竖条 */
  mergeExtras: (id: string, otherId: string) => void
  removeExtra: (id: string) => void
  renameLevel: (id: string, name: string) => void
  syncLevels: () => void
  /** 用模型整理某个框的正文（结果先预览） */
  startAiTransform: (nodeId: string, kind: TransformKind) => void
  /** 把预览结果写回框内（一次可撤销的修改） */
  applyAiTransform: () => void
  cancelAiTransform: () => void

  beginTransaction: () => void
  commitTransaction: () => void
  undo: () => void
  redo: () => void
  markSaved: () => void
}

const emptySelection: Selection = { nodeIds: [], edgeIds: [] }

/** 一个范围（层级 / 次层级 / 切出来的块）里包含的框 */
function nodesInScope(
  layout: Board['layout'],
  nodes: KgNode[],
  scope: ScopeSelection,
): string[] {
  if (scope.type === 'band') return nodeIdsInBand(layout, nodes, scope.bandId)
  if (scope.type === 'extra') {
    return [...new Set(scope.extraIds.flatMap((id) => nodeIdsInExtra(nodes, id)))]
  }
  const index = layout.bands.findIndex((band) => band.id === scope.bandId)
  if (index < 0) return []
  let top = layout.y
  for (let i = 0; i < index; i++) top += layout.bands[i].height
  const height = layout.bands[index].height
  const left = scope.leftBoundaryId ? boundaryX(layout, scope.leftBoundaryId) : layout.x
  const right = scope.rightBoundaryId
    ? boundaryX(layout, scope.rightBoundaryId)
    : layout.x + layout.width
  return nodes
    .filter((node) => {
      const cx = node.x + node.w / 2
      const cy = node.y + node.h / 2
      return cx >= left && cx <= right && cy >= top && cy <= top + height
    })
    .map((node) => node.id)
}
const HISTORY_LIMIT = 200
const COALESCE_MS = 800

function withHistory(s: EditorState, next: Board, key?: string): Partial<EditorState> {
  const now = Date.now()
  const last = s.past[s.past.length - 1]
  let past = s.past
  const coalesced = Boolean(key && last && last.key === key && now - last.at < COALESCE_MS)
  if (!coalesced) {
    past = [...s.past, { board: s.board as Board, key, at: now }].slice(-HISTORY_LIMIT)
  }
  return {
    board: { ...next, updatedAt: now },
    past,
    future: [],
    dirty: true,
    layoutVersion: s.layoutVersion + 1,
  }
}

function withoutHistory(s: EditorState, next: Board): Partial<EditorState> {
  return { board: next, dirty: true, layoutVersion: s.layoutVersion + 1 }
}

function pruneSelection(board: Board, sel: Selection): Selection {
  const nodeIds = new Set(board.nodes.map((n) => n.id))
  const edgeIds = new Set(board.edges.map((e) => e.id))
  return {
    nodeIds: sel.nodeIds.filter((id) => nodeIds.has(id)),
    edgeIds: sel.edgeIds.filter((id) => edgeIds.has(id)),
  }
}

function sameEndpoint(a: EdgeEndpoint, b: EdgeEndpoint): boolean {
  return a.nodeId === b.nodeId && (a.anchorId ?? null) === (b.anchorId ?? null)
}

function endpoint(ep: EdgeEndpoint): EdgeEndpoint {
  return ep.anchorId ? { nodeId: ep.nodeId, anchorId: ep.anchorId } : { nodeId: ep.nodeId }
}

export const useEditorStore = create<EditorState>((set, get) => ({
  board: null,
  selection: emptySelection,
  viewport: { x: 0, y: 0, zoom: 1 },
  tool: 'select',
  selectedBoundaryId: null,
  cutPreview: null,
  scopeSelection: null, selectedScopes: [],
  editingNodeId: null,
  pending: null,
  anchorDraft: null,
  marquee: null,
  clipboard: null,
  dragLevelIds: [],
  layoutVersion: 0,
  aiTransform: null,
  past: [],
  future: [],
  txSnapshot: null,
  dirty: false,
  lastSavedAt: null,

  openBoard: (board) => {
    const normalized = normalizeBoard(board)
    const nodes = resolveAllNodes(
      normalized.layout,
      normalized.nodes.map((node) => ({ ...node, body: sanitizeHtml(node.body) })),
    )
    const safe: Board = { ...normalized, nodes }
    set({
      board: safe,
      selection: emptySelection,
      viewport: safe.viewport,
      tool: 'select',
      selectedBoundaryId: null,
      cutPreview: null,
      scopeSelection: null, selectedScopes: [],
      editingNodeId: null,
      pending: null,
      anchorDraft: null,
      marquee: null,
      dragLevelIds: [],
      layoutVersion: 0,
      aiTransform: null,
      past: [],
      future: [],
      txSnapshot: null,
      dirty: false,
      lastSavedAt: board.updatedAt,
    })
    get().ensureExtent()
  },

  closeBoard: () =>
    set({
      board: null,
      selection: emptySelection,
      editingNodeId: null,
      pending: null,
      tool: 'select',
      selectedBoundaryId: null,
      cutPreview: null,
      scopeSelection: null, selectedScopes: [],
    }),

  setBoardName: (name) =>
    set((s) => {
      if (!s.board || s.board.name === name) return {}
      return withHistory(s, { ...s.board, name }, 'board-name')
    }),

  setViewport: (patch) => set((s) => ({ viewport: { ...s.viewport, ...patch }, dirty: true })),

  setTool: (tool) =>
    set((s) => ({
      tool,
      cutPreview: null,
      selection: tool === 'knife' ? emptySelection : s.selection,
      selectedBoundaryId: tool === 'knife' ? s.selectedBoundaryId : null,
      scopeSelection: tool === 'knife' ? null : s.scopeSelection,
      editingNodeId: tool === 'knife' ? null : s.editingNodeId,
    })),

  setSelectedBoundary: (id) =>
    set(
      id
        ? {
            selectedBoundaryId: id,
            selection: emptySelection,
            scopeSelection: null, selectedScopes: [],
            editingNodeId: null,
          }
        : { selectedBoundaryId: null },
    ),

  setCutPreview: (preview) => set({ cutPreview: preview }),

  selectScopeAt: (x, y, extend = false) => {
    const s = get()
    if (!s.board) return false
    const region = regionAtPoint(s.board.layout, x, y)
    if (!region) {
      set({ selection: emptySelection, scopeSelection: null, selectedScopes: [], selectedBoundaryId: null })
      return false
    }
    const scope: ScopeSelection =
      region.type === 'extra'
        ? { type: 'extra', bandId: region.bandId, extraIds: [region.id] }
        : region.leftBoundaryId || region.rightBoundaryId
          ? {
              type: 'piece',
              bandId: region.bandId,
              extraIds: [],
              leftBoundaryId: region.leftBoundaryId ?? undefined,
              rightBoundaryId: region.rightBoundaryId ?? undefined,
            }
          : { type: 'band', bandId: region.bandId, extraIds: [] }

    const keyOf = (item: ScopeSelection) =>
      [
        item.type,
        item.bandId,
        item.extraIds.join(','),
        item.leftBoundaryId ?? '',
        item.rightBoundaryId ?? '',
      ].join('|')
    const current = s.selectedScopes.length
      ? s.selectedScopes
      : s.scopeSelection
        ? [s.scopeSelection]
        : []

    let list: ScopeSelection[]
    if (extend) {
      const existingExtra = current.find(
        (item) => item.type === 'extra' && item.bandId === scope.bandId,
      )
      if (scope.type === 'extra' && existingExtra) {
        // 同一条带里的次层级：合并成一条范围，按住 Ctrl 双击再加选 / 取消
        const has = existingExtra.extraIds.includes(scope.extraIds[0])
        list = current
          .map((item) =>
            item === existingExtra
              ? {
                  ...item,
                  extraIds: has
                    ? item.extraIds.filter((id) => id !== scope.extraIds[0])
                    : [...item.extraIds, scope.extraIds[0]],
                }
              : item,
          )
          .filter((item) => item.type !== 'extra' || item.extraIds.length > 0)
      } else {
        const exists = current.some((item) => keyOf(item) === keyOf(scope))
        list = exists ? current.filter((item) => keyOf(item) !== keyOf(scope)) : [...current, scope]
      }
    } else {
      list = [scope]
    }

    if (list.length === 0) {
      set({ selection: emptySelection, scopeSelection: null, selectedScopes: [], selectedBoundaryId: null })
      return false
    }

    const ids = new Set<string>()
    for (const item of list) {
      for (const id of nodesInScope(s.board.layout, s.board.nodes, item)) ids.add(id)
    }
    set({
      selection: { nodeIds: [...ids], edgeIds: [] },
      scopeSelection: list[0],
      selectedScopes: list,
      selectedBoundaryId: null,
      editingNodeId: null,
    })
    return true
  },

  selectBandAt: (x, y) => {
    const s = get()
    if (!s.board) return false
    const region = regionAtPoint(s.board.layout, x, y)
    if (!region) {
      set({ selection: emptySelection, scopeSelection: null, selectedScopes: [], selectedBoundaryId: null })
      return false
    }
    const nodeIds = nodeIdsInBand(s.board.layout, s.board.nodes, region.bandId)
    const scope: ScopeSelection = { type: 'band', bandId: region.bandId, extraIds: [] }
    set({
      selection: { nodeIds, edgeIds: [] },
      scopeSelection: scope,
      selectedScopes: [scope],
      selectedBoundaryId: null,
      editingNodeId: null,
    })
    return true
  },

  applyScopeDrag: (startBoard, scope, dx, dy) =>
    set((s) => {
      if (!s.board) return {}
      const kind = scopeMoveKind(startBoard.layout, scope)
      const result =
        kind === 'vertical'
          ? reorderBand(
              startBoard.layout,
              startBoard.nodes,
              scope.bandId,
              targetBandIndex(startBoard.layout, scope.bandId, dy),
            )
          : kind === 'horizontal'
            ? movePiecesHorizontal(
                startBoard.layout,
                startBoard.nodes,
                scope.bandId,
                scope.extraIds,
                dx,
              )
            : null
      const next = result
        ? {
            ...startBoard,
            layout: result.layout,
            nodes: result.nodes,
            updatedAt: Date.now(),
          }
        : startBoard
      return { board: next, dirty: true, layoutVersion: s.layoutVersion + 1 }
    }),

  setSelection: (sel) =>
    set((s) => {
      const nodeIds = sel.nodeIds ?? s.selection.nodeIds
      const edgeIds = sel.edgeIds ?? s.selection.edgeIds
      return {
        selection: { nodeIds, edgeIds },
        selectedBoundaryId:
          nodeIds.length > 0 || edgeIds.length > 0 ? null : s.selectedBoundaryId,
        scopeSelection:
          nodeIds.length > 0 || edgeIds.length > 0 ? null : s.scopeSelection,
      }
    }),

  selectAll: () =>
    set((s) =>
      s.board
        ? {
            selection: { nodeIds: s.board.nodes.map((n) => n.id), edgeIds: [] },
            selectedBoundaryId: null,
            scopeSelection: null, selectedScopes: [],
          }
        : {},
    ),

  clearSelection: () =>
    set({ selection: emptySelection, selectedBoundaryId: null, scopeSelection: null, selectedScopes: [] }),

  setEditingNode: (id) => set({ editingNodeId: id, anchorDraft: null }),

  setPending: (pending) => set({ pending }),
  setAnchorDraft: (draft) => set({ anchorDraft: draft }),
  setMarquee: (marquee) => set({ marquee }),
  setDragLevelIds: (ids: string[]) => set({ dragLevelIds: ids }),

  addNode: (input, opts) => {
    let created = ''
    set((s) => {
      if (!s.board) return {}
      const w = input.width ?? DEFAULT_NODE_WIDTH
      const h = DEFAULT_NODE_HEIGHT
      const placed = placeNodeInLayout(
        s.board.layout,
        s.board.nodes,
        input.x,
        input.y,
        w,
        h,
        input.levelId,
      )
      const node: KgNode = {
        id: cryptoId(),
        shape: input.shape ?? 'rect',
        x: placed.x,
        y: placed.y,
        w,
        h,
        autoSize: true,
        levelId: placed.levelId,
        title: input.title ?? '',
        body: EMPTY_BODY,
        style: { ...DEFAULT_NODE_STYLE },
      }
      created = node.id
      const next: Board = {
        ...s.board,
        layout: placed.layout,
        nodes: [...s.board.nodes, node],
      }
      const base = opts?.history === false ? withoutHistory(s, next) : withHistory(s, next)
      return {
        ...base,
        selection: { nodeIds: [node.id], edgeIds: [] },
        selectedBoundaryId: null,
        scopeSelection: null, selectedScopes: [],
      }
    })
    return created
  },

  updateNode: (id, patch, opts) =>
    set((s) => {
      if (!s.board) return {}
      const nodes = s.board.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n))
      const next: Board = { ...s.board, nodes }
      if (opts?.history === false) return withoutHistory(s, next)
      return withHistory(s, next, opts?.coalesceKey)
    }),

  moveNodesBy: (ids, dx, dy) =>
    set((s) => {
      if (!s.board || ids.length === 0) return {}
      const set_ = new Set(ids)
      const nodes = s.board.nodes.map((n) => (set_.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n))
      // 只改位置：连线层靠端点几何判断是否需要重算，这里不触发全局重新测量
      return { board: { ...s.board, nodes }, dirty: true }
    }),

  moveNodesTo: (positions) =>
    set((s) => {
      if (!s.board) return {}
      const nodes = s.board.nodes.map((node) => {
        const next = positions[node.id]
        return next ? { ...node, x: next.x, y: next.y } : node
      })
      return { board: { ...s.board, nodes }, dirty: true }
    }),

  deleteSelection: () =>
    set((s) => {
      if (!s.board) return {}
      const nodeIds = new Set(s.selection.nodeIds)
      const edgeIds = new Set(s.selection.edgeIds)
      if (nodeIds.size === 0 && edgeIds.size === 0) {
        if (!s.selectedBoundaryId) return {}
        const layout = removeCutLayout(s.board.layout, s.selectedBoundaryId)
        if (!layout) return {}
        const nodes = resolveAllNodes(layout, s.board.nodes)
        return {
          ...withHistory(s, { ...s.board, layout, nodes }),
          selectedBoundaryId: null,
          selection: emptySelection,
          scopeSelection: null, selectedScopes: [],
        }
      }
      const nodes = s.board.nodes.filter((n) => !nodeIds.has(n.id))
      const edges = s.board.edges.filter(
        (e) => !edgeIds.has(e.id) && !nodeIds.has(e.from.nodeId) && !nodeIds.has(e.to.nodeId),
      )
      return {
        ...withHistory(s, { ...s.board, nodes, edges }),
        selection: emptySelection,
        selectedBoundaryId: null,
        scopeSelection: null, selectedScopes: [],
        editingNodeId: null,
      }
    }),

  copySelection: () =>
    set((s) => {
      if (!s.board) return {}
      const ids = new Set(s.selection.nodeIds)
      const nodes = s.board.nodes.filter((n) => ids.has(n.id)).map((n) => structuredClone(n))
      const edges = s.board.edges
        .filter((e) => ids.has(e.from.nodeId) && ids.has(e.to.nodeId))
        .map((e) => structuredClone(e))
      return { clipboard: { nodes, edges } }
    }),

  pasteClipboard: () =>
    set((s) => {
      if (!s.board || !s.clipboard) return {}
      const idMap = new Map<string, string>()
      const anchorMap = new Map<string, string>()
      const offset = 24
      const nodes: KgNode[] = s.clipboard.nodes.map((src) => {
        const { html: body, map } = remapAnchorIds(src.body)
        map.forEach((v, k) => anchorMap.set(k, v))
        const id = cryptoId()
        idMap.set(src.id, id)
        return { ...structuredClone(src), id, body, x: src.x + offset, y: src.y + offset }
      })
      const edges: KgEdge[] = s.clipboard.edges
        .filter((e) => idMap.has(e.from.nodeId) && idMap.has(e.to.nodeId))
        .map((e) => ({
          ...e,
          id: cryptoId(),
          from: {
            nodeId: idMap.get(e.from.nodeId) as string,
            ...(e.from.anchorId ? { anchorId: anchorMap.get(e.from.anchorId) } : {}),
          },
          to: {
            nodeId: idMap.get(e.to.nodeId) as string,
            ...(e.to.anchorId ? { anchorId: anchorMap.get(e.to.anchorId) } : {}),
          },
        }))
      let layout = s.board.layout
      const allNodes = [...s.board.nodes]
      const placed: KgNode[] = []
      for (const source of nodes) {
        const result = placeNodeInLayout(layout, allNodes, source.x, source.y, source.w, source.h)
        layout = result.layout
        const node = { ...source, x: result.x, y: result.y, levelId: result.levelId }
        placed.push(node)
        allNodes.push(node)
      }
      const next: Board = {
        ...s.board,
        layout,
        nodes: [...s.board.nodes, ...placed],
        edges: [...s.board.edges, ...edges],
      }
      return {
        ...withHistory(s, next),
        selection: { nodeIds: placed.map((n) => n.id), edgeIds: [] },
        selectedBoundaryId: null,
        scopeSelection: null, selectedScopes: [],
        clipboard: { nodes: placed, edges },
      }
    }),

  addEdge: (from, to, opts) => {
    let created: string | null = null
    set((s) => {
      if (!s.board) return {}
      const a = endpoint(from)
      const b = endpoint(to)
      if (sameEndpoint(a, b)) return {}
      const duplicated = s.board.edges.some((e) => sameEndpoint(e.from, a) && sameEndpoint(e.to, b))
      if (duplicated) return {}
      const edge: KgEdge = { id: cryptoId(), from: a, to: b, kind: 'arrow', dashed: false, label: '' }
      created = edge.id
      const next: Board = { ...s.board, edges: [...s.board.edges, edge] }
      const base = opts?.history === false ? withoutHistory(s, next) : withHistory(s, next)
      return {
        ...base,
        selection: { nodeIds: [], edgeIds: [edge.id] },
        scopeSelection: null, selectedScopes: [],
      }
    })
    return created
  },

  updateEdge: (id, patch, opts) =>
    set((s) => {
      if (!s.board) return {}
      const edges = s.board.edges.map((e) => (e.id === id ? { ...e, ...patch } : e))
      const next: Board = { ...s.board, edges }
      if (opts?.history === false) return withoutHistory(s, next)
      return withHistory(s, next, opts?.coalesceKey)
    }),

  removeEdge: (id) =>
    set((s) => {
      if (!s.board) return {}
      const edges = s.board.edges.filter((e) => e.id !== id)
      return {
        ...withHistory(s, { ...s.board, edges }),
        selection: { nodeIds: [], edgeIds: s.selection.edgeIds.filter((x) => x !== id) },
      }
    }),

  insertNodeOnEdge: (edgeId, mid, opts) => {
    let created: string | null = null
    set((s) => {
      if (!s.board) return {}
      const edge = s.board.edges.find((e) => e.id === edgeId)
      if (!edge) return {}
      const a = s.board.nodes.find((n) => n.id === edge.from.nodeId)
      const b = s.board.nodes.find((n) => n.id === edge.to.nodeId)
      if (!a || !b) return {}
      const center = mid ?? {
        x: (a.x + a.w / 2 + b.x + b.w / 2) / 2,
        y: (a.y + a.h / 2 + b.y + b.h / 2) / 2,
      }
      const w = 140
      const h = 56
      const placed = placeNodeInLayout(
        s.board.layout,
        s.board.nodes,
        center.x - w / 2,
        center.y - h / 2,
        w,
        h,
      )
      const node: KgNode = {
        id: cryptoId(),
        shape: 'rect',
        x: placed.x,
        y: placed.y,
        w,
        h,
        autoSize: true,
        levelId: placed.levelId,
        title: '',
        body: EMPTY_BODY,
        style: { ...DEFAULT_NODE_STYLE },
      }
      created = node.id
      const head: KgEdge = { ...edge, to: { nodeId: node.id }, label: '' }
      const tail: KgEdge = {
        id: cryptoId(),
        from: { nodeId: node.id },
        to: edge.to,
        kind: edge.kind,
        dashed: edge.dashed,
        label: edge.label,
      }
      const edges = s.board.edges.flatMap((e) => (e.id === edgeId ? [head, tail] : [e]))
      const next: Board = {
        ...s.board,
        layout: placed.layout,
        nodes: [...s.board.nodes, node],
        edges,
      }
      const base = opts?.history === false ? withoutHistory(s, next) : withHistory(s, next)
      return {
        ...base,
        selection: { nodeIds: [node.id], edgeIds: [] },
        selectedBoundaryId: null,
        scopeSelection: null, selectedScopes: [],
        editingNodeId: opts?.focus === false ? s.editingNodeId : node.id,
      }
    })
    return created
  },

  addBand: () =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      return withHistory(s, { ...board, layout: appendBand(board.layout) })
    }),

  addBandAt: (position) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const { layout, dy } = addBandAtLayout(board.layout, position)
      const nodes = dy ? board.nodes.map((node) => ({ ...node, y: node.y + dy })) : board.nodes
      return {
        ...withHistory(s, { ...board, layout, nodes }),
        scopeSelection: null, selectedScopes: [],
      }
    }),

  addBandRelative: (bandId, direction) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const result = addBandRelativeLayout(board.layout, board.nodes, bandId, direction)
      if (!result) return {}
      return {
        ...withHistory(s, { ...board, layout: result.layout, nodes: result.nodes }),
        scopeSelection: null, selectedScopes: [],
      }
    }),

  removeBand: (id) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const layout = removeBandLayout(board.layout, id)
      if (!layout) return {}
      const nodes = resolveAllNodes(layout, board.nodes)
      return { ...withHistory(s, { ...board, layout, nodes }), scopeSelection: null, selectedScopes: [] }
    }),

  splitExtra: (extraId) => {
    const s = get()
    if (!s.board) return false
    const layout = splitExtraLayout(s.board.layout, extraId, s.board.nodes)
    if (!layout) return false
    const nodes = resolveAllNodes(layout, s.board.nodes)
    set((state) => (state.board ? withHistory(state, { ...state.board, layout, nodes }) : {}))
    return true
  },

  addCut: (bandId, x) => {
    const s = get()
    if (!s.board) return false
    const result = addCutLayout(s.board.layout, bandId, x, s.board.nodes)
    if (!result) return false
    const nodes = resolveAllNodes(result.layout, s.board.nodes)
    set((state) =>
      state.board
        ? {
            ...withHistory(state, { ...state.board, layout: result.layout, nodes }),
            selectedBoundaryId: result.boundaryId,
            selection: emptySelection,
            scopeSelection: null, selectedScopes: [],
            editingNodeId: null,
            cutPreview: null,
          }
        : {},
    )
    return true
  },

  addCutRange: (bandId, x1, x2) => {
    const s = get()
    if (!s.board) return false
    const result = addCutRangeLayout(s.board.layout, bandId, x1, x2, s.board.nodes)
    if (!result) return false
    const nodes = resolveAllNodes(result.layout, s.board.nodes)
    set((state) =>
      state.board
        ? {
            ...withHistory(state, { ...state.board, layout: result.layout, nodes }),
            selectedBoundaryId: null,
            selection: emptySelection,
            scopeSelection: null, selectedScopes: [],
            editingNodeId: null,
            cutPreview: null,
          }
        : {},
    )
    return true
  },

  removeCut: (boundaryId) => {
    const s = get()
    if (!s.board) return false
    const layout = removeCutLayout(s.board.layout, boundaryId)
    if (!layout) return false
    const nodes = resolveAllNodes(layout, s.board.nodes)
    set((state) =>
      state.board
        ? {
            ...withHistory(state, { ...state.board, layout, nodes }),
            selectedBoundaryId: null,
            selection: emptySelection,
            cutPreview: null,
          }
        : {},
    )
    return true
  },

  ensureExtent: () =>
    set((s) => {
      if (!s.board) return {}
      const layout = s.board.layout
      let left = layout.x
      let right = layout.x + layout.width
      for (const node of s.board.nodes) {
        left = Math.min(left, node.x - 600)
        right = Math.max(right, node.x + node.w + 600)
      }
      for (const boundary of layout.boundaries) {
        if (boundary.id === LEFT_BOUNDARY_ID || boundary.id === RIGHT_BOUNDARY_ID) continue
        left = Math.min(left, boundary.x - 200)
        right = Math.max(right, boundary.x + 200)
      }
      const canvas = canvasRefs.canvas
      if (canvas) {
        const width = canvas.clientWidth
        if (width > 0) {
          const visibleLeft = -s.viewport.x / s.viewport.zoom
          const visibleRight = (width - s.viewport.x) / s.viewport.zoom
          left = Math.min(left, visibleLeft - 400)
          right = Math.max(right, visibleRight + 400)
        }
      }
      const next = growExtent(layout, left, right)
      if (!next) return {}
      return withoutHistory(s, { ...s.board, layout: next })
    }),

  resizeBandBoundary: (index, y, opts) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const layout = resizeBandBoundaryLayout(board.layout, index, y, board.nodes)
      if (!layout) return {}
      const next: Board = { ...board, layout }
      if (opts?.history === false) return withoutHistory(s, next)
      return withHistory(s, next, `band:${index}`)
    }),

  resizeTopBoundary: (y, opts) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const layout = resizeTopBoundaryLayout(board.layout, y, board.nodes)
      if (!layout) return {}
      const next: Board = { ...board, layout }
      if (opts?.history === false) return withoutHistory(s, next)
      return withHistory(s, next, 'band-edge:top')
    }),

  resizeBottomBoundary: (y, opts) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const layout = resizeBottomBoundaryLayout(board.layout, y, board.nodes)
      if (!layout) return {}
      const next: Board = { ...board, layout }
      if (opts?.history === false) return withoutHistory(s, next)
      return withHistory(s, next, 'band-edge:bottom')
    }),

  resizeVerticalBoundary: (boundaryId, x, opts) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const layout = resizeVerticalBoundaryLayout(board.layout, boundaryId, x, board.nodes)
      if (!layout) return {}
      const next: Board = { ...board, layout }
      if (opts?.history === false) return withoutHistory(s, next)
      return withHistory(s, next, `boundary:${boundaryId}`)
    }),

  extendExtra: (id, direction, opts) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const layout = extendExtraLayout(board.layout, id, direction)
      if (!layout) return {}
      const nodes = resolveAllNodes(layout, board.nodes)
      const next: Board = { ...board, layout, nodes }
      if (opts?.history === false) return withoutHistory(s, next)
      return withHistory(s, next)
    }),

  shrinkExtra: (id, direction, opts) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const layout = shrinkExtraLayout(board.layout, id, direction)
      if (!layout) return {}
      const nodes = resolveAllNodes(layout, board.nodes)
      const next: Board = { ...board, layout, nodes }
      if (opts?.history === false) return withoutHistory(s, next)
      return withHistory(s, next)
    }),

  mergeExtras: (id, otherId) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const layout = mergeExtrasLayout(board.layout, id, otherId)
      if (!layout) return {}
      const nodes = resolveAllNodes(layout, board.nodes)
      return withHistory(s, { ...board, layout, nodes })
    }),

  removeExtra: (id) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const layout = removeExtraLayout(board.layout, id)
      if (!layout) return {}
      const nodes = resolveAllNodes(layout, board.nodes)
      return { ...withHistory(s, { ...board, layout, nodes }), scopeSelection: null, selectedScopes: [] }
    }),

  renameLevel: (id, name) =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      if (!board.layout.bands.some((band) => band.id === id) && !board.layout.extras.some((extra) => extra.id === id)) {
        return {}
      }
      return withHistory(
        s,
        { ...board, layout: renameLevelLayout(board.layout, id, name) },
        `level:${id}`,
      )
    }),

  addNodeToLevel: (levelId) => {
    const s = get()
    if (!s.board) return null
    const level = layoutLevels(s.board.layout).find((item) => item.id === levelId)
    if (!level) return null
    const rect = level.rect
    // 默认宽度恒定 240：块太窄会在 addNode 里先扩块，扩不动再放到带上
    const x = level.type === 'extra' ? rect.x + rect.width / 2 - DEFAULT_NODE_WIDTH / 2 : rect.x + 40
    const y = rect.y + 24
    const id = s.addNode({ x, y, shape: 'rect', levelId })
    s.setEditingNode(id)
    return id
  },

  moveNodeToLevel: (nodeId, levelId) => {
    const s = get()
    if (!s.board) return
    const node = s.board.nodes.find((item) => item.id === nodeId)
    if (!node) return
    if (!levelId) {
      set((state) =>
        state.board
          ? withHistory(state, {
              ...state.board,
              nodes: state.board.nodes.map((item) =>
                item.id === nodeId ? { ...item, levelId: null } : item,
              ),
            })
          : {},
      )
      return
    }
    const result = placeNodeInLayout(
      s.board.layout,
      s.board.nodes,
      node.x,
      node.y,
      node.w,
      node.h,
      levelId,
    )
    set((state) =>
      state.board
        ? withHistory(state, {
            ...state.board,
            layout: result.layout,
            nodes: state.board.nodes.map((item) =>
              item.id === nodeId
                ? { ...item, x: result.x, y: result.y, levelId: result.levelId }
                : item,
            ),
          })
        : {},
    )
  },

  syncLevels: () =>
    set((s) => {
      const board = s.board
      if (!board) return {}
      const nodes = resolveAllNodes(board.layout, board.nodes)
      if (nodes.every((node, i) => node === board.nodes[i])) return {}
      return withoutHistory(s, { ...board, nodes })
    }),

  startAiTransform: (nodeId, kind) => {
    const node = get().board?.nodes.find((item) => item.id === nodeId)
    if (!node) return
    const settings = useChatStore.getState().settings
    const original = plainTextFromHtml(node.body)
    const fail = (error: string) =>
      set({
        aiTransform: {
          nodeId,
          kind,
          status: 'error',
          title: node.title,
          original,
          result: '',
          error,
        },
      })
    if (!isConfigured(transformSettings(settings))) {
      fail('还没有完成 AI 接入：在设置里选服务商，填好 Base URL、模型和 API Key。')
      return
    }
    if (!original.trim() && !node.title.trim()) {
      fail('这个框里还没有可整理的正文。')
      return
    }
    aiAbort?.abort()
    const controller = new AbortController()
    aiAbort = controller
    set({ aiTransform: { nodeId, kind, status: 'running', title: node.title, original, result: '' } })
    void runTransform(settings, kind, { title: node.title, body: original }, controller.signal)
      .then((out) => {
        if (aiAbort !== controller) return
        set({
          aiTransform: {
            nodeId,
            kind,
            status: 'done',
            title: node.title,
            original,
            result: out.body,
            resultTitle: out.title,
          },
        })
      })
      .catch((err) => {
        if (aiAbort !== controller) return
        if (err instanceof DOMException && err.name === 'AbortError') {
          set({ aiTransform: null })
          return
        }
        fail(err instanceof Error ? err.message : '整理失败')
      })
      .finally(() => {
        if (aiAbort === controller) aiAbort = null
      })
  },

  applyAiTransform: () => {
    const job = get().aiTransform
    if (!job || job.status !== 'done' || !job.result.trim()) return
    if (!get().board) return
    const html = htmlFromPlainText(job.result)
    if (!html) return
    const patch: Partial<KgNode> = { body: html }
    if (job.resultTitle?.trim()) patch.title = job.resultTitle.trim()
    get().beginTransaction()
    get().updateNode(job.nodeId, patch, { history: false })
    get().commitTransaction()
    set({ aiTransform: null })
  },

  cancelAiTransform: () => {
    aiAbort?.abort()
    aiAbort = null
    set({ aiTransform: null })
  },

  beginTransaction: () => set((s) => ({ txSnapshot: s.board })),
  commitTransaction: () =>
    set((s) => {
      if (!s.txSnapshot || !s.board || s.txSnapshot === s.board) return { txSnapshot: null }
      return {
        past: [...s.past, { board: s.txSnapshot, at: Date.now() }].slice(-HISTORY_LIMIT),
        future: [],
        txSnapshot: null,
        dirty: true,
      }
    }),

  undo: () =>
    set((s) => {
      if (!s.board || s.past.length === 0) return {}
      const entry = s.past[s.past.length - 1]
      const future = [s.board, ...s.future].slice(0, HISTORY_LIMIT)
      return {
        board: entry.board,
        past: s.past.slice(0, -1),
        future,
        selection: pruneSelection(entry.board, s.selection),
        selectedBoundaryId:
          s.selectedBoundaryId &&
          entry.board.layout.boundaries.some((boundary) => boundary.id === s.selectedBoundaryId)
            ? s.selectedBoundaryId
            : null,
        cutPreview: null,
        scopeSelection: null, selectedScopes: [],
        editingNodeId: null,
        dirty: true,
        layoutVersion: s.layoutVersion + 1,
      }
    }),

  redo: () =>
    set((s) => {
      if (!s.board || s.future.length === 0) return {}
      const [next, ...rest] = s.future
      return {
        board: next,
        past: [...s.past, { board: s.board, at: Date.now() }].slice(-HISTORY_LIMIT),
        future: rest,
        selection: pruneSelection(next, s.selection),
        selectedBoundaryId:
          s.selectedBoundaryId &&
          next.layout.boundaries.some((boundary) => boundary.id === s.selectedBoundaryId)
            ? s.selectedBoundaryId
            : null,
        cutPreview: null,
        scopeSelection: null, selectedScopes: [],
        editingNodeId: null,
        dirty: true,
        layoutVersion: s.layoutVersion + 1,
      }
    }),

  markSaved: () => set({ dirty: false, lastSavedAt: Date.now() }),
}))
