import type { StorageAdapter } from './adapter'
import { localAdapter } from './localAdapter'

/** 当前启用的存储实现：本地 IndexedDB */
export const storage: StorageAdapter = localAdapter

export type { StorageAdapter } from './adapter'
