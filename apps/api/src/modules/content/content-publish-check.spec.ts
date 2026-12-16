import { describe, expect, it } from 'vitest'
import type { ContentKind } from '../../generated/prisma/enums'
import { fieldErrorsToIssues, issuesToFieldErrors, requiredFieldIssues } from './content-publish-check'
import type { ContentPublishIssueDto } from './dto/admin.dto'
import type { ContentPayload } from './dto/payloads.dto'
import { defaultPayload, readPayload } from './validation/payload-validation'
import { richTextFromParagraphs } from './validation/rich-text'

// 以預設草稿為底，覆寫部分欄位後轉成 payload
function payload(kind: ContentKind, overrides: Record<string, unknown> = {}): ContentPayload {
  const result = readPayload(kind, { ...defaultPayload(kind), ...overrides })
  if (result === undefined) throw new Error(`無法建立 ${kind} payload`)
  return result
}

function paths(issues: readonly ContentPublishIssueDto[]): string[] {
  return issues.map((issue) => issue.path)
}

function issue(path: string, message: string): ContentPublishIssueDto {
  return { path, category: 'MISSING', message }
}

describe('requiredFieldIssues：各類內容發布前的必填欄位', () => {
  it('宮廟介紹：宮名與簡稱必填；只有空白也算沒填', () => {
    expect(requiredFieldIssues(payload('TEMPLE'), null, false)).toEqual([
      { path: 'name', category: 'MISSING', message: '請填寫宮名' },
      { path: 'shortName', category: 'MISSING', message: '請填寫簡稱' },
    ])
    expect(paths(requiredFieldIssues(payload('TEMPLE', { name: '南天宮', shortName: '   ' }), null, false))).toEqual(['shortName'])
    expect(requiredFieldIssues(payload('TEMPLE', { name: '南天宮', shortName: '南天' }), null, false)).toEqual([])
  })

  it('首頁：沒有主要按鈕時不檢查；有按鈕就必須填按鈕文字', () => {
    expect(requiredFieldIssues(payload('HOME'), null, false)).toEqual([])
    const blankLabel = payload('HOME', { primaryCta: { label: ' ', href: '/appointment' } })
    expect(requiredFieldIssues(blankLabel, null, false)).toEqual([
      { path: 'primaryCta.label', category: 'MISSING', message: '請填寫按鈕文字' },
    ])
    expect(requiredFieldIssues(payload('HOME', { primaryCta: { label: '線上預約', href: '/appointment' } }), null, false)).toEqual([])
  })

  it('服務項目：網址代稱（null 或空字串）、名稱、代表字、一句說明都必填', () => {
    expect(paths(requiredFieldIssues(payload('SERVICE'), null, true))).toEqual(['slug', 'name', 'mark', 'tagline'])
    expect(paths(requiredFieldIssues(payload('SERVICE'), '', true))).toEqual(['slug', 'name', 'mark', 'tagline'])
    const filled = payload('SERVICE', { name: '收驚', mark: '驚', tagline: '安定身心' })
    expect(requiredFieldIssues(filled, 'shoujing', true)).toEqual([])
    // 非集合型內容不檢查網址代稱
    expect(paths(requiredFieldIssues(filled, null, false))).toEqual([])
  })

  it('網站資訊：選了自訂配色就要有底色；其他配色不需要', () => {
    const custom = (customColor: string) => payload('SITE_SETTINGS', { headerTheme: { preset: 'CUSTOM', customColor } })
    expect(requiredFieldIssues(custom(''), null, false)).toContainEqual(issue('headerTheme.customColor', '請選擇自訂底色，或改用其他配色'))
    expect(paths(requiredFieldIssues(custom('#3a2f2a'), null, false))).not.toContain('headerTheme.customColor')
    const preset = payload('SITE_SETTINGS', { headerTheme: { preset: 'INK', customColor: '' } })
    expect(paths(requiredFieldIssues(preset, null, false))).not.toContain('headerTheme.customColor')
    // Cloudflare 預覽站檢查的是保存的草稿 JSON，之前存的草稿沒有這個欄位也不會出錯
    const legacy = { ...payload('SITE_SETTINGS'), headerTheme: undefined } as unknown as ContentPayload
    expect(paths(requiredFieldIssues(legacy, null, false))).not.toContain('headerTheme.customColor')
  })

  it('神明與師父：名稱必填', () => {
    expect(requiredFieldIssues(payload('DEITY'), 'deity', true)).toEqual([{ path: 'name', category: 'MISSING', message: '請填寫神明名稱' }])
    expect(requiredFieldIssues(payload('DEITY', { name: '玄天上帝' }), 'deity', true)).toEqual([])
    expect(requiredFieldIssues(payload('PRIEST'), 'priest', true)).toEqual([{ path: 'name', category: 'MISSING', message: '請填寫姓名' }])
    expect(requiredFieldIssues(payload('PRIEST', { name: '林道長' }), 'priest', true)).toEqual([])
  })

  it('活動：有報名連結時必須填連結文字；說明只有空段落視為沒填', () => {
    const complete = {
      title: '祈福法會',
      date: '2026-12-20',
      location: '本宮正殿',
      summary: '年末祈福',
      description: richTextFromParagraphs(['歡迎信眾參加']),
    }
    expect(requiredFieldIssues(payload('EVENT', complete), 'blessing', true)).toEqual([])
    const blankLink = payload('EVENT', { ...complete, registrationLink: { label: '', href: 'https://example.com/form' } })
    expect(requiredFieldIssues(blankLink, 'blessing', true)).toEqual([
      { path: 'registrationLink.label', category: 'MISSING', message: '請填寫報名連結文字' },
    ])
    const emptyDescription = payload('EVENT', { ...complete, description: richTextFromParagraphs(['']) })
    expect(paths(requiredFieldIssues(emptyDescription, 'blessing', true))).toEqual(['description'])
  })
})

describe('issuesToFieldErrors：問題清單轉成表單欄位錯誤', () => {
  it('依路徑分層，同一欄位多個訊息合併；空路徑放在 payload', () => {
    expect(
      issuesToFieldErrors([
        issue('name', '請填寫名稱'),
        issue('seo.title', '標題太長'),
        issue('name', '名稱重複'),
        issue('', '內容格式不正確'),
      ]),
    ).toEqual({
      name: ['請填寫名稱', '名稱重複'],
      seo: { title: ['標題太長'] },
      payload: ['內容格式不正確'],
    })
  })

  it('同一欄位同時有自身錯誤與子欄位錯誤時，自身錯誤放在 _，兩種先後順序都不遺失', () => {
    // 先有欄位本身，再有子欄位
    expect(issuesToFieldErrors([issue('image', '圖片已被刪除'), issue('image.alt', '請填寫替代文字')])).toEqual({
      image: { _: ['圖片已被刪除'], alt: ['請填寫替代文字'] },
    })
    // 先有子欄位，再有欄位本身（且出現兩次）
    expect(
      issuesToFieldErrors([issue('image.alt', '請填寫替代文字'), issue('image', '圖片已被刪除'), issue('image', '圖片尚未處理完成')]),
    ).toEqual({
      image: { alt: ['請填寫替代文字'], _: ['圖片已被刪除', '圖片尚未處理完成'] },
    })
  })
})

describe('fieldErrorsToIssues：欄位錯誤攤平成問題清單', () => {
  it('巢狀路徑以 . 連接；訊息提到「連結」歸類為連結錯誤，其他為格式錯誤', () => {
    expect(
      fieldErrorsToIssues({
        title: ['標題不可超過 120 字'],
        registrationLink: { href: ['連結必須是 https 網址或站內路徑'] },
      }),
    ).toEqual([
      { path: 'title', category: 'INVALID', message: '標題不可超過 120 字' },
      { path: 'registrationLink.href', category: 'LINK', message: '連結必須是 https 網址或站內路徑' },
    ])
  })

  it('可加上前綴；沒有錯誤時回傳空陣列', () => {
    expect(fieldErrorsToIssues({ name: ['必填', '太長'] }, 'payload')).toEqual([
      { path: 'payload.name', category: 'INVALID', message: '必填' },
      { path: 'payload.name', category: 'INVALID', message: '太長' },
    ])
    expect(fieldErrorsToIssues({})).toEqual([])
  })
})
