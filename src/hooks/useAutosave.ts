import { useEffect } from 'react'
import { saveNow } from '../core/persist'
import { useEditorStore } from '../store/editorStore'
import { useSettingsStore } from '../store/settingsStore'

/** 图谱或视口变化后，防抖写入本地存储（间隔可在设置里调） */
export function useAutosave(): void {
  const delay = useSettingsStore((s) => s.autosaveDelay)
  useEffect(() => {
    let timer: number | undefined

    const flush = () => {
      window.clearTimeout(timer)
      timer = undefined
      saveNow().catch((err) => console.error('自动保存失败', err))
    }

    const unsubscribe = useEditorStore.subscribe((state, prev) => {
      // 事务进行中（拖动 / 调尺寸）不落盘，避免把中间态或待弹回的位置写进去
      const transactionEnded = Boolean(prev.txSnapshot) && !state.txSnapshot
      if (state.board === prev.board && state.viewport === prev.viewport && !transactionEnded) return
      if (state.txSnapshot) {
        window.clearTimeout(timer)
        return
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        saveNow().catch((err) => console.error('自动保存失败', err))
      }, delay)
    })

    // 多开 / 关窗：切到别的窗口或关闭前立即落盘，避免防抖中的修改丢失
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)

    return () => {
      unsubscribe()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
    }
  }, [delay])
}
