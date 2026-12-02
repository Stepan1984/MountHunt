/**
 * Active resort card list order: open → not open.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import {
  resortCardSortTier,
  sortByResortCardTiers,
} from '../lib/resort-card-sort.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

describe('resort-card-sort tiers', () => {
  it('ranks open before everything else', () => {
    assert.equal(resortCardSortTier('Работает по расписанию'), 0)
    assert.equal(resortCardSortTier('Склоны закрыты'), 1)
    assert.equal(resortCardSortTier(null), 1)
  })

  it('sorts open before closed and stays stable within a tier', () => {
    const items = [
      { id: 'closed-a' },
      { id: 'open-b' },
      { id: 'closed-c' },
      { id: 'open-d' },
      { id: 'unknown-e' },
    ]
    const badges = {
      'closed-a': { slopesBadge: 'Склоны закрыты' },
      'open-b': { slopesBadge: 'Работает по расписанию' },
      'closed-c': { slopesBadge: 'Склоны закрыты' },
      'open-d': { slopesBadge: 'Работает по расписанию' },
      'unknown-e': { slopesBadge: null },
    }
    const sorted = sortByResortCardTiers(items, (item) => badges[item.id])
    assert.deepEqual(
      sorted.map((r) => r.id),
      ['open-b', 'open-d', 'closed-a', 'closed-c', 'unknown-e'],
    )
  })

  it('HomePage wires sortResortsForCards for the active grid', () => {
    const home = readFileSync(join(root, 'src/pages/HomePage.tsx'), 'utf8')
    assert.match(home, /sortResortsForCards/)
    assert.match(home, /from ['"]\.\.\/lib\/resort-card-sort['"]/)
    const sortSrc = readFileSync(join(root, 'src/lib/resort-card-sort.ts'), 'utf8')
    assert.match(sortSrc, /slopesBadgeLabel/)
    assert.match(sortSrc, /Работает по расписанию/)
    assert.match(sortSrc, /closure\.until_season/)
  })
})
