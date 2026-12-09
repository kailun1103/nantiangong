import { describe, expect, it } from 'vitest'
import { buildCsv, CSV_BOM, escapeCsvField, toCsvRow } from './csv'

describe('escapeCsvField', () => {
  it('一般文字原樣輸出', () => {
    expect(escapeCsvField('補運祭改')).toBe('補運祭改')
    expect(escapeCsvField('0912345678')).toBe('0912345678')
  })

  it('null／undefined 輸出空字串，數字轉文字', () => {
    expect(escapeCsvField(null)).toBe('')
    expect(escapeCsvField(undefined)).toBe('')
    expect(escapeCsvField(12)).toBe('12')
    expect(escapeCsvField(-3)).toBe('-3')
  })

  it('逗號、引號、換行以雙引號包住並把引號加倍', () => {
    expect(escapeCsvField('王,小明')).toBe('"王,小明"')
    expect(escapeCsvField('他說"好"')).toBe('"他說""好"""')
    expect(escapeCsvField('第一行\n第二行')).toBe('"第一行\n第二行"')
    expect(escapeCsvField('a\r\nb')).toBe('"a\r\nb"')
  })

  it.each([
    ['=SUM(A1:A2)', "'=SUM(A1:A2)"],
    ['+886912345678', "'+886912345678"],
    ['-1+2', "'-1+2"],
    ['@cmd', "'@cmd"],
    ['\tTAB', "'\tTAB"],
  ])('公式前綴字元加單引號：%s', (input, expected) => {
    expect(escapeCsvField(input)).toBe(expected)
  })

  it('公式前綴與需要引號的字元同時出現', () => {
    expect(escapeCsvField('=HYPERLINK("x","y")')).toBe('"\'=HYPERLINK(""x"",""y"")"')
    expect(escapeCsvField('\rhidden')).toBe('"\'\rhidden"')
  })
})

describe('buildCsv', () => {
  it('BOM、標題列與 CRLF 換行', () => {
    const csv = buildCsv(['編號', '姓名'], [['NT1', '王,小明'], ['NT2', null]])
    expect(csv.startsWith(CSV_BOM)).toBe(true)
    expect(csv).toBe(`${CSV_BOM}編號,姓名\r\nNT1,"王,小明"\r\nNT2,\r\n`)
  })

  it('toCsvRow 依序串接', () => {
    expect(toCsvRow(['a', 'b"c', null])).toBe('a,"b""c",')
  })
})
