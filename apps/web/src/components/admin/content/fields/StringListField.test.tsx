// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import StringListField from './StringListField'

afterEach(cleanup)

// 清單每一項的字數與後端相同（MaxLength，見 model/validation 的 charCount）：
// emoji、罕用字算 1 字，接在字後的 U+FE0F（例如 ❤️ 的第二個碼位）不另計
const HEART = '❤️'

function renderList(items: string[]) {
  render(<StringListField label="適用情況" itemLabel="適用情況" items={items} onChange={() => undefined} maxItems={20} maxItemLength={100} />)
}

const itemInput = (index: number) => screen.getByLabelText(`適用情況第 ${index + 1} 項`)
const counterOf = (input: HTMLElement) => document.getElementById(`${input.id}-count`)

describe('StringListField 每項字數', () => {
  it('剛好上限（❤️、emoji 各算 1 字）：字數顯示 100／100，不標示錯誤', () => {
    renderList([HEART.repeat(100), '😀'.repeat(100)])
    for (const index of [0, 1]) {
      const input = itemInput(index)
      expect(counterOf(input)?.textContent).toBe('100／100')
      expect(counterOf(input)?.className).not.toContain('text-vermilion')
      expect(input.getAttribute('aria-invalid')).toBeNull()
    }
  })

  it('多 1 個字：字數顯示 101／100 並標示錯誤', () => {
    renderList([HEART.repeat(101)])
    const input = itemInput(0)
    expect(counterOf(input)?.textContent).toBe('101／100')
    expect(counterOf(input)?.className).toContain('text-vermilion')
    expect(input.getAttribute('aria-invalid')).toBe('true')
  })
})
