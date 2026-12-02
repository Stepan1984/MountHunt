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

/** Managed «Важное» ids that mean alpine slopes are open (info severity). */
const SLOPES_OPEN_IMPORTANT_IDS = new Set([
  'okhta-season-open',
  'tuutari-season-open',
  'puhtolova-season-open',
  'lazurnye-season-open',
])

/** News «склоны закрыты» (warn «Важное»); the newest signal wins over the scrape flag. */
const NEWS_SLOPES_CLOSED_RE =
  /склон[а-я]*\s+закрыт|закрыт[а-я]*\s+склон|сезон\s+закрыт|закрыт[а-я]*\s+до\s+сезон|трасс[а-я]*.{0,20}закрыт/i
const NEWS_SLOPES_OPEN_RE = /склон[а-я]*\s+открыт|трасс[а-я]*\s+открыт|открыт[а-я]*\s+склон/i

/**
 * Slope signals for one resort. Only a scrape «open» flag and live news count:
 * a scrape «closed» flag is not a closure, so it adds no signal at all.
 */
export function collectSlopeSignals(
  resortId: string,
  hours: { scrapedAt?: string | null; slopesOpen?: boolean } | null | undefined,
  important: ImportantItem[],
): SlopeSignal[] {
  const signals: SlopeSignal[] = []
  if (hours?.slopesOpen === true) {
    signals.push({ open: true, ts: Date.parse(hours.scrapedAt || '') || 0 })
  }
  let closedTs = 0
  let openTs = 0
  for (const item of important) {
    if (item.resortId !== resortId) continue
    const ts = Date.parse(item.publishedAt || item.updatedAt || '') || 0
    if (SLOPES_OPEN_IMPORTANT_IDS.has(item.id)) {
      openTs = Math.max(openTs, ts)
      continue
    }
    const text = `${item.title} ${item.body ?? ''}`
    if (
      item.severity === 'warn' &&
      NEWS_SLOPES_CLOSED_RE.test(text) &&
      !NEWS_SLOPES_OPEN_RE.test(text)
    ) {
      closedTs = Math.max(closedTs, ts)
    }
  }
  if (closedTs) signals.push({ open: false, ts: closedTs })
  if (openTs) signals.push({ open: true, ts: openTs })
  return signals
}

/**
 * Slopes status from the signals: the newest one wins. No signal → no status
 * (never invent open or closed).
 */
export function resolveSlopesStatus(signals: SlopeSignal[]): SlopesLabel | null {
  let winner: SlopeSignal | null = null
  for (const signal of signals) {
    if (!winner || signal.ts > winner.ts) winner = signal
  }
  if (!winner) return null
  return winner.open ? 'Работает по расписанию' : 'Склоны закрыты'
}

export type CardBadgeSlot = {
  key: 'status' | 'brushes' | 'partial' | 'season'
  className: string
  label: string
}

/**
 * Ordered badges for one card: status → brushes → partial restriction → season
 * date. Without a status nothing is shown. At most three badges; the tail is cut.
 * «Закрыто до сезона» hides the partial restriction but not the brush state.
 */
export function cardBadgeSlots(input: {
  status: { label: string; className: string } | null
  brushesLabel: string | null
  partialLabel: string | null
  seasonLabel: string | null
  untilSeason: boolean
}): CardBadgeSlot[] {
  if (!input.status) return []
  const slots: (CardBadgeSlot | null)[] = [
    { key: 'status', className: input.status.className, label: input.status.label },
    input.brushesLabel
      ? {
          key: 'brushes',
          className: input.brushesLabel === 'Щётки открыты' ? 'badge badge--open' : 'badge badge--warn',
          label: input.brushesLabel,
        }
      : null,
    input.partialLabel && !input.untilSeason
      ? { key: 'partial', className: 'badge badge--warn', label: input.partialLabel }
      : null,
    input.seasonLabel
      ? { key: 'season', className: 'badge badge--season', label: input.seasonLabel }
      : null,
  ]
  return slots.filter((slot): slot is CardBadgeSlot => slot !== null).slice(0, 3)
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
