import { useAutosave } from '../../hooks/useAutosave'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts'
import { ChatPanel } from '../chat/ChatPanel'
import { Canvas } from './Canvas'
import { FormatBar } from './FormatBar'
import { Inspector } from './Inspector'
import { Toolbar } from './Toolbar'
import { TopBar } from './TopBar'

export function Editor() {
  useAutosave()
  useKeyboardShortcuts()

  return (
    <div className="kg-editor">
      <TopBar />
      <div className="kg-editor__body">
        <ChatPanel />
        <div className="kg-editor__canvas">
          <Canvas />
          <Toolbar />
        </div>
        <Inspector />
        <FormatBar />
      </div>
    </div>
  )
}
