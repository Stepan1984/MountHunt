/**
 * Home resort card grid order: north → south (higher latitude first).
 * Keep in sync with scripts/scrape/lib/resort-card-sort.mjs.
 */

import type { Resort } from '../types'

/** Stable sort: lat descending; missing lat last; then JSON order. */
export function sortResortsForCards(resorts: Resort[]): Resort[] {
  const decorated = resorts.map((resort, index) => ({ resort, index }))
  decorated.sort((a, b) => {
    const la = a.resort.lat
    const lb = b.resort.lat
    if (la != null && lb != null && la !== lb) return lb - la
    if (la != null && lb == null) return -1
    if (la == null && lb != null) return 1
    return a.index - b.index
  })
  return decorated.map((d) => d.resort)
}