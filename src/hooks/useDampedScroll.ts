import { useEffect, type RefObject } from 'react'
import { SCROLL_DAMP } from '../core/motion'

/**
 * 给滚动容器加阻尼：滚轮只更新目标位置，实际 scrollTop 用 rAF 缓动逼近。
 * 指针在输入控件上时仍然接管（设置页里主要是滑杆 / 下拉），避免两套滚动手感。
 */
export function useDampedScroll(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    let target = el.scrollTop
    let raf = 0
    let tracking = false

    const max = () => Math.max(0, el.scrollHeight - el.clientHeight)

    const step = () => {
      const diff = target - el.scrollTop
      if (Math.abs(diff) < 0.5) {
        el.scrollTop = target
        raf = 0
        return
      }
      el.scrollTop += diff * SCROLL_DAMP
      raf = requestAnimationFrame(step)
    }

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return
      const limit = max()
      if (limit <= 0) return
      e.preventDefault()
      if (!tracking) {
        target = el.scrollTop
        tracking = true
      }
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      target = Math.max(0, Math.min(limit, target + delta))
      if (!raf) raf = requestAnimationFrame(step)
    }

    // 用户自己拖动滚动条 / 触控板惯性时，把目标同步过去，别打架
    const onScroll = () => {
      if (!raf) target = el.scrollTop
    }
    const onPointerUp = () => {
      tracking = false
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('scroll', onScroll)
      window.removeEventListener('pointerup', onPointerUp)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [ref, enabled])
}
