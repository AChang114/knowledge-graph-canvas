import {
  DEFAULT_BAND_HEIGHT,
  LEFT_BOUNDARY_ID,
  LEVEL_PADDING,
  MIN_BAND_HEIGHT,
  MIN_EXTRA_WIDTH,
  RIGHT_BOUNDARY_ID,
  cryptoId,
  type KgBand,
  type KgExtra,
  type KgNode,
  type LayoutRect,
  type LevelLayout,
} from '../types/board'

const PAD = LEVEL_PADDING
/** 带背景在数据范围外额外画出的余量，让平移时看不到“蛋糕边” */
export const BAND_RENDER_MARGIN = 4000
/** 软边界自动延伸时预留的空白 */
const EXTENT_MARGIN = 800

export interface ExtraInfo {
  id: string
  name: string
  type: 'extra'
  rect: LayoutRect
  /** 覆盖的基础带序号范围 */
  from: number
  to: number
  bandIds: string[]
  leftBoundaryId: string
  rightBoundaryId: string
}

export interface BandInfo {
  id: string
  name: string
  type: 'band'
  index: number
  rect: LayoutRect
  boundaryIds: string[]
  /** 覆盖这条带的额外层级，按 x 排序 */
  extras: ExtraInfo[]
}

export type LevelInfo = BandInfo | ExtraInfo

export interface RegionInfo {
  type: 'band' | 'extra'
  id: string
  bandId: string
  bandIds: string[]
  rect: LayoutRect
  leftBoundaryId: string | null
  rightBoundaryId: string | null
}

export interface PlacementResult {
  layout: LevelLayout
  x: number
  y: number
  levelId: string | null
  expanded: boolean
  fallback: boolean
}

export interface CutCheck {
  x: number
  valid: boolean
  reason?: string
}

export interface CutRangeCheck {
  x1: number
  x2: number
  valid: boolean
  reason?: string
}

export interface CutResult {
  layout: LevelLayout
  boundaryId: string
}

export interface CutWidthInfo {
  bandId: string
  bandName: string
  left: number
  right: number
}

export function layoutHeight(layout: LevelLayout): number {
  return layout.bands.reduce((sum, band) => sum + band.height, 0)
}

/** 渲染范围：比数据范围左右各多出一大截，平移时看不到边界 */
export function renderRange(layout: LevelLayout): { left: number; right: number } {
  return {
    left: layout.x - BAND_RENDER_MARGIN,
    right: layout.x + layout.width + BAND_RENDER_MARGIN,
  }
}

export function boundaryX(layout: LevelLayout, id: string): number {
  return layout.boundaries.find((b) => b.id === id)?.x ?? layout.x
}

function boundaryXOf(layout: LevelLayout, id: string): number {
  return boundaryX(layout, id)
}

function bandTop(layout: LevelLayout, index: number): number {
  let top = layout.y
  for (let i = 0; i < index; i++) top += layout.bands[i]?.height ?? 0
  return top
}

function sortedBoundaryIds(layout: LevelLayout, band: KgBand): string[] {
  return [...new Set(band.boundaryIds)].sort(
    (a, b) => boundaryX(layout, a) - boundaryX(layout, b),
  )
}

function sortAllChains(layout: LevelLayout): void {
  for (const band of layout.bands) {
    band.boundaryIds = sortedBoundaryIds(layout, band)
  }
}

function addBoundaryToBand(layout: LevelLayout, bandId: string, boundaryId: string): void {
  const band = layout.bands.find((item) => item.id === bandId)
  if (!band) return
  if (!band.boundaryIds.includes(boundaryId)) band.boundaryIds.push(boundaryId)
  band.boundaryIds = sortedBoundaryIds(layout, band)
}

function setBoundaryX(layout: LevelLayout, boundaryId: string, x: number): void {
  const boundary = layout.boundaries.find((item) => item.id === boundaryId)
  if (boundary) boundary.x = x
}

function inRect(rect: LayoutRect, x: number, y: number, w = 0, h = 0): boolean {
  return x >= rect.x && y >= rect.y && x + w <= rect.x + rect.width && y + h <= rect.y + rect.height
}

function nodesInRect(nodes: KgNode[], rect: LayoutRect): KgNode[] {
  return nodes.filter((node) => inRect(rect, node.x + node.w / 2, node.y + node.h / 2))
}

/** 找某条带里覆盖 [leftId, rightId] 这个区间的有限块 */
function findCoveringExtra(
  layout: LevelLayout,
  bandId: string,
  leftId: string,
  rightId: string,
): KgExtra | null {
  return (
    layout.extras.find(
      (extra) =>
        extra.bandIds.includes(bandId) &&
        extra.leftBoundaryId === leftId &&
        extra.rightBoundaryId === rightId,
    ) ?? null
  )
}

function isFiniteInterval(
  layout: LevelLayout,
  bandId: string,
  leftId: string,
  rightId: string,
): boolean {
  return Boolean(findCoveringExtra(layout, bandId, leftId, rightId))
}

export function extraInfo(layout: LevelLayout, extra: KgExtra): ExtraInfo {
  const indices = extra.bandIds
    .map((id) => layout.bands.findIndex((b) => b.id === id))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)
  const from = indices[0] ?? 0
  const to = indices[indices.length - 1] ?? from
  let top = layout.y
  for (let i = 0; i < from; i++) top += layout.bands[i]?.height ?? 0
  let height = 0
  for (let i = from; i <= to; i++) height += layout.bands[i]?.height ?? 0
  const x = boundaryX(layout, extra.leftBoundaryId)
  const right = boundaryX(layout, extra.rightBoundaryId)
  return {
    id: extra.id,
    name: extra.name,
    type: 'extra',
    rect: { x, y: top, width: Math.max(0, right - x), height },
    from,
    to,
    bandIds: indices.map((i) => layout.bands[i].id),
    leftBoundaryId: extra.leftBoundaryId,
    rightBoundaryId: extra.rightBoundaryId,
  }
}

export function layoutExtras(layout: LevelLayout): ExtraInfo[] {
  return layout.extras.map((extra) => extraInfo(layout, extra))
}

export function bandInfos(layout: LevelLayout): BandInfo[] {
  let y = layout.y
  return layout.bands.map((band, index) => {
    const rect = { x: layout.x, y, width: layout.width, height: band.height }
    y += band.height
    const extras = layout.extras
      .filter((extra) => extra.bandIds.includes(band.id))
      .map((extra) => extraInfo(layout, extra))
      .sort((a, b) => a.rect.x - b.rect.x)
    return {
      id: band.id,
      name: band.name,
      type: 'band',
      index,
      rect,
      boundaryIds: sortedBoundaryIds(layout, band),
      extras,
    }
  })
}

/** 额外层级在前、基础带在后：判定归属时优先命中额外层级 */
export function layoutLevels(layout: LevelLayout): LevelInfo[] {
  return [...layoutExtras(layout), ...bandInfos(layout)]
}

export function findExtra(layout: LevelLayout, id: string): ExtraInfo | null {
  return layoutExtras(layout).find((extra) => extra.id === id) ?? null
}

export function findBand(layout: LevelLayout, id: string): BandInfo | null {
  return bandInfos(layout).find((band) => band.id === id) ?? null
}

export function levelAtPoint(levels: LevelInfo[], x: number, y: number): LevelInfo | null {
  for (const level of levels) {
    if (inRect(level.rect, x, y)) return level
  }
  return null
}

export function levelContaining(
  levels: LevelInfo[],
  x: number,
  y: number,
  w: number,
  h: number,
): LevelInfo | null {
  for (const level of levels) {
    if (inRect(level.rect, x, y, w, h)) return level
  }
  return null
}

/** 找 (x, y) 所在的最小区域：有限块、或带里的某一段剩余段 */
export function regionAtPoint(layout: LevelLayout, x: number, y: number): RegionInfo | null {
  if (y < layout.y || y > layout.y + layoutHeight(layout)) return null
  const index = bandIndexAtY(layout, y)
  const band = layout.bands[index]
  if (!band) return null
  const top = bandTop(layout, index)
  const chain = sortedBoundaryIds(layout, band)
  if (chain.length === 0) return null

  let leftId = chain[0]
  let rightId = chain[chain.length - 1]
  if (x <= boundaryX(layout, chain[0])) {
    leftId = chain[0]
    rightId = chain[1] ?? chain[0]
  } else if (x >= boundaryX(layout, chain[chain.length - 1])) {
    leftId = chain[chain.length - 2] ?? chain[0]
    rightId = chain[chain.length - 1]
  } else {
    for (let i = 0; i < chain.length - 1; i++) {
      const a = boundaryX(layout, chain[i])
      const b = boundaryX(layout, chain[i + 1])
      if (x >= a && x <= b) {
        leftId = chain[i]
        rightId = chain[i + 1]
        break
      }
    }
  }

  const leftX = boundaryX(layout, leftId)
  const rightX = boundaryX(layout, rightId)
  const extra = findCoveringExtra(layout, band.id, leftId, rightId)
  if (extra) {
    const info = extraInfo(layout, extra)
    return {
      type: 'extra',
      id: extra.id,
      bandId: band.id,
      bandIds: info.bandIds,
      rect: info.rect,
      leftBoundaryId: leftId,
      rightBoundaryId: rightId,
    }
  }
  return {
    type: 'band',
    id: band.id,
    bandId: band.id,
    bandIds: [band.id],
    rect: { x: leftX, y: top, width: Math.max(0, rightX - leftX), height: band.height },
    leftBoundaryId: leftId === LEFT_BOUNDARY_ID ? null : leftId,
    rightBoundaryId: rightId === RIGHT_BOUNDARY_ID ? null : rightId,
  }
}

/** 框当前所在的最小区域（按中心点） */
export function nodeRegion(
  layout: LevelLayout,
  node: Pick<KgNode, 'x' | 'y' | 'w' | 'h'>,
): RegionInfo | null {
  return regionAtPoint(layout, node.x + node.w / 2, node.y + node.h / 2)
}

/** 框拖动 / 缩放允许的边界：区域向内收安全距离 */
export function nodeDragLimits(
  layout: LevelLayout,
  node: Pick<KgNode, 'x' | 'y' | 'w' | 'h'>,
): { minX: number; maxX: number; minY: number; maxY: number } | null {
  const region = nodeRegion(layout, node)
  if (!region) return null
  // 靠软边界的一侧是开放的：拖动时可以先超出数据范围，松手再自动延伸
  let minX = region.leftBoundaryId
    ? region.rect.x + PAD
    : Number.NEGATIVE_INFINITY
  let maxX = region.rightBoundaryId
    ? region.rect.x + region.rect.width - node.w - PAD
    : Number.POSITIVE_INFINITY
  let minY = region.rect.y + PAD
  let maxY = region.rect.y + region.rect.height - node.h - PAD
  if (maxX < minX) {
    minX = node.x
    maxX = node.x
  }
  if (maxY < minY) {
    minY = node.y
    maxY = node.y
  }
  return { minX, maxX, minY, maxY }
}

function overlapArea(a: LayoutRect, b: LayoutRect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

function insideWithPad(rect: LayoutRect, x: number, y: number, w: number, h: number): boolean {
  return (
    x >= rect.x + PAD &&
    y >= rect.y + PAD &&
    x + w <= rect.x + rect.width - PAD &&
    y + h <= rect.y + rect.height - PAD
  )
}

/**
 * 归属：
 * 1. 完整落进有限块且四周都 ≥16px → 有限块；
 * 2. 完整落进基础带且四周都 ≥16px → 基础带；
 * 3. 骑线时按重叠面积大的那一侧归属（块优先于带）。
 */
export function resolveNodeLevel(
  layout: LevelLayout,
  x: number,
  y: number,
  w: number,
  h: number,
  preferred?: string | null,
): string | null {
  const extras = layoutExtras(layout)
  const bands = bandInfos(layout)

  if (preferred) {
    const extra = extras.find((item) => item.id === preferred)
    if (extra && insideWithPad(extra.rect, x, y, w, h)) return extra.id
  }
  let contained: { id: string; area: number } | null = null
  for (const extra of extras) {
    if (!insideWithPad(extra.rect, x, y, w, h)) continue
    const area = extra.rect.width * extra.rect.height
    if (!contained || area < contained.area) {
      contained = { id: extra.id, area }
    }
  }
  if (contained) return contained.id

  // 只有完整落在“带里的剩余段”才直接归带；跨切口时交给下面的面积归属
  const centerRegion = regionAtPoint(layout, x + w / 2, y + h / 2)
  if (centerRegion && centerRegion.type === 'band') {
    if (insideWithPad(centerRegion.rect, x, y, w, h)) return centerRegion.id
  }

  const box = { x, y, width: w, height: h }
  const extraAreas = new Map<string, number>()
  let best: { id: string; area: number } | null = null
  for (const extra of extras) {
    const area = overlapArea(extra.rect, box)
    extraAreas.set(extra.id, area)
    if (area > 0 && (!best || area > best.area)) best = { id: extra.id, area }
  }
  for (const band of bands) {
    let covered = 0
    for (const extra of extras) {
      if (extra.bandIds.includes(band.id)) {
        covered += extraAreas.get(extra.id) ?? 0
      }
    }
    const tail = Math.max(0, overlapArea(band.rect, box) - covered)
    if (tail > 0 && (!best || tail > best.area)) best = { id: band.id, area: tail }
  }
  if (best) return best.id
  return levelAtPoint(layoutLevels(layout), x + w / 2, y + h / 2)?.id ?? null
}

/** 拖框靠近层级边界时先停 16px；指针继续拖超过这个像素才放行 */
const BOUNDARY_CROSS_PX = 32

export function snapNodeToLevelBoundary(
  layout: LevelLayout,
  box: { x: number; y: number; w: number; h: number },
  dx: number,
  dy: number,
): { dx: number; dy: number } {
  let nextDx = dx
  let nextDy = dy
  const right = box.x + box.w
  const bottom = box.y + box.h

  // 只取框当前纵向范围覆盖到的带里的切口，避免被其它带的切口误挡
  const cutXs = new Set<number>()
  for (const band of bandInfos(layout)) {
    if (band.rect.y + band.rect.height <= box.y || band.rect.y >= bottom) continue
    for (const id of band.boundaryIds) {
      if (id === LEFT_BOUNDARY_ID || id === RIGHT_BOUNDARY_ID) continue
      cutXs.add(boundaryX(layout, id))
    }
  }

  if (dx > 0) {
    let nearest = Number.POSITIVE_INFINITY
    for (const x of cutXs) {
      if (right > x + 0.5) continue
      const sticky = x - PAD - right
      const overshoot = dx - sticky
      if (sticky >= 0 && overshoot >= 0 && overshoot < BOUNDARY_CROSS_PX && x < nearest) {
        nearest = x
        nextDx = sticky
      }
    }
  } else if (dx < 0) {
    let nearest = Number.NEGATIVE_INFINITY
    for (const x of cutXs) {
      if (box.x < x - 0.5) continue
      const sticky = x + PAD - box.x
      const overshoot = sticky - dx
      if (sticky <= 0 && overshoot >= 0 && overshoot < BOUNDARY_CROSS_PX && x > nearest) {
        nearest = x
        nextDx = sticky
      }
    }
  }

  // 带线：跨带块盖住的带线不参与吸附
  const centerX = box.x + box.w / 2
  const covering = layoutExtras(layout).find(
    (extra) =>
      extra.bandIds.length > 1 &&
      centerX >= extra.rect.x &&
      centerX <= extra.rect.x + extra.rect.width,
  )
  const skipped = new Set<number>()
  let top = layout.y
  for (let i = 0; i < layout.bands.length - 1; i++) {
    top += layout.bands[i].height
    if (
      covering &&
      covering.bandIds.includes(layout.bands[i].id) &&
      covering.bandIds.includes(layout.bands[i + 1].id)
    ) {
      skipped.add(top)
    }
  }

  const lines: number[] = []
  top = layout.y
  for (let i = 0; i < layout.bands.length - 1; i++) {
    top += layout.bands[i].height
    if (!skipped.has(top)) lines.push(top)
  }
  if (dy > 0) {
    let nearest = Number.POSITIVE_INFINITY
    for (const line of lines) {
      if (bottom > line + 0.5) continue
      const sticky = line - PAD - bottom
      const overshoot = dy - sticky
      if (sticky >= 0 && overshoot >= 0 && overshoot < BOUNDARY_CROSS_PX && line < nearest) {
        nearest = line
        nextDy = sticky
      }
    }
  } else if (dy < 0) {
    let nearest = Number.NEGATIVE_INFINITY
    for (const line of lines) {
      if (box.y < line - 0.5) continue
      const sticky = line + PAD - box.y
      const overshoot = sticky - dy
      if (sticky <= 0 && overshoot >= 0 && overshoot < BOUNDARY_CROSS_PX && line > nearest) {
        nearest = line
        nextDy = sticky
      }
    }
  }

  return { dx: nextDx, dy: nextDy }
}

/** 拖动时与其它框保持 16px：返回被其它框限制后的位置范围 */
export function nodeBoxLimits(
  nodes: KgNode[],
  movingIds: Set<string>,
  node: Pick<KgNode, 'x' | 'y' | 'w' | 'h'>,
  proposedX: number,
  proposedY: number,
): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Number.NEGATIVE_INFINITY
  let maxX = Number.POSITIVE_INFINITY
  let minY = Number.NEGATIVE_INFINITY
  let maxY = Number.POSITIVE_INFINITY
  const cx = proposedX + node.w / 2
  const cy = proposedY + node.h / 2

  for (const other of nodes) {
    if (movingIds.has(other.id)) continue
    const overlapsY = proposedY + node.h > other.y && proposedY < other.y + other.h
    if (overlapsY) {
      if (cx < other.x + other.w / 2) {
        maxX = Math.min(maxX, other.x - PAD - node.w)
      } else {
        minX = Math.max(minX, other.x + other.w + PAD)
      }
    }
    const overlapsX = proposedX + node.w > other.x && proposedX < other.x + other.w
    if (overlapsX) {
      if (cy < other.y + other.h / 2) {
        maxY = Math.min(maxY, other.y - PAD - node.h)
      } else {
        minY = Math.max(minY, other.y + other.h + PAD)
      }
    }
  }
  return { minX, maxX, minY, maxY }
}

export function resolveAllNodes(layout: LevelLayout, nodes: KgNode[]): KgNode[] {
  return nodes.map((node) => {
    const levelId = resolveNodeLevel(layout, node.x, node.y, node.w, node.h, node.levelId)
    return levelId === node.levelId ? node : { ...node, levelId }
  })
}

function clampInto(rect: LayoutRect, x: number, y: number, w: number, h: number) {
  const minX = rect.x + PAD
  const maxX = rect.x + rect.width - w - PAD
  const minY = rect.y + PAD
  const maxY = rect.y + rect.height - h - PAD
  return {
    x: Math.round(maxX < minX ? minX : Math.min(maxX, Math.max(minX, x))),
    y: Math.round(maxY < minY ? minY : Math.min(maxY, Math.max(minY, y))),
  }
}

/** 软边界往外长：只改范围和两条端边界，不移动任何框、切口、带 */
export function growExtent(layout: LevelLayout, left: number, right: number): LevelLayout | null {
  const nextLeft = Math.min(layout.x, left)
  const nextRight = Math.max(layout.x + layout.width, right)
  if (nextLeft >= layout.x - 0.5 && nextRight <= layout.x + layout.width + 0.5) return null
  const draft: LevelLayout = {
    ...layout,
    x: nextLeft,
    width: nextRight - nextLeft,
    bands: layout.bands.map((band) => ({ ...band, boundaryIds: [...band.boundaryIds] })),
    boundaries: layout.boundaries.map((boundary) => ({ ...boundary })),
    extras: layout.extras.map((extra) => ({ ...extra, bandIds: [...extra.bandIds] })),
  }
  for (const boundary of draft.boundaries) {
    if (boundary.id === LEFT_BOUNDARY_ID) boundary.x = nextLeft
    if (boundary.id === RIGHT_BOUNDARY_ID) boundary.x = nextRight
  }
  return draft
}

function expandPiece(
  layout: LevelLayout,
  extraId: string,
  neededWidth: number,
  nodes: KgNode[],
): LevelLayout | null {
  const extra = layout.extras.find((item) => item.id === extraId)
  if (!extra) return null
  const info = extraInfo(layout, extra)
  let deficit = neededWidth - info.rect.width
  if (deficit <= 0.5) return layout

  let draft =
    growExtent(
      layout,
      info.rect.x - neededWidth - PAD,
      info.rect.x + info.rect.width + neededWidth + PAD,
    ) ?? structuredClone(layout)

  const rightId = extra.rightBoundaryId
  const rightRange = cutMoveRange(draft, rightId, nodes)
  if (rightRange) {
    const current = boundaryX(draft, rightId)
    const move = Math.min(deficit, Math.max(0, rightRange.max - current))
    if (move > 0) {
      setBoundaryX(draft, rightId, current + move)
      deficit -= move
    }
  }

  if (deficit > 0.5) {
    const leftId = extra.leftBoundaryId
    const leftRange = cutMoveRange(draft, leftId, nodes)
    if (leftRange) {
      const current = boundaryX(draft, leftId)
      const move = Math.min(deficit, Math.max(0, current - leftRange.min))
      if (move > 0) {
        setBoundaryX(draft, leftId, current - move)
        deficit -= move
      }
    }
  }

  if (deficit > 0.5) return null
  sortAllChains(draft)
  return draft
}

/**
 * 新建框：优先放进有限块；块太窄先推切口扩块；扩不动就放到同一条带的剩余段。
 * 默认尺寸恒定，不会因为层级宽度缩窄。
 */
export function placeNodeInLayout(
  layout: LevelLayout,
  nodes: KgNode[],
  x: number,
  y: number,
  w: number,
  h: number,
  preferredLevelId?: string | null,
): PlacementResult {
  // 框落在软边界外时，先把当前范围长出去，保证框落在指针位置而不是被夹回旧边界
  let draft =
    growExtent(layout, x - 200, x + w + 200) ?? structuredClone(layout)
  const preferredBand = preferredLevelId
    ? draft.bands.find((band) => band.id === preferredLevelId)
    : undefined
  const bandIndex = preferredBand
    ? draft.bands.indexOf(preferredBand)
    : bandIndexAtY(draft, y + h / 2)
  const firstBand = draft.bands[bandIndex]
  if (!firstBand) {
    return {
      layout: draft,
      x: Math.round(x),
      y: Math.round(y),
      levelId: null,
      expanded: false,
      fallback: true,
    }
  }
  const top = bandTop(draft, bandIndex)

  const fits = (rect: LayoutRect) => rect.width >= w + PAD * 2 && rect.height >= h + PAD * 2

  let targetExtra: KgExtra | null = null
  if (!preferredBand && preferredLevelId) {
    targetExtra = draft.extras.find((item) => item.id === preferredLevelId) ?? null
  }
  if (!targetExtra && !preferredBand) {
    const region = regionAtPoint(draft, x + w / 2, y + h / 2)
    if (region?.type === 'extra') {
      targetExtra = draft.extras.find((item) => item.id === region.id) ?? null
    }
  }

  if (targetExtra) {
    let info = extraInfo(draft, targetExtra)
    if (fits(info.rect)) {
      const point = clampInto(info.rect, x, y, w, h)
      return {
        layout: draft,
        ...point,
        levelId: targetExtra.id,
        expanded: false,
        fallback: false,
      }
    }
    const expanded = expandPiece(draft, targetExtra.id, w + PAD * 2, nodes)
    if (expanded) {
      draft = expanded
      const next = draft.extras.find((item) => item.id === targetExtra!.id)
      if (next) {
        info = extraInfo(draft, next)
        if (fits(info.rect)) {
          const point = clampInto(info.rect, x, y, w, h)
          return { layout: draft, ...point, levelId: next.id, expanded: true, fallback: false }
        }
      }
    }
  }

  // 放到带上：优先指针所在的剩余段；太窄再找最外面的剩余段
  const band = draft.bands[bandIndex]
  const chain = sortedBoundaryIds(draft, band)
  const cuts = chain.filter((id) => id !== LEFT_BOUNDARY_ID && id !== RIGHT_BOUNDARY_ID)
  let left = draft.x
  let right = draft.x + draft.width
  const interval = intervalAtX(draft, band, x + w / 2)
  if (!interval.extra) {
    const l = boundaryX(draft, interval.leftId)
    const r = boundaryX(draft, interval.rightId)
    if (r - l >= w + PAD * 2) {
      left = l
      right = r
    } else if (cuts.length > 0) {
      const first = boundaryX(draft, cuts[0])
      const last = boundaryX(draft, cuts[cuts.length - 1])
      const cx = x + w / 2
      const leftTail = { left: draft.x, right: first }
      const rightTail = { left: last, right: draft.x + draft.width }
      const leftDist = Math.abs(cx - (leftTail.left + leftTail.right) / 2)
      const rightDist = Math.abs(cx - (rightTail.left + rightTail.right) / 2)
      const tail = leftDist <= rightDist ? leftTail : rightTail
      left = tail.left
      right = tail.right
    }
  } else if (cuts.length > 0) {
    // 指针在有限块里，但块扩不开：退到最近的带外剩余段
    const first = boundaryX(draft, cuts[0])
    const last = boundaryX(draft, cuts[cuts.length - 1])
    const cx = x + w / 2
    const leftTail = { left: draft.x, right: first }
    const rightTail = { left: last, right: draft.x + draft.width }
    const leftDist = Math.abs(cx - (leftTail.left + leftTail.right) / 2)
    const rightDist = Math.abs(cx - (rightTail.left + rightTail.right) / 2)
    const tail = leftDist <= rightDist ? leftTail : rightTail
    left = tail.left
    right = tail.right
  }

  if (right - left < w + PAD * 2) {
    const need = w + PAD * 2 - (right - left) + PAD
    if (left <= draft.x + 0.5) {
      draft = growExtent(draft, draft.x - need, draft.x + draft.width) ?? draft
      left = draft.x
    } else {
      draft = growExtent(draft, draft.x, draft.x + draft.width + need) ?? draft
      right = draft.x + draft.width
    }
  }

  const rect: LayoutRect = {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: band.height,
  }
  const point = clampInto(rect, x, y, w, h)
  return {
    layout: draft,
    ...point,
    levelId: band.id,
    expanded: false,
    fallback: true,
  }
}

/** 框是否完整落在某个有限块或某段剩余段里 */
export function nodePlacementValid(
  layout: LevelLayout,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  const region = regionAtPoint(layout, x + w / 2, y + h / 2)
  return Boolean(region && inRect(region.rect, x, y, w, h))
}

export function fitNodeIntoLevel(
  level: { rect: LayoutRect },
  node: { x: number; y: number; w: number; h: number },
): { x: number; y: number } {
  return clampInto(level.rect, node.x, node.y, node.w, node.h)
}

export function levelIdAtNodeCenter(
  layout: LevelLayout,
  node: Pick<KgNode, 'x' | 'y' | 'w' | 'h'>,
): string | null {
  return levelAtPoint(layoutLevels(layout), node.x + node.w / 2, node.y + node.h / 2)?.id ?? null
}

export function bandIndexAtY(layout: LevelLayout, y: number): number {
  let top = layout.y
  for (let i = 0; i < layout.bands.length; i++) {
    const height = layout.bands[i].height
    if (y < top + height) return i
    top += height
  }
  return Math.max(0, layout.bands.length - 1)
}

export function extrasStartingInBand(layout: LevelLayout, bandId: string): ExtraInfo[] {
  return layoutExtras(layout)
    .filter((extra) => extra.bandIds[0] === bandId)
    .sort((a, b) => a.rect.x - b.rect.x)
}

export interface MergeCandidate {
  id: string
  name: string
  direction: 'up' | 'down'
}

export function mergeCandidates(layout: LevelLayout, extraId: string): MergeCandidate[] {
  const extra = findExtra(layout, extraId)
  if (!extra) return []
  const out: MergeCandidate[] = []
  const all = layoutExtras(layout)
  for (const direction of ['up', 'down'] as const) {
    const index = direction === 'up' ? extra.from - 1 : extra.to + 1
    const band = layout.bands[index]
    if (!band) continue
    for (const other of all) {
      if (other.id === extra.id) continue
      if (!other.bandIds.includes(band.id)) continue
      if (direction === 'up' && other.to !== index) continue
      if (direction === 'down' && other.from !== index) continue
      if (Math.abs(other.rect.x - extra.rect.x) > 0.5) continue
      if (Math.abs(other.rect.width - extra.rect.width) > 0.5) continue
      out.push({ id: other.id, name: other.name, direction })
    }
  }
  return out
}

function nextExtraName(layout: LevelLayout): string {
  const used = new Set(layout.extras.map((extra) => extra.name))
  let n = layout.extras.length + 1
  while (used.has(`次层级 ${n}`) || used.has(`额外层级 ${n}`)) n += 1
  return `次层级 ${n}`
}

/** 在矩形里找一条不切穿形状、两边都够宽的竖切线 */
export function findVerticalCut(
  rect: LayoutRect,
  nodes: KgNode[],
  preferred: number,
): number | null {
  const lo = rect.x + MIN_EXTRA_WIDTH
  const hi = rect.x + rect.width - MIN_EXTRA_WIDTH
  if (lo > hi) return null
  const blocked: [number, number][] = []
  for (const n of nodes) {
    const left = Math.max(lo, n.x - PAD)
    const right = Math.min(hi, n.x + n.w + PAD)
    if (right > left) blocked.push([left, right])
  }
  blocked.sort((a, b) => a[0] - b[0])
  const gaps: [number, number][] = []
  let cursor = lo
  for (const [a, b] of blocked) {
    if (a > cursor) gaps.push([cursor, a])
    cursor = Math.max(cursor, b)
    if (cursor >= hi) break
  }
  if (cursor < hi) gaps.push([cursor, hi])
  if (gaps.length === 0) return null
  const target = Math.min(hi, Math.max(lo, preferred))
  let best = gaps[0][0]
  let distance = Number.POSITIVE_INFINITY
  for (const [a, b] of gaps) {
    const p = Math.min(b, Math.max(a, target))
    if (Math.abs(p - target) < distance) {
      distance = Math.abs(p - target)
      best = p
    }
  }
  return best
}

export function canSplitExtra(layout: LevelLayout, extraId: string, nodes: KgNode[]): boolean {
  const extra = findExtra(layout, extraId)
  if (!extra) return false
  return findVerticalCut(extra.rect, nodesInRect(nodes, extra.rect), extra.rect.x + extra.rect.width / 2) !== null
}

/** 把一条有限块再左右切一刀 */
export function splitExtra(layout: LevelLayout, extraId: string, nodes: KgNode[]): LevelLayout | null {
  const draft = structuredClone(layout)
  const extra = draft.extras.find((item) => item.id === extraId)
  if (!extra) return null
  const info = extraInfo(draft, extra)
  const x = findVerticalCut(info.rect, nodesInRect(nodes, info.rect), info.rect.x + info.rect.width / 2)
  if (x === null) return null
  const splitId = cryptoId()
  draft.boundaries.push({ id: splitId, x })
  const oldRight = extra.rightBoundaryId
  for (const bandId of extra.bandIds) addBoundaryToBand(draft, bandId, splitId)
  extra.rightBoundaryId = splitId
  draft.extras.push({
    id: cryptoId(),
    name: nextExtraName(draft),
    bandIds: [...extra.bandIds],
    leftBoundaryId: splitId,
    rightBoundaryId: oldRight,
  })
  return draft
}

/** 拖基础带之间的水平线：上下两条带此消彼长 */
export function resizeBandBoundary(
  layout: LevelLayout,
  index: number,
  nextY: number,
  nodes: KgNode[],
): LevelLayout | null {
  const draft = structuredClone(layout)
  if (index < 0 || index >= draft.bands.length - 1) return null
  let top = draft.y
  for (let i = 0; i < index; i++) top += draft.bands[i].height
  const upper = draft.bands[index]
  const lower = draft.bands[index + 1]
  const bottom = top + upper.height + lower.height
  let min = top + MIN_BAND_HEIGHT
  let max = bottom - MIN_BAND_HEIGHT
  const upperExtras = new Set(
    draft.extras
      .filter((extra) => extra.bandIds.includes(upper.id) && !extra.bandIds.includes(lower.id))
      .map((extra) => extra.id),
  )
  const lowerExtras = new Set(
    draft.extras
      .filter((extra) => extra.bandIds.includes(lower.id) && !extra.bandIds.includes(upper.id))
      .map((extra) => extra.id),
  )
  // 跨带块盖住的那段带线不画，里面的框也就不参与阻挡
  const spanningExtras = new Set(
    draft.extras
      .filter((extra) => extra.bandIds.includes(upper.id) && extra.bandIds.includes(lower.id))
      .map((extra) => extra.id),
  )
  for (const node of nodes) {
    if (node.levelId && spanningExtras.has(node.levelId)) continue
    const upperSide =
      node.levelId === upper.id || Boolean(node.levelId && upperExtras.has(node.levelId))
    const lowerSide =
      node.levelId === lower.id || Boolean(node.levelId && lowerExtras.has(node.levelId))
    const cy = node.y + node.h / 2
    const classified = upperSide || lowerSide
    const byCenterUpper = !classified && cy < top + upper.height
    if (upperSide || byCenterUpper) min = Math.max(min, node.y + node.h + PAD)
    if (lowerSide || (!classified && !byCenterUpper)) max = Math.min(max, node.y - PAD)
    // 跨在带线上的框：两边都挡，线只能停，不能穿过
    if (node.y < top + upper.height && node.y + node.h > top + upper.height) {
      min = Math.max(min, node.y + node.h + PAD)
      max = Math.min(max, node.y - PAD)
    }
  }
  // 被两侧的框夹死：线不动，交给界面提示
  if (min > max) return null
  const boundary = Math.min(max, Math.max(min, nextY))
  if (Math.abs(boundary - (top + upper.height)) < 0.5) return null
  upper.height = Math.max(MIN_BAND_HEIGHT, boundary - top)
  lower.height = Math.max(MIN_BAND_HEIGHT, bottom - boundary)
  return draft
}

/** 拖最上面那条横线：只改第一条带的高度，下面的带不动 */
export function resizeTopBoundary(
  layout: LevelLayout,
  nextY: number,
  nodes: KgNode[],
): LevelLayout | null {
  const first = layout.bands[0]
  if (!first) return null
  const bottom = layout.y + first.height
  let maxY = bottom - MIN_BAND_HEIGHT
  const upperIds = new Set<string>([first.id])
  for (const extra of layout.extras) {
    if (extra.bandIds.includes(first.id)) upperIds.add(extra.id)
  }
  for (const node of nodes) {
    const inside = node.levelId
      ? upperIds.has(node.levelId)
      : node.y + node.h / 2 < bottom
    if (inside) maxY = Math.min(maxY, node.y - PAD)
  }
  const boundary = Math.min(maxY, nextY)
  if (Math.abs(boundary - layout.y) < 0.5) return null
  const draft = structuredClone(layout)
  draft.y = boundary
  draft.bands[0].height = bottom - boundary
  return draft
}

/** 拖最下面那条横线：只改最后一条带的高度 */
export function resizeBottomBoundary(
  layout: LevelLayout,
  nextY: number,
  nodes: KgNode[],
): LevelLayout | null {
  const lastIndex = layout.bands.length - 1
  const last = layout.bands[lastIndex]
  if (!last) return null
  let top = layout.y
  for (let i = 0; i < lastIndex; i++) top += layout.bands[i].height
  const bottom = top + last.height
  let minY = top + MIN_BAND_HEIGHT
  const lowerIds = new Set<string>([last.id])
  for (const extra of layout.extras) {
    if (extra.bandIds.includes(last.id)) lowerIds.add(extra.id)
  }
  for (const node of nodes) {
    const inside = node.levelId
      ? lowerIds.has(node.levelId)
      : node.y + node.h / 2 > top
    if (inside) minY = Math.max(minY, node.y + node.h + PAD)
  }
  const boundary = Math.max(minY, nextY)
  if (Math.abs(boundary - bottom) < 0.5) return null
  const draft = structuredClone(layout)
  draft.bands[lastIndex].height = boundary - top
  return draft
}

/**
 * 一条切口允许移动的范围。
 * 同时考虑：所有覆盖带的框、相邻有限块的最小宽度、软边界。
 */
export function cutMoveRange(
  layout: LevelLayout,
  boundaryId: string,
  nodes: KgNode[],
  ignoreNodeIds?: Set<string>,
): { min: number; max: number } | null {
  if (boundaryId === LEFT_BOUNDARY_ID || boundaryId === RIGHT_BOUNDARY_ID) return null
  const boundary = layout.boundaries.find((item) => item.id === boundaryId)
  if (!boundary) return null
  const current = boundary.x
  let min = layout.x + 8
  let max = layout.x + layout.width - 8
  let seen = false

  for (let i = 0; i < layout.bands.length; i++) {
    const band = layout.bands[i]
    const chain = sortedBoundaryIds(layout, band)
    const pos = chain.indexOf(boundaryId)
    if (pos < 0) continue
    seen = true
    const prev = chain[pos - 1]
    const next = chain[pos + 1]
    if (prev) {
      const prevX = boundaryX(layout, prev)
      min = Math.max(
        min,
        prevX + (isFiniteInterval(layout, band.id, prev, boundaryId) ? MIN_EXTRA_WIDTH : 8),
      )
    }
    if (next) {
      const nextX = boundaryX(layout, next)
      max = Math.min(
        max,
        nextX - (isFiniteInterval(layout, band.id, boundaryId, next) ? MIN_EXTRA_WIDTH : 8),
      )
    }
    const top = bandTop(layout, i)
    const bottom = top + band.height
    for (const node of nodes) {
      if (ignoreNodeIds?.has(node.id)) continue
      if (node.y + node.h <= top + 0.5 || node.y >= bottom - 0.5) continue
      if (node.x + node.w + PAD <= current) min = Math.max(min, node.x + node.w + PAD)
      else if (node.x - PAD >= current) max = Math.min(max, node.x - PAD)
      else return null
    }
  }

  if (!seen) return null
  if (min > max) return { min: current, max: current }
  return { min, max }
}

/** 拖共享竖边：边界全局移动，所有用到它的带一起变 */
export function resizeVerticalBoundary(
  layout: LevelLayout,
  boundaryId: string,
  nextX: number,
  nodes: KgNode[],
): LevelLayout | null {
  if (boundaryId === LEFT_BOUNDARY_ID || boundaryId === RIGHT_BOUNDARY_ID) return null
  let draft =
    growExtent(
      layout,
      Math.min(layout.x, nextX - EXTENT_MARGIN),
      Math.max(layout.x + layout.width, nextX + EXTENT_MARGIN),
    ) ?? structuredClone(layout)
  const boundary = draft.boundaries.find((item) => item.id === boundaryId)
  if (!boundary) return null
  const range = cutMoveRange(draft, boundaryId, nodes)
  if (!range) return null
  const next = Math.min(range.max, Math.max(range.min, nextX))
  if (Math.abs(next - boundary.x) < 0.5) return null
  boundary.x = next
  sortAllChains(draft)
  return draft
}

export interface HorizontalSegment {
  index: number
  y: number
  x1: number
  x2: number
}

/** 基础带分隔线：跨带竖条盖住的那一段不画；左右铺到渲染范围 */
export function bandBoundarySegments(layout: LevelLayout, index: number): HorizontalSegment[] {
  if (index < 0 || index >= layout.bands.length - 1) return []
  const bands = bandInfos(layout)
  const upper = bands[index]
  const lower = bands[index + 1]
  const range = renderRange(layout)
  const spanning = layoutExtras(layout)
    .filter((extra) => extra.bandIds.includes(upper.id) && extra.bandIds.includes(lower.id))
    .map((extra): [number, number] => [extra.rect.x, extra.rect.x + extra.rect.width])
    .sort((a, b) => a[0] - b[0])
  const intervals: [number, number][] = []
  let cursor = range.left
  for (const [a, b] of spanning) {
    if (a > cursor) intervals.push([cursor, a])
    cursor = Math.max(cursor, b)
  }
  if (cursor < range.right) intervals.push([cursor, range.right])
  return intervals
    .filter(([a, b]) => b - a > 0.5)
    .map(([x1, x2]) => ({ index, y: upper.rect.y + upper.rect.height, x1, x2 }))
}

export interface VerticalSegment {
  boundaryId: string
  bandId: string
  x: number
  y: number
  height: number
}

/** 每条带内部的切口（外框左右边不画） */
export function verticalSegments(layout: LevelLayout): VerticalSegment[] {
  const out: VerticalSegment[] = []
  for (const band of bandInfos(layout)) {
    for (const id of band.boundaryIds) {
      if (id === LEFT_BOUNDARY_ID || id === RIGHT_BOUNDARY_ID) continue
      out.push({
        boundaryId: id,
        bandId: band.id,
        x: boundaryXOf(layout, id),
        y: band.rect.y,
        height: band.rect.height,
      })
    }
  }
  return out
}

/** 向上 / 向下跨一整条基础带 */
export function extendExtra(
  layout: LevelLayout,
  extraId: string,
  direction: 'up' | 'down',
): LevelLayout | null {
  const draft = structuredClone(layout)
  const extra = draft.extras.find((item) => item.id === extraId)
  if (!extra) return null
  const info = extraInfo(draft, extra)
  const targetIndex = direction === 'up' ? info.from - 1 : info.to + 1
  const target = draft.bands[targetIndex]
  if (!target) return null

  const lx = boundaryX(draft, extra.leftBoundaryId)
  const rx = boundaryX(draft, extra.rightBoundaryId)
  // 目标带里如果已经有别的切口落在跨带块内部，先不要硬跨，避免出现零宽块
  const conflict = sortedBoundaryIds(draft, target).some((id) => {
    if (id === LEFT_BOUNDARY_ID || id === RIGHT_BOUNDARY_ID) return false
    if (id === extra.leftBoundaryId || id === extra.rightBoundaryId) return false
    const x = boundaryX(draft, id)
    return x > lx - 0.5 && x < rx + 0.5
  })
  if (conflict) return null

  const duplicate = draft.extras.find(
    (item) =>
      item.id !== extra.id &&
      item.bandIds.includes(target.id) &&
      item.leftBoundaryId === extra.leftBoundaryId &&
      item.rightBoundaryId === extra.rightBoundaryId,
  )
  if (duplicate) {
    if (duplicate.bandIds.length > 1) return null
    draft.extras = draft.extras.filter((item) => item.id !== duplicate.id)
  }

  addBoundaryToBand(draft, target.id, extra.leftBoundaryId)
  addBoundaryToBand(draft, target.id, extra.rightBoundaryId)

  // 目标带里与这段重叠的其它块先让位，保证矩形不重叠
  draft.extras = draft.extras.filter((item) => {
    if (item.id === extra.id || !item.bandIds.includes(target.id)) return true
    const other = extraInfo(draft, item)
    return other.rect.x + other.rect.width <= lx + 0.5 || other.rect.x >= rx - 0.5
  })

  if (direction === 'up') extra.bandIds = [target.id, ...extra.bandIds]
  else extra.bandIds = [...extra.bandIds, target.id]
  sortAllChains(draft)
  return draft
}

function pruneBoundaries(draft: LevelLayout): void {
  const used = new Set<string>(draft.bands.flatMap((band) => band.boundaryIds))
  for (const extra of draft.extras) {
    used.add(extra.leftBoundaryId)
    used.add(extra.rightBoundaryId)
  }
  draft.boundaries = draft.boundaries.filter(
    (boundary) =>
      used.has(boundary.id) ||
      boundary.id === LEFT_BOUNDARY_ID ||
      boundary.id === RIGHT_BOUNDARY_ID,
  )
}

/** 向上 / 向下收一整条基础带：让出的区间回到基础带 */
export function shrinkExtra(
  layout: LevelLayout,
  extraId: string,
  direction: 'up' | 'down',
): LevelLayout | null {
  const draft = structuredClone(layout)
  const extra = draft.extras.find((item) => item.id === extraId)
  if (!extra || extra.bandIds.length <= 1) return null
  const targetId = direction === 'up' ? extra.bandIds[0] : extra.bandIds[extra.bandIds.length - 1]
  const band = draft.bands.find((item) => item.id === targetId)
  if (!band) return null

  extra.bandIds = extra.bandIds.filter((id) => id !== targetId)
  if (extra.bandIds.length === 0) {
    draft.extras = draft.extras.filter((item) => item.id !== extra.id)
  }
  for (const id of [extra.leftBoundaryId, extra.rightBoundaryId]) {
    const used = draft.extras.some(
      (item) =>
        item.bandIds.includes(targetId) &&
        (item.leftBoundaryId === id || item.rightBoundaryId === id),
    )
    if (!used) band.boundaryIds = band.boundaryIds.filter((bid) => bid !== id)
  }
  pruneBoundaries(draft)
  return draft
}

/** 删除一块有限块：切口保留，这块的面积回到基础带 */
export function canRemoveExtra(layout: LevelLayout, extraId: string): boolean {
  return layout.extras.some((item) => item.id === extraId)
}

export function removeExtra(layout: LevelLayout, extraId: string): LevelLayout | null {
  const draft = structuredClone(layout)
  if (!draft.extras.some((item) => item.id === extraId)) return null
  draft.extras = draft.extras.filter((item) => item.id !== extraId)
  pruneBoundaries(draft)
  return draft
}

function replaceBoundaryEverywhere(draft: LevelLayout, oldId: string, newId: string): void {
  if (oldId === newId) return
  for (const band of draft.bands) {
    band.boundaryIds = band.boundaryIds.map((id) => (id === oldId ? newId : id))
  }
  for (const extra of draft.extras) {
    if (extra.leftBoundaryId === oldId) extra.leftBoundaryId = newId
    if (extra.rightBoundaryId === oldId) extra.rightBoundaryId = newId
  }
}

/** 合并上下相邻、宽度一致的两块 */
export function mergeExtras(
  layout: LevelLayout,
  keepId: string,
  dropId: string,
): LevelLayout | null {
  if (keepId === dropId) return null
  const draft = structuredClone(layout)
  const keep = draft.extras.find((item) => item.id === keepId)
  const drop = draft.extras.find((item) => item.id === dropId)
  if (!keep || !drop) return null
  const keepInfo = extraInfo(draft, keep)
  const dropInfo = extraInfo(draft, drop)
  const adjacent = keepInfo.to + 1 === dropInfo.from || dropInfo.to + 1 === keepInfo.from
  if (!adjacent) return null
  if (Math.abs(keepInfo.rect.x - dropInfo.rect.x) > 0.5) return null
  if (Math.abs(keepInfo.rect.width - dropInfo.rect.width) > 0.5) return null
  if (
    Math.abs(boundaryXOf(draft, keep.leftBoundaryId) - boundaryXOf(draft, drop.leftBoundaryId)) > 0.5
  ) {
    return null
  }
  if (
    Math.abs(boundaryXOf(draft, keep.rightBoundaryId) - boundaryXOf(draft, drop.rightBoundaryId)) > 0.5
  ) {
    return null
  }
  if (keep.name.startsWith('额外层级') && !drop.name.startsWith('额外层级')) {
    keep.name = drop.name
  }
  replaceBoundaryEverywhere(draft, drop.leftBoundaryId, keep.leftBoundaryId)
  replaceBoundaryEverywhere(draft, drop.rightBoundaryId, keep.rightBoundaryId)
  const indices = [...keep.bandIds, ...drop.bandIds]
    .map((id) => draft.bands.findIndex((band) => band.id === id))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)
  keep.bandIds = indices.map((i) => draft.bands[i].id)
  draft.extras = draft.extras.filter((item) => item.id !== dropId)
  pruneBoundaries(draft)
  sortAllChains(draft)
  return draft
}

export function addBand(layout: LevelLayout): LevelLayout {
  const draft = structuredClone(layout)
  const used = new Set(draft.bands.map((band) => band.name))
  let n = draft.bands.length + 1
  while (used.has(`层级 ${n}`)) n += 1
  draft.bands.push({
    id: cryptoId(),
    name: `层级 ${n}`,
    height: DEFAULT_BAND_HEIGHT,
    boundaryIds: [LEFT_BOUNDARY_ID, RIGHT_BOUNDARY_ID],
  })
  return draft
}

export function removeBand(layout: LevelLayout, bandId: string): LevelLayout | null {
  if (layout.bands.length <= 1) return null
  const draft = structuredClone(layout)
  const band = draft.bands.find((item) => item.id === bandId)
  if (!band) return null
  draft.bands = draft.bands.filter((item) => item.id !== bandId)
  draft.extras = draft.extras
    .map((extra) => ({ ...extra, bandIds: extra.bandIds.filter((id) => id !== bandId) }))
    .filter((extra) => extra.bandIds.length > 0)
  pruneBoundaries(draft)
  return draft
}

export function renameLevel(layout: LevelLayout, id: string, name: string): LevelLayout {
  const draft = structuredClone(layout)
  const band = draft.bands.find((item) => item.id === id)
  if (band) {
    band.name = name
    return draft
  }
  const extra = draft.extras.find((item) => item.id === id)
  if (extra) extra.name = name
  return draft
}

/* ============================================================
 * 切口：预览、下刀、拖一段、删除
 * ============================================================ */

function intervalAtX(
  layout: LevelLayout,
  band: KgBand,
  x: number,
): { leftId: string; rightId: string; extra: KgExtra | null } {
  const chain = sortedBoundaryIds(layout, band)
  let leftId = chain[0]
  let rightId = chain[chain.length - 1]
  if (x <= boundaryX(layout, chain[0])) {
    leftId = chain[0]
    rightId = chain[1] ?? chain[0]
  } else if (x >= boundaryX(layout, chain[chain.length - 1])) {
    leftId = chain[chain.length - 2] ?? chain[0]
    rightId = chain[chain.length - 1]
  } else {
    for (let i = 0; i < chain.length - 1; i++) {
      if (x >= boundaryX(layout, chain[i]) && x <= boundaryX(layout, chain[i + 1])) {
        leftId = chain[i]
        rightId = chain[i + 1]
        break
      }
    }
  }
  return {
    leftId,
    rightId,
    extra: findCoveringExtra(layout, band.id, leftId, rightId),
  }
}

/** 某个位置能不能下刀 */
export function cutPreviewAt(
  layout: LevelLayout,
  bandId: string,
  rawX: number,
  nodes: KgNode[],
): CutCheck {
  const index = layout.bands.findIndex((band) => band.id === bandId)
  const band = layout.bands[index]
  if (!band) return { x: rawX, valid: false, reason: '没有这条带' }
  const top = bandTop(layout, index)
  const bottom = top + band.height
  const x = Math.min(layout.x + layout.width - 8, Math.max(layout.x + 8, rawX))

  for (const node of nodes) {
    if (node.y + node.h <= top + 0.5 || node.y >= bottom - 0.5) continue
    if (x > node.x - PAD && x < node.x + node.w + PAD) {
      return { x, valid: false, reason: '离框太近' }
    }
  }

  const chain = sortedBoundaryIds(layout, band)
  if (
    chain.some(
      (id) =>
        id !== LEFT_BOUNDARY_ID &&
        id !== RIGHT_BOUNDARY_ID &&
        Math.abs(boundaryX(layout, id) - x) < 2,
    )
  ) {
    return { x, valid: false, reason: '这里已有切口' }
  }

  const interval = intervalAtX(layout, band, x)
  if (interval.extra) {
    const leftX = boundaryX(layout, interval.extra.leftBoundaryId)
    const rightX = boundaryX(layout, interval.extra.rightBoundaryId)
    if (x - leftX < MIN_EXTRA_WIDTH || rightX - x < MIN_EXTRA_WIDTH) {
      return { x, valid: false, reason: '切出来太窄' }
    }
    // 跨带块：所有覆盖带里都不能碰到框
    if (interval.extra.bandIds.length > 1) {
      for (const id of interval.extra.bandIds) {
        const bandIndex = layout.bands.findIndex((item) => item.id === id)
        if (bandIndex < 0) continue
        const bandTopY = bandTop(layout, bandIndex)
        const bandBottomY = bandTopY + layout.bands[bandIndex].height
        const blocked = nodes.some(
          (node) =>
            node.y + node.h > bandTopY + 0.5 &&
            node.y < bandBottomY - 0.5 &&
            x > node.x - PAD &&
            x < node.x + node.w + PAD,
        )
        if (blocked) return { x, valid: false, reason: '其它带里的框挡住了' }
      }
    }
  }

  return { x, valid: true }
}

/** 拖一段切出一块的预览 */
export function cutRangePreview(
  layout: LevelLayout,
  bandId: string,
  rawX1: number,
  rawX2: number,
  nodes: KgNode[],
): CutRangeCheck {
  const index = layout.bands.findIndex((band) => band.id === bandId)
  const band = layout.bands[index]
  if (!band) return { x1: rawX1, x2: rawX2, valid: false, reason: '没有这条带' }
  const minX = layout.x + 8
  const maxX = layout.x + layout.width - 8
  let x1 = Math.min(maxX, Math.max(minX, Math.min(rawX1, rawX2)))
  let x2 = Math.min(maxX, Math.max(minX, Math.max(rawX1, rawX2)))
  if (x2 - x1 < MIN_EXTRA_WIDTH) {
    return { x1, x2, valid: false, reason: '块太窄（至少 120）' }
  }

  const chain = sortedBoundaryIds(layout, band)
  const inside = chain.some(
    (id) =>
      id !== LEFT_BOUNDARY_ID &&
      id !== RIGHT_BOUNDARY_ID &&
      boundaryX(layout, id) > x1 + 1 &&
      boundaryX(layout, id) < x2 - 1,
  )
  if (inside) return { x1, x2, valid: false, reason: '范围内已有切口' }

  const interval = intervalAtX(layout, band, x1)
  if (boundaryX(layout, interval.rightId) < x2 - 0.5) {
    return { x1, x2, valid: false, reason: '跨过了已有切口' }
  }
  if (interval.extra) {
    return { x1, x2, valid: false, reason: '这里已经是一块，点一下可以切开' }
  }

  const first = cutPreviewAt(layout, bandId, x1, nodes)
  const second = cutPreviewAt(layout, bandId, x2, nodes)
  if (!first.valid) return { x1, x2, valid: false, reason: first.reason }
  if (!second.valid) return { x1, x2, valid: false, reason: second.reason }
  x1 = first.x
  x2 = second.x
  return { x1, x2, valid: true }
}

/** 下一刀：加一条切口；如果切在有限块里，就把它分成两块 */
export function addCut(
  layout: LevelLayout,
  bandId: string,
  rawX: number,
  nodes: KgNode[],
): CutResult | null {
  let draft =
    growExtent(layout, rawX - EXTENT_MARGIN, rawX + EXTENT_MARGIN) ?? structuredClone(layout)
  const check = cutPreviewAt(draft, bandId, rawX, nodes)
  if (!check.valid) return null
  const x = check.x
  const band = draft.bands.find((item) => item.id === bandId)
  if (!band) return null

  const chain = sortedBoundaryIds(draft, band)
  const existing = chain.find(
    (id) =>
      id !== LEFT_BOUNDARY_ID &&
      id !== RIGHT_BOUNDARY_ID &&
      Math.abs(boundaryX(draft, id) - x) < 2,
  )
  if (existing) return { layout: draft, boundaryId: existing }

  const interval = intervalAtX(draft, band, x)
  const covering = interval.extra
  const id = cryptoId()
  draft.boundaries.push({ id, x })

  if (covering) {
    const oldRight = covering.rightBoundaryId
    // 跨带块要整块切开，所有覆盖带都要加上这条切口
    for (const coverBandId of covering.bandIds) addBoundaryToBand(draft, coverBandId, id)
    covering.rightBoundaryId = id
    draft.extras.push({
      id: cryptoId(),
      name: nextExtraName(draft),
      bandIds: [...covering.bandIds],
      leftBoundaryId: id,
      rightBoundaryId: oldRight,
    })
  } else {
    addBoundaryToBand(draft, bandId, id)
  }
  sortAllChains(draft)
  return { layout: draft, boundaryId: id }
}

/** 拖一段：一次加两条切口，切出一块 */
export function addCutRange(
  layout: LevelLayout,
  bandId: string,
  rawX1: number,
  rawX2: number,
  nodes: KgNode[],
): CutResult | null {
  let draft =
    growExtent(
      layout,
      Math.min(rawX1, rawX2) - EXTENT_MARGIN,
      Math.max(rawX1, rawX2) + EXTENT_MARGIN,
    ) ?? structuredClone(layout)
  const check = cutRangePreview(draft, bandId, rawX1, rawX2, nodes)
  if (!check.valid) return null
  const band = draft.bands.find((item) => item.id === bandId)
  if (!band) return null

  const chain = sortedBoundaryIds(draft, band)
  const inside = chain.some(
    (id) =>
      id !== LEFT_BOUNDARY_ID &&
      id !== RIGHT_BOUNDARY_ID &&
      boundaryX(draft, id) > check.x1 + 1 &&
      boundaryX(draft, id) < check.x2 - 1,
  )
  if (inside) return null

  const interval = intervalAtX(draft, band, check.x1)
  if (interval.extra) return null
  if (boundaryX(draft, interval.rightId) < check.x2 - 0.5) return null

  const leftId = cryptoId()
  const rightId = cryptoId()
  draft.boundaries.push({ id: leftId, x: check.x1 }, { id: rightId, x: check.x2 })
  band.boundaryIds = [...chain, leftId, rightId]
  sortAllChains(draft)
  draft.extras.push({
    id: cryptoId(),
    name: nextExtraName(draft),
    bandIds: [bandId],
    leftBoundaryId: leftId,
    rightBoundaryId: rightId,
  })
  return { layout: draft, boundaryId: leftId }
}

/** 能不能删这条切口（跨带块的边先拆开再删） */
export function canRemoveCut(layout: LevelLayout, boundaryId: string): boolean {
  if (boundaryId === LEFT_BOUNDARY_ID || boundaryId === RIGHT_BOUNDARY_ID) return false
  if (!layout.boundaries.some((item) => item.id === boundaryId)) return false
  for (const band of layout.bands) {
    const chain = sortedBoundaryIds(layout, band)
    const pos = chain.indexOf(boundaryId)
    if (pos < 0) continue
    const prev = chain[pos - 1]
    const next = chain[pos + 1]
    const leftExtra = findCoveringExtra(layout, band.id, prev, boundaryId)
    const rightExtra = findCoveringExtra(layout, band.id, boundaryId, next)
    if (leftExtra && leftExtra.bandIds.length > 1) return false
    if (rightExtra && rightExtra.bandIds.length > 1) return false
  }
  return true
}

/** 删除切口：两边块合并；最后一条删掉后这条带回到未切状态 */
export function removeCut(layout: LevelLayout, boundaryId: string): LevelLayout | null {
  if (!canRemoveCut(layout, boundaryId)) return null
  const draft = structuredClone(layout)
  const affected = draft.bands.filter((band) => band.boundaryIds.includes(boundaryId))
  for (const band of affected) {
    const chain = sortedBoundaryIds(draft, band)
    const pos = chain.indexOf(boundaryId)
    const prev = chain[pos - 1]
    const next = chain[pos + 1]
    const leftExtra = findCoveringExtra(draft, band.id, prev, boundaryId)
    const rightExtra = findCoveringExtra(draft, band.id, boundaryId, next)
    if (leftExtra && rightExtra) {
      // 默认名让位给用户改过的名字
      if (
        leftExtra.name.startsWith('额外层级') &&
        !rightExtra.name.startsWith('额外层级')
      ) {
        leftExtra.name = rightExtra.name
      }
      leftExtra.rightBoundaryId = next
      draft.extras = draft.extras.filter((item) => item.id !== rightExtra.id)
    } else if (leftExtra) {
      draft.extras = draft.extras.filter((item) => item.id !== leftExtra.id)
    } else if (rightExtra) {
      draft.extras = draft.extras.filter((item) => item.id !== rightExtra.id)
    }
    band.boundaryIds = chain.filter((id) => id !== boundaryId)
  }
  draft.boundaries = draft.boundaries.filter((item) => item.id !== boundaryId)
  pruneBoundaries(draft)
  sortAllChains(draft)
  return draft
}

/** 属性面板用：这条切口在哪几条带里、左右各多宽 */
export function cutWidths(layout: LevelLayout, boundaryId: string): CutWidthInfo[] {
  const out: CutWidthInfo[] = []
  const x = boundaryX(layout, boundaryId)
  for (const band of bandInfos(layout)) {
    const pos = band.boundaryIds.indexOf(boundaryId)
    if (pos < 0) continue
    const prev = band.boundaryIds[pos - 1]
    const next = band.boundaryIds[pos + 1]
    out.push({
      bandId: band.id,
      bandName: band.name,
      left: x - boundaryX(layout, prev),
      right: boundaryX(layout, next) - x,
    })
  }
  return out
}

/* ============================================================
 * 层级 / 次层级选择与整体移动
 * ============================================================ */

export interface ScopeSelection {
  type: 'band' | 'extra' | 'piece'
  bandId: string
  extraIds: string[]
  /** type = piece：这块的左右切口（null 表示没有切口的那一侧） */
  leftBoundaryId?: string
  rightBoundaryId?: string
}

export interface ScopeMoveResult {
  layout: LevelLayout
  nodes: KgNode[]
}

export type ScopeMoveKind = 'vertical' | 'horizontal' | 'none'

function bandAtYId(layout: LevelLayout, y: number): string | null {
  let top = layout.y
  for (const band of layout.bands) {
    if (y >= top && y <= top + band.height) return band.id
    top += band.height
  }
  return null
}

export function nodeIdsInExtra(nodes: KgNode[], extraId: string): string[] {
  return nodes.filter((node) => node.levelId === extraId).map((node) => node.id)
}

export function nodeIdsInBand(layout: LevelLayout, nodes: KgNode[], bandId: string): string[] {
  const extraIds = new Set(
    layout.extras.filter((extra) => extra.bandIds.includes(bandId)).map((extra) => extra.id),
  )
  const band = bandInfos(layout).find((item) => item.id === bandId)
  return nodes
    .filter((node) => {
      if (node.levelId === bandId) return true
      if (node.levelId) return extraIds.has(node.levelId)
      if (!band) return false
      const cy = node.y + node.h / 2
      return cy >= band.rect.y && cy <= band.rect.y + band.rect.height
    })
    .map((node) => node.id)
}

export function scopeMoveKind(layout: LevelLayout, scope: ScopeSelection): ScopeMoveKind {
  if (scope.type === 'band') {
    const spanning = layout.extras.some(
      (extra) => extra.bandIds.length > 1 && extra.bandIds.includes(scope.bandId),
    )
    return spanning ? 'none' : 'vertical'
  }
  if (scope.extraIds.length === 0) return 'none'
  const extras = scope.extraIds
    .map((id) => layout.extras.find((extra) => extra.id === id))
    .filter((extra): extra is KgExtra => Boolean(extra))
  if (extras.length !== scope.extraIds.length) return 'none'
  if (extras.some((extra) => extra.bandIds.length > 1)) return 'none'
  if (extras.some((extra) => extra.bandIds[0] !== scope.bandId)) return 'none'
  const allExtras = layout.extras.filter((extra) => extra.bandIds.includes(scope.bandId))
  const selected = new Set(scope.extraIds)
  // 只有“多块全部选中”才升级为整条带上下移动；单块仍然只左右移动
  if (allExtras.length > 1 && allExtras.every((extra) => selected.has(extra.id))) {
    return 'vertical'
  }
  if (extras.length === 1) return 'horizontal'
  const infos = extras
    .map((extra) => extraInfo(layout, extra))
    .sort((a, b) => a.rect.x - b.rect.x)
  for (let i = 1; i < infos.length; i++) {
    if (Math.abs(infos[i - 1].rect.x + infos[i - 1].rect.width - infos[i].rect.x) > 0.5) {
      return 'none'
    }
  }
  return 'horizontal'
}

/** 整体移动时只看外边界：内侧相邻块跟着一起走，不再用单边切口的最小宽度约束 */
function groupCutRange(
  layout: LevelLayout,
  boundaryId: string,
  nodes: KgNode[],
  ignoreNodeIds: Set<string>,
  external: 'left' | 'right',
): { min: number; max: number } | null {
  if (boundaryId === LEFT_BOUNDARY_ID || boundaryId === RIGHT_BOUNDARY_ID) return null
  const boundary = layout.boundaries.find((item) => item.id === boundaryId)
  if (!boundary) return null
  const current = boundary.x
  let min = layout.x + 8
  let max = layout.x + layout.width - 8
  let seen = false
  for (let i = 0; i < layout.bands.length; i++) {
    const band = layout.bands[i]
    const chain = sortedBoundaryIds(layout, band)
    const pos = chain.indexOf(boundaryId)
    if (pos < 0) continue
    seen = true
    const prev = chain[pos - 1]
    const next = chain[pos + 1]
    if (external === 'left' && prev) {
      const prevX = boundaryX(layout, prev)
      min = Math.max(
        min,
        prevX + (isFiniteInterval(layout, band.id, prev, boundaryId) ? MIN_EXTRA_WIDTH : 8),
      )
    }
    if (external === 'right' && next) {
      const nextX = boundaryX(layout, next)
      max = Math.min(
        max,
        nextX - (isFiniteInterval(layout, band.id, boundaryId, next) ? MIN_EXTRA_WIDTH : 8),
      )
    }
    const top = bandTop(layout, i)
    const bottom = top + band.height
    for (const node of nodes) {
      if (ignoreNodeIds.has(node.id)) continue
      if (node.y + node.h <= top + 0.5 || node.y >= bottom - 0.5) continue
      if (node.x + node.w + PAD <= current) min = Math.max(min, node.x + node.w + PAD)
      else if (node.x - PAD >= current) max = Math.min(max, node.x - PAD)
      else return null
    }
  }
  if (!seen) return null
  if (min > max) return { min: current, max: current }
  return { min, max }
}

/** 选中的次层级整体左右移动；宽度不变，相邻块跟着挤宽 / 压窄 */
export function movePiecesHorizontal(
  layout: LevelLayout,
  nodes: KgNode[],
  bandId: string,
  extraIds: string[],
  dx: number,
): ScopeMoveResult | null {
  if (extraIds.length === 0) return null
  const extras = extraIds
    .map((id) => layout.extras.find((extra) => extra.id === id))
    .filter((extra): extra is KgExtra => Boolean(extra))
  if (extras.length !== extraIds.length) return null
  if (extras.some((extra) => extra.bandIds.length > 1 || !extra.bandIds.includes(bandId))) {
    return null
  }
  const infos = extras
    .map((extra) => extraInfo(layout, extra))
    .sort((a, b) => a.rect.x - b.rect.x)
  for (let i = 1; i < infos.length; i++) {
    if (Math.abs(infos[i - 1].rect.x + infos[i - 1].rect.width - infos[i].rect.x) > 0.5) {
      return null
    }
  }
  const band = layout.bands.find((item) => item.id === bandId)
  if (!band) return null
  const chain = sortedBoundaryIds(layout, band)
  const leftId = infos[0].leftBoundaryId
  const rightId = infos[infos.length - 1].rightBoundaryId
  const li = chain.indexOf(leftId)
  const ri = chain.indexOf(rightId)
  if (li < 0 || ri < 0 || ri < li) return null
  const boundaryIds = chain.slice(li, ri + 1)

  const rects = infos.map((info) => info.rect)
  const movingIds = new Set(
    nodes
      .filter((node) => {
        if (node.levelId) return extraIds.includes(node.levelId)
        const cx = node.x + node.w / 2
        const cy = node.y + node.h / 2
        return rects.some(
          (rect) =>
            cx >= rect.x &&
            cx <= rect.x + rect.width &&
            cy >= rect.y &&
            cy <= rect.y + rect.height,
        )
      })
      .map((node) => node.id),
  )

  const leftRange = groupCutRange(layout, leftId, nodes, movingIds, 'left')
  const rightRange = groupCutRange(layout, rightId, nodes, movingIds, 'right')
  if (!leftRange || !rightRange) return null
  const leftX = boundaryX(layout, leftId)
  const rightX = boundaryX(layout, rightId)
  let dxMin = Math.max(leftRange.min - leftX, rightRange.min - rightX)
  let dxMax = Math.min(leftRange.max - leftX, rightRange.max - rightX)
  if (dxMin > dxMax) return null
  const move = Math.min(dxMax, Math.max(dxMin, dx))
  if (Math.abs(move) < 0.01) return { layout, nodes }

  const draft = structuredClone(layout)
  for (const id of boundaryIds) {
    const boundary = draft.boundaries.find((item) => item.id === id)
    if (boundary) boundary.x += move
  }
  sortAllChains(draft)
  const nextNodes = nodes.map((node) =>
    movingIds.has(node.id) ? { ...node, x: node.x + move } : node,
  )
  return { layout: draft, nodes: nextNodes }
}

/** 拖拽时根据纵向位移算出层级要落到的位置 */
export function targetBandIndex(layout: LevelLayout, bandId: string, dy: number): number {
  const from = layout.bands.findIndex((band) => band.id === bandId)
  if (from < 0) return 0
  let top = layout.y
  for (let i = 0; i < from; i++) top += layout.bands[i].height
  const center = top + layout.bands[from].height / 2 + dy
  let count = 0
  let cursor = layout.y
  for (let i = 0; i < layout.bands.length; i++) {
    const band = layout.bands[i]
    if (i !== from) {
      const bandCenter = cursor + band.height / 2
      if (bandCenter < center) count += 1
    }
    cursor += band.height
  }
  return Math.min(layout.bands.length - 1, count)
}

/** 整条层级上下重排；层级里的框跟着自己的带一起移动 */
export function reorderBand(
  layout: LevelLayout,
  nodes: KgNode[],
  bandId: string,
  targetIndex: number,
): ScopeMoveResult | null {
  const from = layout.bands.findIndex((band) => band.id === bandId)
  if (from < 0) return null
  const target = Math.min(layout.bands.length - 1, Math.max(0, targetIndex))
  if (target === from) return null
  const lo = Math.min(from, target)
  const hi = Math.max(from, target)
  const affected = new Set(layout.bands.slice(lo, hi + 1).map((band) => band.id))
  if (
    layout.extras.some(
      (extra) => extra.bandIds.length > 1 && extra.bandIds.some((id) => affected.has(id)),
    )
  ) {
    return null
  }

  const oldTops = new Map<string, number>()
  let top = layout.y
  for (const band of layout.bands) {
    oldTops.set(band.id, top)
    top += band.height
  }

  const draft = structuredClone(layout)
  const [moved] = draft.bands.splice(from, 1)
  draft.bands.splice(target, 0, moved)

  const newTops = new Map<string, number>()
  top = layout.y
  for (const band of draft.bands) {
    newTops.set(band.id, top)
    top += band.height
  }

  const extraBand = new Map<string, string>()
  for (const extra of draft.extras) {
    if (extra.bandIds[0]) extraBand.set(extra.id, extra.bandIds[0])
  }

  const nextNodes = nodes.map((node) => {
    let bandId = node.levelId
    if (bandId && extraBand.has(bandId)) bandId = extraBand.get(bandId) ?? null
    if (!bandId) bandId = bandAtYId(layout, node.y + node.h / 2)
    if (!bandId) return node
    const oldTop = oldTops.get(bandId)
    const newTop = newTops.get(bandId)
    if (oldTop === undefined || newTop === undefined) return node
    const dy = newTop - oldTop
    return dy ? { ...node, y: node.y + dy } : node
  })

  return { layout: draft, nodes: nextNodes }
}

/** 在顶部 / 底部插入一条空基础带；顶部插入时所有框跟着下移 */
export function addBandAt(
  layout: LevelLayout,
  position: 'top' | 'bottom',
): { layout: LevelLayout; dy: number } {
  const draft = structuredClone(layout)
  const used = new Set(draft.bands.map((band) => band.name))
  let n = draft.bands.length + 1
  while (used.has(`层级 ${n}`)) n += 1
  const band: KgBand = {
    id: cryptoId(),
    name: `层级 ${n}`,
    height: DEFAULT_BAND_HEIGHT,
    boundaryIds: [LEFT_BOUNDARY_ID, RIGHT_BOUNDARY_ID],
  }
  if (position === 'top') draft.bands.unshift(band)
  else draft.bands.push(band)
  return { layout: draft, dy: position === 'top' ? band.height : 0 }
}

/** 在指定层级上方 / 下方插入一条新基础带；框跟着所在带平移 */
export function addBandRelative(
  layout: LevelLayout,
  nodes: KgNode[],
  bandId: string,
  direction: 'above' | 'below',
): ScopeMoveResult | null {
  const index = layout.bands.findIndex((band) => band.id === bandId)
  if (index < 0) return null
  const insertAt = direction === 'above' ? index : index + 1
  const affected = new Set(layout.bands.slice(insertAt).map((band) => band.id))
  if (
    layout.extras.some(
      (extra) =>
        extra.bandIds.length > 1 &&
        extra.bandIds.some((id) => affected.has(id)) &&
        extra.bandIds.some((id) => !affected.has(id)),
    )
  ) {
    return null
  }

  const oldTops = new Map<string, number>()
  let top = layout.y
  for (const band of layout.bands) {
    oldTops.set(band.id, top)
    top += band.height
  }

  const draft = structuredClone(layout)
  const used = new Set(draft.bands.map((band) => band.name))
  let n = draft.bands.length + 1
  while (used.has(`层级 ${n}`)) n += 1
  const band: KgBand = {
    id: cryptoId(),
    name: `层级 ${n}`,
    height: DEFAULT_BAND_HEIGHT,
    boundaryIds: [LEFT_BOUNDARY_ID, RIGHT_BOUNDARY_ID],
  }
  draft.bands.splice(insertAt, 0, band)

  const newTops = new Map<string, number>()
  top = layout.y
  for (const item of draft.bands) {
    newTops.set(item.id, top)
    top += item.height
  }

  const extraBand = new Map<string, string>()
  for (const extra of draft.extras) {
    if (extra.bandIds[0]) extraBand.set(extra.id, extra.bandIds[0])
  }
  const nextNodes = nodes.map((node) => {
    let currentBand = node.levelId
    if (currentBand && extraBand.has(currentBand)) {
      currentBand = extraBand.get(currentBand) ?? null
    }
    if (!currentBand) currentBand = bandAtYId(layout, node.y + node.h / 2)
    if (!currentBand) return node
    const oldTop = oldTops.get(currentBand)
    const newTop = newTops.get(currentBand)
    if (oldTop === undefined || newTop === undefined) return node
    const dy = newTop - oldTop
    return dy ? { ...node, y: node.y + dy } : node
  })

  return { layout: draft, nodes: nextNodes }
}

export function isDefaultExtraName(name: string): boolean {
  return name.startsWith('次层级') || name.startsWith('额外层级')
}

/** 画布上的默认编号：按当前从左到右的顺序显示「次层级 N」 */
export function extraOrderLabel(layout: LevelLayout, extraId: string): string {
  const extra = layout.extras.find((item) => item.id === extraId)
  if (!extra) return ''
  if (!isDefaultExtraName(extra.name)) return extra.name
  const startBand = extra.bandIds[0]
  const siblings = layout.extras
    .filter((item) => item.bandIds[0] === startBand)
    .map((item) => ({ id: item.id, x: extraInfo(layout, item).rect.x }))
    .sort((a, b) => a.x - b.x)
  const index = siblings.findIndex((item) => item.id === extraId)
  return `次层级 ${index + 1}`
}
