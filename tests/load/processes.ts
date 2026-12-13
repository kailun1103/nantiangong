import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import net from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { LoadSetupError } from './options.ts'

/*
 * 壓測自己啟動的子程序（API、web、migrate、seed）。
 * 一律以 node 直接啟動、不經 npm 或 shell：Windows 上 npm 會再開一層子程序，結束時容易留下孤兒程序。
 * 只追蹤並結束這裡啟動的程序，不碰其他任何程序。
 */

export interface ExitInfo {
  readonly code: number | null
  readonly signal: NodeJS.Signals | null
  readonly spawnError?: string
}

export interface ManagedProcess {
  readonly name: string
  readonly child: ChildProcess
  readonly logFile: string
  readonly exited: Promise<ExitInfo>
  isRunning(): boolean
  /** 最後幾行輸出，啟動失敗時顯示 */
  recentOutput(): string
}

const running = new Set<ManagedProcess>()
const TAIL_LINES = 40

export interface StartOptions {
  readonly cwd: string
  readonly env: NodeJS.ProcessEnv
  readonly logFile: string
}

export function startNodeProcess(name: string, args: readonly string[], options: StartOptions): ManagedProcess {
  const log = createWriteStream(options.logFile, { flags: 'a' })
  log.write(`\n===== ${new Date().toISOString()} ${name}：node ${args.join(' ')}（cwd ${options.cwd}）=====\n`)
  const child = spawn(process.execPath, [...args], {
    cwd: options.cwd,
    env: options.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })

  const tail: string[] = []
  const onData = (chunk: Buffer): void => {
    log.write(chunk)
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim() === '') continue
      tail.push(line)
      if (tail.length > TAIL_LINES) tail.shift()
    }
  }
  child.stdout?.on('data', onData)
  child.stderr?.on('data', onData)

  let alive = true
  const exited = new Promise<ExitInfo>((resolve) => {
    const finish = (info: ExitInfo): void => {
      if (!alive) return
      alive = false
      running.delete(managed)
      log.end(`===== ${name} 結束：${describeExit(info)} =====\n`)
      resolve(info)
    }
    child.once('exit', (code, signal) => finish({ code, signal }))
    child.once('error', (error) => finish({ code: null, signal: null, spawnError: error.message }))
  })

  const managed: ManagedProcess = {
    name,
    child,
    logFile: options.logFile,
    exited,
    isRunning: () => alive,
    recentOutput: () => tail.join('\n'),
  }
  running.add(managed)
  return managed
}

export function describeExit(info: ExitInfo): string {
  if (info.spawnError !== undefined) return `無法啟動（${info.spawnError}）`
  return info.signal ?? `exit code ${info.code}`
}

/** 執行一次性的步驟（migrate、seed），失敗時拋出含最後輸出的錯誤 */
export async function runNodeStep(name: string, args: readonly string[], options: StartOptions): Promise<void> {
  const step = startNodeProcess(name, args, options)
  const info = await step.exited
  if (info.code !== 0) {
    throw new LoadSetupError(`${name} 失敗（${describeExit(info)}），完整輸出見 ${options.logFile}\n${step.recentOutput()}`)
  }
}

/** 結束程序並等它真的結束；Windows 的 kill 會直接終止程序，其他平台先 SIGTERM、逾時再 SIGKILL */
export async function stopProcess(managed: ManagedProcess, timeoutMs = 10_000): Promise<void> {
  if (!managed.isRunning()) return
  managed.child.kill('SIGTERM')
  const finished = await Promise.race([managed.exited.then(() => true), delay(timeoutMs).then(() => false)])
  if (finished) return
  managed.child.kill('SIGKILL')
  await Promise.race([managed.exited, delay(5_000)])
}

export async function stopAll(): Promise<void> {
  await Promise.all([...running].map((managed) => stopProcess(managed)))
}

/** process 'exit' 時只能做同步工作：直接終止仍在執行的子程序 */
export function killAllSync(): void {
  for (const managed of running) {
    try {
      managed.child.kill('SIGKILL')
    } catch {
      // 程序可能剛好已結束；結束時盡力而為，不影響結束流程
    }
  }
}

export function runningProcesses(): readonly ManagedProcess[] {
  return [...running]
}

// ── port 與就緒檢查 ────────────────────────────────────────

function canConnect(host: string, port: number, timeoutMs = 1_000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    const done = (result: boolean): void => {
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })
}

/** IPv4 或 IPv6 的 loopback 上有人在聽就算占用 */
export async function isPortInUse(port: number): Promise<boolean> {
  const [v4, v6] = await Promise.all([canConnect('127.0.0.1', port), canConnect('::1', port)])
  return v4 || v6
}

export async function assertPortFree(port: number, label: string): Promise<void> {
  if (await isPortInUse(port)) {
    throw new LoadSetupError(`port ${port}（${label}）已被其他程式占用。壓測不會沿用或停止別人的伺服器，請先確認是誰在使用。`)
  }
}

export async function waitForPortFree(port: number, timeoutMs = 10_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!(await isPortInUse(port))) return true
    await delay(200)
  }
  return false
}

/** 等到 url 回應符合條件；程序先結束或逾時都會拋錯 */
export async function waitForHttp(
  url: string,
  managed: ManagedProcess,
  accept: (status: number) => boolean,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let last = '尚未回應'
  while (Date.now() < deadline) {
    if (!managed.isRunning()) {
      const info = await managed.exited
      throw new LoadSetupError(
        `${managed.name} 啟動失敗（${describeExit(info)}），完整輸出見 ${managed.logFile}\n${managed.recentOutput()}`,
      )
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) })
      await response.arrayBuffer()
      if (accept(response.status)) return
      last = `HTTP ${response.status}`
    } catch (error) {
      last = error instanceof Error ? error.message : String(error)
    }
    await delay(300)
  }
  throw new LoadSetupError(`${managed.name} 在 ${timeoutMs / 1000} 秒內沒有就緒（${url}：${last}），輸出見 ${managed.logFile}`)
}
