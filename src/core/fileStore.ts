import { openDB, type IDBPDatabase } from 'idb'
import { storage } from '../storage'
import { useSettingsStore } from '../store/settingsStore'
import type { Board } from '../types/board'

/** File System Access API 的最小类型，避免不同 TS DOM 版本差异 */
interface WritableFile {
  write(data: string | Blob): Promise<void>
  close(): Promise<void>
}

interface DirectoryFileHandle {
  createWritable(): Promise<WritableFile>
}

export interface StorageDirectoryHandle {
  readonly name: string
  queryPermission?(options?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(options?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<DirectoryFileHandle>
}

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite'
  }) => Promise<StorageDirectoryHandle>
}

export interface StorageDirInfo {
  supported: boolean
  name: string
  permission: PermissionState | 'none'
}

const DB_NAME = 'kg-file-store'
const STORE_NAME = 'handles'
const HANDLE_KEY = 'storage-directory'

let dbPromise: Promise<IDBPDatabase> | null = null

function db(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME)
        }
      },
    }).catch((err) => {
      dbPromise = null
      throw err
    })
  }
  return dbPromise
}

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
  )
}

export async function loadStorageDirectory(): Promise<StorageDirectoryHandle | null> {
  try {
    return ((await (await db()).get(STORE_NAME, HANDLE_KEY)) as
      | StorageDirectoryHandle
      | undefined) ?? null
  } catch {
    return null
  }
}

export async function saveStorageDirectory(
  handle: StorageDirectoryHandle,
): Promise<void> {
  await (await db()).put(STORE_NAME, handle, HANDLE_KEY)
}

export async function clearStorageDirectory(): Promise<void> {
  try {
    await (await db()).delete(STORE_NAME, HANDLE_KEY)
  } catch {
    // 浏览器不允许时忽略，界面会回到未选择状态
  }
}

async function permissionOf(
  handle: StorageDirectoryHandle,
): Promise<PermissionState> {
  if (typeof handle.queryPermission !== 'function') return 'granted'
  try {
    return await handle.queryPermission({ mode: 'readwrite' })
  } catch {
    return 'denied'
  }
}

export async function inspectStorageDirectory(): Promise<StorageDirInfo> {
  const supported = isDirectoryPickerSupported()
  const handle = await loadStorageDirectory()
  if (!handle) return { supported, name: '', permission: 'none' }
  const permission = await permissionOf(handle)
  return { supported, name: handle.name, permission }
}

export async function chooseStorageDirectory(): Promise<StorageDirectoryHandle> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker
  if (!picker) throw new Error('当前浏览器不支持选择文件夹')
  const handle = await picker({ mode: 'readwrite' })
  const permission =
    typeof handle.requestPermission === 'function'
      ? await handle.requestPermission({ mode: 'readwrite' })
      : 'granted'
  if (permission !== 'granted') throw new Error('没有获得文件夹写入权限')
  await saveStorageDirectory(handle)
  return handle
}

export async function requestStoragePermission(): Promise<PermissionState | 'none'> {
  const handle = await loadStorageDirectory()
  if (!handle) return 'none'
  if (typeof handle.requestPermission !== 'function') return 'granted'
  try {
    return await handle.requestPermission({ mode: 'readwrite' })
  } catch {
    return 'denied'
  }
}

function backupFileName(board: Board): string {
  const safe =
    board.name
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || '未命名图谱'
  return `${safe}__${board.id.slice(0, 8)}.json`
}

/** 把一张图谱写成 JSON 文件到选中的文件夹 */
export async function backupBoardFile(board: Board): Promise<boolean> {
  const handle = await loadStorageDirectory()
  if (!handle) return false
  if ((await permissionOf(handle)) !== 'granted') return false
  const file = await handle.getFileHandle(backupFileName(board), { create: true })
  const writable = await file.createWritable()
  try {
    await writable.write(
      JSON.stringify(
        {
          version: 1,
          exportedAt: new Date().toISOString(),
          board,
        },
        null,
        2,
      ),
    )
  } finally {
    await writable.close()
  }
  return true
}

/** 自动保存后调用：开启自动备份且已授权时写一份 JSON */
export async function autoBackupBoard(board: Board): Promise<void> {
  if (!useSettingsStore.getState().autoBackup) return
  try {
    await backupBoardFile(board)
  } catch (err) {
    console.warn('自动备份失败', err)
  }
}

export interface BackupAllResult {
  total: number
  ok: number
  failed: number
}

/** 把当前所有图谱备份到选中的文件夹 */
export async function backupAllBoards(): Promise<BackupAllResult> {
  const metas = await storage.list()
  let ok = 0
  let failed = 0
  for (const meta of metas) {
    const board = await storage.load(meta.id)
    if (!board) {
      failed += 1
      continue
    }
    try {
      if (await backupBoardFile(board)) ok += 1
      else failed += 1
    } catch (err) {
      console.warn('备份图谱失败', meta.name, err)
      failed += 1
    }
  }
  return { total: metas.length, ok, failed }
}
