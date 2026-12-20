import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cx } from '../../core/cx'
import {
  hexToHsv,
  hsvToHex,
  loadSavedColors,
  PICKER_COLORS,
  normalizeHex,
  resolveColor,
  saveSavedColors,
  type Hsv,
} from '../../core/customColors'

interface Props {
  value: string
  onChange: (value: string) => void
}

const PANEL_GAP = 8

/** 自定义取色：浮层挂在 body 上，始终夹在视口内，不会被属性面板裁掉 */
export function ColorPickerButton({ value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(resolveColor(value)))
  const [saved, setSaved] = useState<(string | null)[]>(() => loadSavedColors())
  const [text, setText] = useState('')
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const hex = hsvToHex(hsv)

  const place = () => {
    const anchor = triggerRef.current?.getBoundingClientRect()
    const panel = panelRef.current
    if (!anchor || !panel) return
    const w = panel.offsetWidth
    const h = panel.offsetHeight
    const margin = PANEL_GAP
    let left = anchor.right - w
    left = Math.min(Math.max(margin, left), window.innerWidth - w - margin)
    let top = anchor.bottom + PANEL_GAP
    if (top + h > window.innerHeight - margin) top = anchor.top - h - PANEL_GAP
    top = Math.max(margin, top)
    setPos({ left, top })
  }

  useLayoutEffect(() => {
    if (!open) return
    place()
    // 先摆好位置再显示，避免浮层从屏幕角落滑进来
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onReflow = () => place()
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', onReflow)
    window.addEventListener('scroll', onReflow, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onReflow)
      window.removeEventListener('scroll', onReflow, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    setText(hex)
  }, [hex, open])

  const apply = (next: string) => {
    setHsv(hexToHsv(next))
    onChange(next)
  }

  const update = (patch: Partial<Hsv>) => {
    const next = { ...hsv, ...patch }
    setHsv(next)
    onChange(hsvToHex(next))
  }

  const saveSlot = (index: number) => {
    const next = [...saved]
    next[index] = hex
    setSaved(next)
    saveSavedColors(next)
  }

  const commitText = () => {
    const next = normalizeHex(text)
    if (next) apply(next)
    else setText(hex)
  }

  const satColor = hsvToHex({ h: hsv.h, s: 1, v: hsv.v })
  const valColor = hsvToHex({ h: hsv.h, s: hsv.s, v: 1 })

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={cx('kg-swatch', 'kg-swatch--custom', open && 'is-open')}
        title="自定义颜色"
        aria-label="自定义颜色"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            setOpen(false)
            return
          }
          setHsv(hexToHsv(resolveColor(value)))
          setSaved(loadSavedColors())
          setPos(null)
          setOpen(true)
        }}
      >
        <span className="kg-swatch__current" style={{ background: resolveColor(value) }} />
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="kg-picker"
            role="dialog"
            aria-label="自定义颜色"
            style={{
              left: pos?.left ?? -9999,
              top: pos?.top ?? -9999,
              visibility: pos ? 'visible' : 'hidden',
            }}
          >
            <div className="kg-picker__head">
              <span>自定义颜色</span>
              <button
                type="button"
                className="kg-iconbtn"
                aria-label="关闭取色器"
                onClick={() => setOpen(false)}
              >
                <X size={15} />
              </button>
            </div>

            <div className="kg-picker__saved">
              <span className="kg-picker__label">收藏</span>
              {[0, 1].map((i) => (
                <button
                  key={i}
                  type="button"
                  className={cx('kg-picker__slot', !saved[i] && 'is-empty')}
                  style={saved[i] ? { background: saved[i] as string } : undefined}
                  title={saved[i] ? `使用已保存颜色 ${saved[i]}` : '还没有保存颜色'}
                  aria-label={saved[i] ? `使用已保存颜色 ${saved[i]}` : '空收藏位'}
                  onClick={() => saved[i] && apply(saved[i] as string)}
                >
                  {!saved[i] && <span>+</span>}
                </button>
              ))}
              <span className="kg-picker__tip">调好后点「存 1 / 存 2」</span>
            </div>

            <div className="kg-picker__grid">
              {PICKER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={cx('kg-picker__dot', hex === color && 'is-active')}
                  style={{ background: color }}
                  title={color}
                  aria-label={`使用 ${color}`}
                  onClick={() => apply(color)}
                />
              ))}
            </div>

            <div className="kg-picker__sliders">
              <label className="kg-picker__range">
                <span>色相</span>
                <input
                  type="range"
                  min={0}
                  max={360}
                  value={Math.round(hsv.h)}
                  style={{
                    background:
                      'linear-gradient(to right, #ff3b30, #ffd60a, #34c759, #0a84ff, #af52de, #ff3b30)',
                  }}
                  onChange={(e) => update({ h: Number(e.target.value) })}
                />
              </label>
              <label className="kg-picker__range">
                <span>饱和</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(hsv.s * 100)}
                  style={{
                    background: `linear-gradient(to right, ${hsvToHex({ h: hsv.h, s: 0, v: hsv.v })}, ${satColor})`,
                  }}
                  onChange={(e) => update({ s: Number(e.target.value) / 100 })}
                />
              </label>
              <label className="kg-picker__range">
                <span>明度</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(hsv.v * 100)}
                  style={{
                    background: `linear-gradient(to right, #000000, ${valColor})`,
                  }}
                  onChange={(e) => update({ v: Number(e.target.value) / 100 })}
                />
              </label>
            </div>

            <div className="kg-picker__foot">
              <span className="kg-picker__preview" style={{ background: hex }} />
              <input
                className="kg-picker__hex"
                value={text}
                spellCheck={false}
                aria-label="颜色值"
                onChange={(e) => setText(e.target.value)}
                onBlur={commitText}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitText()
                  }
                }}
              />
              <button type="button" className="kg-picker__save" onClick={() => saveSlot(0)}>
                存 1
              </button>
              <button type="button" className="kg-picker__save" onClick={() => saveSlot(1)}>
                存 2
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
