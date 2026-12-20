import type { Board, BoardMeta } from '../types/board'

/**
 * 存储适配层：应用只依赖这个接口，当前实现是 IndexedDB。
 */
export interface StorageAdapter {
  readonly kind: 'local'
  /** 文件列表，按最近修改排序 */
  list(): Promise<BoardMeta[]>
  load(id: string): Promise<Board | null>
  save(board: Board): Promise<void>
  rename(id: string, name: string): Promise<void>
  remove(id: string): Promise<void>
  duplicate(id: string): Promise<BoardMeta>
}

export function metaOf(board: Board): BoardMeta {
  return {
    id: board.id,
    name: board.name,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    nodeCount: board.nodes.length,
    edgeCount: board.edges.length,
  }
}
