import { toPng } from 'html-to-image'
import type { KgNode, LevelLayout } from '../types/board'
import { nodesBBox } from './geometry'
import { layoutHeight } from './levels'

/**
 * 把画布内容导出为 PNG。
 * 做法：克隆 world 容器，重置变换到内容包围盒，再用 html-to-image 截图。
 */
export async function exportBoardPng(
  world: HTMLElement,
  nodes: KgNode[],
  layout: LevelLayout,
  fileName: string,
): Promise<void> {
  const nodeBox = nodesBBox(nodes)
  const frameBox = { x: layout.x, y: layout.y, w: layout.width, h: layoutHeight(layout) }
  // 没有硬外框后，按内容包围盒导出，同时保留整列基础带的上下文
  const bbox = nodeBox
    ? {
        x: nodeBox.x - 120,
        y: layout.y,
        w: nodeBox.w + 240,
        h: layoutHeight(layout),
      }
    : frameBox

  const pad = 48
  const width = Math.ceil(bbox.w + pad * 2)
  const height = Math.ceil(bbox.h + pad * 2)

  const wrapper = document.createElement('div')
  wrapper.style.cssText = [
    'position:fixed',
    'left:-10000px',
    'top:0',
    `width:${width}px`,
    `height:${height}px`,
    'overflow:hidden',
    'background:var(--kg-canvas-bg)',
  ].join(';')

  const clone = world.cloneNode(true) as HTMLElement
  clone.classList.add('is-exporting')
  clone.style.transform = `translate(${-bbox.x + pad}px, ${-bbox.y + pad}px) scale(1)`
  clone.style.transformOrigin = '0 0'
  wrapper.appendChild(clone)
  document.body.appendChild(wrapper)

  try {
    const background =
      getComputedStyle(document.documentElement).getPropertyValue('--kg-canvas-bg').trim() || '#ffffff'
    const dataUrl = await toPng(wrapper, { pixelRatio: 2, width, height, backgroundColor: background })
    const link = document.createElement('a')
    link.href = dataUrl
    link.download = `${fileName || '知识图谱'}.png`
    link.click()
  } finally {
    wrapper.remove()
  }
}
