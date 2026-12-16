import { describe, expect, it } from 'vitest'
import { publicHeaderTheme } from './content-public.mapper'
import type { SiteHeaderThemeDto } from './dto/payloads.dto'

const theme = (value: unknown) => publicHeaderTheme(value as SiteHeaderThemeDto | undefined)

describe('publicHeaderTheme：官網拿到的頂端列配色', () => {
  it('預設配色只給名稱，不帶自訂色碼', () => {
    expect(theme({ preset: 'INK', customColor: '#3a2f2a' })).toEqual({ preset: 'INK', customColor: null })
    expect(theme({ preset: 'PAPER', customColor: '' })).toEqual({ preset: 'PAPER', customColor: null })
  })

  it('自訂配色帶出色碼', () => {
    expect(theme({ preset: 'CUSTOM', customColor: '#3a2f2a' })).toEqual({ preset: 'CUSTOM', customColor: '#3a2f2a' })
  })

  it('沒有這個欄位（之前保存的版本）、未知名稱、自訂卻沒有合格色碼：一律維持米白', () => {
    const paper = { preset: 'PAPER', customColor: null }
    expect(theme(undefined)).toEqual(paper)
    expect(theme({ preset: 'GOLD', customColor: '' })).toEqual(paper)
    expect(theme({ preset: 'CUSTOM', customColor: '' })).toEqual(paper)
    expect(theme({ preset: 'CUSTOM', customColor: 'red' })).toEqual(paper)
    expect(theme({ preset: 'CUSTOM' })).toEqual(paper)
  })
})
