import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { cardNewsHoursOverlayText } from '../lib/card-hours-format.mjs'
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
      body: `${okhta.body} Склоны работают: 30 декабря — 09:00–22:00, 31 декабря — 10:00–21:30.`,
    }
    const pack = parseHoursFromImportantItem(mixed, { nowMs: NOW })
    assert.ok(pack)
    assert.deepEqual(pack.periods, [
      { days: '30.12', open: '9:00', close: '22:00' },
      { days: '31.12', open: '10:00', close: '21:30' },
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

const snezhnyEvent = fixture('snezhny-tg-2517.json')
const EVENT_DAY = Date.parse('2026-12-24T10:00:00+03:00')

describe('real post snezhny-tg-2517: «ежедневно» in prose is not recurring hours', () => {
  const text = `${snezhnyEvent.title}\n${snezhnyEvent.body}`

  it('keeps the 24 December event as one dated day, not ежедневно', () => {
    assert.equal(extractNewsHoursDaysLabel(text, snezhnyEvent.publishedAt), '24.12')
    const pack = parseHoursFromImportantItem(snezhnyEvent, { nowMs: EVENT_DAY })
    assert.ok(pack)
    assert.deepEqual(pack.periods, [{ days: '24.12', open: '16:00', close: '21:00' }])
    assert.doesNotMatch(pack.summary, /ежедневно/i)
  })

  it('removes the persisted recurring overlay through enrichHoursFromImportant', () => {
    const prev = [
      {
        resortId: 'snezhny',
        scrapedAt: '2026-12-24T07:00:00Z',
        sourceUrl: 'https://snegny.ru/',
        summary: 'пн–вт: 12:00–21:00\nср: 12:00–22:00\nчт: 12:00–21:00\nпт: 10:00–22:00\nсб: 9:00–23:00\nвс: 9:00–21:00',
        periods: [
          { days: 'пн–вт', open: '12:00', close: '21:00' },
          { days: 'ср', open: '12:00', close: '22:00' },
          { days: 'чт', open: '12:00', close: '21:00' },
          { days: 'пт', open: '10:00', close: '22:00' },
          { days: 'сб', open: '9:00', close: '23:00' },
          { days: 'вс', open: '9:00', close: '21:00' },
        ],
        status: 'ok',
        slopesOpen: true,
        newsSummary: 'ежедневно: 16:00–21:00',
        newsPeriods: [{ days: 'ежедневно', open: '16:00', close: '21:00' }],
        newsSourceUrl: 'https://t.me/kurort_snegny/2517',
      },
    ]

    const [onEventDay] = enrichHoursFromImportant(prev, [snezhnyEvent], { nowMs: EVENT_DAY })
    assert.deepEqual(onEventDay.newsPeriods, [{ days: '24.12', open: '16:00', close: '21:00' }])
    assert.doesNotMatch(onEventDay.newsSummary, /ежедневно/i)

    const [afterEvent] = enrichHoursFromImportant(prev, [snezhnyEvent], { nowMs: NOW })
    assert.equal(afterEvent.newsSummary, undefined)
    assert.equal(afterEvent.newsPeriods, undefined)
    assert.equal(afterEvent.newsSourceUrl, undefined)
    assert.equal(afterEvent.summary, prev[0].summary)
    assert.deepEqual(afterEvent.periods, prev[0].periods)
  })

  it('keeps «ежедневно» when it is backed by an hours range', () => {
    const dailyPost = {
      id: 'daily-hours',
      resortId: 'snezhny',
      title: 'Снежный: режим работы',
      body: 'Склоны работают ежедневно с 10:00 до 21:00',
      publishedAt: '2026-12-28T10:00:00Z',
    }
    assert.equal(
      extractNewsHoursDaysLabel(`${dailyPost.title}\n${dailyPost.body}`, dailyPost.publishedAt),
      'ежедневно',
    )
    const pack = parseHoursFromImportantItem(dailyPost, { nowMs: NOW })
    assert.ok(pack)
    assert.deepEqual(pack.periods, [{ days: 'ежедневно', open: '10:00', close: '21:00' }])
  })
})

const IGORA_5179 = {
  id: 'igora-tg-5179',
  resortId: 'igora',
  title: 'Режим работы курорта «Игора» с 28 декабря по 3 января',
  body:
    '🔴 СКЛОНЫ И ПОДЪЁМНИКИ Инструкторский склон, склоны № 2, 4, 5 ' +
    '28-30 декабря: 11:00-22:00 31 декабря: 10:00-20:00 1-3 января: 10:00-23:00 ' +
    '4-кресельный подъемник 28 декабря: 15:00-22:00 29-30 декабря: 11:00-22:00 ' +
    '31 декабря: 10:00-20:00 1-3 января: 10:00-23:00 ' +
    'Бугель-швабра 28-29 декабря: 11:00-21:00 30 декабря: 11:00-22:00 ' +
    '31 декабря: 10:00-20:00 1-3 января: 10:00-23:00 ' +
    'Посадка на подъемники заканчивается за 15 мин…',
  severity: 'warn',
  updatedAt: '2026-12-28T18:44:29Z',
  sourceUrl: 'https://t.me/igora_kurort/5179',
  publishedAt: '2026-12-28T13:04:50Z',
}

describe('real post igora-tg-5179: lift schedules are not slope news hours', () => {
  const datedCardPeriods = [
    { days: '28.12', open: '11:00', close: '22:00' },
    { days: '29.12', open: '11:00', close: '22:00' },
    { days: '30.12', open: '11:00', close: '22:00' },
    { days: '31.12', open: '10:00', close: '20:00' },
    { days: '01.01–03.01', open: '10:00', close: '23:00' },
  ]
  const igoraSnapshot = {
    resortId: 'igora',
    scrapedAt: '2026-12-29T05:30:00Z',
    sourceUrl: 'https://igora.ru/work/',
    summary: '28.12: 11:00–22:00\n29.12: 11:00–22:00\n30.12: 11:00–22:00\n31.12: 10:00–20:00\n01.01–03.01: 10:00–23:00',
    periods: [
      { days: 'Склон №2 · 28, 29, 30 декабря', open: '11:00', close: '22:00' },
      { days: 'Склон №2 · 31 декабря', open: '10:00', close: '20:00' },
      { days: 'Склон №2 · 1-3 января', open: '10:00', close: '23:00' },
    ],
    cardPeriods: datedCardPeriods,
    status: 'ok',
    slopesOpen: true,
    newsPeriods: [
      { days: '30.12', open: '11:00', close: '22:00' },
      { days: '31.12', open: '10:00', close: '20:00' },
      { days: '28.12', open: '15:00', close: '22:00' },
      { days: '29.12', open: '11:00', close: '21:00' },
    ],
    newsSummary: '30.12: 11:00–22:00\n31.12: 10:00–20:00\n28.12: 15:00–22:00\n29.12: 11:00–21:00',
    newsSourceUrl: 'https://t.me/igora_kurort/5179',
  }

  it('does not parse the mixed lift/tow text as a single news-hours schedule', () => {
    assert.equal(parseHoursFromImportantItem(IGORA_5179, { nowMs: NOW }), null)
  })

  it('keeps dated slope cardPeriods and clears the bogus overlay through enrich', () => {
    const important = [IGORA_5179]
    const [h] = enrichHoursFromImportant([igoraSnapshot], important, { nowMs: NOW })
    assert.deepEqual(important, [IGORA_5179])
    assert.deepEqual(h.cardPeriods, datedCardPeriods)
    assert.deepEqual(h.periods, igoraSnapshot.periods)
    assert.equal(h.newsPeriods, undefined)
    assert.equal(h.newsSummary, undefined)
    assert.equal(h.newsSourceUrl, undefined)
    assert.equal(cardNewsHoursOverlayText(h, NOW), null)
  })
})