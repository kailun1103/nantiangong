// contracts 產生與漂移檢查。
//   node scripts/contracts.mjs generate：由 API 匯出 openapi.json，再以 openapi-typescript 產生 src/generated/api.d.ts
//   node scripts/contracts.mjs check：重新產生到暫存目錄並逐位元比較，規格或型別有漂移就以非 0 結束
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import openapiTS, { astToString } from 'openapi-typescript'

const contractsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(contractsDir, '..', '..')
const apiDir = join(repoRoot, 'apps', 'api')
const specPath = join(contractsDir, 'openapi.json')
const typesPath = join(contractsDir, 'src', 'generated', 'api.d.ts')

const HEADER = [
  '/* eslint-disable */',
  '// 此檔由 npm run contracts:generate 以 openapi-typescript 從 openapi.json 產生，請勿手動修改',
  '',
].join('\n')

function exportSpec(outputPath) {
  // 透過 API workspace 的 openapi:export（先 prisma generate，再以 @swc-node/register 執行）
  const npmCli = process.env.npm_execpath
  const command = npmCli ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const args = [
    ...(npmCli ? [npmCli] : []),
    '--prefix',
    apiDir,
    'run',
    'openapi:export',
    '--',
    '--output',
    outputPath,
  ]
  const result = spawnSync(command, args, { cwd: repoRoot, stdio: 'inherit', shell: !npmCli && process.platform === 'win32' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`openapi:export 失敗（exit ${result.status}）`)
}

async function generateTypes(spec) {
  const ast = await openapiTS(spec, { alphabetize: false })
  return `${HEADER}${astToString(ast)}`
}

async function generate() {
  exportSpec(specPath)
  const spec = JSON.parse(readFileSync(specPath, 'utf8'))
  writeFileSync(typesPath, await generateTypes(spec), 'utf8')
  console.log(`contracts 已產生：${typesPath}`)
}

// Windows 的 Git 預設 core.autocrlf=true，取出的檔案會是 CRLF；比較前統一換行，避免假性漂移
function readNormalized(path) {
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
}

async function check() {
  const tempDir = mkdtempSync(join(tmpdir(), 'ntg-contracts-'))
  try {
    const tempSpec = join(tempDir, 'openapi.json')
    exportSpec(tempSpec)
    const drift = []
    const freshSpecText = readNormalized(tempSpec)
    if (!existsSync(specPath) || readNormalized(specPath) !== freshSpecText) {
      drift.push('packages/contracts/openapi.json 與 API 目前的規格不一致')
    }
    const freshTypes = await generateTypes(JSON.parse(freshSpecText))
    if (!existsSync(typesPath) || readNormalized(typesPath) !== freshTypes) {
      drift.push('packages/contracts/src/generated/api.d.ts 與規格產生的型別不一致')
    }
    if (drift.length > 0) {
      console.error(`contracts 漂移：\n${drift.map((line) => `  - ${line}`).join('\n')}\n請執行 npm run contracts:generate 並提交結果`)
      process.exitCode = 1
      return
    }
    console.log('contracts 與 API 規格一致')
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

const command = process.argv[2]
const tasks = { generate, check }
if (!(command in tasks)) {
  console.error('用法：node scripts/contracts.mjs <generate|check>')
  process.exit(1)
}
tasks[command]().catch((error) => {
  console.error(error)
  process.exit(1)
})
