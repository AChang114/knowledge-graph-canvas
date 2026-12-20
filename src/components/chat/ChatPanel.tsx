import { useEffect, useMemo, useRef, useState } from 'react'
import { History, Plus, Send, Settings, Sparkles, Square, Trash2, TriangleAlert, X } from 'lucide-react'
import { getModelTraits } from '../../core/ai/capabilities'
import { isConfigured } from '../../core/ai/client'
import { findProvider } from '../../core/ai/providers'
import { formatTokens, planPrompt } from '../../core/ai/tokens'
import type { ChatMessage, ReasoningEffort } from '../../core/ai/types'
import {
  CANVAS_MIN_WIDTH,
  CHAT_MAX_WIDTH,
  CHAT_MIN_WIDTH,
  INSPECTOR_WIDTH,
} from '../../core/ai/types'
import { cx } from '../../core/cx'
import { useChatStore } from '../../store/chatStore'
import { useEditorStore } from '../../store/editorStore'
import { ChatSettings } from './ChatSettings'

const REASONING_LABELS: Record<ReasoningEffort, string> = {
  off: '关闭',
  minimal: '最小',
  low: '低',
  medium: '中',
  high: '高',
}

/** 面板最大宽度：至少给画布留出安全宽度，属性栏正常显示时也扣掉 */
function maxWidthForViewport(): number {
  const inspector = window.innerWidth > 920 ? INSPECTOR_WIDTH : 0
  const safe = window.innerWidth - CANVAS_MIN_WIDTH - inspector
  return Math.max(CHAT_MIN_WIDTH, Math.min(CHAT_MAX_WIDTH, safe))
}

/** 轻量 Markdown：标题、列表、引用、分割线、粗斜体、行内代码、链接、代码块 */
function inlineNodes(text: string, prefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g
  let last = 0
  let index = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    const token = match[0]
    const key = `${prefix}-${index++}`
    if (token.startsWith('**')) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith('`')) {
      nodes.push(
        <code key={key} className="kg-md__code">
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('*')) {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>)
    } else {
      const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token)
      nodes.push(
        <a key={key} href={link?.[2] ?? '#'} target="_blank" rel="noreferrer">
          {link?.[1] ?? token}
        </a>,
      )
    }
    last = re.lastIndex
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

function MarkdownBlocks({ text, prefix }: { text: string; prefix: string }) {
  const out: React.ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let key = 0
  const flush = () => {
    if (!list) return
    const Tag = list.ordered ? 'ol' : 'ul'
    out.push(
      <Tag key={`${prefix}-list${key++}`} className="kg-md__list">
        {list.items.map((item, i) => (
          <li key={i}>{inlineNodes(item, `${prefix}-li${key}-${i}`)}</li>
        ))}
      </Tag>,
    )
    list = null
  }

  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '')
    const trimmed = line.trim()
    if (!trimmed) {
      flush()
      continue
    }
    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed)
    if (heading) {
      flush()
      const level = Math.min(4, heading[1].length)
      out.push(
        <div key={`${prefix}-h${key++}`} className={`kg-md__h kg-md__h${level}`}>
          {inlineNodes(heading[2], `${prefix}-h${key}`)}
        </div>,
      )
      continue
    }
    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed)
    const numbered = /^\d+[.)]\s+(.+)$/.exec(trimmed)
    if (bullet || numbered) {
      const ordered = Boolean(numbered)
      if (!list || list.ordered !== ordered) {
        flush()
        list = { ordered, items: [] }
      }
      list.items.push((bullet?.[1] ?? numbered?.[1]) as string)
      continue
    }
    if (/^[-*_]{3,}$/.test(trimmed)) {
      flush()
      out.push(<hr key={`${prefix}-hr${key++}`} className="kg-md__hr" />)
      continue
    }
    const quote = /^>\s?(.*)$/.exec(trimmed)
    if (quote) {
      flush()
      out.push(
        <blockquote key={`${prefix}-q${key++}`} className="kg-md__quote">
          {inlineNodes(quote[1], `${prefix}-q${key}`)}
        </blockquote>,
      )
      continue
    }
    flush()
    out.push(
      <p key={`${prefix}-p${key++}`} className="kg-md__p">
        {inlineNodes(line, `${prefix}-p${key}`)}
      </p>,
    )
  }
  flush()
  return <>{out}</>
}

function MessageBody({ text }: { text: string }) {
  const parts = text.split(/```/)
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <pre key={index} className="kg-msg__code">
            {part.replace(/^[^\n]*\n/, '')}
          </pre>
        ) : part ? (
          <MarkdownBlocks key={index} text={part} prefix={`md${index}`} />
        ) : null,
      )}
    </>
  )
}

function MessageView({ message, streaming }: { message: ChatMessage; streaming: boolean }) {
  return (
    <div className={cx('kg-msg', `kg-msg--${message.role}`, message.error && 'is-error')}>
      <div className="kg-msg__role">{message.role === 'user' ? '你' : 'AI'}</div>
      {message.reasoning ? (
        <details className="kg-msg__reasoning">
          <summary>思考过程</summary>
          <div>{message.reasoning}</div>
        </details>
      ) : null}
      <div className="kg-msg__bubble">
        {message.content ? (
          <MessageBody text={message.content} />
        ) : (
          <span className="kg-chat__typing">{streaming ? '思考中…' : '（空）'}</span>
        )}
      </div>
    </div>
  )
}

export function ChatPanel() {
  const open = useChatStore((s) => s.open)
  const width = useChatStore((s) => s.width)
  const settings = useChatStore((s) => s.settings)
  const settingsOpen = useChatStore((s) => s.settingsOpen)
  const conversations = useChatStore((s) => s.conversations)
  const activeId = useChatStore((s) => s.activeId)
  const streaming = useChatStore((s) => s.streaming)
  const error = useChatStore((s) => s.error)
  const boardId = useEditorStore((s) => s.board?.id ?? null)

  const [input, setInput] = useState('')
  const [listOpen, setListOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const histRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stickRef = useRef(true)

  const conversation = conversations.find((c) => c.id === activeId) ?? null
  const provider = findProvider(settings.providerId)
  const configured = isConfigured(settings)

  useEffect(() => {
    if (boardId) useChatStore.getState().loadBoard(boardId)
  }, [boardId])

  useEffect(() => {
    const clamp = () => {
      const max = maxWidthForViewport()
      if (useChatStore.getState().width > max) useChatStore.getState().setWidth(max)
    }
    clamp()
    window.addEventListener('resize', clamp)
    return () => window.removeEventListener('resize', clamp)
  }, [])

  useEffect(() => {
    if (!listOpen) return
    const onDown = (e: PointerEvent) => {
      if (!histRef.current?.contains(e.target as Node)) setListOpen(false)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [listOpen])

  const messages = conversation?.messages ?? []
  useEffect(() => {
    const el = scrollRef.current
    if (el && stickRef.current) el.scrollTop = el.scrollHeight
  }, [messages, streaming])

  const plan = useMemo(
    () => (conversation ? planPrompt(conversation.messages, settings) : null),
    [conversation, settings],
  )
  const inputTokens = plan?.inputTokens ?? 0
  const ratio = settings.contextLimit > 0 ? inputTokens / settings.contextLimit : 0
  const traits = getModelTraits(settings)

  if (!open) return null

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startWidth = width
    document.body.classList.add('kg-chat-resizing')
    const onMove = (ev: PointerEvent) => {
      const max = maxWidthForViewport()
      useChatStore
        .getState()
        .setWidth(Math.min(max, Math.max(CHAT_MIN_WIDTH, startWidth + ev.clientX - startX)))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.classList.remove('kg-chat-resizing')
      const current = useChatStore.getState().width
      useChatStore.getState().setWidth(current)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const send = () => {
    const text = input.trim()
    if (!text || streaming) return
    if (!configured) {
      useChatStore.getState().setSettingsOpen(true)
      return
    }
    setInput('')
    stickRef.current = true
    void useChatStore.getState().send(text)
  }

  return (
    <aside className="kg-chat" style={{ width }} aria-label="AI 对话">
      <header className="kg-chat__head">
        <div className="kg-chat__title-row">
          <input
            className="kg-chat__title"
            value={conversation?.title ?? ''}
            placeholder="新对话"
            aria-label="对话名称"
            disabled={!conversation}
            onChange={(e) => {
              if (activeId) useChatStore.getState().renameConversation(activeId, e.target.value)
            }}
          />
          <button
            type="button"
            className="kg-iconbtn"
            title="新对话"
            aria-label="新对话"
            onClick={() => {
              useChatStore.getState().newConversation()
              setListOpen(false)
            }}
          >
            <Plus size={16} />
          </button>
          <div className="kg-chat__hist" ref={histRef}>
            <button
              type="button"
              className={cx('kg-iconbtn', listOpen && 'is-active')}
              title="历史对话"
              aria-label="历史对话"
              onClick={() => setListOpen((v) => !v)}
            >
              <History size={16} />
            </button>
            {listOpen && (
              <div className="kg-chat__history">
                <div className="kg-chat__history-head">历史对话</div>
                {conversations.length === 0 ? (
                  <p className="kg-chat__history-empty">还没有对话</p>
                ) : (
                  conversations.map((c) => (
                    <div key={c.id} className={cx('kg-chat__history-row', c.id === activeId && 'is-active')}>
                      <button
                        type="button"
                        className="kg-chat__history-open"
                        onClick={() => {
                          useChatStore.getState().selectConversation(c.id)
                          setListOpen(false)
                        }}
                      >
                        <span>{c.title || '新对话'}</span>
                        <em>{c.messages.filter((m) => m.role === 'user').length} 条</em>
                      </button>
                      <button
                        type="button"
                        className="kg-iconbtn"
                        title="删除这个对话"
                        aria-label="删除这个对话"
                        onClick={() => useChatStore.getState().deleteConversation(c.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            className="kg-iconbtn"
            title="AI 接入设置"
            aria-label="AI 接入设置"
            onClick={() => useChatStore.getState().setSettingsOpen(true)}
          >
            <Settings size={16} />
          </button>
          <button
            type="button"
            className="kg-iconbtn"
            title="收起对话"
            aria-label="收起对话"
            onClick={() => useChatStore.getState().setOpen(false)}
          >
            <X size={16} />
          </button>
        </div>
        <div className="kg-chat__meta">
          <span className="kg-chat__provider">
            {provider?.name ?? '自定义'} · {settings.model || '未选择模型'}
          </span>
          <label className="kg-chat__effort-inline" title={traits.note}>
            <span>思考强度</span>
            <select
              value={settings.reasoning}
              disabled={
                traits.mode === 'none' || traits.mode === 'fixed' || traits.efforts.length === 0
              }
              onChange={(e) =>
                useChatStore.getState().updateSettings({
                  reasoning: e.target.value as typeof settings.reasoning,
                })
              }
            >
              {traits.mode === 'none' || traits.mode === 'fixed' ? (
                <option value={settings.reasoning}>
                  {traits.mode === 'fixed' ? '模型固定思考' : '按模型默认'}
                </option>
              ) : traits.efforts.length > 0 ? (
                traits.efforts.map((value) => (
                  <option key={value} value={value}>
                    {value === 'off'
                      ? traits.mode === 'openai-effort'
                        ? '默认'
                        : traits.mode === 'gemini-level'
                          ? '最低'
                          : '关闭'
                      : REASONING_LABELS[value]}
                  </option>
                ))
              ) : (
                <option value={settings.reasoning}>按模型默认</option>
              )}
            </select>
          </label>
          <span className={cx('kg-chat__status', configured ? 'is-ok' : 'is-off')}>
            {configured ? '已配置' : '未配置'}
          </span>
        </div>
      </header>

      <div
        className="kg-chat__messages"
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
        }}
      >
        {messages.length === 0 ? (
          <div className="kg-chat__empty">
            <Sparkles size={26} />
            <p>
              {configured
                ? '问点什么，或让它帮你把这张图谱里的想法理一理。'
                : '先接入一个模型，才能开始对话。'}
            </p>
            <button
              type="button"
              className="kg-btn"
              onClick={() => {
                if (!configured) {
                  useChatStore.getState().setSettingsOpen(true)
                  return
                }
                if (!conversation) useChatStore.getState().newConversation()
                requestAnimationFrame(() => inputRef.current?.focus())
              }}
            >
              {configured ? (conversation ? '开始输入' : '新建对话') : '打开 AI 设置'}
            </button>
          </div>
        ) : (
          messages.map((message) => (
            <MessageView
              key={message.id}
              message={message}
              streaming={streaming && message.role === 'assistant'}
            />
          ))
        )}
        {plan && plan.dropped > 0 && (
          <p className="kg-chat__trim">
            为放进上下文，已省略较早的 {plan.dropped} 条消息
            {plan.truncated ? '，并截断了最新一条' : ''}
          </p>
        )}
      </div>

      {error && (
        <div className="kg-chat__error">
          <span>
            <TriangleAlert size={13} /> {error}
          </span>
          <button
            type="button"
            className="kg-iconbtn"
            aria-label="关闭提示"
            onClick={() => useChatStore.getState().setError(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}

      <footer className="kg-chat__composer">
        <div className="kg-chat__effort">
          <span>思考强度</span>
          {traits.mode === 'none' || traits.mode === 'fixed' ? (
            <span className="kg-chat__effort-note" title={traits.note}>
              {traits.mode === 'fixed' ? '模型固定思考' : '按模型默认'}
            </span>
          ) : (
            <div className="kg-chat__effort-btns">
              {traits.efforts.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={cx(settings.reasoning === value && 'is-active')}
                  title={traits.note}
                  onClick={() => useChatStore.getState().updateSettings({ reasoning: value })}
                >
                  {value === 'off'
                    ? traits.mode === 'openai-effort'
                      ? '默认'
                      : traits.mode === 'gemini-level'
                        ? '最低'
                        : '关闭'
                    : REASONING_LABELS[value]}
                </button>
              ))}
            </div>
          )}
          {traits.fast && (
            <label
              className="kg-chat__fast"
              title="service_tier: priority，通常更快，费用也更高"
            >
              <input
                type="checkbox"
                checked={settings.fast}
                onChange={(e) => useChatStore.getState().updateSettings({ fast: e.target.checked })}
              />
              快速响应
            </label>
          )}
        </div>
        <textarea
          ref={inputRef}
          className="kg-chat__input"
          value={input}
          rows={3}
          maxLength={settings.maxInputChars}
          placeholder={configured ? '问点什么…（Enter 发送，Shift+Enter 换行）' : '先在设置里接入模型'}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="kg-chat__foot">
          <span
            className={cx(
              'kg-chat__meter',
              ratio > 0.95 ? 'is-over' : ratio > 0.8 ? 'is-warn' : '',
            )}
            title={`估算上下文 ${inputTokens} tokens / ${settings.contextLimit} tokens；最多输出 ${settings.maxOutputTokens} tokens`}
          >
            上下文 ≈ {formatTokens(inputTokens)} / {formatTokens(settings.contextLimit)}
          </span>
          <span className="kg-chat__chars" title="输入字数 / 最多输入字数">
            {input.length}/{settings.maxInputChars}
          </span>
          {streaming ? (
            <button
              type="button"
              className="kg-chat__send kg-chat__send--stop"
              title="停止生成"
              aria-label="停止生成"
              onClick={() => useChatStore.getState().stop()}
            >
              <Square size={13} />
            </button>
          ) : (
            <button
              type="button"
              className="kg-chat__send"
              title="发送"
              aria-label="发送"
              disabled={!input.trim()}
              onClick={send}
            >
              <Send size={15} />
            </button>
          )}
        </div>
      </footer>

      <div
        className="kg-chat__resizer"
        role="separator"
        aria-label="调整对话宽度"
        aria-orientation="vertical"
        title="调整对话宽度"
        onPointerDown={startResize}
      />

      {settingsOpen && <ChatSettings />}
    </aside>
  )
}
