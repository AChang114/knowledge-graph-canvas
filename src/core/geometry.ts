import type { KgNode, NodeShape } from '../types/board'

export interface Pt {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export function nodeCenter(n: KgNode): Pt {
  return { x: n.x + n.w / 2, y: n.y + n.h / 2 }
}

/** 平行四边形的倾斜量（px） */
export function skewOf(w: number, h: number): number {
  return Math.min(h * 0.3, w * 0.22)
}

export function parallelogramPoints(n: KgNode): Pt[] {
  const s = skewOf(n.w, n.h)
  return [
    { x: n.x + s, y: n.y },
    { x: n.x + n.w, y: n.y },
    { x: n.x + n.w - s, y: n.y + n.h },
    { x: n.x, y: n.y + n.h },
  ]
}

/** SVG path：三种形状的轮廓（以节点自身盒子为坐标系） */
export function shapePath(shape: NodeShape, w: number, h: number, radius = 12): string {
  if (shape === 'ellipse') {
    const rx = w / 2
    const ry = h / 2
    return `M ${rx} 0 A ${rx} ${ry} 0 1 1 ${rx} ${h} A ${rx} ${ry} 0 1 1 ${rx} 0 Z`
  }
  if (shape === 'parallelogram') {
    const s = skewOf(w, h)
    return `M ${s} 0 L ${w} 0 L ${w - s} ${h} L 0 ${h} Z`
  }
  const r = Math.min(radius, w / 2, h / 2)
  return `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`
}

function segHit(p1: Pt, p2: Pt, p3: Pt, p4: Pt): { t: number; point: Pt } | null {
  const d1x = p2.x - p1.x
  const d1y = p2.y - p1.y
  const d2x = p4.x - p3.x
  const d2y = p4.y - p3.y
  const denom = d1x * d2y - d1y * d2x
  if (Math.abs(denom) < 1e-9) return null
  const t = ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / denom
  const u = ((p3.x - p1.x) * d1y - (p3.y - p1.y) * d1x) / denom
  if (t < 0 || t > 1 || u < 0 || u > 1) return null
  return { t, point: { x: p1.x + d1x * t, y: p1.y + d1y * t } }
}

function rayPolygon(c: Pt, toward: Pt, poly: Pt[]): Pt {
  const far = { x: c.x + (toward.x - c.x) * 4, y: c.y + (toward.y - c.y) * 4 }
  let best: Pt | null = null
  let bestT = Infinity
  for (let i = 0; i < poly.length; i++) {
    const hit = segHit(c, far, poly[i], poly[(i + 1) % poly.length])
    if (hit && hit.t < bestT) {
      bestT = hit.t
      best = hit.point
    }
  }
  return best ?? c
}

/** 从节点中心朝 target 方向，与形状边界相交的点（连线端点） */
export function boundaryPoint(n: KgNode, target: Pt): Pt {
  const c = nodeCenter(n)
  const dx = target.x - c.x
  const dy = target.y - c.y
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return c
  if (n.shape === 'ellipse') {
    const rx = n.w / 2
    const ry = n.h / 2
    const t = 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2)
    return { x: c.x + dx * t, y: c.y + dy * t }
  }
  if (n.shape === 'parallelogram') return rayPolygon(c, target, parallelogramPoints(n))
  const tx = dx !== 0 ? n.w / 2 / Math.abs(dx) : Infinity
  const ty = dy !== 0 ? n.h / 2 / Math.abs(dy) : Infinity
  const t = Math.min(tx, ty)
  return { x: c.x + dx * t, y: c.y + dy * t }
}

/** 节点四条边的中点（连线手柄位置） */
export function nodeHandles(n: KgNode): Pt[] {
  const c = nodeCenter(n)
  return [
    { x: c.x, y: n.y },
    { x: n.x + n.w, y: c.y },
    { x: c.x, y: n.y + n.h },
    { x: n.x, y: c.y },
  ]
}

export function rectCenter(r: Rect): Pt {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 }
}

export function rectsUnion(rects: Rect[]): Rect {
  const x1 = Math.min(...rects.map((r) => r.x))
  const y1 = Math.min(...rects.map((r) => r.y))
  const x2 = Math.max(...rects.map((r) => r.x + r.w))
  const y2 = Math.max(...rects.map((r) => r.y + r.h))
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

/** 文字矩形上朝向目标的一点（留一点间隙，避免线压住文字） */
export function rectEdgePoint(r: Rect, target: Pt, gap = 4): Pt {
  const c = rectCenter(r)
  const dx = target.x - c.x
  const dy = target.y - c.y
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return c
  const tx = dx !== 0 ? r.w / 2 / Math.abs(dx) : Infinity
  const ty = dy !== 0 ? r.h / 2 / Math.abs(dy) : Infinity
  const t = Math.min(tx, ty)
  const len = Math.hypot(dx, dy) || 1
  return { x: c.x + dx * t + (dx / len) * gap, y: c.y + dy * t + (dy / len) * gap }
}

export function distance(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function nodesBBox(nodes: KgNode[]): Rect | null {
  if (nodes.length === 0) return null
  return rectsUnion(nodes.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h })))
}

export interface ArrowHead {
  /** 三角形路径 */
  path: string
  /** 线段应当收在这里，避免从箭头尖端穿出 */
  lineEnd: Pt
}

export function arrowHead(tip: Pt, from: Pt, size = 11): ArrowHead {
  const dx = from.x - tip.x
  const dy = from.y - tip.y
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const bx = tip.x + ux * size
  const by = tip.y + uy * size
  const px = -uy * size * 0.42
  const py = ux * size * 0.42
  return {
    path: `M ${tip.x} ${tip.y} L ${bx + px} ${by + py} L ${bx - px} ${by - py} Z`,
    lineEnd: { x: tip.x + ux * size * 0.85, y: tip.y + uy * size * 0.85 },
  }
}

/** 从形状内部一点沿 toward 方向射出，与形状边界的交点（文字锚点连线用） */
export function boundaryFrom(node: KgNode, from: Pt, toward: Pt): Pt {
  const dx = toward.x - from.x
  const dy = toward.y - from.y
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return from

  if (node.shape === 'ellipse') {
    const cx = node.x + node.w / 2
    const cy = node.y + node.h / 2
    const rx = node.w / 2
    const ry = node.h / 2
    const fx = (from.x - cx) / rx
    const fy = (from.y - cy) / ry
    const ddx = dx / rx
    const ddy = dy / ry
    const a = ddx * ddx + ddy * ddy
    const b = 2 * (fx * ddx + fy * ddy)
    const c = fx * fx + fy * fy - 1
    const disc = b * b - 4 * a * c
    if (a < 1e-9 || disc < 0) return toward
    const t = Math.min(1, Math.max(0, (-b + Math.sqrt(disc)) / (2 * a)))
    return { x: from.x + dx * t, y: from.y + dy * t }
  }

  if (node.shape === 'parallelogram') return rayPolygon(from, toward, parallelogramPoints(node))

  let t = 1
  if (dx > 0) t = Math.min(t, (node.x + node.w - from.x) / dx)
  else if (dx < 0) t = Math.min(t, (node.x - from.x) / dx)
  if (dy > 0) t = Math.min(t, (node.y + node.h - from.y) / dy)
  else if (dy < 0) t = Math.min(t, (node.y - from.y) / dy)
  return { x: from.x + dx * Math.max(0, t), y: from.y + dy * Math.max(0, t) }
}

export function shapeInsets(shape: NodeShape, w: number, h: number) {
  if (shape === 'ellipse') {
    // 内接矩形需满足 (w'/w)² + (h'/h)² ≤ 1，取 a=0.6、b=0.82
    const ix = Math.round(w * 0.2)
    const iy = Math.round(Math.max(8, h * 0.09))
    return { left: ix, right: ix, top: iy, bottom: iy }
  }
  if (shape === 'parallelogram') {
    const s = Math.round(skewOf(w, h))
    return { left: s + 18, right: s + 18, top: 10, bottom: 12 }
  }
  return { left: 14, right: 14, top: 10, bottom: 12 }
}
