/**
 * 全项目统一的动效参数。
 * 拖框、拖层级边界、组拖动、滚动阻尼都从这里取，避免各处手感不一致。
 */

/** 跟随型阻尼：每帧向目标逼近的比例（越大越跟手） */
export const FOLLOW_DAMP = 0.32

/** 滚动阻尼：比拖拽更轻，滚轮才不会有黏滞感 */
export const SCROLL_DAMP = 0.24

/** 距离目标小于这个值就认为落定，避免无意义的 rAF 循环 */
export const SETTLE_EPSILON = 0.5

/** 长按触发拖动的时长（图片拖动） */
export const LONG_PRESS_MS = 360

/** 短动画时长（安全距离回落、高亮淡入等） */
export const SHORT_ANIM_MS = 160

/** 共享元素放大 / 缩回时长 */
export const BOARD_TRANSITION_MS = 320

/** 把浮层限制在视口内，避免贴边弹出时被裁掉 */
export function clampMenuPosition(
  x: number,
  y: number,
  width = 200,
  height = 180,
): { x: number; y: number } {
  const margin = 8
  return {
    x: Math.max(margin, Math.min(window.innerWidth - width - margin, x)),
    y: Math.max(margin, Math.min(window.innerHeight - height - margin, y)),
  }
}
