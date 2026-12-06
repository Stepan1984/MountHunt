/**
 * MH-419: Джиб Палас — отдельный курорт (щётки Drop), паттерн как Progression Spot.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { formatCardHoursFromPeriods } from '../lib/card-hours-format.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

describe('Jib Palace resort (MH-419)', () => {
  const resorts = JSON.parse(readFileSync(join(root, 'public/data/resorts.json'), 'utf8'))
  const seed = JSON.parse(readFileSync(join(root, 'data/seed/resorts.json'), 'utf8'))
  const hours = JSON.parse(readFileSync(join(root, 'public/data/hours.json'), 'utf8'))
  const prices = JSON.parse(readFileSync(join(root, 'public/data/prices.json'), 'utf8'))
  const sitemap = readFileSync(join(root, 'public/sitemap.xml'), 'utf8')
  const refreshSrc = readFileSync(join(root, 'scripts/refresh-seed.mjs'), 'utf8')
  const dropSrc = readFileSync(join(root, 'scripts/scrape/resorts/drop-park.mjs'), 'utf8')
  const importantSrc = readFileSync(join(root, 'scripts/scrape-important.mjs'), 'utf8')
  const channelSrc = readFileSync(join(root, 'scripts/scrape/lib/channel-news.mjs'), 'utf8')
  const importantLibSrc = readFileSync(join(root, 'scripts/scrape/lib/important.mjs'), 'utf8')

  const jib = resorts.find((r) => r.id === 'jib-palace')
  const seedJib = seed.find((r) => r.id === 'jib-palace')
  const drop = resorts.find((r) => r.id === 'drop-park')
  const seedDrop = seed.find((r) => r.id === 'drop-park')
  const jibHours = hours.find((h) => h.resortId === 'jib-palace')
  const jibPrices = prices.find((p) => p.resortId === 'jib-palace')
  const dropHours = hours.find((h) => h.resortId === 'drop-park')

  it('is an active resort «Джиб Палас» near Drop / Лемболово', () => {
    assert.ok(jib)
    assert.ok(seedJib)
    assert.equal(jib.name, 'Джиб Палас')
    assert.equal(jib.status, 'active')
    assert.equal(jib.lat, drop.lat)
    assert.equal(jib.lon, drop.lon)
    assert.match(jib.area || '', /Лемболово|KORBI/i)
    assert.ok((jib.sources ?? []).some((s) => /t\.me\/jibpalas/i.test(s)))
    assert.ok((jib.community_links ?? []).some((s) => /t\.me\/jibpalas/i.test(s)))
    assert.match(jib.notes || '', /щ[её]тк|джиб/i)
    assert.equal((jib.features ?? []).length, 0)
    assert.equal((seedJib.features ?? []).length, 0)
  })

  it('Drop Park no longer carries brushes feature or jibpalas sourceLabel', () => {
    assert.ok(drop)
    assert.ok(seedDrop)
    const brushFeature = (f) =>
      /щ[её]тк|джиб|jib\s*palace|brushes/i.test(`${f.id} ${f.title} ${f.summary ?? ''}`)
    assert.equal((drop.features ?? []).some(brushFeature), false)
    assert.equal((seedDrop.features ?? []).some(brushFeature), false)
  })

  it('hours/prices live in hours.json + prices.json (not feature block)', () => {
    assert.ok(jibHours)
    assert.ok(Array.isArray(jibHours.periods) && jibHours.periods.length >= 2)
    const card = formatCardHoursFromPeriods(jibHours.periods)
    assert.ok(card)
    assert.match(card, /пн/i)
    assert.match(card, /11:00/)
    assert.match(jibHours.summary || '', /11:00/)

    assert.ok(jibPrices)
    assert.ok(Array.isArray(jibPrices.items) && jibPrices.items.length >= 3)
    const titles = jibPrices.items.map((i) => i.title)
    assert.ok(titles.some((t) => /будн/i.test(t)))
    assert.ok(titles.some((t) => /выходн/i.test(t)))
    assert.ok(titles.some((t) => /абонемент|30\s*дн/i.test(t)))
    for (const item of jibPrices.items) {
      assert.equal(
        item.unit == null || String(item.unit).trim() === '',
        true,
        `unexpected unit on ${item.title}: ${item.unit}`,
      )
    }
  })

  it('Drop alpine hours keep slopes signal but drop brushesOpen / Jib note', () => {
    assert.ok(dropHours)
    assert.equal(Object.hasOwn(dropHours, 'brushesOpen'), false)
    assert.doesNotMatch(dropHours.summary || '', /щ[её]тк|джиб\s*палас/i)
    // Alpine slope flag must remain a scrape field (do not break Drop «Работает» path).
    assert.equal(typeof dropHours.slopesOpen, 'boolean')
  })

  it('Drop scraper no longer persists brushesOpen on alpine hours', () => {
    assert.doesNotMatch(dropSrc, /brushesOpen:\s*slopeStatus\.brushesOpen/)
  })

  it('refresh-seed seeds Jib Palace hours/prices', () => {
    assert.match(refreshSrc, /JIB_PALACE_HOURS/)
    assert.match(refreshSrc, /JIB_PALACE_PRICES/)
  })

  it('Important scrape wires TG jibpalas', () => {
    assert.match(channelSrc, /resortId:\s*'jib-palace'/)
    assert.match(channelSrc, /telegram:\s*'jibpalas'/)
    assert.match(importantLibSrc, /'jib-palace':\s*Object\.freeze\(\['jib-tg-'\]\)/)
    assert.match(importantLibSrc, /'jib-palace':\s*Object\.freeze\(\['jib-palace-off-season'\]\)/)
    assert.match(importantSrc, /id:\s*'jib-palace'/)
    assert.match(importantSrc, /detectJibPalaceTelegramImportant/)
  })

  it('sitemap includes /resort/jib-palace', () => {
    assert.match(sitemap, /\/resort\/jib-palace/)
  })
})
