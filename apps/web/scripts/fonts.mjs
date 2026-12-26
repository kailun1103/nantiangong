// 由 @fontsource-variable 套件產生 src/fonts.css：node apps/web/scripts/fonts.mjs（更新字型套件後執行）。
// 可變字型的字重範圍縮成網站實際使用的部分，與先前只載入 Sans 400–600、Serif 500–600 的顯示一致：
// 未指定字重的襯線字（400）會取最接近的 500。
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const fonts = [
  { pkg: '@fontsource-variable/noto-sans-tc', family: 'Noto Sans TC', weight: '400 600' },
  { pkg: '@fontsource-variable/noto-serif-tc', family: 'Noto Serif TC', weight: '500 600' },
]
const css = fonts.map(({ pkg, family, weight }) =>
  readFileSync(require.resolve(pkg + '/index.css'), 'utf8')
    .replace(/font-family: '[^']+'/g, `font-family: '${family}'`)
    .replace(/font-weight: [\d ]+/g, `font-weight: ${weight}`)
    .replaceAll('url(./files/', `url(${pkg}/files/`),
)
writeFileSync(new URL('../src/fonts.css', import.meta.url), '/* 由 scripts/fonts.mjs 產生，請勿手動修改。Noto 字型採 SIL OFL 1.1 授權 */\n' + css.join('\n'))
