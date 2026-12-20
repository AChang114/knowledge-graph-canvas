/** 首页卡片 ↔ 图谱全屏的共享元素过渡：记住卡片位置，进出场都从这里长 / 收回 */

export interface CardRect {
  x: number
  y: number
  width: number
  height: number
}

let saved: { id: string; rect: CardRect } | null = null

export function rememberBoardCard(id: string, el: Element | null): void {
  const target = el ?? null
  const rect = target?.getBoundingClientRect()
  if (!rect) return
  saved = {
    id,
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
  }
}

export function boardCardRect(id: string | null | undefined): CardRect | null {
  if (!id || !saved || saved.id !== id) return null
  return saved.rect
}

export function viewportRect(): CardRect {
  return { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }
}

/** 左上角返回：先播退出动画，由 App 接管真正的关闭 */
export const CLOSE_BOARD_EVENT = 'kg:close-board'

export function requestCloseBoard(): void {
  window.dispatchEvent(new CustomEvent(CLOSE_BOARD_EVENT))
}
