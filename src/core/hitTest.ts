import type { EdgeEndpoint } from '../types/board'

/**
 * 连线拖拽时，判断指针下方是什么：
 * 文字锚点 → 框 → 空。
 */
export function detectEndpoint(clientX: number, clientY: number): EdgeEndpoint | null {
  const el = document.elementFromPoint(clientX, clientY)
  if (!el) return null

  const anchorEl = el.closest('[data-anchor-id]')
  if (anchorEl) {
    const nodeId = anchorEl.closest('[data-node-id]')?.getAttribute('data-node-id')
    const anchorId = anchorEl.getAttribute('data-anchor-id')
    if (nodeId && anchorId) return { nodeId, anchorId }
  }

  const nodeId = el.closest('[data-node-id]')?.getAttribute('data-node-id')
  return nodeId ? { nodeId } : null
}

/** 指针下方是否正好有一条连线（用于把新连线接到另一条线上） */
export function detectEdgeAt(clientX: number, clientY: number): string | null {
  const el = document.elementFromPoint(clientX, clientY)
  return el?.closest('[data-edge-id]')?.getAttribute('data-edge-id') ?? null
}
