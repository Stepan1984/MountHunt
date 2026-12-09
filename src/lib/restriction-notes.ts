import type { CardTag, ImportantItem } from '../types'

/** Excerpt length cap (characters), cut at a word boundary. */
const EXCERPT_MAX = 140

/** Sentence that names a restriction, a date or a lift / slope situation. */
const RESTRICTION_HINT_RE =
  /огранич|подъ[её]мник|закрыт|открыт|склон|трасс|учебн|соревнован|чемпионат|фестивал|праздник|погод|\b\d{1,2}\.\d{1,2}\b|\b\d{1,2}\s+(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)/i

/**
 * Rows of the resort page «Ограничения»: live «Закрыто до сезона» first, then live
 * partial restrictions, each paired with its source item of the same resort.
 * A closure without a found source stays (label and link only); a partial
 * without one is skipped unless scrape stored a durable `detail` (fail-soft).
 */
export function restrictionNoteRows(
  tags: CardTag[],
  important: ImportantItem[],
  resortId: string,
): { tag: CardTag; item: ImportantItem | null }[] {
  const rows: { tag: CardTag; item: ImportantItem | null }[] = []
  for (const id of ['closure.until_season', 'restriction.partial']) {
    for (const tag of tags) {
      if (tag.id !== id) continue
      const sourceId = tag.sourceItemIds?.[0]
      const item = important.find((i) => i.id === sourceId && i.resortId === resortId) ?? null
      if (!item && id === 'restriction.partial' && !tag.detail?.trim()) continue
      rows.push({ tag, item })
    }
  }
  return rows
}

/**
 * Visible essence under the partial / closure badge: prefer durable scrape
 * `detail`, else a deterministic excerpt from the linked important item.
 */
export function restrictionNoteText(
  tag: CardTag,
  item: ImportantItem | null | undefined,
): string | null {
  const detail = tag.detail?.trim()
  if (detail) return detail
  if (!item) return null
  const excerpt = restrictionExcerpt(item.title, item.body)
  return excerpt.trim() || null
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
