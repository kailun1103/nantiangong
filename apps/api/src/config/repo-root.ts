import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

let cachedRoot: string | undefined

// 由檔案位置往上找含 workspaces 的根 package.json；不依啟動時的 cwd 決定資料位置
export function findRepoRoot(startDir: string = __dirname): string {
  if (cachedRoot !== undefined && startDir === __dirname) return cachedRoot
  let current = resolve(startDir)
  for (;;) {
    const candidate = join(current, 'package.json')
    if (existsSync(candidate) && declaresWorkspaces(candidate)) {
      if (startDir === __dirname) cachedRoot = current
      return current
    }
    const parent = dirname(current)
    if (parent === current) {
      throw new Error(`找不到專案根目錄（含 workspaces 的 package.json），起點：${startDir}`)
    }
    current = parent
  }
}

// 相對路徑一律以專案根目錄為基準
export function resolveFromRepoRoot(target: string, repoRoot: string = findRepoRoot()): string {
  return isAbsolute(target) ? resolve(target) : resolve(repoRoot, target)
}

function declaresWorkspaces(packageJsonPath: string): boolean {
  const parsed: unknown = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
  return typeof parsed === 'object' && parsed !== null && 'workspaces' in parsed
}
