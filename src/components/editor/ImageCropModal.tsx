import { useEffect, useMemo, useRef, useState } from 'react'
import { FlipHorizontal2, FlipVertical2, X } from 'lucide-react'
import { replaceImageAt } from '../../core/images'
import { cx } from '../../core/cx'
import { useEditorStore } from '../../store/editorStore'
import { usePasteStore } from '../../store/pasteStore'

const STAGE_MAX_W = 680
const STAGE_MAX_H = 420

const ASPECTS: { id: string; label: string; value: number | null }[] = [
  { id: 'free', label: '自由', value: null },
  { id: '1-1', label: '1:1', value: 1 },
  { id: '16-9', label: '16:9', value: 16 / 9 },
  { id: '4-3', label: '4:3', value: 4 / 3 },
  { id: '3-2', label: '3:2', value: 3 / 2 },
]

interface Crop {
  x: number
  y: number
  w: number
  h: number
}

type Corner = 'nw' | 'ne' | 'sw' | 'se'

/** 图片裁剪：翻转、自由裁剪、固定比例，确认后替换原图 */
export function ImageCropModal() {
  const target = usePasteStore((s) => s.cropTarget)
  const openCrop = usePasteStore((s) => s.openCrop)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [scale, setScale] = useState(1)
  const [crop, setCrop] = useState<Crop>({ x: 0, y: 0, w: 0, h: 0 })
  const [aspect, setAspect] = useState<string>('free')
  const [flipH, setFlipH] = useState(false)
  const [flipV, setFlipV] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    kind: 'move' | Corner
    startX: number
    startY: number
    start: Crop
  } | null>(null)

  useEffect(() => {
    if (!target) return
    setAspect('free')
    setFlipH(false)
    setFlipV(false)
    setSize(null)
    const img = new Image()
    img.onload = () => {
      const ratio = Math.min(
        STAGE_MAX_W / img.naturalWidth,
        STAGE_MAX_H / img.naturalHeight,
        1,
      )
      const w = Math.round(img.naturalWidth * ratio)
      const h = Math.round(img.naturalHeight * ratio)
      setScale(ratio)
      setSize({ w, h })
      setCrop({ x: 0, y: 0, w, h })
    }
    img.src = target.src
  }, [target])

  useEffect(() => {
    if (!target) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') openCrop(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [target, openCrop])

  const aspectValue = useMemo(
    () => ASPECTS.find((item) => item.id === aspect)?.value ?? null,
    [aspect],
  )

  if (!target) return null

  const clampCrop = (next: Crop): Crop => {
    if (!size) return next
    const w = Math.max(24, Math.min(size.w, next.w))
    const h = Math.max(24, Math.min(size.h, next.h))
    return {
      w,
      h,
      x: Math.max(0, Math.min(size.w - w, next.x)),
      y: Math.max(0, Math.min(size.h - h, next.y)),
    }
  }

  const applyAspect = (id: string) => {
    setAspect(id)
    const value = ASPECTS.find((item) => item.id === id)?.value ?? null
    if (!value || !size) return
    const centerX = crop.x + crop.w / 2
    const centerY = crop.y + crop.h / 2
    let w = crop.w
    let h = w / value
    if (h > size.h) {
      h = size.h
      w = h * value
    }
    if (w > size.w) {
      w = size.w
      h = w / value
    }
    setCrop(
      clampCrop({
        x: centerX - w / 2,
        y: centerY - h / 2,
        w,
        h,
      }),
    )
  }

  const startDrag = (e: React.PointerEvent, kind: 'move' | Corner) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    dragRef.current = { kind, startX: e.clientX, startY: e.clientY, start: { ...crop } }
    const onMove = (ev: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || !size) return
      const dx = ev.clientX - drag.startX
      const dy = ev.clientY - drag.startY
      const base = drag.start
      if (drag.kind === 'move') {
        setCrop(clampCrop({ ...base, x: base.x + dx, y: base.y + dy }))
        return
      }
      let left = base.x
      let top = base.y
      let right = base.x + base.w
      let bottom = base.y + base.h
      if (drag.kind.includes('w')) left = Math.min(right - 24, Math.max(0, base.x + dx))
      if (drag.kind.includes('e')) right = Math.max(left + 24, Math.min(size.w, base.x + base.w + dx))
      if (drag.kind.includes('n')) top = Math.min(bottom - 24, Math.max(0, base.y + dy))
      if (drag.kind.includes('s')) bottom = Math.max(top + 24, Math.min(size.h, base.y + base.h + dy))
      let next: Crop = { x: left, y: top, w: right - left, h: bottom - top }
      if (aspectValue) {
        // 固定比例：以拖动的角为锚点，另一个方向跟着缩放
        const anchorRight = drag.kind.includes('w')
        const anchorBottom = drag.kind.includes('n')
        const w = Math.max(24, next.w)
        const h = w / aspectValue
        const x = anchorRight ? next.x + next.w - w : next.x
        const y = anchorBottom ? next.y + next.h - h : next.y
        next = { x, y, w, h }
      }
      setCrop(clampCrop(next))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      dragRef.current = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const apply = async () => {
    const node = useEditorStore.getState().board?.nodes.find((n) => n.id === target.nodeId)
    if (!node || !size) return
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => resolve(null)
      image.src = target.src
    })
    if (!img) return
    const full = document.createElement('canvas')
    full.width = img.naturalWidth
    full.height = img.naturalHeight
    const fctx = full.getContext('2d')
    if (!fctx) return
    fctx.translate(flipH ? full.width : 0, flipV ? full.height : 0)
    fctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
    fctx.drawImage(img, 0, 0)

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(crop.w / scale))
    canvas.height = Math.max(1, Math.round(crop.h / scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(
      full,
      Math.round(crop.x / scale),
      Math.round(crop.y / scale),
      Math.round(crop.w / scale),
      Math.round(crop.h / scale),
      0,
      0,
      canvas.width,
      canvas.height,
    )
    const src = canvas.toDataURL('image/jpeg', 0.9)
    const s = useEditorStore.getState()
    s.beginTransaction()
    s.updateNode(target.nodeId, { body: replaceImageAt(node.body, target.index, src) }, { history: false })
    s.commitTransaction()
    openCrop(null)
  }

  return (
    <div className="kg-crop" onPointerDown={(e) => e.target === e.currentTarget && openCrop(null)}>
      <div className="kg-crop__panel" role="dialog" aria-label="裁剪图片">
        <header className="kg-crop__head">
          <h2>裁剪图片</h2>
          <button type="button" className="kg-iconbtn" aria-label="关闭" onClick={() => openCrop(null)}>
            <X size={16} />
          </button>
        </header>

        <div className="kg-crop__stage" ref={stageRef} style={size ? { width: size.w, height: size.h } : undefined}>
          {size ? (
            <>
              <img
                src={target.src}
                alt="裁剪预览"
                draggable={false}
                style={{
                  width: size.w,
                  height: size.h,
                  transform: `scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`,
                }}
              />
              <div
                className="kg-crop__shade"
                style={{
                  clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${crop.x}px ${crop.y}px, ${crop.x}px ${crop.y + crop.h}px, ${crop.x + crop.w}px ${crop.y + crop.h}px, ${crop.x + crop.w}px ${crop.y}px, ${crop.x}px ${crop.y}px)`,
                }}
              />
              <div
                className="kg-crop__rect"
                style={{ left: crop.x, top: crop.y, width: crop.w, height: crop.h }}
                onPointerDown={(e) => startDrag(e, 'move')}
              >
                {(['nw', 'ne', 'sw', 'se'] as Corner[]).map((corner) => (
                  <span
                    key={corner}
                    className={cx('kg-crop__handle', `is-${corner}`)}
                    onPointerDown={(e) => startDrag(e, corner)}
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="kg-crop__loading">正在载入图片…</p>
          )}
        </div>

        <div className="kg-crop__tools">
          <div className="kg-crop__aspects">
            {ASPECTS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={cx('kg-crop__chip', aspect === item.id && 'is-active')}
                onClick={() => applyAspect(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="kg-crop__flips">
            <button
              type="button"
              className={cx('kg-crop__chip', flipH && 'is-active')}
              onClick={() => setFlipH((v) => !v)}
              title="左右翻转"
            >
              <FlipHorizontal2 size={15} />
              左右
            </button>
            <button
              type="button"
              className={cx('kg-crop__chip', flipV && 'is-active')}
              onClick={() => setFlipV((v) => !v)}
              title="上下翻转"
            >
              <FlipVertical2 size={15} />
              上下
            </button>
          </div>
        </div>

        <footer className="kg-crop__foot">
          <button type="button" className="kg-btn" onClick={() => openCrop(null)}>
            取消
          </button>
          <button type="button" className="kg-btn kg-btn--primary" onClick={() => void apply()}>
            应用裁剪
          </button>
        </footer>
      </div>
    </div>
  )
}
