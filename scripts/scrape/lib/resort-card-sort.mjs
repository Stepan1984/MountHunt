/**
 * Home resort card grid order (mirrors src/lib/resort-card-sort.ts).
 */

/**
 * @param {{ lat?: number | null }[]} resorts
 * @returns {typeof resorts}
 */
export function sortResortsForCards(resorts) {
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