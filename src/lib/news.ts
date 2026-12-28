import type { ImportantItem } from '../types'
import { filterImportantFeedItems } from './important-feed.ts'

/** Prefer publication date for ordering; fall back to scrape stamp. */
export function importantDateIso(item: { publishedAt?: string | null; updatedAt: string }): string {
  return item.publishedAt || item.updatedAt
}

export function operationalImportant(items: ImportantItem[]): ImportantItem[] {
  const deduped: ImportantItem[] = []
  const seenResortWarn = new Set<string>()

  // Same exclusions as `/news`: chrome + evergreen off-season status cards.
  const sorted = filterImportantFeedItems(items).sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'warn' ? -1 : 1
    // Prefer real publication dates over scrape stamps when ordering.
    const aPub = a.publishedAt ? new Date(a.publishedAt).getTime() : 0
    const bPub = b.publishedAt ? new Date(b.publishedAt).getTime() : 0
    if (aPub !== bPub) return bPub - aPub
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  })

  for (const item of sorted) {
    // Prefer a single warn per resort (drops older Lazurnye duplicate).
    if (item.severity === 'warn' && item.resortId) {
      if (seenResortWarn.has(item.resortId)) continue
      seenResortWarn.add(item.resortId)
    }
    deduped.push(item)
  }

  return deduped
}

/** Normalize title+body for feed collision checks (RU near-duplicates). */
function normalizeFeedText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/["«»„“”']/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeFeedUrl(url: string | undefined): string {
  if (!url) return ''
  try {
    const u = new URL(url)
    u.hash = ''
    u.search = ''
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '') || '/'}`
  } catch {
    return url.trim().toLowerCase()
  }
}

function feedSourceRank(item: ImportantItem): number {
  const url = item.sourceUrl || ''
  if (/t\.me\//i.test(url)) return 20
  if (/vk\.com\//i.test(url)) return 30
  if (url) return 10
  return 40
}

/** Parsed `publishedAt`, or null when absent/unparseable (undated news). */
function publishedTimestamp(item: ImportantItem): number | null {
  if (!item.publishedAt) return null
  const time = new Date(item.publishedAt).getTime()
  return Number.isFinite(time) ? time : null
}

/** Parsed scrape stamp for undated items; 0 when unparseable. */
function updatedTimestamp(item: ImportantItem): number {
  const time = new Date(item.updatedAt).getTime()
  return Number.isFinite(time) ? time : 0
}

/**
 * Feed order: every dated item before any undated one; dated by `publishedAt`
 * desc, undated by scrape stamp desc, `id` as stable tie-break.
 */
function compareFeedOrder(a: ImportantItem, b: ImportantItem): number {
  const aPub = publishedTimestamp(a)
  const bPub = publishedTimestamp(b)
  if (aPub !== null || bPub !== null) {
    if (aPub === null) return 1
    if (bPub === null) return -1
    if (aPub !== bPub) return bPub - aPub
    return a.id.localeCompare(b.id)
  }
  const aUpdated = updatedTimestamp(a)
  const bUpdated = updatedTimestamp(b)
  if (aUpdated !== bUpdated) return bUpdated - aUpdated
  return a.id.localeCompare(b.id)
}

function feedTextsCollide(a: ImportantItem, b: ImportantItem): boolean {
  const ua = normalizeFeedUrl(a.sourceUrl)
  const ub = normalizeFeedUrl(b.sourceUrl)
  if (ua && ub && ua === ub) return true
  if (a.resortId && b.resortId && a.resortId !== b.resortId) return false
  const ta = normalizeFeedText(`${a.title || ''} ${a.body || ''}`)
  const tb = normalizeFeedText(`${b.title || ''} ${b.body || ''}`)
  if (!ta || !tb || ta.length < 12 || tb.length < 12) return false
  if (ta === tb) return true
  const aTitle = normalizeFeedText(a.title || '')
  const bTitle = normalizeFeedText(b.title || '')
  if (aTitle.length >= 12 && bTitle.length >= 12) {
    if (ta.includes(bTitle) || tb.includes(aTitle)) return true
  }
  return false
}

/**
 * Full news feed for `/news`: non-chrome Important items, newest first
 * (dated items by publication, undated after them by scrape stamp). Drops
 * evergreen managed off-season status cards (badge-only) and URL/text
 * collisions across sources.
 */
export function allImportantNews(items: ImportantItem[]): ImportantItem[] {
  const sorted = filterImportantFeedItems(items).sort((a, b) => {
    const rank = feedSourceRank(a) - feedSourceRank(b)
    if (rank !== 0) return rank
    const aTime = new Date(importantDateIso(a)).getTime()
    const bTime = new Date(importantDateIso(b)).getTime()
    if (aTime !== bTime) return bTime - aTime
    return a.id.localeCompare(b.id)
  })

  const deduped: ImportantItem[] = []
  for (const item of sorted) {
    if (deduped.some((k) => feedTextsCollide(k, item))) continue
    deduped.push(item)
  }

  // Dedupe can drop items, so re-assert the strict dated → undated order.
  return deduped.sort(compareFeedOrder)
}
