import { describe, expect, it } from 'vitest'
import { AppError } from '../../common/errors/app-error'
import { createValidationPipe } from '../../common/validation/validation'
import { AdminBootstrapService } from '../admin-users/admin-bootstrap.service'
import { InviteAdminUserDto, UpdateAdminUserDto } from '../admin-users/dto/admin-users.dto'
import { UpdateProfileDto } from './dto/account.dto'

// 顯示名稱的字數（上限 50）：邀請、主管編輯、本人修改、bootstrap 四個入口用同一種算法——
// 先 NFC 正規化並去除前後空白，再以 validator 的 isLength 計算（emoji、罕用字算 1 字，接在字後的 U+FE0F 不另計）。
// 存進資料庫的也是正規化後的值。整合測試（test/accounts/a07-edge-cases）另外確認實際儲存的值

const SMILE = '😀'
const HEART = '❤️'
// e + U+0301（組合用尖音符）：NFC 會合併成「é」（U+00E9），算 1 字
const DECOMPOSED_E = 'é'
const COMPOSED_E = 'é'

/** 正規化後剛好 50 字：❤️ 1 字 + 48 個 emoji + é 1 字（正規化前 isLength 是 51，String#length 是 99） */
const NAME_50 = `${HEART}${SMILE.repeat(48)}${DECOMPOSED_E}`
const NAME_50_STORED = `${HEART}${SMILE.repeat(48)}${COMPOSED_E}`
/** 正規化後 51 字 */
const NAME_51 = `${HEART}${SMILE.repeat(49)}${DECOMPOSED_E}`

const OVER_LIMIT_DTO_MESSAGE = '顯示名稱請在 50 字以內'

type DtoClass = new () => object

async function validate(metatype: DtoClass, body: unknown): Promise<Record<string, unknown>> {
  return (await createValidationPipe().transform(body, { type: 'body', metatype })) as Record<string, unknown>
}

async function fieldErrors(metatype: DtoClass, body: unknown): Promise<unknown> {
  try {
    await validate(metatype, body)
  } catch (error) {
    if (error instanceof AppError) return error.fieldErrors
    throw error
  }
  throw new Error('預期驗證失敗')
}

const DTO_CASES: Array<{ name: string; dto: DtoClass; body: (displayName: string) => object }> = [
  { name: '邀請', dto: InviteAdminUserDto, body: (displayName) => ({ email: 'staff@example.test', displayName }) },
  { name: '主管編輯', dto: UpdateAdminUserDto, body: (displayName) => ({ displayName }) },
  { name: '本人修改', dto: UpdateProfileDto, body: (displayName) => ({ displayName }) },
]

describe('顯示名稱字數：API 欄位檢查', () => {
  for (const { name, dto, body } of DTO_CASES) {
    it(`${name}：正規化後 50 字可以，值轉成 NFC 並去除前後空白`, async () => {
      const result = await validate(dto, body(`  ${NAME_50} `))
      expect(result.displayName).toBe(NAME_50_STORED)
    })

    it(`${name}：正規化後 51 字回「${OVER_LIMIT_DTO_MESSAGE}」`, async () => {
      expect(await fieldErrors(dto, body(NAME_51))).toEqual({ displayName: [OVER_LIMIT_DTO_MESSAGE] })
    })

    it(`${name}：只有空白回「請輸入顯示名稱」`, async () => {
      expect(await fieldErrors(dto, body('　 '))).toEqual({ displayName: ['請輸入顯示名稱'] })
    })
  }
})

describe('顯示名稱字數：bootstrap 的輸入檢查', () => {
  // validate 只做輸入檢查，不碰資料庫、密碼雜湊與操作紀錄
  const bootstrap = new AdminBootstrapService(null as never, null as never, null as never)
  const input = { email: 'boss@example.test', password: 'bootstrap passphrase 2026' }

  it('正規化後 50 字可以，51 字回「顯示名稱需為 1–50 字」', () => {
    expect(bootstrap.validate({ ...input, displayName: NAME_50 })).toEqual({})
    expect(bootstrap.validate({ ...input, displayName: SMILE.repeat(50) })).toEqual({})
    expect(bootstrap.validate({ ...input, displayName: NAME_51 })).toEqual({ displayName: '顯示名稱需為 1–50 字' })
  })
})
