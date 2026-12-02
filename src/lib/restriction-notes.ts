import type { CardTag, ImportantItem } from '../types'

/** Excerpt length cap (characters), cut at a word boundary. */
const EXCERPT_MAX = 140

/** Sentence that names a restriction, a date or a lift / slope situation. */
const RESTRICTION_HINT_RE =
  /огранич|подъ[её]мник|закрыт|открыт|склон|трасс|учебн|соревнован|чемпионат|фестивал|праздник|погод|\b\d{1,2}\.\d{1,2}\b|\b\d{1,2}\s+(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)/i

/**
 * Live restriction tags paired with their source news item (same resort).
 * Tags without a found source are skipped (fail-soft).
 */
export function restrictionNewsItems(
  tags: CardTag[],
  important: ImportantItem[],
  resortId: string,
): { tag: CardTag; item: ImportantItem }[] {
  const rows: { tag: CardTag; item: ImportantItem }[] = []
  for (const tag of tags) {
    if (tag.id !== 'restriction.partial') continue
    const sourceId = tag.sourceItemIds?.[0]
    const item = important.find((i) => i.id === sourceId && i.resortId === resortId)
    if (item) rows.push({ tag, item })
  }
  return rows
}

/**
 * Deterministic excerpt for the «Ограничения» block: the first sentence with
 * a restriction hint, else the title. No generation, no LLM.
 * `body` must already be the public body (publicImportantBody).
 */
export function restrictionExcerpt(title: string, body: string | null | undefined): string {
  const sentences = (body ?? '')
    .replace(/<[^>]*>?/g, ' ')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const picked = sentences.find((s) => RESTRICTION_HINT_RE.test(s)) ?? title
  const text = picked
    .replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= EXCERPT_MAX) return text
  const cut = text.slice(0, EXCERPT_MAX)
  const at = cut.lastIndexOf(' ')
  const head = (at > 0 ? cut.slice(0, at) : cut).replace(/[\s,;:–—-]+$/, '')
  return `${head}…`
}
