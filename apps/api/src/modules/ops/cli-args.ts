import { userInfo } from 'node:os'

// 本機維護指令的參數解析：只接受列出的 --name value／--name=value，未知參數直接報錯
export class CliArgsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CliArgsError'
  }
}

export function parseCliOptions<K extends string>(args: readonly string[], allowed: readonly K[]): Partial<Record<K, string>> {
  const result: Partial<Record<K, string>> = {}
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? ''
    if (!arg.startsWith('--')) throw new CliArgsError(`無法辨識的參數：${arg}`)
    const [rawName, inlineValue] = splitOnce(arg.slice(2))
    const name = allowed.find((candidate) => candidate === rawName)
    if (name === undefined) throw new CliArgsError(`不支援的參數：--${rawName}（可用：${allowed.map((a) => `--${a}`).join('、')}）`)
    let value = inlineValue
    if (value === undefined) {
      value = args[index + 1]
      index += 1
      if (value === undefined || value.startsWith('--')) throw new CliArgsError(`--${name} 需要一個值`)
    }
    if (result[name] !== undefined) throw new CliArgsError(`--${name} 重複指定`)
    result[name] = value
  }
  return result
}

function splitOnce(text: string): [string, string | undefined] {
  const index = text.indexOf('=')
  return index === -1 ? [text, undefined] : [text.slice(0, index), text.slice(index + 1)]
}

// 維護紀錄的發起者：本機作業系統使用者（不含主機或連線資訊）
export function cliInitiator(): string {
  try {
    return `本機指令（${userInfo().username}）`
  } catch {
    // 部分環境無法取得使用者名稱（例如沒有對應帳號的容器），以通用描述記錄
    return '本機指令'
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KiB', 'MiB', 'GiB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(1)} ${units[unit]}`
}
