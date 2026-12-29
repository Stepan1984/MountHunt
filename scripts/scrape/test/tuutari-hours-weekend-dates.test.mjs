import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import {
  enrichHoursFromImportant,
  extractDatedDayPeriodsFromNewsText,
  extractNewsHoursDaysLabel,
  parseHoursFromImportantItem,
} from '../lib/news-hours.mjs'

const item = JSON.parse(
  readFileSync(new URL('./fixtures/tuutari-tg-900.json', import.meta.url), 'utf8'),
)
const text = `${item.title}\n${item.body}`

const DEC_26_MSK = Date.parse('2026-12-26T12:00:00+03:00')
const DEC_27_END_MSK = Date.parse('2026-12-27T23:59:59+03:00')
const DEC_28_START_MSK = Date.parse('2026-12-28T00:00:00+03:00')
const DEC_29_MSK = Date.parse('2026-12-29T10:00:00+03:00')

const regularPeriods = [
  { days: 'пн–пт', open: '12:00', close: '21:00' },
  { days: 'сб–вс', open: '10:00', close: '19:00' },
]

const prevWithOldOverlay = [
  {
    resortId: 'tuutari-park',
    scrapedAt: '2026-12-29T07:18:59Z',
    lastAttemptAt: '2026-12-29T07:18:59Z',
    sourceUrl: 'https://www.2-park.ru/',
    summary: 'пн–пт: 12:00–21:00\nсб–вс: 10:00–19:00',
    periods: regularPeriods,
    status: 'ok',
    slopesOpen: true,
    newsPeriods: [{ days: 'сб–вс', open: '10:00', close: '19:00' }],
    newsSummary: 'сб–вс: 10:00–19:00',
    newsSourceUrl: 'https://t.me/tuutaripark/900',
  },
]

describe('real post tuutari-tg-900: weekend dates 26 and 27 December are one-off', () => {
  it('recognizes concrete dates instead of recurring сб–вс', () => {
    assert.equal(extractNewsHoursDaysLabel(text, item.publishedAt), '26.12–27.12')
    assert.deepEqual(extractDatedDayPeriodsFromNewsText(text), [
      { days: '26.12–27.12', open: '10:00', close: '19:00' },
    ])
  })

  it('keeps the dated overlay through 27 December MSK', () => {
    const onFirstDay = parseHoursFromImportantItem(item, { nowMs: DEC_26_MSK })
    assert.ok(onFirstDay)
    assert.deepEqual(onFirstDay.periods, [
      { days: '26.12–27.12', open: '10:00', close: '19:00' },
    ])
    assert.doesNotMatch(onFirstDay.summary, /сб–вс/i)

    const onLastDay = parseHoursFromImportantItem(item, { nowMs: DEC_27_END_MSK })
    assert.ok(onLastDay)
    assert.deepEqual(onLastDay.periods, onFirstDay.periods)
  })

  it('expires at 28 December 00:00 MSK, not at UTC midnight', () => {
    const beforeMskMidnight = parseHoursFromImportantItem(item, {
      nowMs: Date.parse('2026-12-27T20:59:59Z'),
    })
    assert.ok(beforeMskMidnight)

    const afterMskMidnight = parseHoursFromImportantItem(item, {
      nowMs: Date.parse('2026-12-27T21:00:00Z'),
    })
    assert.equal(afterMskMidnight, null)
  })

  it('replaces the old сб–вс overlay on 26 December', () => {
    const [h] = enrichHoursFromImportant(prevWithOldOverlay, [item], { nowMs: DEC_26_MSK })
    assert.deepEqual(h.newsPeriods, [
      { days: '26.12–27.12', open: '10:00', close: '19:00' },
    ])
    assert.equal(h.newsSummary, '26.12–27.12: 10:00–19:00')
    assert.equal(h.summary, prevWithOldOverlay[0].summary)
    assert.deepEqual(h.periods, regularPeriods)
  })

  it('removes the stale сб–вс overlay on 29 December and keeps the regular schedule', () => {
    const [h] = enrichHoursFromImportant(prevWithOldOverlay, [item], { nowMs: DEC_29_MSK })
    assert.equal(h.newsPeriods, undefined)
    assert.equal(h.newsSummary, undefined)
    assert.equal(h.newsSourceUrl, undefined)
    assert.equal(h.summary, prevWithOldOverlay[0].summary)
    assert.deepEqual(h.periods, regularPeriods)
    assert.equal(h.slopesOpen, true)
  })

  it('expires the persisted dated overlay on 28 December MSK through enrich', () => {
    const datedPrev = [
      {
        ...prevWithOldOverlay[0],
        newsPeriods: [{ days: '26.12–27.12', open: '10:00', close: '19:00' }],
        newsSummary: '26.12–27.12: 10:00–19:00',
      },
    ]
    const [h] = enrichHoursFromImportant(datedPrev, [item], { nowMs: DEC_28_START_MSK })
    assert.equal(h.newsPeriods, undefined)
    assert.equal(h.newsSummary, undefined)
    assert.equal(h.newsSourceUrl, undefined)
    assert.equal(h.summary, prevWithOldOverlay[0].summary)
    assert.deepEqual(h.periods, regularPeriods)
  })
})
