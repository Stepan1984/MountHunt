/**
 * Resort card grid order: north → south (latitude descending).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { sortResortsForCards } from '../lib/resort-card-sort.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

describe('resort-card-sort latitude', () => {
  it('sorts north before south and stays stable when lat ties', () => {
    const items = [
      { id: 'south', lat: 59.5 },
      { id: 'north', lat: 60.5 },
      { id: 'mid-a', lat: 60.0 },
      { id: 'mid-b', lat: 60.0 },
      { id: 'no-coords', lat: null },
    ]
    const sorted = sortResortsForCards(items)
    assert.deepEqual(
      sorted.map((r) => r.id),
      ['north', 'mid-a', 'mid-b', 'south', 'no-coords'],
    )
  })

  it('HomePage wires sortResortsForCards for both grids', () => {
    const home = readFileSync(join(root, 'src/pages/HomePage.tsx'), 'utf8')
    assert.match(home, /sortResortsForCards/)
    assert.match(home, /from ['"]\.\.\/lib\/resort-card-sort['"]/)
    assert.match(home, /status !== 'active'/)
    const sortSrc = readFileSync(join(root, 'src/lib/resort-card-sort.ts'), 'utf8')
    assert.match(sortSrc, /lat/)
    assert.match(sortSrc, /lb - la/)
  })

  it('HomePage margin compasses wrap active block and secondary section', () => {
    const home = readFileSync(join(root, 'src/pages/HomePage.tsx'), 'utf8')
    assert.equal((home.match(/home-page__compass-anchor/g) ?? []).length, 2)
    assert.equal((home.match(/<PageMarginCompass/g) ?? []).length, 2)
    assert.match(home, /resorts--secondary[\s\S]*PageMarginCompass|PageMarginCompass[\s\S]*resorts--secondary/)
  })
})