/**
 * Home active-resort card order:
 * 1) slopes open
 * 2) not yet open / closed
 *
 * Uses the same badge helpers as ResortCard so list order matches UI.
 * Keep ranking rules in sync with scripts/scrape/lib/resort-card-sort.mjs.
 */

import { liveCardTags, resolveActiveCardStatus } from './card-tags'
import { hoursFor } from './data'
import type { CardTagsDocument, HoursSnapshot, ImportantItem, Resort } from '../types'

/** Lower sorts earlier. */
export type ResortCardSortTier = 0 | 1

export function resortCardSortTier(slopesBadge: string | null | undefined): ResortCardSortTier {
  if (slopesBadge === 'Работает') return 0
  return 1
}

/**
 * Stable sort of active (or any) resorts for the home card list.
 * Inactive / secondary lists are unchanged by callers.
 */
export function sortResortsForCards(
  resorts: Resort[],
  hours: HoursSnapshot[],
  important: ImportantItem[],
  now: Date = new Date(),
  cardTags: CardTagsDocument | null = null,
): Resort[] {
  const decorated = resorts.map((resort, index) => {
    const inactive = resort.status !== 'active'
    const h = hoursFor(resort.id, hours)
    // Same as the card: until_season / evergreen / slopes / scrape closed.
    const status = !inactive
      ? resolveActiveCardStatus({
          resortId: resort.id,
          untilSeasonTag: liveCardTags(cardTags, resort.id, now).find(
            (t) => t.id === 'closure.until_season',
          ),
          hours: h,
          important,
          now,
        })
      : null
    const slopesBadge =
      status && !status.untilSeason ? status.label : null
    return {
      resort,
      index,
      tier: resortCardSortTier(slopesBadge),
    }
  })
  decorated.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier
    return a.index - b.index
  })
  return decorated.map((d) => d.resort)
}
