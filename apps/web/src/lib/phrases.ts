/** 句讀：分段的位置（全形逗號、句號、頓號、分號、冒號、驚嘆號、問號） */
const PHRASE_END = new Set([...'，。、；：！？'])
/** 緊接在句讀後的右引號、右括號跟著前一段，不讓它出現在行首 */
const CLOSING = new Set([...'」』）》〉】'])

/**
 * 把一段中文依句讀分成短句，句讀留在短句結尾。
 * 例：「主祀文衡聖帝。補運祭改、命盤論事」→「主祀文衡聖帝。」「補運祭改、」「命盤論事」
 * 用途：每個短句設成 inline-block，換行只發生在短句之間，不會把「命盤論事」斷成「命盤論／事」。
 */
export function toPhrases(text: string): string[] {
  const phrases: string[] = []
  let current = ''
  for (const char of text) {
    if (!current && phrases.length > 0 && CLOSING.has(char)) {
      phrases[phrases.length - 1] += char
      continue
    }
    current += char
    if (PHRASE_END.has(char)) {
      phrases.push(current)
      current = ''
    }
  }
  if (current) phrases.push(current)
  return phrases
}
