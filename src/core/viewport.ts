import type { Viewport } from '../types/board'
import type { Pt, Rect } from './geometry'

export const MIN_ZOOM = 0.2
export const MAX_ZOOM = 3

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** 屏幕坐标 → 世界坐标（world 容器的坐标系） */
export function clientToWorld(rect: DOMRect, vp: Viewport, clientX: number, clientY: number): Pt {
  return {
    x: (clientX - rect.left - vp.x) / vp.zoom,
    y: (clientY - rect.top - vp.y) / vp.zoom,
  }
}

export function clientRectToWorld(rect: DOMRect, vp: Viewport, r: DOMRect): Rect {
  return {
    x: (r.left - rect.left - vp.x) / vp.zoom,
    y: (r.top - rect.top - vp.y) / vp.zoom,
    w: r.width / vp.zoom,
    h: r.height / vp.zoom,
  }
}

/** 以屏幕上某点为不动点缩放 */
export function zoomAt(vp: Viewport, px: number, py: number, nextZoom: number): Viewport {
  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM)
  const wx = (px - vp.x) / vp.zoom
  const wy = (py - vp.y) / vp.zoom
  return { zoom, x: px - wx * zoom, y: py - wy * zoom }
}
