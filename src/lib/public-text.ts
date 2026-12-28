/**
 * Drop visitor-facing «уточняйте…» / актуальность-disclaimer captions
 * (hours, notes, important, price footnotes). About/footer copy is hardcoded
 * and does not go through this helper.
 */
export function stripUtochnyayteDisclaimers(text: string): string {
  let t = text
  // Parenthetical asides: (уточняйте открытие на сайте)
  t = t.replace(/\s*\([^)]*уточня(?:йте|ть)[^)]*\)/gi, '')
  // Trailing / mid clauses after dash or semicolon that ask to уточняйте / уточнять…
  t = t.replace(/\s*[—–\-;:]\s*[^.—–;:\n]*уточня(?:йте|ть)[^.\n]*(?=[.]|$)/gi, '')
  // «… — уточнять открытие перед выездом»
  t = t.replace(/\s*[—–-]\s*уточня(?:йте|ть)\s+открытие\s+перед\s+выездом\.?/gi, '')
  // Whole sentences that are уточняйте / «актуальн…» / «перед выездом…» disclaimers.
  t = t
    .split(/(?<=[.!…])\s+/)
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false
      if (/уточня(?:йте|ть)/i.test(part) && /сайт|телеграм|telegram|оператор|курорт|режим|открыт/i.test(part)) {
        return false
      }
      if (/^актуальн\w*\s+(?:открытые\s+дни|график|режим|цены)\b/i.test(part)) return false
      if (/перед\s+выездом\s+(?:проверьте|сверьте|сверяйте)/i.test(part)) return false
      if (/это\s+не\s+оферта/i.test(part) && /выезд|сайт/i.test(part)) return false
      return true
    })
    .join(' ')
  return t
    .replace(/\s*…\s*$/g, '')
    .replace(/\.\s*\./g, '.')
    // Keep intentional `\n` (card/detail schedule & lift lines); collapse other runs.
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/^[,;.\s]+/, '')
    .trim()
}

/** Important / news card body without актуальность-disclaimer sentences. */
export function publicImportantBody(body: string | null | undefined): string | null {
  if (!body?.trim()) return null
  const cleaned = stripUtochnyayteDisclaimers(body)
  return cleaned || null
}

/**
 * Normalize accidental /en/ paths in user-visible Russian copy.
 * Raw URLs are turned into hyperlinks by LinkedText / ExternalLink — not shown as slash text.
 */
export function localizePublicText(text: string): string {
  return stripUtochnyayteDisclaimers(
    text
      .replace(/https?:\/\/igora\.ru\/(?:en\/)?working-hours\/?/gi, 'https://igora.ru/work/')
      .replace(/\/(?:en\/)?working-hours/gi, '/work')
      // Drop scrape/tooling asides that must never reach visitors.
      .replace(/\s*\(виджет[^)]*\)/gi, '')
      .replace(/\s*\(CSV[^)]*\)/gi, '')
      .replace(/\s*;?\s*без\s+JS\s+недоступен/gi, '')
      .replace(/\bsnow-park\b/gi, 'сноупарка')
      // Keep intentional `\n` (Krasnoe lift lines, card schedules); collapse other runs.
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .trim(),
  )
}
