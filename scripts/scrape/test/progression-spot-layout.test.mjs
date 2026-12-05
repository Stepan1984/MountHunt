/**
 * Progression Spot layout: hours → «Часы», prices → «Цены», no feature block.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { formatCardHoursFromPeriods } from '../lib/card-hours-format.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

describe('Progression Spot layout (MH-417)', () => {
  const resorts = JSON.parse(readFileSync(join(root, 'public/data/resorts.json'), 'utf8'))
  const seed = JSON.parse(readFileSync(join(root, 'data/seed/resorts.json'), 'utf8'))
  const hours = JSON.parse(readFileSync(join(root, 'public/data/hours.json'), 'utf8'))
  const prices = JSON.parse(readFileSync(join(root, 'public/data/prices.json'), 'utf8'))
  const refreshSrc = readFileSync(join(root, 'scripts/refresh-seed.mjs'), 'utf8')
  const dataSrc = readFileSync(join(root, 'src/lib/data.ts'), 'utf8')
  const cardTagsSrc = readFileSync(join(root, 'scripts/scrape/lib/card-tags.mjs'), 'utf8')

  const spot = resorts.find((r) => r.id === 'progression-spot')
  const seedSpot = seed.find((r) => r.id === 'progression-spot')
  const spotHours = hours.find((h) => h.resortId === 'progression-spot')
  const spotPrices = prices.find((p) => p.resortId === 'progression-spot')

  it('has no «Щётки и прыжковая подушка» feature block (seed + public)', () => {
    assert.ok(spot)
    assert.ok(seedSpot)
    assert.equal((spot.features ?? []).length, 0)
    assert.equal((seedSpot.features ?? []).length, 0)
  })

  it('hours live in hours.json with periods shown on card', () => {
    assert.ok(spotHours)
    assert.ok(Array.isArray(spotHours.periods) && spotHours.periods.length >= 2)
    const card = formatCardHoursFromPeriods(spotHours.periods)
    assert.ok(card)
    assert.match(card, /пн–вт:\s*выходной/i)
    assert.match(card, /ср–вс:\s*10:45–20:45/)
    assert.match(spotHours.summary || '', /10:45/)
  })

  it('prices live in prices.json without tariff title·unit word duplication', () => {
    assert.ok(spotPrices)
    assert.ok(Array.isArray(spotPrices.items) && spotPrices.items.length >= 5)
    const titles = spotPrices.items.map((i) => i.title)
    assert.ok(titles.some((t) => /разов/i.test(t)))
    assert.ok(titles.some((t) => /1\s*час/i.test(t)))
    assert.ok(titles.some((t) => /1\s*день/i.test(t)))
    for (const item of spotPrices.items) {
      const unit = (item.unit || '').trim()
      if (!unit) continue
      // «1 час · час», «2 часа · 2 часа» — запрещены.
      assert.notEqual(
        item.title.trim().toLowerCase(),
        unit.toLowerCase(),
        `title duplicates unit: ${item.title} · ${unit}`,
      )
      assert.ok(
        !new RegExp(`(?:^|\\s)${unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i').test(item.title.trim()),
        `title ends with unit word: ${item.title} · ${unit}`,
      )
    }
  })

  it('inventory check note sits under prices (prices.note)', () => {
    assert.match(
      spotPrices.note || '',
      /проверка инвентаря у сотрудника.*соглашение о правилах.*канты могут порвать подушку/is,
    )
    assert.doesNotMatch(spotPrices.note || '', /ски-пасс Красного/i)
  })

  it('refresh-seed seeds Progression Spot hours/prices; resortHasBrushes without feature', () => {
    assert.match(refreshSrc, /PROGRESSION_SPOT_HOURS/)
    assert.match(refreshSrc, /PROGRESSION_SPOT_PRICES/)
    assert.match(dataSrc, /BRUSH_FEATURE_RE\.test\(`\$\{resort\.id\} \$\{resort\.name\} \$\{resort\.notes/)
    assert.match(cardTagsSrc, /BRUSH_FEATURE_RE\.test\(`\$\{resort\?\.id/)
  })
})
