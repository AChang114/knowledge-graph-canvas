import { useEffect, useState } from 'react'
import { Bold, Highlighter, Italic, List, ListOrdered } from 'lucide-react'
import { cx } from '../../core/cx'
import { FONT_SIZES, HIGHLIGHT_SWATCHES, TEXT_SWATCHES } from '../../core/palette'
import {
  getCapturedRange,
  getEditingBody,
  removeStyleFromSelection,
  wrapRangeWithStyle,
} from '../../core/richText'
import { useEditorStore } from '../../store/editorStore'

function syncBody(nodeId: string, el: HTMLElement): void {
  useEditorStore
    .getState()
    .updateNode(nodeId, { body: el.innerHTML }, { coalesceKey: `text:${nodeId}` })
}

/** 选中正文文字时浮出的格式条（浏览器原生 execCommand，零依赖） */
export function FormatBar() {
  const draft = useEditorStore((s) => s.anchorDraft)
  const editingId = useEditorStore((s) => s.editingNodeId)
  const [, force] = useState(0)

  useEffect(() => {
    if (!draft || !editingId) return
    const update = () => force((t) => t + 1)
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [draft, editingId])

  if (!draft || !editingId || !getEditingBody()) return null

  const run = (command: string, value?: string) => {
    const body = getEditingBody()
    if (!body) return
    body.focus({ preventScroll: true })
    document.execCommand('styleWithCSS', false, 'true')
    document.execCommand(command, false, value)
    syncBody(editingId, body)
    force((t) => t + 1)
  }

  const active = (command: string) => {
    try {
      return document.queryCommandState(command)
    } catch {
      return false
    }
  }

  const clearStyle = (property: string) => {
    const body = getEditingBody()
    const range = getCapturedRange(editingId)
    if (!body || !range) return
    const html = removeStyleFromSelection(range, property)
    if (html === null) return
    body.focus({ preventScroll: true })
    syncBody(editingId, body)
    force((t) => t + 1)
  }

  const applyStyle = (style: Record<string, string>) => {
    const body = getEditingBody()
    const range = getCapturedRange(editingId)
    if (!body || !range) return
    const html = wrapRangeWithStyle(range, style)
    if (html === null) return
    body.focus({ preventScroll: true })
    syncBody(editingId, body)
    force((t) => t + 1)
  }

  const setSize = (size: string) => {
    const body = getEditingBody()
    if (!body) return
    if (!size) {
      clearStyle('font-size')
      return
    }
    applyStyle({ 'font-size': size })
  }

  return (
    <div
      className="kg-formatbar"
      style={{ left: draft.x + 10, top: draft.y - 50 }}
      onPointerDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        className={cx('kg-iconbtn', active('bold') && 'is-active')}
        aria-label="加粗"
        onClick={() => run('bold')}
      >
        <Bold size={15} />
      </button>
      <button
        type="button"
        className={cx('kg-iconbtn', active('italic') && 'is-active')}
        aria-label="倾斜"
        onClick={() => run('italic')}
      >
        <Italic size={15} />
      </button>

      <select
        className="kg-formatbar__size"
        aria-label="字号"
        value=""
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => {
          setSize(e.target.value)
          e.currentTarget.value = ''
        }}
      >
        <option value="">字号</option>
        {FONT_SIZES.map((size) => (
          <option key={size} value={size}>
            {size.replace('px', '')}
          </option>
        ))}
      </select>

      <div className="kg-formatbar__swatches">
        {TEXT_SWATCHES.map((swatch) => (
          <button
            key={swatch.id}
            type="button"
            className="kg-swatch kg-swatch--sm"
            style={{ background: swatch.value }}
            title={`文字颜色：${swatch.label}`}
            onClick={() =>
              swatch.id === 'default'
                ? clearStyle('color')
                : applyStyle({ color: swatch.value })
            }
          />
        ))}
      </div>

      <div className="kg-formatbar__swatches">
        {HIGHLIGHT_SWATCHES.map((swatch) => (
          <button
            key={swatch.id}
            type="button"
            className="kg-swatch kg-swatch--sm"
            style={{ background: swatch.value }}
            title={`高亮：${swatch.label}`}
            onClick={() => applyStyle({ 'background-color': swatch.value })}
          />
        ))}
        <button
          type="button"
          className="kg-iconbtn"
          aria-label="取消高亮"
          title="取消高亮"
          onClick={() => clearStyle('background-color')}
        >
          <Highlighter size={15} />
        </button>
      </div>

      <div className="kg-formatbar__divider" />

      <button
        type="button"
        className={cx('kg-iconbtn', active('insertUnorderedList') && 'is-active')}
        aria-label="无序列表"
        onClick={() => run('insertUnorderedList')}
      >
        <List size={15} />
      </button>
      <button
        type="button"
        className={cx('kg-iconbtn', active('insertOrderedList') && 'is-active')}
        aria-label="有序列表"
        onClick={() => run('insertOrderedList')}
      >
        <ListOrdered size={15} />
      </button>
    </div>
  )
}
