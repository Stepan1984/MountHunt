/**
 * Крестовский (jib.style) — hours / free prices / TG off-season.
 * Offline fixtures only.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  detectKrestovskyTelegramImportant,
  mergeImportantFailSoft,
} from '../lib/important.mjs'
import {
  detectKrestovskySlopeStatus,
  parseKrestovskyHoursFromHtml,
  parseKrestovskyPricesFromHtml,
} from '../resorts/krestovsky.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const siteFixture = join(root, '../../../data/snapshots/krestovsky/jib-style.html')
const tgFixture = join(root, 'fixtures/spotkrestovskiy-tg.html')

describe('Крестовский (jib.style)', () => {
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

    const items = detectKrestovskyTelegramImportant(tgHtml, 'https://t.me/s/spotkrestovskiy', {
      maxAgeDays: 400,
    })
    assert.ok(
      items.some((i) => i.id === 'krestovsky-off-season'),
      `expected krestovsky-off-season, got ${items.map((i) => i.id)}`,
    )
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
        title: 'межсезонье',
        severity: 'info',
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
