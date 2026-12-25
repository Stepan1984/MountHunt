import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { formatFacilityHoursCards } from '../lib/card-hours-format.mjs'
import {
  enrichHoursFromImportant,
  stabilizeEnrichedHoursSnapshot,
} from '../lib/news-hours.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

/** Full weekly facility schedule as after daily scrape (#203 / #207). */
const IGORA_GOOD = {
  resortId: 'igora',
  scrapedAt: '2026-12-15T14:34:58Z',
  sourceUrl: 'https://igora.ru/work/',
  summary: 'пн–пт: 11:00–22:00\nсб: 10:00–23:00\nвс: 10:00–21:00',
  cardPeriods: [
    { days: 'пн–пт', open: '11:00', close: '22:00' },
    { days: 'сб', open: '10:00', close: '23:00' },
    { days: 'вс', open: '10:00', close: '21:00' },
  ],
  periods: [
    { days: 'Склон №4 · пн–пт', open: '11:00', close: '22:00' },
    { days: 'Склон №4 · сб', open: '10:00', close: '23:00' },
    { days: 'Инструкторский · пн–пт', open: '11:00', close: '22:00' },
  ],
  status: 'ok',
  slopesOpen: true,
}

const KRASNOE_GOOD = {
  resortId: 'krasnoe-ozero',
  scrapedAt: '2026-12-15T14:33:27Z',
  sourceUrl: 'https://krasnoeozero.ru/grafik/',
  summary: 'пн–чт: 11:00–19:45\nпт: 11:00–20:45\nсб: 11:00–20:00\nвс: 11:00–19:00',
  cardPeriods: [
    { days: 'пн–чт', open: '11:00', close: '19:45' },
    { days: 'пт', open: '11:00', close: '20:45' },
    { days: 'сб', open: '11:00', close: '20:00' },
    { days: 'вс', open: '11:00', close: '19:00' },
  ],
  periods: [
    { days: 'Трасса №4 · пн–чт', open: '11:00', close: '19:45' },
    { days: 'Трасса №10 · пн–чт', open: '11:00', close: '19:45' },
    { days: 'Ленточный подъемник №6 · пн–чт', open: '11:00', close: '19:45' },
  ],
  status: 'ok',
  slopesOpen: true,
}

/** Simulates broken hours.json after hourly enrich dropped merged schedules. */
const KRASNOE_HOURLY_BROKEN = {
  resortId: 'krasnoe-ozero',
  scrapedAt: '2026-12-15T10:47:40Z',
  sourceUrl: 'https://t.me/redlakeclub/1927',
  summary: 'Ленточный подъемник №6: 11:00–19:45',
  periods: [
    { days: 'пн–чт', open: '11:00', close: '19:45' },
    { days: 'пт', open: '11:00', close: '20:45' },
  ],
  newsSummary: '15.12: 11:00–19:45',
  newsPeriods: [{ days: '15.12', open: '11:00', close: '19:45' }],
  status: 'ok',
}

describe('stabilizeEnrichedHoursSnapshot (hourly must not downgrade)', () => {
  it('restores cardPeriods and facility bands when enrich dropped them', () => {
    const broken = {
      ...KRASNOE_HOURLY_BROKEN,
      cardPeriods: undefined,
    }
    const stable = stabilizeEnrichedHoursSnapshot(KRASNOE_GOOD, broken)
    assert.ok(stable.cardPeriods?.length >= 4)
    assert.ok(formatFacilityHoursCards(stable.periods)?.length >= 2)
    assert.equal(stable.summary, KRASNOE_GOOD.summary)
  })

  it('restores Igora merged card + slope tables', () => {
    const broken = {
      ...IGORA_GOOD,
      cardPeriods: undefined,
      periods: [{ days: 'пн–пт', open: '11:00', close: '22:00' }],
      summary: 'пн–пт: 11:00–22:00',
    }
    const stable = stabilizeEnrichedHoursSnapshot(IGORA_GOOD, broken)
    assert.ok(stable.cardPeriods?.length >= 3)
    assert.ok(formatFacilityHoursCards(stable.periods))
  })
})

describe('hourly scrape-important hours path (enrich only)', () => {
  it('keeps Игора / Красное UI schedules after enrich like production important', () => {
    const important = JSON.parse(
      readFileSync(join(root, 'scripts/scrape/test/fixtures/december-news-hours.json'), 'utf8'),
    )
    const prev = [IGORA_GOOD, KRASNOE_GOOD]
    const next = enrichHoursFromImportant(prev, important, {
      nowMs: Date.parse('2026-12-16T10:00:00+03:00'),
    })
    const igora = next.find((h) => h.resortId === 'igora')
    const kras = next.find((h) => h.resortId === 'krasnoe-ozero')
    assert.ok(igora?.cardPeriods?.length >= 3)
    assert.ok(kras?.cardPeriods?.length >= 4)
    assert.ok(formatFacilityHoursCards(igora.periods)?.length >= 2)
    assert.ok(formatFacilityHoursCards(kras.periods)?.length >= 2)
    assert.doesNotMatch(
      kras.periods.map((p) => p.days).join('\n'),
      /^\d{1,2}\.\d{1,2}$/m,
      'page pills must stay weekday bands, not calendar dates',
    )
  })

  it('keeps facility bands on prev when enrich output flattened primary rows', () => {
    const flattened = {
      ...KRASNOE_GOOD,
      cardPeriods: KRASNOE_GOOD.cardPeriods,
      periods: [{ days: 'пн–чт', open: '11:00', close: '19:45' }],
      summary: 'пн–чт: 11:00–19:45',
      newsPeriods: [{ days: '16.12', open: '11:00', close: '19:45' }],
      newsSummary: '16.12: 11:00–19:45',
    }
    const stable = stabilizeEnrichedHoursSnapshot(KRASNOE_GOOD, flattened)
    assert.ok(formatFacilityHoursCards(stable.periods)?.length >= 2)
    assert.ok(stable.cardPeriods?.length >= 4)
  })
})