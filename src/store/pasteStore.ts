import { create } from 'zustand'

/** 粘贴 / 插图相关的临时状态 */
export interface PasteDraft {
  kind: 'text' | 'image'
  text?: string
  src?: string
}

export interface ImageTarget {
  nodeId: string
  src: string
  /** 图片在正文里的序号，用来定位并替换 / 删除 */
  index: number
  /** 右键时的屏幕坐标，菜单用 */
  x?: number
  y?: number
}

interface PasteState {
  /** 没选中任何东西时粘贴出来的「待放置框」，停靠在左上角抽屉里 */
  draft: PasteDraft | null
  imageMenu: ImageTarget | null
  cropTarget: ImageTarget | null
  setDraft: (draft: PasteDraft | null) => void
  openImageMenu: (target: ImageTarget | null) => void
  openCrop: (target: ImageTarget | null) => void
}

export const usePasteStore = create<PasteState>((set) => ({
  draft: null,
  imageMenu: null,
  cropTarget: null,
  setDraft: (draft) => set({ draft }),
  openImageMenu: (imageMenu) => set({ imageMenu }),
  openCrop: (cropTarget) => set({ cropTarget, imageMenu: null }),
}))
