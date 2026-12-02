import type { CardTag, CardTagsDocument } from '../types'

/**
 * Live resort card badges from public/data/card-tags.json (scrape/CI written).
 *
 * Taxonomy and rules live in scripts/scrape/lib/card-tags.mjs. This helper only
 * hides tags whose MSK end-of-day expiry has passed — no resort-specific rules,
 * so the server and the client cannot drift.
 */
export function liveCardTags(
  doc: CardTagsDocument | null | undefined,
  resortId: string,
  now: Date = new Date(),
): CardTag[] {
  const list = doc?.resorts?.[resortId]
  if (!Array.isArray(list)) return []
  const nowMs = now.getTime()
  return list.filter((tag) => {
    if (!tag?.id || !tag?.label) return false
    if (!tag.expiresAt) return true
    const exp = Date.parse(tag.expiresAt)
    return !Number.isFinite(exp) || exp > nowMs
  })
}

/** CSS modifier for a card badge (all warnings/closures share one style). */
export function cardTagBadgeClass(tag: Pick<CardTag, 'kind'>): string {
  return tag.kind === 'event' ? 'badge badge--event' : 'badge badge--warn'
}
