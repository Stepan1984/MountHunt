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
  if (!Number.isFinite(nowMs)) return []
  const seen = new Set<string>()
  return list.filter((tag) => {
    if (
      !tag ||
      typeof tag.id !== 'string' ||
      !tag.id ||
      typeof tag.label !== 'string' ||
      !tag.label ||
      typeof tag.expiresAt !== 'string' ||
      !tag.expiresAt
    ) {
      return false
    }
    const exp = Date.parse(tag.expiresAt)
    // Fail-closed: a missing/invalid expiry must not keep a badge forever.
    if (!Number.isFinite(exp) || exp <= nowMs) return false
    if (seen.has(tag.id)) return false
    seen.add(tag.id)
    return true
  })
}

/** CSS modifier for a card badge (all warnings/closures share one style). */
export function cardTagBadgeClass(tag: Pick<CardTag, 'kind'>): string {
  return tag.kind === 'event' ? 'badge badge--event' : 'badge badge--warn'
}

/**
 * Milliseconds until the nearest still-live badge for this resort expires.
 *
 * The card clock uses this to re-render at the expiry boundary instead of
 * waiting for navigation. Invalid or already-expired values are ignored.
 *
 * @returns delay in ms, or null when no badge can expire.
 */
export function nextCardTagExpiryDelayMs(
  doc: CardTagsDocument | null | undefined,
  resortId: string,
  now: Date = new Date(),
): number | null {
  const nowMs = now.getTime()
  if (!Number.isFinite(nowMs)) return null
  const list = doc?.resorts?.[resortId]
  if (!Array.isArray(list)) return null

  let next = Number.POSITIVE_INFINITY
  for (const tag of list) {
    const exp = Date.parse(typeof tag?.expiresAt === 'string' ? tag.expiresAt : '')
    if (!Number.isFinite(exp) || exp <= nowMs) continue
    if (exp < next) next = exp
  }
  return Number.isFinite(next) ? next - nowMs : null
}
