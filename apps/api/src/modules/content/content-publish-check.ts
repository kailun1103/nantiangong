import type { FieldErrors } from '../../common/errors/app-error'
import type { ContentPublishIssueDto } from './dto/admin.dto'
import type { ContentPayload } from './dto/payloads.dto'
import { hasRichTextContent, validateRichText } from './validation/rich-text'

// 發布前的必填檢查（草稿可以不完整，發布時才要求）。媒體與引用另在交易內檢查

function missing(path: string, message: string): ContentPublishIssueDto {
  return { path, category: 'MISSING', message }
}

function blank(value: string): boolean {
  return value.trim() === ''
}

export function requiredFieldIssues(payload: ContentPayload, slug: string | null, collection: boolean): ContentPublishIssueDto[] {
  const issues: ContentPublishIssueDto[] = []
  if (collection && (slug === null || slug === '')) issues.push(missing('slug', '請設定網址代稱'))
  switch (payload.kind) {
    case 'HOME':
      if (payload.primaryCta !== null && blank(payload.primaryCta.label)) issues.push(missing('primaryCta.label', '請填寫按鈕文字'))
      break
    case 'TEMPLE':
      if (blank(payload.name)) issues.push(missing('name', '請填寫宮名'))
      if (blank(payload.shortName)) issues.push(missing('shortName', '請填寫簡稱'))
      break
    case 'SITE_SETTINGS':
      if (blank(payload.phoneDisplay)) issues.push(missing('phoneDisplay', '請填寫顯示電話'))
      if (blank(payload.phoneTel)) issues.push(missing('phoneTel', '請填寫撥號電話'))
      if (blank(payload.lineUrl)) issues.push(missing('lineUrl', '請填寫官方 LINE 網址'))
      payload.instagramAccounts.forEach((account, index) => {
        if (blank(account.url)) issues.push(missing(`instagramAccounts.${index}.url`, '請填寫 Instagram 網址，或刪除這個帳號'))
      })
      payload.facebookAccounts.forEach((account, index) => {
        if (blank(account.url)) issues.push(missing(`facebookAccounts.${index}.url`, '請填寫 Facebook 網址，或刪除這個帳號'))
      })
      if (blank(payload.address.line1)) issues.push(missing('address.line1', '請填寫地址第一行'))
      if (blank(payload.address.line2)) issues.push(missing('address.line2', '請填寫地址第二行'))
      if (blank(payload.mapQuery)) issues.push(missing('mapQuery', '請填寫地圖查詢文字'))
      if (blank(payload.seo.siteTitle)) issues.push(missing('seo.siteTitle', '請填寫網站標題'))
      if (blank(payload.seo.description)) issues.push(missing('seo.description', '請填寫預設描述'))
      // Cloudflare 預覽站直接檢查保存的草稿 JSON，之前存的草稿可能沒有 headerTheme（視為米白）
      if (payload.headerTheme?.preset === 'CUSTOM' && blank(payload.headerTheme.customColor)) {
        issues.push(missing('headerTheme.customColor', '請選擇自訂底色，或改用其他配色'))
      }
      break
    case 'SERVICE':
      if (blank(payload.name)) issues.push(missing('name', '請填寫服務名稱'))
      if (blank(payload.mark)) issues.push(missing('mark', '請填寫代表字'))
      if (blank(payload.tagline)) issues.push(missing('tagline', '請填寫一句說明'))
      // Cloudflare 預覽站直接檢查保存的草稿 JSON，之前存的草稿可能沒有 schedule（視為沒有日期表）
      payload.schedule?.groups.forEach((group, index) => {
        if (blank(group.name)) issues.push(missing(`schedule.groups.${index}.name`, `第 ${index + 1} 個節日沒有名稱，請填寫或刪除這個節日`))
      })
      // 整格空白的項目只是還沒填，官網不顯示、也不擋發布；填了其他內容卻沒有名稱才提醒
      payload.offerings?.items.forEach((item, index) => {
        const filled = item.image !== null || [item.description, item.when, item.fee].some((text) => !blank(text))
        if (blank(item.name) && filled) issues.push(missing(`offerings.items.${index}.name`, `第 ${index + 1} 格沒有名稱，請填寫或刪除這一格`))
      })
      break
    case 'EVENT':
      if (blank(payload.title)) issues.push(missing('title', '請填寫活動標題'))
      if (payload.date === null) issues.push(missing('date', '請填寫活動日期'))
      if (blank(payload.location)) issues.push(missing('location', '請填寫地點'))
      if (blank(payload.summary)) issues.push(missing('summary', '請填寫摘要'))
      if (payload.description === null || !richTextHasContent(payload.description)) {
        issues.push(missing('description', '請填寫活動說明'))
      }
      if (payload.registrationLink !== null && blank(payload.registrationLink.label)) {
        issues.push(missing('registrationLink.label', '請填寫報名連結文字'))
      }
      break
    case 'DEITY':
      if (blank(payload.name)) issues.push(missing('name', '請填寫神明名稱'))
      break
    case 'PRIEST':
      if (blank(payload.name)) issues.push(missing('name', '請填寫姓名'))
      break
  }
  return issues
}

function richTextHasContent(doc: unknown): boolean {
  const result = validateRichText(doc)
  return result.ok && hasRichTextContent(result.doc)
}

// 問題清單轉成 fieldErrors（路徑以 . 分層）
export function issuesToFieldErrors(issues: readonly ContentPublishIssueDto[]): FieldErrors {
  const result: FieldErrors = {}
  for (const issue of issues) {
    const parts = issue.path === '' ? ['payload'] : issue.path.split('.')
    let node: FieldErrors = result
    for (const [index, part] of parts.entries()) {
      const last = index === parts.length - 1
      const existing = node[part]
      if (last) {
        if (Array.isArray(existing)) existing.push(issue.message)
        else if (existing === undefined) node[part] = [issue.message]
        else {
          const nested: FieldErrors = existing
          nested._ = [...(Array.isArray(nested._) ? nested._ : []), issue.message]
        }
        break
      }
      if (existing === undefined) {
        const child: FieldErrors = {}
        node[part] = child
        node = child
      } else if (Array.isArray(existing)) {
        const child: FieldErrors = { _: existing }
        node[part] = child
        node = child
      } else {
        node = existing
      }
    }
  }
  return result
}

// fieldErrors（驗證錯誤）攤平成問題清單
export function fieldErrorsToIssues(fieldErrors: FieldErrors, prefix = ''): ContentPublishIssueDto[] {
  const issues: ContentPublishIssueDto[] = []
  for (const [key, value] of Object.entries(fieldErrors)) {
    const path = prefix === '' ? key : `${prefix}.${key}`
    if (Array.isArray(value)) {
      for (const message of value) issues.push({ path, category: /連結/.test(message) ? 'LINK' : 'INVALID', message })
    } else {
      issues.push(...fieldErrorsToIssues(value, path))
    }
  }
  return issues
}
