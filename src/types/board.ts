import { legacyBodyToHtml } from '../core/legacyBody'

/** 框的形状：圆角矩形 / 椭圆 / 平行四边形 */
export type NodeShape = 'rect' | 'ellipse' | 'parallelogram'

/** 连线类型：直线（无箭头）/ 单向箭头 / 双向箭头 */
export type EdgeKind = 'line' | 'arrow' | 'double'

export type TextAlign = 'left' | 'center' | 'right'

export interface NodeStyle {
  /** 填充色：调色板 token（var(--kg-...)）或自定义颜色值 */
  fill: string
  /** 边框色 */
  stroke: string
  strokeWidth: number
  dashed: boolean
  /** 0.2 ~ 1 */
  opacity: number
  shadow: boolean
  align: TextAlign
}

export interface KgNode {
  id: string
  shape: NodeShape
  x: number
  y: number
  w: number
  h: number
  /** true：高度随内容自动撑开；false：尺寸由手动拖拽锁定 */
  autoSize: boolean
  /** 归属层级 id；null 表示不在任何层级内 */
  levelId: string | null
  title: string
  /** 正文，轻量 HTML（由 contenteditable 产生，保存前清洗） */
  body: string
  style: NodeStyle
}

export interface EdgeEndpoint {
  nodeId: string
  /** 文字锚点 id；缺省表示连到框本身 */
  anchorId?: string
}

export interface KgEdge {
  id: string
  from: EdgeEndpoint
  to: EdgeEndpoint
  kind: EdgeKind
  dashed: boolean
  /** 线上关系词 */
  label: string
}

export interface LayoutRect {
  x: number
  y: number
  width: number
  height: number
}

/** 竖向边界：多条基础带可以共用同一条，跨带层级的左右边就是一条共享边界 */
export interface KgBoundary {
  id: string
  x: number
}

/** 基础层级：贯穿整个宽度的横向带 */
export interface KgBand {
  id: string
  name: string
  height: number
  /** 从上到下的竖向边界链，第一个 / 最后一个是外框左右边界 */
  boundaryIds: string[]
}

/** 额外层级：基础带里切出来的竖条，可以跨多条基础带 */
export interface KgExtra {
  id: string
  name: string
  /** 覆盖的基础带 id，连续、从上到下 */
  bandIds: string[]
  leftBoundaryId: string
  rightBoundaryId: string
}

/** 层级区域：外框 + 基础带 + 带内额外竖条 */
export interface LevelLayout {
  x: number
  y: number
  width: number
  bands: KgBand[]
  boundaries: KgBoundary[]
  extras: KgExtra[]
}

export const LEFT_BOUNDARY_ID = '__left'
export const RIGHT_BOUNDARY_ID = '__right'

export interface Viewport {
  x: number
  y: number
  zoom: number
}

export interface Board {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  layout: LevelLayout
  nodes: KgNode[]
  edges: KgEdge[]
  viewport: Viewport
}

export interface BoardMeta {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  nodeCount: number
  edgeCount: number
}

export const DEFAULT_NODE_STYLE: NodeStyle = {
  fill: 'var(--kg-fill-default)',
  stroke: 'var(--kg-stroke-default)',
  strokeWidth: 1.5,
  dashed: false,
  opacity: 1,
  shadow: true,
  align: 'left',
}

export const DEFAULT_NODE_WIDTH = 360
export const DEFAULT_NODE_HEIGHT = 120
export const DEFAULT_LAYOUT_WIDTH = 1200
export const DEFAULT_BAND_HEIGHT = 420
export const MIN_NODE_WIDTH = 120
export const MIN_NODE_HEIGHT = 56
export const MIN_BAND_HEIGHT = 120
export const MIN_EXTRA_WIDTH = 120
/** 线（带线 / 切口）与框之间、框与层级边界之间保留的安全距离（世界坐标） */
export const LEVEL_PADDING = 20

export const EMPTY_BODY = ''

function createLayout(width = DEFAULT_LAYOUT_WIDTH, bandCount = 3): LevelLayout {
  const bands: KgBand[] = Array.from({ length: bandCount }, (_, i) => ({
    id: cryptoId(),
    name: `层级 ${i + 1}`,
    height: DEFAULT_BAND_HEIGHT,
    boundaryIds: [LEFT_BOUNDARY_ID, RIGHT_BOUNDARY_ID],
  }))
  return {
    x: 0,
    y: 0,
    width,
    bands,
    boundaries: [
      { id: LEFT_BOUNDARY_ID, x: 0 },
      { id: RIGHT_BOUNDARY_ID, x: width },
    ],
    extras: [],
  }
}

export function createEmptyBoard(name: string): Board {
  const now = Date.now()
  return {
    id: cryptoId(),
    name,
    createdAt: now,
    updatedAt: now,
    layout: createLayout(),
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  }
}

export function cryptoId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}

/** 旧版层级（整宽带 / 悬浮矩形容器 / 切分树），只用于迁移读取 */
interface LegacyLevel {
  id: string
  name: string
  type?: string
  height?: number
  x?: number
  y?: number
  width?: number
}

type StoredBoard = Omit<Board, 'layout'> & {
  layout?: unknown
  levels?: LegacyLevel[]
}

/** 旧图谱清空重建：保留框和连线，层级收成一条包住内容的基础带 */
function rebuildLayout(nodes: KgNode[]): { layout: LevelLayout; bandId: string } {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const n of nodes) {
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x + n.w)
    maxY = Math.max(maxY, n.y + n.h)
  }
  const hasNodes = Number.isFinite(minX)
  const width = Math.max(DEFAULT_LAYOUT_WIDTH, hasNodes ? maxX - minX + 320 : 0)
  const height = Math.max(800, hasNodes ? maxY - minY + 240 : 0)
  const x = hasNodes ? Math.round((minX + maxX) / 2 - width / 2) : 0
  const y = hasNodes ? Math.round((minY + maxY) / 2 - height / 2) : 0
  const bandId = cryptoId()
  return {
    bandId,
    layout: {
      x,
      y,
      width,
      bands: [{ id: bandId, name: '层级 1', height, boundaryIds: [LEFT_BOUNDARY_ID, RIGHT_BOUNDARY_ID] }],
      boundaries: [
        { id: LEFT_BOUNDARY_ID, x },
        { id: RIGHT_BOUNDARY_ID, x: x + width },
      ],
      extras: [],
    },
  }
}

/** 校验并修正已存的新版层级结构；结构不对时返回 null（走清空重建） */
function normalizeLayout(raw: unknown): LevelLayout | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<LevelLayout>
  if (!Array.isArray(value.bands) || value.bands.length === 0) return null
  if (!Array.isArray(value.boundaries)) return null
  const width =
    typeof value.width === 'number' && Number.isFinite(value.width) && value.width > 0
      ? value.width
      : DEFAULT_LAYOUT_WIDTH
  const x = typeof value.x === 'number' && Number.isFinite(value.x) ? value.x : 0
  const y = typeof value.y === 'number' && Number.isFinite(value.y) ? value.y : 0

  const bounds = new Map<string, KgBoundary>()
  bounds.set(LEFT_BOUNDARY_ID, { id: LEFT_BOUNDARY_ID, x })
  bounds.set(RIGHT_BOUNDARY_ID, { id: RIGHT_BOUNDARY_ID, x: x + width })
  for (const boundary of value.boundaries) {
    if (!boundary || typeof boundary.id !== 'string' || typeof boundary.x !== 'number') continue
    if (!Number.isFinite(boundary.x)) continue
    if (boundary.id === LEFT_BOUNDARY_ID || boundary.id === RIGHT_BOUNDARY_ID) continue
    bounds.set(boundary.id, { id: boundary.id, x: boundary.x })
  }

  const bands: KgBand[] = []
  const bandIds = new Set<string>()
  for (const rawBand of value.bands) {
    if (!rawBand || typeof rawBand.id !== 'string' || bandIds.has(rawBand.id)) continue
    bandIds.add(rawBand.id)
    const height =
      typeof rawBand.height === 'number' && Number.isFinite(rawBand.height)
        ? Math.max(MIN_BAND_HEIGHT, rawBand.height)
        : DEFAULT_BAND_HEIGHT
    const chain = Array.isArray(rawBand.boundaryIds)
      ? rawBand.boundaryIds.filter((id): id is string => typeof id === 'string' && bounds.has(id))
      : []
    bands.push({
      id: rawBand.id,
      name: typeof rawBand.name === 'string' && rawBand.name ? rawBand.name : '层级',
      height,
      boundaryIds: chain,
    })
  }
  if (bands.length === 0) return null

  const extras: KgExtra[] = []
  for (const rawExtra of value.extras ?? []) {
    if (!rawExtra || typeof rawExtra.id !== 'string') continue
    const idList = Array.isArray(rawExtra.bandIds)
      ? rawExtra.bandIds.filter((id): id is string => typeof id === 'string' && bandIds.has(id))
      : []
    if (idList.length === 0) continue
    const indices = [...new Set(idList.map((id) => bands.findIndex((b) => b.id === id)))]
      .filter((i) => i >= 0)
      .sort((a, b) => a - b)
    if (indices.length === 0 || indices.some((v, i) => i > 0 && v !== indices[i - 1] + 1)) continue
    const left = rawExtra.leftBoundaryId
    const right = rawExtra.rightBoundaryId
    if (typeof left !== 'string' || typeof right !== 'string') continue
    // 新版二级块只由两条普通切口夹出来；旧版用左右外框当边的额外层级直接丢弃（不迁移）
    if (left === LEFT_BOUNDARY_ID || right === RIGHT_BOUNDARY_ID) continue
    const lb = bounds.get(left)
    const rb = bounds.get(right)
    if (!lb || !rb || rb.x <= lb.x) continue
    extras.push({
      id: rawExtra.id,
      name: typeof rawExtra.name === 'string' && rawExtra.name ? rawExtra.name : '额外层级',
      bandIds: indices.map((i) => bands[i].id),
      leftBoundaryId: left,
      rightBoundaryId: right,
    })
    for (const index of indices) {
      const band = bands[index]
      if (!band.boundaryIds.includes(left)) band.boundaryIds.push(left)
      if (!band.boundaryIds.includes(right)) band.boundaryIds.push(right)
    }
  }

  for (const band of bands) {
    const set = new Set(band.boundaryIds)
    set.add(LEFT_BOUNDARY_ID)
    set.add(RIGHT_BOUNDARY_ID)
    band.boundaryIds = [...set].sort(
      (a, b) => (bounds.get(a)?.x ?? 0) - (bounds.get(b)?.x ?? 0),
    )
  }

  return { x, y, width, bands, boundaries: [...bounds.values()], extras }
}

/** 兼容旧数据：旧层级清空重建，正文从 TipTap JSON 迁移 */
export function normalizeBoard(stored: StoredBoard): Board {
  const board = stored as Board
  const nodes = (board.nodes ?? []).map((node) => {
    const body = typeof node.body === 'string' ? node.body : legacyBodyToHtml(node.body)
    return body === node.body ? node : { ...node, body }
  })
  const normalized = normalizeLayout((stored as { layout?: unknown }).layout)
  let layout: LevelLayout
  let forcedBandId: string | null = null
  if (normalized) {
    layout = normalized
  } else {
    const rebuilt = rebuildLayout(nodes)
    layout = rebuilt.layout
    forcedBandId = rebuilt.bandId
  }
  const nextNodes = forcedBandId
    ? nodes.map((node) => ({ ...node, levelId: forcedBandId }))
    : nodes
  const { levels: _legacyLevels, ...rest } = stored as StoredBoard
  return { ...(rest as Omit<Board, 'layout'>), layout, nodes: nextNodes }
}

