/** 画布与 world 容器的 DOM 引用，供跨组件使用（导出、缩放、坐标换算） */
export const canvasRefs: { canvas: HTMLDivElement | null; world: HTMLDivElement | null } = {
  canvas: null,
  world: null,
}
