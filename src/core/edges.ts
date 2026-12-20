import type { Board, EdgeEndpoint, KgEdge, KgNode } from '../types/board'
import { getAnchorClientRects } from './richText'
import {
  arrowHead,
  boundaryFrom,
  boundaryPoint,
  distance,
  nodeCenter,
  rectCenter,
  rectEdgePoint,
  rectsUnion,
  type Pt,
  type Rect,
} from './geometry'

export interface EdgeGeometry {
  edge: KgEdge
  a: Pt
  b: Pt
  linePath: string
  /** 文字锚点到形状边界的内部线段（低透明度绘制） */
  insidePath?: string
  arrowAtA?: string
  arrowAtB?: string
  /** 文字锚点端点的箭头也落在形状内部 */
  insideArrowAtA?: string
  insideArrowAtB?: string
  mid: Pt
  /** 文字锚点找不到（文字被修改/删除） */
  brokenFrom: boolean
  brokenTo: boolean
}

interface EndpointInfo {
  node: KgNode
  /** null：连的是框本身；空数组：锚点失效 */
  rects: Rect[] | null
}

function endpointInfo(
  board: Board,
  ep: EdgeEndpoint,
  toWorld: (r: DOMRect) => Rect,
): EndpointInfo | null {
  const node = board.nodes.find((n) => n.id === ep.nodeId)
  if (!node) return null
  if (!ep.anchorId) return { node, rects: null }
  const rects = getAnchorClientRects(ep.anchorId).map(toWorld)
  return { node, rects }
}

function nearest(rects: Rect[], target: Pt): Rect {
  let best = rects[0]
  let bestD = Infinity
  for (const r of rects) {
    const d = distance(rectCenter(r), target)
    if (d < bestD) {
      bestD = d
      best = r
    }
  }
  return best
}

export function computeEdgeGeometry(
  board: Board,
  edge: KgEdge,
  toWorld: (r: DOMRect) => Rect,
): EdgeGeometry | null {
  const from = endpointInfo(board, edge.from, toWorld)
  const to = endpointInfo(board, edge.to, toWorld)
  if (!from || !to) return null

  const brokenFrom = from.rects !== null && from.rects.length === 0
  const brokenTo = to.rects !== null && to.rects.length === 0

  const refFrom = from.rects?.length ? rectCenter(rectsUnion(from.rects)) : nodeCenter(from.node)
  const refTo = to.rects?.length ? rectCenter(rectsUnion(to.rects)) : nodeCenter(to.node)

  const rectFrom = from.rects?.length ? nearest(from.rects, refTo) : null
  const rectTo = to.rects?.length ? nearest(to.rects, refFrom) : null

  const a = rectFrom ? rectEdgePoint(rectFrom, refTo) : boundaryPoint(from.node, refTo)
  const b = rectTo ? rectEdgePoint(rectTo, a) : boundaryPoint(to.node, a)

  const fromAnchored = from.rects !== null && from.rects.length > 0
  const toAnchored = to.rects !== null && to.rects.length > 0
  const exitA = fromAnchored ? boundaryFrom(from.node, a, b) : a
  const entryB = toAnchored ? boundaryFrom(to.node, b, a) : b

  const headBFrom = toAnchored ? entryB : fromAnchored ? exitA : a
  const headAFrom = fromAnchored ? exitA : toAnchored ? entryB : b
  const headB = edge.kind === 'arrow' || edge.kind === 'double' ? arrowHead(b, headBFrom) : null
  const headA = edge.kind === 'double' ? arrowHead(a, headAFrom) : null

  const start = headA && !fromAnchored ? headA.lineEnd : fromAnchored ? exitA : a
  const end = headB && !toAnchored ? headB.lineEnd : toAnchored ? entryB : b

  const insideParts: string[] = []
  if (fromAnchored) insideParts.push(`M ${a.x} ${a.y} L ${exitA.x} ${exitA.y}`)
  if (toAnchored) insideParts.push(`M ${b.x} ${b.y} L ${entryB.x} ${entryB.y}`)

  return {
    edge,
    a,
    b,
    linePath: `M ${start.x} ${start.y} L ${end.x} ${end.y}`,
    insidePath: insideParts.length ? insideParts.join(' ') : undefined,
    arrowAtA: fromAnchored ? undefined : headA?.path,
    arrowAtB: toAnchored ? undefined : headB?.path,
    insideArrowAtA: fromAnchored ? headA?.path : undefined,
    insideArrowAtB: toAnchored ? headB?.path : undefined,
    mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
    brokenFrom,
    brokenTo,
  }
}

/** 命中测试用：端点是否有效（节点存在，且文字锚点还在） */
export function isEndpointAlive(board: Board, ep: EdgeEndpoint): boolean {
  const node = board.nodes.find((n) => n.id === ep.nodeId)
  if (!node) return false
  if (!ep.anchorId) return true
  return getAnchorClientRects(ep.anchorId).length > 0
}
