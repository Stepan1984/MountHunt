/**
 * Pure card-sort tier ranking (mirrors src/lib/resort-card-sort.ts).
 * Keep in sync with the TypeScript helper used by HomePage.
 */

/**
 * @param {string | null | undefined} slopesBadge
 * @returns {0 | 1}
 */
export function resortCardSortTier(slopesBadge) {
  if (slopesBadge === 'Работает по расписанию') return 0
  return 1
}

/**
 * Stable sort by tier; preserves relative order within a tier via index.
 * @template {{ id?: string }} T
 * @param {T[]} items
 * @param {(item: T) => { slopesBadge?: string | null }} badgesFor
 * @returns {T[]}
 */
export function sortByResortCardTiers(items, badgesFor) {
  const decorated = items.map((item, index) => {
    const { slopesBadge = null } = badgesFor(item) || {}
    return {
      item,
      index,
      tier: resortCardSortTier(slopesBadge),
    }
  })
  decorated.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier
    return a.index - b.index
  })
  return decorated.map((d) => d.item)
}
