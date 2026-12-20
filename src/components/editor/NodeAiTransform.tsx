import { createPortal } from 'react-dom'
import { Loader2, Sparkles, TriangleAlert, X } from 'lucide-react'
import { TRANSFORM_OPTIONS } from '../../core/ai/transform'
import { useChatStore } from '../../store/chatStore'
import { useEditorStore } from '../../store/editorStore'

/** 框内文本整理：运行中 / 失败 / 结果预览；确认后才写回正文 */
export function NodeAiTransform() {
  const job = useEditorStore((s) => s.aiTransform)
  const apply = useEditorStore((s) => s.applyAiTransform)
  const cancel = useEditorStore((s) => s.cancelAiTransform)
  if (!job) return null

  const option = TRANSFORM_OPTIONS.find((item) => item.kind === job.kind)
  const running = job.status === 'running'
  const failed = job.status === 'error'
  const done = job.status === 'done'
  const empty = !job.original.trim()
  const textChanged = done && job.result.trim() !== job.original.trim()

  return createPortal(
    <div className="kg-ai-modal">
      <div className="kg-ai-modal__panel kg-transform" role="dialog" aria-label="文本整理预览">
        <header className="kg-ai-modal__head">
          <h2 className="kg-transform__title">
            <Sparkles size={15} />
            {option?.label ?? '文本整理'}
          </h2>
          <button type="button" className="kg-iconbtn" aria-label="关闭" onClick={cancel}>
            <X size={16} />
          </button>
        </header>

        <p className="kg-transform__meta">
          框：{job.title.trim() || '（无标题）'}
          {option ? ` · ${option.hint}` : ''}
        </p>

        {running && (
          <p className="kg-transform__state">
            <Loader2 size={14} className="kg-spin" />
            正在调用模型整理，这一步可能要十几秒…
          </p>
        )}

        {failed && (
          <div className="kg-transform__state is-error">
            <TriangleAlert size={14} />
            <span>{job.error ?? '整理失败'}</span>
          </div>
        )}

        {done && (
          <>
            {!textChanged && (
              <p className="kg-transform__state">
                模型认为这段文字不需要改动。
              </p>
            )}
            <div className="kg-transform__grid">
              <section className="kg-transform__pane">
                <h3>原文{empty ? '（空）' : ''}</h3>
                <pre>{job.original || '—'}</pre>
              </section>
              <section className="kg-transform__pane is-result">
                <h3>
                  处理后
                  {job.resultTitle ? ` · 标题：${job.resultTitle}` : ''}
                </h3>
                <pre>{job.result || '—'}</pre>
              </section>
            </div>
          </>
        )}

        <footer className="kg-transform__foot">
          {failed && (
            <button
              type="button"
              className="kg-btn"
              onClick={() => {
                cancel()
                useChatStore.getState().setSettingsOpen(true)
              }}
            >
              打开 AI 设置
            </button>
          )}
          <button type="button" className="kg-btn" onClick={cancel}>
            {running ? '停止' : '取消'}
          </button>
          <button
            type="button"
            className="kg-btn kg-btn--primary"
            disabled={!done || !job.result.trim() || !textChanged}
            onClick={apply}
          >
            应用到框内
          </button>
        </footer>
        {done && (
          <p className="kg-ai-note">
            写回后可以用 Ctrl+Z 一次撤销；原有的连线与层级不受影响。
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}
