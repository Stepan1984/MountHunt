import type { CardTag, CardTagsDocument, ImportantItem } from '../types'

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
export function cardTagBadgeClass(tag: Pick<CardTag, 'id' | 'kind'>): string {
  if (tag.kind === 'status' && tag.id === 'brushes.open') return 'badge badge--open'
  return 'badge badge--warn'
}

export type BrushesLabel = 'Щётки открыты' | 'Щётки закрыты'

/** Newest live brush news as a time-stamped open/closed signal (publication time, ms). */
export function liveBrushNews(
  tags: CardTag[] | null | undefined,
  important: ImportantItem[] = [],
): { open: boolean; ts: number } | null {
  let best: { open: boolean; ts: number } | null = null
  for (const tag of tags ?? []) {
    if (tag.id !== 'brushes.open' && tag.id !== 'brushes.closed') continue
    const source = important.find((item) => item.id === tag.sourceItemIds?.[0])
    const ts = Date.parse(source?.publishedAt || '') || 0
    if (!best || ts > best.ts) best = { open: tag.id === 'brushes.open', ts }
  }
  return best
}

/**
 * Brush badge from the scrape flag and live news: the more recent source wins.
 * News beats scrape only when it is strictly newer; scrape wins ties. With no
 * scrape flag, news decides; with neither, the honest fallback is closed.
 */
export function resolveBrushesStatus(
  scrapeOpen: boolean | null,
  scrapeTs: number,
  news: { open: boolean; ts: number } | null,
): BrushesLabel {
  if (news && (scrapeOpen === null || news.ts > scrapeTs)) {
    return news.open ? 'Щётки открыты' : 'Щётки закрыты'
  }
  return scrapeOpen === true ? 'Щётки открыты' : 'Щётки закрыты'
}

export type SlopeSignal = { open: boolean; ts: number }

export type SlopesLabel = 'Работает по расписанию' | 'Склоны закрыты'

/**
 * Slopes status from all known signals (scrape first, then news). The newest
 * signal wins; ties keep the scrape. A live partial restriction hides the
 * «Работает по расписанию» status, but never produces «Склоны закрыты».
 * Returns null when the status should be hidden.
 */
export function resolveSlopesStatus(
  signals: SlopeSignal[],
  restricted: boolean,
): SlopesLabel | null {
  let winner: SlopeSignal | null = null
  for (const signal of signals) {
    if (!winner || signal.ts > winner.ts) winner = signal
  }
  if (!winner || !winner.open) return 'Склоны закрыты'
  return restricted ? null : 'Работает по расписанию'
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
