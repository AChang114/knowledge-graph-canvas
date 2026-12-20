import { storage } from '../storage'
import { useEditorStore } from '../store/editorStore'
import { autoBackupBoard } from './fileStore'

/** 立即把当前图谱写入存储（返回文件列表、关闭编辑器前调用） */
export async function saveNow(): Promise<void> {
  const s = useEditorStore.getState()
  if (!s.board) return
  const board = { ...s.board, viewport: s.viewport }
  await storage.save(board)
  s.markSaved()
  // 开了自动备份时顺手写一份 JSON；失败不影响主保存
  void autoBackupBoard(board)
}
