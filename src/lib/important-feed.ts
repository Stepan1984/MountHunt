import type { ImportantItem } from '../types'

/** Site chrome rows that must never appear in `/news`. */
const IMPORTANT_CHROME_IDS = new Set(['mvp-data-note', 'map-note'])

/**
 * Managed evergreen off-season stickies stay in `important.json` so card-tags
 * can keep `closure.until_season` alive (publishedAt is refreshed from scrape
 * time). They are status carriers, not fresh news for the feed.
 */
export function isEvergreenOffSeasonImportantId(id: string): boolean {
  return id.endsWith('-off-season') || id === 'lazurnye-season-closed'
}

/** Drop chrome + evergreen off-season status cards before feed sort/dedupe. */
export function filterImportantFeedItems(items: ImportantItem[]): ImportantItem[] {
  return items.filter(
    (item) =>
      !IMPORTANT_CHROME_IDS.has(item.id) && !isEvergreenOffSeasonImportantId(item.id),
  )
}
