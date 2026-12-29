import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import {
  enrichHoursFromImportant,
  extractDatedDayPeriodsFromNewsText,
  extractNewsHoursDaysLabel,
  extractOperatingClockFromNewsText,
  newsTextHasOperatingHours,
  parseHoursFromImportantItem,
} from '../lib/news-hours.mjs'

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))

const newyearItems = fixture('news-hours-newyear.json').items
const okhta = newyearItems.find((i) => i.id === 'okhta-tg-11023')
const drop = newyearItems.find((i) => i.id === 'drop-tg-1045')

const NOW = Date.parse('2026-12-29T10:00:00+03:00')

describe('real post okhta-tg-11023: ice rink night is not slope schedule', () => {
  const text = `${okhta.title}\n${okhta.body}`

  it('ignores the Лесной каток 23:00–01:30 rental as operating hours', () => {
    assert.equal(newsTextHasOperatingHours(text), false)
    assert.equal(extractOperatingClockFromNewsText(text), null)
    assert.deepEqual(extractDatedDayPeriodsFromNewsText(text), [])
    assert.equal(parseHoursFromImportantItem(okhta, { nowMs: NOW }), null)
  })

  it('strips a stale ice-rink overlay through enrichHoursFromImportant', () => {
    const prev = [
      {
        resortId: 'okhta-park',
        scrapedAt: '2026-12-28T07:00:00Z',
        sourceUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
        summary: 'пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30',
        periods: [
          { days: 'пн–пт', open: '11:00', close: '22:30' },
          { days: 'сб–вс', open: '9:00', close: '22:30' },
        ],
        status: 'ok',
        slopesOpen: true,
        newsSummary: '31.12–10.01: 23:00–1:30',
        newsPeriods: [{ days: '31.12–10.01', open: '23:00', close: '1:30' }],
        newsSourceUrl: 'https://t.me/OhtaPark/11023',
      },
    ]
    const [h] = enrichHoursFromImportant(prev, [okhta], { nowMs: NOW })
    assert.equal(h.newsSummary, undefined)
    assert.equal(h.newsPeriods, undefined)
    assert.equal(h.newsSourceUrl, undefined)
    assert.equal(h.summary, prev[0].summary)
    assert.deepEqual(h.periods, prev[0].periods)
    assert.equal(h.slopesOpen, true)
  })

  it('keeps a mixed post with an explicit slope schedule', () => {
    const mixed = {
      ...okhta,
      body: `${okhta.body} Склоны работают: 31 декабря — 09:00–22:00, 1 января — 10:00–21:30.`,
    }
    const pack = parseHoursFromImportantItem(mixed, { nowMs: NOW })
    assert.ok(pack)
    assert.deepEqual(pack.periods, [
      { days: '31.12', open: '9:00', close: '22:00' },
      { days: '01.01', open: '10:00', close: '21:30' },
    ])
  })
})

describe('real post drop-tg-1045: New Year dated schedule', () => {
  const text = `${drop.title}\n${drop.body}`
  const expectedPeriods = [
    { days: '28.12–30.12', open: '11:00', close: '20:30' },
    { days: '31.12', open: '', close: '' },
  ]

  it('parses the work range, day off, and drops weather-dependent entries', () => {
    assert.deepEqual(extractDatedDayPeriodsFromNewsText(text), expectedPeriods)
    const pack = parseHoursFromImportantItem(drop, { nowMs: NOW })
    assert.ok(pack)
    assert.deepEqual(pack.periods, expectedPeriods)
    assert.equal(pack.summary, '28.12–30.12: 11:00–20:30\n31.12: выходной')
    assert.doesNotMatch(pack.summary, /сб–вс|15:00|01\.01|02\.01|10:00/)
  })

  it('does not invent сб–вс from «31 декабря выходной»', () => {
    assert.equal(extractNewsHoursDaysLabel(text, drop.publishedAt), '28.12–30.12')
  })

  it('does not present a weather-dependent-only schedule as guaranteed hours', () => {
    const weather = {
      ...drop,
      id: 'drop-weather',
      body: 'В новогодние праздники работаем по погоде: 30 декабря работаем по погоде с 15:00 до 21:30',
    }
    assert.equal(parseHoursFromImportantItem(weather, { nowMs: NOW }), null)
  })

  it('replaces the old wrong сб–вс overlay through enrichHoursFromImportant', () => {
    const prev = [
      {
        resortId: 'drop-park',
        scrapedAt: '2026-12-28T07:00:00Z',
        sourceUrl: 'https://drop-park.ru/snow-park',
        summary: 'пн–пт: 11:00–21:30\nсб–вс и праздники: 10:00–20:30',
        periods: [
          { days: 'будни', open: '11:00', close: '21:30' },
          { days: 'выходные и праздники', open: '10:00', close: '20:30' },
        ],
        status: 'ok',
        slopesOpen: true,
        newsSummary: 'сб–вс: 11:00–20:30',
        newsPeriods: [{ days: 'сб–вс', open: '11:00', close: '20:30' }],
        newsSourceUrl: 'https://t.me/dropsnowpark/1045',
      },
    ]
    const [h] = enrichHoursFromImportant(prev, [drop], { nowMs: NOW })
    assert.deepEqual(h.newsPeriods, expectedPeriods)
    assert.equal(h.newsSummary, '28.12–30.12: 11:00–20:30\n31.12: выходной')
    assert.equal(h.summary, prev[0].summary)
    assert.deepEqual(h.periods, prev[0].periods)
    assert.equal(h.slopesOpen, true)
  })
})