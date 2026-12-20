/** 每个窗口通过 hash 记住自己打开的图谱，支持多开时直接定位 */
const HASH_PREFIX = '#board='

export function boardIdFromHash(hash = window.location.hash): string | null {
  if (!hash.startsWith(HASH_PREFIX)) return null
  const id = decodeURIComponent(hash.slice(HASH_PREFIX.length))
  return id || null
}

/** 只改地址栏 hash，不新增历史记录 */
export function setBoardHash(id: string | null): void {
  const hash = id ? `${HASH_PREFIX}${encodeURIComponent(id)}` : ''
  const url = `${window.location.pathname}${window.location.search}${hash}`
  window.history.replaceState(null, '', url)
}

/** 在独立窗口里打开另一个图谱，适合并排对照 */
export function openBoardInNewWindow(id: string): void {
  const url = `${window.location.origin}${window.location.pathname}${HASH_PREFIX}${encodeURIComponent(id)}`
  window.open(url, '_blank', 'noopener,popup=yes,width=1440,height=900')
}
