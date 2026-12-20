import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Database,
  Info,
  Keyboard,
  Moon,
  Palette,
  RotateCcw,
  Sparkles,
  Sun,
  X,
} from 'lucide-react'
import { SHORTCUT_GROUPS, SHORTCUT_BINDINGS, bindingFromEvent, formatBinding, type ShortcutAction } from '../../core/shortcuts'
import {
  backupAllBoards,
  chooseStorageDirectory,
  clearStorageDirectory,
  inspectStorageDirectory,
  isDirectoryPickerSupported,
  requestStoragePermission,
  type StorageDirInfo,
} from '../../core/fileStore'
import { ChatSettings } from '../chat/ChatSettings'
import { useSettingsStore } from '../../store/settingsStore'
import { useThemeStore } from '../../store/themeStore'
import { useDampedScroll } from '../../hooks/useDampedScroll'
import {
  ensureMicPermission,
  listMicDevices,
  type MicDevice,
} from '../../core/audioMeter'

type Tab = 'appearance' | 'ai' | 'shortcuts' | 'data' | 'about'

const TABS: { id: Tab; label: string; icon: typeof Palette }[] = [
  { id: 'appearance', label: '外观与网格', icon: Palette },
  { id: 'ai', label: 'AI 接入', icon: Sparkles },
  { id: 'shortcuts', label: '快捷键', icon: Keyboard },
  { id: 'data', label: '数据与保存', icon: Database },
  { id: 'about', label: '关于', icon: Info },
]

function Toggle(props: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="kg-toggle">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      <span />
    </label>
  )
}

export function SettingsPage() {
  const open = useSettingsStore((s) => s.settingsOpen)
  const setOpen = useSettingsStore((s) => s.setSettingsOpen)
  const gridVisible = useSettingsStore((s) => s.gridVisible)
  const gridSize = useSettingsStore((s) => s.gridSize)
  const gridAngle = useSettingsStore((s) => s.gridAngle)
  const showHints = useSettingsStore((s) => s.showHints)
  const autosaveDelay = useSettingsStore((s) => s.autosaveDelay)
  const storageDirName = useSettingsStore((s) => s.storageDirName)
  const autoBackup = useSettingsStore((s) => s.autoBackup)
  const speechLang = useSettingsStore((s) => s.speechLang)
  const micDeviceId = useSettingsStore((s) => s.micDeviceId)
  const [micDevices, setMicDevices] = useState<MicDevice[]>([])
  const [micGranted, setMicGranted] = useState(false)
  const update = useSettingsStore((s) => s.update)
  const reset = useSettingsStore((s) => s.reset)
  const theme = useThemeStore((s) => s.theme)
  const setTheme = useThemeStore((s) => s.setTheme)
  const [tab, setTab] = useState<Tab>('appearance')
  const [dirInfo, setDirInfo] = useState<StorageDirInfo | null>(null)
  const [dirBusy, setDirBusy] = useState(false)
  const [dirMessage, setDirMessage] = useState('')
  const [backupMessage, setBackupMessage] = useState('')
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const shortcuts = useSettingsStore((s) => s.shortcuts)
  const contentRef = useRef<HTMLDivElement>(null)
  useDampedScroll(contentRef, open)

  const refreshMicDevices = async () => {
    const granted = await ensureMicPermission()
    setMicGranted(granted)
    setMicDevices(await listMicDevices())
  }

  useEffect(() => {
    if (!open || tab !== 'appearance') return
    let cancelled = false
    listMicDevices()
      .then((devices) => {
        if (!cancelled) setMicDevices(devices)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, tab])

  // 录制新按键：下一个按下的组合键即写回绑定，Esc 取消
  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecording(null)
        return
      }
      const binding = bindingFromEvent(e)
      if (!binding) return
      update({ shortcuts: { ...useSettingsStore.getState().shortcuts, [recording]: binding } })
      setRecording(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, update])

  const refreshDir = async () => {
    const info = await inspectStorageDirectory()
    setDirInfo(info)
    if (info.name !== storageDirName) update({ storageDirName: info.name })
  }

  useEffect(() => {
    if (!open || tab !== 'data') return
    let cancelled = false
    inspectStorageDirectory()
      .then((info) => {
        if (cancelled) return
        setDirInfo(info)
        if (info.name !== storageDirName) update({ storageDirName: info.name })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, tab, storageDirName, update])

  const pickFolder = async () => {
    setDirBusy(true)
    setDirMessage('')
    try {
      const handle = await chooseStorageDirectory()
      setDirInfo({ supported: true, name: handle.name, permission: 'granted' })
      update({ storageDirName: handle.name })
      setDirMessage(`已选择：${handle.name}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : '选择文件夹失败'
      if (!/abort/i.test(message)) setDirMessage(message)
    } finally {
      setDirBusy(false)
    }
  }

  const reauthorize = async () => {
    setDirBusy(true)
    setDirMessage('')
    try {
      const permission = await requestStoragePermission()
      if (permission === 'granted') {
        setDirMessage('已重新授权')
        await refreshDir()
      } else {
        setDirMessage('没有获得写入权限')
      }
    } catch {
      setDirMessage('授权失败')
    } finally {
      setDirBusy(false)
    }
  }

  const backupAll = async () => {
    setDirBusy(true)
    setBackupMessage('')
    try {
      const result = await backupAllBoards()
      if (result.total === 0) setBackupMessage('还没有图谱可备份')
      else if (result.ok === 0) setBackupMessage('备份失败：请先选择文件夹并授权')
      else {
        setBackupMessage(
          `已备份 ${result.ok}/${result.total} 张图谱${
            result.failed ? `，失败 ${result.failed}` : ''
          }`,
        )
      }
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : '备份失败')
    } finally {
      setDirBusy(false)
    }
  }

  const clearFolder = async () => {
    await clearStorageDirectory()
    update({ storageDirName: '', autoBackup: false })
    setDirInfo({ supported: isDirectoryPickerSupported(), name: '', permission: 'none' })
    setDirMessage('已清除文件储存位置')
  }

  const resetAll = async () => {
    await clearStorageDirectory()
    reset()
    setDirInfo(null)
    setDirMessage('已恢复默认设置')
  }

  const supported = dirInfo?.supported ?? isDirectoryPickerSupported()
  const permissionText =
    dirInfo?.permission === 'granted'
      ? '已授权'
      : dirInfo?.permission === 'prompt'
        ? '需要重新授权'
        : dirInfo?.permission === 'denied'
          ? '已拒绝'
          : '未选择'

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  if (!open) return null

  return createPortal(
    <div
      className="kg-settings"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false)
      }}
    >
      <div className="kg-settings__panel" role="dialog" aria-label="设置">
        <header className="kg-settings__head">
          <h2>设置</h2>
          <button
            type="button"
            className="kg-iconbtn"
            aria-label="关闭设置"
            onClick={() => setOpen(false)}
          >
            <X size={17} />
          </button>
        </header>

        <div className="kg-settings__body">
          <nav className="kg-settings__nav">
            {TABS.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`kg-settings__tab${tab === item.id ? ' is-active' : ''}`}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={15} />
                  {item.label}
                </button>
              )
            })}
          </nav>

          <div className="kg-settings__content" ref={contentRef}>
            {tab === 'appearance' && (
              <>
                <section className="kg-settings__section">
                  <h3>主题</h3>
                  <div className="kg-settings__row">
                    <div>
                      <strong>颜色主题</strong>
                      <small>浅色或深色，所有颜色 token 会一起切换</small>
                    </div>
                    <div className="kg-settings__segmented">
                      <button
                        type="button"
                        className={theme === 'light' ? 'is-active' : ''}
                        onClick={() => setTheme('light')}
                      >
                        <Sun size={14} />
                        浅色
                      </button>
                      <button
                        type="button"
                        className={theme === 'dark' ? 'is-active' : ''}
                        onClick={() => setTheme('dark')}
                      >
                        <Moon size={14} />
                        深色
                      </button>
                    </div>
                  </div>
                </section>

                <section className="kg-settings__section">
                  <h3>背景网格</h3>
                  <div className="kg-settings__row">
                    <div>
                      <strong>显示网格</strong>
                      <small>关闭后画布只保留底色</small>
                    </div>
                    <Toggle checked={gridVisible} onChange={(gridVisible) => update({ gridVisible })} />
                  </div>
                  <div className="kg-settings__row">
                    <div>
                      <strong>网格密度</strong>
                      <small>每个格子的屏幕像素</small>
                    </div>
                    <input
                      className="kg-settings__slider"
                      type="range"
                      min={12}
                      max={80}
                      step={4}
                      value={gridSize}
                      disabled={!gridVisible}
                      onChange={(e) => update({ gridSize: Number(e.target.value) })}
                    />
                    <span className="kg-settings__value">{gridSize}px</span>
                  </div>
                  <div className="kg-settings__row">
                    <div>
                      <strong>网格倾斜</strong>
                      <small>旋转背景网格，正负方向都可以</small>
                    </div>
                    <input
                      className="kg-settings__slider"
                      type="range"
                      min={-60}
                      max={60}
                      step={5}
                      value={gridAngle}
                      disabled={!gridVisible}
                      onChange={(e) => update({ gridAngle: Number(e.target.value) })}
                    />
                    <span className="kg-settings__value">{gridAngle}°</span>
                  </div>
                  <div className="kg-settings__grid-preview" aria-hidden="true">
                    <div
                      className="kg-settings__grid-preview__layer"
                      style={{
                        backgroundSize: `${gridSize}px ${gridSize}px`,
                        // 角度越大，旋转后的对角线越长；按角度补缩放，四角不会露白
                        transform: `rotate(${gridAngle}deg) scale(${Math.max(
                          1.15,
                          (Math.abs(Math.cos((gridAngle * Math.PI) / 180)) +
                            Math.abs(Math.sin((gridAngle * Math.PI) / 180))) *
                            1.2,
                        ).toFixed(3)})`,
                      }}
                    />
                  </div>
                </section>

                <section className="kg-settings__section">
                  <h3>画布提示</h3>
                  <div className="kg-settings__row">
                    <div>
                      <strong>显示底部操作提示</strong>
                      <small>关闭后画布底部不再显示快捷操作文字</small>
                    </div>
                    <Toggle checked={showHints} onChange={(showHints) => update({ showHints })} />
                  </div>
                </section>

                <section className="kg-settings__section">
                  <h3>语音输入</h3>
                  <div className="kg-settings__row">
                    <div>
                      <strong>识别语言</strong>
                      <small>
                        在框里打字时，屏幕下方会出现蓝色麦克风；用浏览器内置的中英文识别，不需要另外下载模型
                      </small>
                    </div>
                    <select
                      className="kg-select"
                      value={speechLang}
                      onChange={(e) =>
                        update({ speechLang: e.target.value as 'zh-CN' | 'en-US' })
                      }
                    >
                      <option value="zh-CN">中文（普通话）</option>
                      <option value="en-US">English</option>
                    </select>
                  </div>
                  <div className="kg-settings__row">
                    <div>
                      <strong>输入设备</strong>
                      <small>
                        波形按这个设备显示；浏览器内置语音识别仍使用系统默认麦克风
                        {micGranted ? '（已授权）' : ''}
                      </small>
                    </div>
                    <div className="kg-settings__actions">
                      <select
                        className="kg-select"
                        value={micDeviceId}
                        onChange={(e) => update({ micDeviceId: e.target.value })}
                      >
                        <option value="">系统默认</option>
                        {micDevices.map((device) => (
                          <option key={device.id} value={device.id}>
                            {device.label}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="kg-btn" onClick={() => void refreshMicDevices()}>
                        刷新设备
                      </button>
                    </div>
                  </div>
                </section>
              </>
            )}

            {tab === 'ai' && (
              <section className="kg-settings__section">
                <h3>AI 接入</h3>
                <p className="kg-note">
                  这里的设置和左侧 AI 对话共用同一份本机配置；密钥只保存在 localStorage。
                </p>
                <ChatSettings embedded />
              </section>
            )}

            {tab === 'shortcuts' && (
              <section className="kg-settings__section">
                <h3>快捷键</h3>
                <p className="kg-note">点一下按键名再按下新的组合键即可修改；Esc 取消。</p>
                <div className="kg-shortcut-list">
                  {SHORTCUT_BINDINGS.map((item) => (
                    <div className="kg-settings__row" key={item.id}>
                      <div>
                        <strong>{item.label}</strong>
                      </div>
                      <button
                        type="button"
                        className={
                          recording === item.id ? 'kg-btn kg-btn--primary' : 'kg-btn'
                        }
                        onClick={() => setRecording(recording === item.id ? null : item.id)}
                      >
                        {recording === item.id ? '按下新按键…' : formatBinding(shortcuts[item.id])}
                      </button>
                    </div>
                  ))}
                </div>
                <div className="kg-settings__actions" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="kg-btn"
                    onClick={() =>
                      update({
                        shortcuts: {
                          ...SHORTCUT_BINDINGS.reduce(
                            (acc, item) => {
                              acc[item.id] = item.defaultValue
                              return acc
                            },
                            {} as Record<ShortcutAction, string>,
                          ),
                        },
                      })
                    }
                  >
                    <RotateCcw size={14} />
                    恢复默认快捷键
                  </button>
                </div>
                <p className="kg-note" style={{ marginTop: 12 }}>
                  以下固定手势不能改：
                </p>
                {SHORTCUT_GROUPS.map((group) => (
                  <div key={group.title} className="kg-settings__shortcut-group">
                    <h4>{group.title}</h4>
                    <ul className="kg-keys">
                      {group.items.map(([key, action]) => (
                        <li key={key}>
                          <kbd>{key}</kbd>
                          <span>{action}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            )}

            {tab === 'data' && (
              <section className="kg-settings__section">
                <h3>数据与保存</h3>
                <div className="kg-settings__row">
                  <div>
                    <strong>自动保存间隔</strong>
                    <small>停止编辑后多久写入本地 IndexedDB</small>
                  </div>
                  <select
                    className="kg-select"
                    value={autosaveDelay}
                    onChange={(e) => update({ autosaveDelay: Number(e.target.value) })}
                  >
                    <option value={300}>0.3 秒</option>
                    <option value={600}>0.6 秒</option>
                    <option value={1000}>1 秒</option>
                    <option value={2000}>2 秒</option>
                  </select>
                </div>

                <div className="kg-settings__row">
                  <div>
                    <strong>文件储存位置</strong>
                    <small>
                      选一个文件夹，图谱会以 JSON 文件备份到那里；不选时只保存在浏览器
                      IndexedDB。
                    </small>
                    {dirInfo?.name && (
                      <span className="kg-settings__path" title={dirInfo.name}>
                        {dirInfo.name} · {permissionText}
                      </span>
                    )}
                  </div>
                  <div className="kg-settings__actions">
                    <button
                      type="button"
                      className="kg-btn"
                      disabled={dirBusy || !supported}
                      onClick={() => void pickFolder()}
                    >
                      选择文件夹
                    </button>
                    {dirInfo && dirInfo.permission !== 'granted' && (
                      <button
                        type="button"
                        className="kg-btn"
                        disabled={dirBusy}
                        onClick={() => void reauthorize()}
                      >
                        重新授权
                      </button>
                    )}
                    {dirInfo?.name && (
                      <button
                        type="button"
                        className="kg-btn"
                        disabled={dirBusy}
                        onClick={() => void clearFolder()}
                      >
                        清除
                      </button>
                    )}
                  </div>
                </div>

                <div className="kg-settings__row">
                  <div>
                    <strong>自动备份</strong>
                    <small>每次自动保存后，把当前图谱写一份 JSON 到上面的文件夹。</small>
                  </div>
                  <Toggle
                    checked={autoBackup}
                    onChange={(autoBackup) => update({ autoBackup })}
                  />
                </div>

                <div className="kg-settings__row">
                  <div>
                    <strong>备份全部图谱</strong>
                    <small>把所有图谱各写一个 JSON 文件到所选文件夹。</small>
                  </div>
                  <div className="kg-settings__actions">
                    <button
                      type="button"
                      className="kg-btn"
                      disabled={dirBusy || !dirInfo || dirInfo.permission !== 'granted'}
                      onClick={() => void backupAll()}
                    >
                      立即备份
                    </button>
                  </div>
                </div>

                {!supported && (
                  <p className="kg-settings__status">
                    当前浏览器不支持选择文件夹，请使用 Edge / Chrome 的独立应用窗口。
                  </p>
                )}
                {dirMessage && <p className="kg-settings__status">{dirMessage}</p>}
                {backupMessage && <p className="kg-settings__status">{backupMessage}</p>}

                <div className="kg-settings__row">
                  <div>
                    <strong>恢复默认设置</strong>
                    <small>
                      重置网格、提示、保存间隔和文件储存位置，不会删除图谱
                    </small>
                  </div>
                  <button type="button" className="kg-btn" onClick={() => void resetAll()}>
                    <RotateCcw size={14} />
                    恢复默认
                  </button>
                </div>
                <p className="kg-note">
                  图谱本体仍保存在浏览器 IndexedDB，和当前地址的 origin 绑定；文件夹里是
                  JSON 备份，方便移动和换机。清理浏览器数据仍会清掉本体。
                </p>
              </section>
            )}

            {tab === 'about' && (
              <section className="kg-settings__section">
                <h3>关于</h3>
                <div className="kg-settings__about">
                  <strong>知识图谱</strong>
                  <span>v0.1.0 · 纯本地学习记录工具</span>
                  <p>
                    数据不经过服务器，AI 请求也由浏览器直接发给你配置的接口。
                    画布、文件夹、主题和设置都保存在本机。
                  </p>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
