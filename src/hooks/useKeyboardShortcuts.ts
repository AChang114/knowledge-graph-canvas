import { useEffect } from 'react'
import { matchesShortcut } from '../core/shortcuts'
import { canvasRefs } from '../core/canvasRefs'
import { clientToWorld } from '../core/viewport'
import {
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
} from '../types/board'
import { useEditorStore } from '../store/editorStore'
import { useSettingsStore } from '../store/settingsStore'

function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
}

/** 全局快捷键。撤销/重做在任何状态下都走图谱级历史；绑定可在设置里改。 */
export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const s = useEditorStore.getState()
      if (!s.board) return
      const binds = useSettingsStore.getState().shortcuts
      const hit = (action: keyof typeof binds) => matchesShortcut(e, binds[action])

      if (e.key === 'Escape') {
        if (s.pending) s.setPending(null)
        else if (s.editingNodeId) {
          s.setEditingNode(null)
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        } else if (s.tool === 'knife') {
          s.setCutPreview(null)
          s.setTool('select')
        } else if (s.cutPreview || s.selectedBoundaryId) {
          s.setCutPreview(null)
          s.setSelectedBoundary(null)
        } else s.clearSelection()
        return
      }

      // 普通输入框（对话、设置、标题）保留浏览器自带的撤销 / 全选
      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')
      ) {
        return
      }

      if (hit('undo')) {
        e.preventDefault()
        s.undo()
        return
      }
      if (hit('redo') || (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        s.redo()
        return
      }

      // 以下快捷键在输入文字时不生效
      if (isTextTarget(e.target)) return

      if (hit('edit')) {
        if (s.selection.nodeIds.length !== 1) return
        // 焦点在按钮 / 链接等控件上时，Enter 应该交给控件本身
        if (e.target instanceof HTMLElement && e.target.closest('button, a, select')) return
        e.preventDefault()
        s.setEditingNode(s.selection.nodeIds[0])
        return
      }

      if (hit('delete')) {
        e.preventDefault()
        s.deleteSelection()
        return
      }
      if (hit('selectAll')) {
        e.preventDefault()
        s.selectAll()
        return
      }
      if (hit('copy')) {
        s.copySelection()
        return
      }
      if (hit('paste')) {
        e.preventDefault()
        s.pasteClipboard()
        return
      }
      if (hit('newNode')) {
        const canvas = canvasRefs.canvas
        if (!canvas) return
        e.preventDefault()
        const rect = canvas.getBoundingClientRect()
        const world = clientToWorld(
          rect,
          s.viewport,
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        )
        const id = s.addNode({
          x: world.x - DEFAULT_NODE_WIDTH / 2,
          y: world.y - DEFAULT_NODE_HEIGHT / 2,
        })
        s.setEditingNode(id)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
