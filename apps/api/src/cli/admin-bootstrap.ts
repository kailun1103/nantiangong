import { createInterface, type Interface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { AppError } from '../common/errors/app-error'
import { AdminBootstrapService } from '../modules/admin-users/admin-bootstrap.service'
import { NEW_PASSWORD_MIN_LENGTH } from '../modules/auth/password-policy'
import { runCli } from './cli-runner'

/*
 * npm run admin:bootstrap：建立第一位管理員。沒有預設帳密；已有啟用中的管理員時拒絕。
 *   互動：npm run admin:bootstrap（依序輸入 Email、顯示名稱、密碼兩次；密碼不顯示）
 *   自動化：npm run admin:bootstrap -- --email a@example.com --display-name 管理員 --password-stdin < password.txt
 *     密碼從標準輸入的第一行讀取，不出現在指令參數或程序清單中
 * 資料庫位置依 DATABASE_URL（環境變數優先於根目錄 .env）
 */

interface BootstrapArgs {
  email?: string
  displayName?: string
  passwordStdin: boolean
}

function parseArgs(args: readonly string[]): BootstrapArgs {
  const result: BootstrapArgs = { passwordStdin: false }
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    const [flag, inlineValue] = splitFlag(arg ?? '')
    const takeValue = (): string => {
      if (inlineValue !== undefined) return inlineValue
      const next = args[i + 1]
      if (next === undefined || next.startsWith('--')) throw new UsageError(`${flag} 需要提供值`)
      i += 1
      return next
    }
    switch (flag) {
      case '--email':
        result.email = takeValue()
        break
      case '--display-name':
      case '--name':
        result.displayName = takeValue()
        break
      case '--password-stdin':
        result.passwordStdin = true
        break
      case '--password':
        throw new UsageError('不接受以參數傳入密碼（會留在指令紀錄中）；請改用互動輸入或 --password-stdin')
      default:
        throw new UsageError(`不認得的參數：${flag}`)
    }
  }
  return result
}

function splitFlag(arg: string): [string, string | undefined] {
  const eq = arg.indexOf('=')
  return eq === -1 ? [arg, undefined] : [arg.slice(0, eq), arg.slice(eq + 1)]
}

class UsageError extends Error {
  constructor(message: string) {
    super(`${message}\n用法：npm run admin:bootstrap [-- --email <email> --display-name <名稱> --password-stdin]`)
    this.name = 'UsageError'
  }
}

// 讀取全部標準輸入，取第一行作為密碼（去除行尾換行，保留其他字元）
async function readPasswordFromStdin(): Promise<string> {
  if (process.stdin.isTTY) throw new UsageError('--password-stdin 需要從管線或檔案提供密碼')
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk))
  }
  const [firstLine = ''] = Buffer.concat(chunks).toString('utf8').split(/\r?\n/)
  return firstLine
}

// 互動輸入：一般欄位會顯示，密碼欄位以靜音輸出隱藏輸入內容
class Prompter {
  private muted = false
  private readonly rl: Interface
  private readonly abort = new AbortController()

  constructor() {
    const output = new Writable({
      write: (chunk: Buffer | string, _encoding, callback) => {
        if (!this.muted) process.stdout.write(chunk)
        callback()
      },
    })
    this.rl = createInterface({ input: process.stdin, output, terminal: true })
    this.rl.on('SIGINT', () => this.abort.abort())
  }

  async ask(question: string): Promise<string> {
    return (await this.rl.question(question, { signal: this.abort.signal })).trim()
  }

  async askHidden(question: string): Promise<string> {
    const answer = this.rl.question(question, { signal: this.abort.signal })
    // 提示文字已寫出，之後輸入的字元不回顯
    this.muted = true
    try {
      return await answer
    } finally {
      this.muted = false
      process.stdout.write('\n')
    }
  }

  close(): void {
    this.rl.close()
  }
}

runCli('admin:bootstrap', async ({ app, args }) => {
  const options = parseArgs(args)
  const service = app.get(AdminBootstrapService)

  if (await service.hasActiveSupervisor()) {
    throw new Error('已有啟用中的管理員帳號，不能再執行 bootstrap；請由現有的管理員在後台邀請新帳號。')
  }

  let email = options.email
  let displayName = options.displayName
  let password: string

  if (options.passwordStdin) {
    if (email === undefined || displayName === undefined) {
      throw new UsageError('使用 --password-stdin 時必須同時提供 --email 與 --display-name')
    }
    password = await readPasswordFromStdin()
  } else {
    if (!process.stdin.isTTY) {
      throw new UsageError('請在互動終端執行，或改用 --password-stdin 從標準輸入提供密碼')
    }
    const prompter = new Prompter()
    try {
      console.log('建立第一位管理員帳號（輸入 Ctrl+C 取消）')
      email ??= await prompter.ask('電子郵件：')
      displayName ??= await prompter.ask('顯示名稱：')
      password = await prompter.askHidden(`密碼（至少 ${NEW_PASSWORD_MIN_LENGTH} 個字元，不會顯示）：`)
      const confirmation = await prompter.askHidden('再次輸入密碼：')
      if (password !== confirmation) throw new Error('兩次輸入的密碼不一致，未建立帳號')
    } finally {
      prompter.close()
    }
  }

  const problems = service.validate({ email, displayName, password })
  if (Object.keys(problems).length > 0) {
    throw new Error(`輸入有誤，未建立帳號：\n${Object.values(problems).map((message) => `  - ${message}`).join('\n')}`)
  }

  try {
    const created = await service.bootstrap({ email, displayName, password })
    console.log(`已建立管理員帳號：${created.displayName}（${created.email}）。請到後台登入頁以此帳號登入。`)
  } catch (error) {
    if (error instanceof AppError) throw new Error(error.message)
    throw error
  }
})
