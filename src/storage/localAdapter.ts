import { openDB, type IDBPDatabase } from 'idb'
import { cryptoId, type Board } from '../types/board'
import { metaOf, type StorageAdapter } from './adapter'

const DB_NAME = 'kg-canvas'
const DB_VERSION = 1
/** IndexedDB 在部分隐私 / 沙箱环境里会一直 pending，加超时避免界面永远停在「正在读取…」 */
const DB_TIMEOUT_MS = 5000

let dbPromise: Promise<IDBPDatabase> | null = null

function db(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBPDatabase>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error('IndexedDB 打开超时（可能被浏览器隐私设置阻止）'))
      }, DB_TIMEOUT_MS)
      openDB(DB_NAME, DB_VERSION, {
        upgrade(database) {
          if (!database.objectStoreNames.contains('boards')) {
            database.createObjectStore('boards', { keyPath: 'id' })
          }
          if (!database.objectStoreNames.contains('meta')) {
            database.createObjectStore('meta', { keyPath: 'id' })
          }
        },
      })
        .then((database) => {
          window.clearTimeout(timer)
          resolve(database)
        })
        .catch((err) => {
          window.clearTimeout(timer)
          reject(err)
        })
    })
    // 失败后允许下次操作重试，而不是一直复用失败的 Promise
    dbPromise.catch(() => {
      dbPromise = null
    })
  }
  return dbPromise
}

export const localAdapter: StorageAdapter = {
  kind: 'local',

  async list() {
    const all = await (await db()).getAll('meta')
    return all.sort((a, b) => b.updatedAt - a.updatedAt)
  },

  async load(id) {
    return ((await (await db()).get('boards', id)) as Board | undefined) ?? null
  },

  async save(board) {
    const database = await db()
    const tx = database.transaction(['boards', 'meta'], 'readwrite')
    await tx.objectStore('boards').put(board)
    await tx.objectStore('meta').put(metaOf(board))
    await tx.done
  },

  async rename(id, name) {
    const database = await db()
    const tx = database.transaction(['boards', 'meta'], 'readwrite')
    const board = (await tx.objectStore('boards').get(id)) as Board | undefined
    const meta = await tx.objectStore('meta').get(id)
    const now = Date.now()
    if (board) await tx.objectStore('boards').put({ ...board, name, updatedAt: now })
    if (meta) await tx.objectStore('meta').put({ ...meta, name, updatedAt: now })
    await tx.done
  },

  async remove(id) {
    const database = await db()
    const tx = database.transaction(['boards', 'meta'], 'readwrite')
    await tx.objectStore('boards').delete(id)
    await tx.objectStore('meta').delete(id)
    await tx.done
  },

  async duplicate(id) {
    const database = await db()
    const source = (await database.get('boards', id)) as Board | undefined
    if (!source) throw new Error('图谱不存在')
    const now = Date.now()
    const copy: Board = {
      ...structuredClone(source),
      id: cryptoId(),
      name: `${source.name} 副本`,
      createdAt: now,
      updatedAt: now,
    }
    const tx = database.transaction(['boards', 'meta'], 'readwrite')
    await tx.objectStore('boards').put(copy)
    await tx.objectStore('meta').put(metaOf(copy))
    await tx.done
    return metaOf(copy)
  },
}
