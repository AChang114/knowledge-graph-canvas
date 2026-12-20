#!/usr/bin/env node
/**
 * 跨平台一键启动：Windows / macOS / Linux 通用。
 * 用法：
 *   npm start
 *   node scripts/start.mjs
 *   PORT=8080 npm start       （Windows cmd: set PORT=8080 && npm start）
 *   NO_OPEN=1 npm start       （不自动打开窗口）
 *   KG_APP_BROWSER=<路径>      （指定 Chromium 系浏览器，默认跟随系统默认浏览器）
 *
 * 启动时优先用本机 Edge / Chrome / Brave 的 --app 模式打开独立应用窗口（无地址栏、无标签页）。
 * 多开：再次启动会先读 .kg-instance.json 复用运行中的实例，并针对同一地址新开一个独立窗口，
 * 不会重复起服务，也不会因为端口变化把数据存到另一个 origin。
 * 端口段全部被占用 / 被 Windows 保留时，会自动改用系统分配端口。
 *
 * Windows 下不经过 npm.cmd 启动 dev server，而是直接用 node 运行 Vite，
 * 避免 .cmd / 引号 / PATH 带来的各种启动失败。
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)

const isWindows = process.platform === 'win32'
const portFile = path.join(root, '.kg-port')
const instanceFile = path.join(root, '.kg-instance.json')
const PORT_RANGE = 40
const PICK_ATTEMPTS = 120

/** 上次成功启动的端口，避免端口漂移后数据落在另一个 origin */
function savedPort() {
  try {
    const value = Number(readFileSync(portFile, 'utf8').trim())
    return Number.isInteger(value) && value > 0 && value < 65536 ? value : 0
  } catch {
    return 0
  }
}

const preferredPort = Number(process.env.PORT) || savedPort() || 5173
let port = preferredPort
let url = `http://127.0.0.1:${port}/`
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')

let dev = null

/** 端口能否在本机监听（Windows 上被 Hyper-V/WSL 保留的端口会直接 EACCES） */
function isPortFree(candidate) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.unref()
    server.once('error', () => resolve(false))
    server.listen(candidate, '127.0.0.1', () => {
      server.close(() => resolve(true))
    })
  })
}

async function pickPort(base) {
  for (let i = 0; i < PICK_ATTEMPTS; i++) {
    const candidate = base + i
    if (candidate > 65535) break
    if (await isPortFree(candidate)) return { port: candidate, ephemeral: false }
  }
  // 整段端口都被占用 / 被 Windows 保留时，交给系统分配一个临时端口
  return { port: await ephemeralPort(), ephemeral: true }
}

function ephemeralPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const chosen = address && typeof address === 'object' ? address.port : 0
      server.close(() => {
        if (chosen) resolve(chosen)
        else reject(new Error('系统没有分配可用端口，请用 PORT 指定一个端口'))
      })
    })
  })
}

/** 记录当前服务实例，下一次启动可以直接复用任意端口，不依赖端口段扫描 */
function readInstance() {
  try {
    const data = JSON.parse(readFileSync(instanceFile, 'utf8'))
    return typeof data.url === 'string' ? data.url : ''
  } catch {
    return ''
  }
}

function writeInstance() {
  try {
    writeFileSync(instanceFile, JSON.stringify({ url, pid: process.pid, startedAt: Date.now() }))
  } catch {
    // 实例文件写入失败不影响启动
  }
}

function removeInstanceFile() {
  try {
    unlinkSync(instanceFile)
  } catch {
    // 文件不存在或没有权限，忽略
  }
}

function removeOwnInstance() {
  try {
    const data = JSON.parse(readFileSync(instanceFile, 'utf8'))
    if (data.pid === process.pid) unlinkSync(instanceFile)
  } catch {
    // 忽略
  }
}

/** 用 where / which 解析命令或绝对路径 */
function resolveCommand(bin) {
  if (!bin) return ''
  if (path.isAbsolute(bin)) return existsSync(bin) ? bin : ''
  try {
    const result = spawnSync(isWindows ? 'where' : 'which', [bin], {
      encoding: 'utf8',
      windowsHide: true,
    })
    if (result.status !== 0) return ''
    return (
      (result.stdout ?? '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean) ?? ''
    )
  } catch {
    return ''
  }
}

/** Windows：从注册表读默认浏览器 ProgId */
function windowsDefaultProgId() {
  for (const scheme of ['http', 'https']) {
    try {
      const result = spawnSync(
        'reg',
        [
          'query',
          `HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\${scheme}\\UserChoice`,
          '/v',
          'ProgId',
        ],
        { encoding: 'utf8', windowsHide: true },
      )
      if (result.status !== 0) continue
      const progId = /ProgId\s+REG_SZ\s+(\S+)/i.exec(result.stdout ?? '')?.[1]
      if (progId) return progId
    } catch {
      // 继续尝试下一个协议
    }
  }
  return ''
}

/** 找到默认浏览器对应的浏览器 exe；不是 Chromium 系则返回空（回退标签页） */
function windowsAppBrowser() {
  const override = process.env.KG_APP_BROWSER
  if (override) return resolveCommand(override)

  const progId = windowsDefaultProgId()
  const kind = progId.startsWith('MSEdge')
    ? 'edge'
    : progId.startsWith('Chrome')
      ? 'chrome'
      : progId.startsWith('Brave')
        ? 'brave'
        : ''
  if (!kind) return ''

  const pf = process.env.ProgramFiles ?? 'C:\\Program Files'
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
  const local = process.env.LOCALAPPDATA ?? ''
  const candidates = {
    edge: [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ],
    chrome: [
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    ],
    brave: [
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(pf86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      local ? path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') : '',
    ],
  }
  return (candidates[kind] ?? []).find((candidate) => candidate && existsSync(candidate)) ?? ''
}

/** macOS：读 LaunchServices，尽量跟随默认浏览器 */
function macDefaultBundleId() {
  try {
    const result = spawnSync(
      'defaults',
      ['read', 'com.apple.LaunchServices/com.apple.launchservices.secure'],
      { encoding: 'utf8' },
    )
    if (result.status !== 0) return ''
    const blocks = (result.stdout ?? '').split(/\},\s*\n/)
    const block = blocks.find((part) => /LSHandlerURLScheme\s*=\s*"?http"?\s*;/.test(part))
    if (!block) return ''
    const matches = [...block.matchAll(/LSHandlerRoleAll\s*=\s*"?([^";]+)"?\s*;/g)]
    return matches.at(-1)?.[1]?.trim() ?? ''
  } catch {
    return ''
  }
}

function macAppBrowser() {
  const override = process.env.KG_APP_BROWSER
  if (override) return resolveCommand(override)

  const bundle = macDefaultBundleId()
  const map = {
    'com.google.chrome': '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'com.microsoft.edgemac': '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    'org.chromium.chromium': '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'com.brave.Browser': '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  }
  const exe = map[bundle]
  return exe && existsSync(exe) ? exe : ''
}

/** Linux：xdg-settings 给出的默认浏览器，同样只在 Chromium 系时用 --app */
function linuxAppBrowser() {
  const override = process.env.KG_APP_BROWSER
  if (override) return resolveCommand(override)

  try {
    const result = spawnSync('xdg-settings', ['get', 'default-web-browser'], {
      encoding: 'utf8',
    })
    if (result.status !== 0) return ''
    const desktop = (result.stdout ?? '').trim()
    const map = {
      'google-chrome.desktop': 'google-chrome',
      'google-chrome-stable.desktop': 'google-chrome-stable',
      'chromium.desktop': 'chromium',
      'chromium-browser.desktop': 'chromium-browser',
      'microsoft-edge.desktop': 'microsoft-edge',
      'microsoft-edge-stable.desktop': 'microsoft-edge-stable',
      'brave-browser.desktop': 'brave-browser',
    }
    return resolveCommand(map[desktop])
  } catch {
    return ''
  }
}

function findAppBrowser() {
  if (process.env.KG_APP_BROWSER) return resolveCommand(process.env.KG_APP_BROWSER)
  if (isWindows) return windowsAppBrowser()
  if (process.platform === 'darwin') return macAppBrowser()
  return linuxAppBrowser()
}

/** 兜底：用系统默认浏览器按普通标签页打开 */
function openInBrowser() {
  if (process.env.NO_OPEN) return
  try {
    if (isWindows) {
      spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref()
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
    }
  } catch {
    // 没有可用浏览器时忽略，终端里会打印地址
  }
}

/** 独立应用窗口：没有地址栏和标签页，多开时每个窗口互不影响 */
function openAppWindow() {
  if (process.env.NO_OPEN) return
  const exe = findAppBrowser()
  if (exe) {
    try {
      spawn(exe, [`--app=${url}`, '--window-size=1440,900'], {
        detached: true,
        stdio: 'ignore',
      }).unref()
      console.log('已在独立应用窗口中打开。')
      return
    } catch (err) {
      console.warn('独立窗口打开失败，改用默认浏览器：', err instanceof Error ? err.message : err)
    }
  }
  console.log('默认浏览器不支持独立应用窗口，已改用普通浏览器标签页。')
  openInBrowser()
}

async function isKnowledgeGraphAt(candidate) {
  try {
    const res = await fetch(candidate, { signal: AbortSignal.timeout(1200) })
    if (!res.ok) return false
    const html = await res.text()
    return html.includes('知识图谱')
  } catch {
    return false
  }
}

/**
 * 多开关键：先找已经在运行的实例。
 * 优先读实例文件（支持任意端口），再兼容旧版本的端口段扫描。
 */
async function findRunningApp() {
  const instance = readInstance()
  if (instance) {
    if (await isKnowledgeGraphAt(instance)) return instance
    removeInstanceFile()
  }
  for (let i = 0; i < PORT_RANGE; i++) {
    const candidatePort = preferredPort + i
    if (candidatePort > 65535) break
    const candidate = `http://127.0.0.1:${candidatePort}/`
    if (await isKnowledgeGraphAt(candidate)) return candidate
  }
  return ''
}

function installDeps() {
  console.log('首次启动，正在安装依赖…')
  console.log('（Windows 上可能需要一两分钟，请保持窗口打开）')
  const npm = isWindows ? 'npm.cmd' : 'npm'
  const result = spawnSync(npm, ['install', '--no-audit', '--no-fund'], {
    stdio: 'inherit',
    cwd: root,
    shell: isWindows,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('依赖安装失败，请检查网络后重试')
}

async function main() {
  console.log(`知识图谱启动器 · Node ${process.version}`)

  const running = await findRunningApp()
  if (running) {
    url = running
    console.log(`知识图谱已经在运行：${url}`)
    if (!process.env.NO_OPEN) console.log('已为你打开一个新窗口（数据与之前保持一致）。')
    openAppWindow()
    return
  }

  if (!existsSync(viteBin)) installDeps()
  if (!existsSync(viteBin)) throw new Error('未找到 Vite，请删除 node_modules 文件夹后重新启动')

  const picked = await pickPort(preferredPort)
  if (picked.ephemeral) {
    console.log(
      `端口 ${preferredPort} 起的 ${PICK_ATTEMPTS} 个端口都不可用（可能被 Windows / Hyper-V 保留），` +
        `改用系统分配端口 ${picked.port}`,
    )
  } else if (picked.port !== preferredPort) {
    console.log(`端口 ${preferredPort} 不可用（Windows 上可能被 Hyper-V/WSL 保留），自动改用 ${picked.port}`)
  }
  port = picked.port
  url = `http://127.0.0.1:${port}/`
  try {
    writeFileSync(portFile, String(port))
  } catch {
    // 端口记忆失败不影响启动
  }

  console.log(`知识图谱启动中：${url}`)
  console.log('关闭此窗口或按 Ctrl+C 即可停止。')

  dev = spawn(
    process.execPath,
    [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { stdio: 'inherit', cwd: root },
  )

  dev.on('exit', (code) => {
    removeOwnInstance()
    process.exit(code ?? 0)
  })

  for (let i = 0; i < 500; i++) {
    if (dev.exitCode !== null) return
    try {
      const res = await fetch(url)
      if (res.ok) {
        writeInstance()
        openAppWindow()
        return
      }
    } catch {
      // 服务还没起来，继续等
    }
    // 60ms 一次：Vite 一般几百毫秒就绪，窗口能早一点出来
    await new Promise((resolve) => setTimeout(resolve, 60))
  }
}

function shutdown(code = 0) {
  if (dev && dev.exitCode === null) dev.kill()
  removeOwnInstance()
  process.exit(code)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

main().catch((err) => {
  console.error('\n启动失败：', err instanceof Error ? err.message : err)
  if (isWindows) {
    console.error('如果提示端口 EACCES，可运行 netsh interface ipv4 show excludedportrange protocol=tcp 查看被保留的端口段，')
    console.error('或先用 set PORT=8080 && start.bat 指定一个端口。')
  }
  process.exit(1)
})
