/**
 * Крестовский (jib.style) — hours / free prices / TG off-season.
 * Offline fixtures only.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeEach, describe, it } from 'node:test'
import { freezeNewsClock } from './fixture-clock.mjs'
import { fileURLToPath } from 'node:url'
import { buildResortTags, classifyItem } from '../lib/card-tags.mjs'
import {
  detectKrestovskyTelegramImportant,
  mergeImportantFailSoft,
} from '../lib/important.mjs'
import {
  detectKrestovskySlopeStatus,
  parseKrestovskyHoursFromHtml,
  parseKrestovskyPricesFromHtml,
  parseKrestovskySeasonFromHtml,
  resolveKrestovskyHours,
} from '../resorts/krestovsky.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const siteFixture = join(root, '../../../data/snapshots/krestovsky/jib-style.html')
const tgFixture = join(root, 'fixtures/spotkrestovskiy-tg.html')

describe('Крестовский (jib.style)', () => {
  beforeEach(freezeNewsClock)

  it('UI name «Джиб Спот Крестовский» is not a brushes / Jib Palace resort', () => {
    const resorts = JSON.parse(
      readFileSync(join(root, '../../../data/seed/resorts.json'), 'utf8'),
    )
    const k = resorts.find((r) => r.id === 'krestovsky')
    assert.ok(k)
    assert.equal(k.name, 'Джиб Спот Крестовский')
    // «джиб спот» ≠ щётки / Jib Palace / cushion.
    assert.doesNotMatch(
      `${k.id} ${k.name} ${k.notes ?? ''}`,
      /щ[её]тк|джиб[\s-]*палас|jib\s*palace|подушк|cushion/i,
    )
  })

  it('parses season window 9 февраля — 25 марта from site fixture', () => {
    const html = readFileSync(siteFixture, 'utf8')
    const season = parseKrestovskySeasonFromHtml(html)
    assert.ok(season)
    assert.equal(season.startLabel, '9 февраля')
    assert.equal(season.endLabel, '25 марта')
    assert.equal(season.summary, '9 февраля — 25 марта')
  })

  it('parses three daily riding streams and ignores reshape breaks', () => {
    const html = readFileSync(siteFixture, 'utf8')
    const pack = parseKrestovskyHoursFromHtml(html)
    assert.ok(pack)
    assert.equal(pack.status, 'ok')
    assert.equal(pack.periods.length, 3)
    assert.deepEqual(
      pack.periods.map((p) => ({ days: p.days, open: p.open, close: p.close })),
      [
        { days: 'ежедневно', open: '10:00', close: '13:00' },
        { days: 'ежедневно', open: '14:00', close: '17:00' },
        { days: 'ежедневно', open: '18:00', close: '21:00' },
      ],
    )
    // Reshape / technical breaks must not appear as open windows.
    assert.ok(!pack.periods.some((p) => p.open === '13:00' && p.close === '14:00'))
    assert.ok(!pack.periods.some((p) => p.open === '17:00' && p.close === '18:00'))
    assert.match(pack.summary, /10:00/)
    assert.match(pack.summary, /21:00/)
  })

  it('publishes free-riding / free-rental price note from site HTML', () => {
    const html = readFileSync(siteFixture, 'utf8')
    const prices = parseKrestovskyPricesFromHtml(html)
    assert.ok(prices)
    assert.equal(prices.status, 'ok')
    const blob = `${prices.note || ''} ${JSON.stringify(prices.items || [])}`
    assert.match(blob, /бесплатн/i)
    assert.match(blob, /прокат/i)
  })

  it('detects off-season from TG fixture and closes slopes', () => {
    const siteHtml = readFileSync(siteFixture, 'utf8')
    const tgHtml = readFileSync(tgFixture, 'utf8')
    const slope = detectKrestovskySlopeStatus(siteHtml, tgHtml)
    assert.equal(slope.slopesOpen, false)

    const scrapedAt = '2026-12-05T12:00:00Z'
    const season = parseKrestovskySeasonFromHtml(siteHtml)
    const items = detectKrestovskyTelegramImportant(tgHtml, 'https://t.me/s/spotkrestovskiy', {
      maxAgeDays: 400,
      scrapedAt,
      seasonSummary: season?.summary,
    })
    const off = items.find((i) => i.id === 'krestovsky-off-season')
    assert.ok(off, `expected krestovsky-off-season, got ${items.map((i) => i.id)}`)
    assert.match(off.title, /сезон\s+закрыт/i)
    assert.match(`${off.title} ${off.body || ''}`, /сезон\s+закрыт|закрыто\s+до\s+сезон/i)
    assert.match(off.body || '', /9\s+февраля/i)
    assert.match(off.body || '', /25\s+марта/i)
    assert.equal(off.severity, 'warn')
    assert.equal(off.publishedAt, scrapedAt)
    assert.match(off.sourceUrl || '', /t\.me\/spotkrestovskiy/)
  })

  it('off-season important item classifies as closure.until_season', () => {
    const item = {
      id: 'krestovsky-off-season',
      resortId: 'krestovsky',
      title: 'Джиб Спот Крестовский: сезон закрыт',
      body: 'Сезон закрыт. Сезон по сайту: 9 февраля — 25 марта. Сейчас спот закрыт.',
      severity: 'warn',
      publishedAt: '2026-12-05T12:00:00Z',
      sourceUrl: 'https://t.me/spotkrestovskiy/48',
    }
    assert.deepEqual(classifyItem(item, 'krestovsky'), ['closure.until_season'])
  })

  it('buildResortTags emits live until_season for today publishedAt; April stamp expires by December', () => {
    const liveItem = {
      id: 'krestovsky-off-season',
      resortId: 'krestovsky',
      title: 'Джиб Спот Крестовский: сезон закрыт',
      body: 'Сезон закрыт. Сезон по сайту: 9 февраля — 25 марта. Сейчас спот закрыт.',
      severity: 'warn',
      publishedAt: '2026-12-05T12:00:00Z',
      sourceUrl: 'https://t.me/spotkrestovskiy/48',
    }
    const live = buildResortTags('krestovsky', [liveItem], new Date('2026-12-05T15:00:00+03:00'))
    assert.deepEqual(
      live.map((t) => t.id),
      ['closure.until_season'],
    )
    assert.equal(live[0].expiresAt, '2026-12-05T20:59:59.999Z')

    const aprilItem = {
      ...liveItem,
      publishedAt: '2026-04-01T08:49:18Z',
    }
    const gone = buildResortTags('krestovsky', [aprilItem], new Date('2026-12-05T15:00:00+03:00'))
    assert.deepEqual(gone, [])
  })

  it('off-season keeps site riding streams and notes closed + season dates', () => {
    const siteHtml = readFileSync(siteFixture, 'utf8')
    const tgHtml = readFileSync(tgFixture, 'utf8')
    const pack = resolveKrestovskyHours(siteHtml, tgHtml)
    assert.ok(pack)
    assert.equal(pack.slopesOpen, false)
    assert.equal(pack.periods.length, 3)
    assert.deepEqual(
      pack.periods.map((p) => ({ days: p.days, open: p.open, close: p.close })),
      [
        { days: 'ежедневно', open: '10:00', close: '13:00' },
        { days: 'ежедневно', open: '14:00', close: '17:00' },
        { days: 'ежедневно', open: '18:00', close: '21:00' },
      ],
    )
    assert.match(pack.summary, /9\s+февраля/i)
    assert.match(pack.summary, /25\s+марта/i)
    assert.match(pack.summary, /закрыт/i)
    // Session clocks belong in periods / the table — not repeated in summary.
    assert.doesNotMatch(pack.summary, /10:00|14:00|18:00|21:00/)
  })

  it('keeps previous managed cards when TG scrape soft-fails', () => {
    const prev = [
      {
        id: 'krestovsky-tg-12',
        resortId: 'krestovsky',
        title: 'поток',
        severity: 'info',
        updatedAt: '2026-03-10T00:00:00Z',
      },
      {
        id: 'krestovsky-off-season',
        resortId: 'krestovsky',
        title: 'Джиб Спот Крестовский: сезон закрыт',
        severity: 'warn',
        updatedAt: '2026-03-24T00:00:00Z',
      },
    ]
    const next = mergeImportantFailSoft(prev, [
      { resortId: 'krestovsky', ok: false, items: [], error: 'TG down' },
    ])
    assert.ok(next.find((i) => i.id === 'krestovsky-tg-12'))
    assert.ok(next.find((i) => i.id === 'krestovsky-off-season'))
  })
})
