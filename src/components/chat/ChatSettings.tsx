import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, KeyRound, Loader2, Wifi, X } from 'lucide-react'
import { getModelTraits, normalizeReasoning } from '../../core/ai/capabilities'
import { PROVIDERS, findProvider } from '../../core/ai/providers'
import type { AiFormat, AiSettings, Verbosity } from '../../core/ai/types'
import { cx } from '../../core/cx'
import { useChatStore } from '../../store/chatStore'

const FORMATS: { value: AiFormat; label: string }[] = [
  { value: 'openai', label: 'OpenAI 兼容（/chat/completions）' },
  { value: 'anthropic', label: 'Anthropic Messages' },
  { value: 'google', label: 'Google Gemini' },
]

const VERBOSITY: { value: Verbosity; label: string }[] = [
  { value: 'default', label: '默认' },
  { value: 'low', label: '简洁' },
  { value: 'medium', label: '标准' },
  { value: 'high', label: '详细' },
]

function NumberField(props: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
}) {
  const [text, setText] = useState(String(props.value))

  useEffect(() => {
    setText(String(props.value))
  }, [props.value])

  const commit = () => {
    const n = Number(text)
    if (text.trim() === '' || !Number.isFinite(n)) {
      setText(String(props.value))
      return
    }
    const clamped = Math.min(props.max, Math.max(props.min, n))
    setText(String(clamped))
    if (clamped !== props.value) props.onChange(clamped)
  }

  return (
    <label className="kg-ai-field">
      <span>{props.label}</span>
      <input
        className="kg-input"
        type="number"
        value={text}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            ;(e.target as HTMLInputElement).blur()
          }
        }}
      />
    </label>
  )
}

/** AI 接入设置：厂家预设 + 三种接口格式 + 连通性测试 + 模型抽屉 + 高级参数 */
export function ChatSettings({ embedded = false }: { embedded?: boolean } = {}) {
  const open = useChatStore((s) => s.settingsOpen)
  const setOpen = useChatStore((s) => s.setSettingsOpen)
  const settings = useChatStore((s) => s.settings)
  const models = useChatStore((s) => s.models)
  const testing = useChatStore((s) => s.testing)
  const tested = useChatStore((s) => s.tested)
  const testError = useChatStore((s) => s.testError)
  const update = useChatStore((s) => s.updateSettings)
  const applyProvider = useChatStore((s) => s.applyProvider)
  const testConnection = useChatStore((s) => s.testConnection)
  const provider = findProvider(settings.providerId)
  const traits = getModelTraits(settings)

  const [modelOpen, setModelOpen] = useState(false)
  const [query, setQuery] = useState('')
  const modelBoxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modelOpen) setModelOpen(false)
        else setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, modelOpen, setOpen])

  useEffect(() => {
    if (!modelOpen) return
    const onDown = (e: PointerEvent) => {
      if (!modelBoxRef.current?.contains(e.target as Node)) setModelOpen(false)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [modelOpen])

  if (!open && !embedded) return null

  const patch = (value: Partial<AiSettings>) => update(value)
  const suggestions = models.length > 0 ? models : (provider?.models ?? [])
  const keyword = query.trim().toLowerCase()
  const filtered = suggestions.filter((m) => m.toLowerCase().includes(keyword))
  const custom = query.trim()

  const chooseModel = (model: string) => {
    const nextTraits = getModelTraits({ ...settings, model })
    update({ model, reasoning: normalizeReasoning(settings.reasoning, nextTraits) })
    setModelOpen(false)
    setQuery('')
  }

  const form = (
    <div className="kg-ai-form">
          <label className="kg-ai-field">
            <span>服务商预设</span>
            <select
              className="kg-select"
              value={settings.providerId}
              onChange={(e) => applyProvider(e.target.value)}
            >
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {provider?.note && <em className="kg-ai-note">{provider.note}</em>}
          </label>

          <label className="kg-ai-field">
            <span>接口格式</span>
            <select
              className="kg-select"
              value={settings.format}
              onChange={(e) => patch({ format: e.target.value as AiFormat })}
            >
              {FORMATS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>

          <label className="kg-ai-field">
            <span>Base URL</span>
            <input
              className="kg-input"
              value={settings.baseURL}
              placeholder="https://api.example.com/v1"
              spellCheck={false}
              onChange={(e) => patch({ baseURL: e.target.value })}
            />
          </label>

          <label className="kg-ai-field">
            <span>API Key</span>
            <div className="kg-ai-key">
              <KeyRound size={14} />
              <input
                className="kg-input"
                type="password"
                value={settings.apiKey}
                placeholder="sk-…（只保存在本机浏览器）"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => patch({ apiKey: e.target.value })}
              />
            </div>
          </label>

          <div className="kg-ai-test">
            <button
              type="button"
              className="kg-btn"
              disabled={testing}
              onClick={() => void testConnection()}
            >
              {testing ? <Loader2 size={14} className="kg-spin" /> : <Wifi size={14} />}
              {testing ? '测试中…' : '测试连通性'}
            </button>
            {tested && (
              <span className="kg-ai-test__ok">
                已连接 · 取回 {models.length} 个模型
              </span>
            )}
            {testError && <span className="kg-ai-test__err">{testError}</span>}
            {!tested && !testError && (
              <span className="kg-ai-note">测试只读取模型列表，不会产生推理费用</span>
            )}
          </div>

          <div className="kg-ai-field" ref={modelBoxRef}>
            <span>模型</span>
            <button
              type="button"
              className="kg-ai-model"
              aria-expanded={modelOpen}
              onClick={() => {
                setModelOpen((v) => !v)
                setQuery('')
              }}
            >
              <span>{settings.model || '选择或输入模型'}</span>
              <ChevronDown size={14} className={cx('kg-ai-model__arrow', modelOpen && 'is-open')} />
            </button>

            {modelOpen && (
              <div className="kg-ai-model-pop">
                <input
                  className="kg-input"
                  autoFocus
                  value={query}
                  placeholder="搜索模型，或直接输入名称"
                  spellCheck={false}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="kg-ai-model-list">
                  {filtered.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={cx('kg-ai-model-item', m === settings.model && 'is-active')}
                      onClick={() => chooseModel(m)}
                    >
                      <span>{m}</span>
                      {m === settings.model && <Check size={13} />}
                    </button>
                  ))}
                  {custom && !filtered.includes(custom) && (
                    <button
                      type="button"
                      className="kg-ai-model-item is-custom"
                      onClick={() => chooseModel(custom)}
                    >
                      使用「{custom}」
                    </button>
                  )}
                  {filtered.length === 0 && !custom && (
                    <p className="kg-ai-note">
                      先点上方「测试连通性」取回模型，或直接输入模型名。
                    </p>
                  )}
                </div>
                <div className="kg-ai-model-foot">
                  {models.length > 0
                    ? `来自接口的 ${models.length} 个模型`
                    : `预设 ${suggestions.length} 个模型`}
                </div>
              </div>
            )}

            <em className="kg-ai-note">
              {traits.note}
              {traits.fast ? '；支持快速响应（对话底部可开关）' : ''}
              {traits.verbosity ? '；支持回答详细度' : ''}
            </em>
          </div>

          <details className="kg-ai-advanced">
            <summary>高级设置</summary>
            <div className="kg-ai-advanced__body">
              <div className="kg-ai-form__grid">
                <NumberField
                  label="上下文长度（tokens）"
                  value={settings.contextLimit}
                  min={1000}
                  max={10_000_000}
                  step={1000}
                  onChange={(contextLimit) => patch({ contextLimit })}
                />
                <label className="kg-ai-field">
                  <span>上下文策略</span>
                  <select
                    className="kg-select"
                    value={settings.contextMode}
                    onChange={(e) =>
                      patch({ contextMode: e.target.value as 'auto' | 'manual' })
                    }
                  >
                    <option value="auto">自动（按模型窗口尽量多带）</option>
                    <option value="manual">手动（按轮数 / 字数上限）</option>
                  </select>
                </label>
                {settings.contextMode === 'manual' && (
                  <>
                    <NumberField
                      label="只带最近多少轮对话"
                      value={settings.historyTurns}
                      min={1}
                      max={50}
                      step={1}
                      onChange={(historyTurns) => patch({ historyTurns })}
                    />
                    <NumberField
                      label="最多输入（字符）"
                      value={settings.maxInputChars}
                      min={200}
                      max={2_000_000}
                      step={1000}
                      onChange={(maxInputChars) => patch({ maxInputChars })}
                    />
                  </>
                )}
                <NumberField
                  label="最多输出（tokens）"
                  value={settings.maxOutputTokens}
                  min={64}
                  max={200_000}
                  step={64}
                  onChange={(maxOutputTokens) => patch({ maxOutputTokens })}
                />
                {traits.verbosity && (
                  <label className="kg-ai-field">
                    <span>回答详细度（GPT-5）</span>
                    <select
                      className="kg-select"
                      value={settings.verbosity}
                      onChange={(e) => patch({ verbosity: e.target.value as Verbosity })}
                    >
                      {VERBOSITY.map((v) => (
                        <option key={v.value} value={v.value}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <p className="kg-ai-note">
                上下文进度和输入字数在对话底部实时显示；修改地址、格式或服务商后需要重新测试连通性。
              </p>
            </div>
          </details>

          <details className="kg-ai-advanced">
            <summary>框内文本整理</summary>
            <div className="kg-ai-advanced__body">
              <label className="kg-ai-field">
                <span>整理用模型（留空跟随对话模型）</span>
                <input
                  className="kg-input"
                  value={settings.transformModel}
                  placeholder={settings.model || '跟随当前对话模型'}
                  spellCheck={false}
                  onChange={(e) => patch({ transformModel: e.target.value })}
                />
              </label>
              <label className="kg-toggle">
                <input
                  type="checkbox"
                  checked={settings.transformIncludeTitle}
                  onChange={(e) => patch({ transformIncludeTitle: e.target.checked })}
                />
                <span>连标题一起处理</span>
              </label>
              <label className="kg-toggle">
                <input
                  type="checkbox"
                  checked={settings.transformKeepParagraphs}
                  onChange={(e) => patch({ transformKeepParagraphs: e.target.checked })}
                />
                <span>优化口语表达时保留原有分段</span>
              </label>
              <p className="kg-ai-note">
                框内右下角的按钮用这两项配置调用模型：结果先预览，确认后才写回正文。
              </p>
            </div>
          </details>

          <p className="kg-ai-note">
            密钥只保存在本机 localStorage。部分厂家不允许浏览器直连，若请求被 CORS 拦截，
            可换成支持跨域的代理地址，或使用本地 Ollama / LM Studio。
          </p>
    </div>
  )

  if (embedded) return <div className="kg-ai-embedded">{form}</div>

  return createPortal(
    <div
      className="kg-ai-modal"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false)
      }}
    >
      <div className="kg-ai-modal__panel" role="dialog" aria-label="AI 接入设置">
        <header className="kg-ai-modal__head">
          <h2>AI 接入设置</h2>
          <button type="button" className="kg-iconbtn" aria-label="关闭设置" onClick={() => setOpen(false)}>
            <X size={16} />
          </button>
        </header>
        {form}
      </div>
    </div>,
    document.body,
  )
}
