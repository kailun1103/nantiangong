import { describe, expect, it } from 'vitest'
import { parseCsv, parseManifest } from './manifest'

const HASH = 'a'.repeat(64)

describe('parseCsv', () => {
  it('處理 BOM、CRLF、引號內的逗號與跳脫引號、空白行', () => {
    const text = '﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n1,2'
    expect(parseCsv(text)).toEqual([
      { line: 1, fields: ['a', 'b'] },
      { line: 2, fields: ['x, y', 'say "hi"'] },
      { line: 4, fields: ['1', '2'] },
    ])
  })

  it('引號未結束時丟出錯誤', () => {
    expect(() => parseCsv('a,"b\n')).toThrow('引號沒有結束')
  })
})

describe('parseManifest', () => {
  it('讀取必要欄位並以行號回報格式錯誤', () => {
    const text = [
      'filename,relative_path,source_archive,archive_entry,bytes,sha256',
      `A.jpg,assets/source/photos/A.jpg,x.zip,A.jpg,123,${HASH.toUpperCase()}`,
      `B.jpg,assets/source/photos/B.jpg,,,-1,${HASH}`,
      'C.jpg,assets/source/photos/C.jpg,,,10,xyz',
      `D.jpg,,,,10,${HASH}`,
    ].join('\n')
    const parsed = parseManifest(text)
    expect(parsed.rows).toEqual([
      { line: 2, filename: 'A.jpg', relativePath: 'assets/source/photos/A.jpg', bytes: 123, sha256: HASH },
    ])
    expect(parsed.issues.map((issue) => [issue.line, issue.filename])).toEqual([
      [3, 'B.jpg'],
      [4, 'C.jpg'],
      [5, 'D.jpg'],
    ])
  })

  it('缺少必要欄位或空檔案直接失敗', () => {
    expect(() => parseManifest('filename,bytes\nA.jpg,1')).toThrow('relative_path、sha256')
    expect(() => parseManifest('')).toThrow('manifest 是空的')
  })
})
