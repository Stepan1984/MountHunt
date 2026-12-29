import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseOkhtaHolidayPeriods, scrapeOkhtaPark } from '../resorts/okhta-park.mjs'
import {
  parsePuhtolovaHolidayPeriods,
  scrapePuhtolovaGora,
} from '../resorts/puhtolova-gora.mjs'

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const puhtHtml = readFileSync(join(fixtures, 'puhtolova-newyear-hours.html'), 'utf8')
const okhtaHtml = readFileSync(join(fixtures, 'okhta-newyear-hours.html'), 'utf8')

const DEC29 = Date.parse('2026-12-29T10:00:00Z')
const MSK_DEC31_LAST_MINUTE = Date.parse('2026-12-31T20:59:59.999Z')
const MSK_JAN1 = Date.parse('2026-12-31T21:00:00Z')
const MSK_LAST_MINUTE = Date.parse('2027-01-10T20:59:59.999Z')
const MSK_EXPIRED = Date.parse('2027-01-10T21:00:00Z')

const PUHT_HOLIDAYS = [
  { days: '31.12', open: '10:00', close: '17:00', endDate: '2026-12-31' },
  { days: '01.01', open: '14:00', close: '22:00', endDate: '2027-01-01' },
  { days: '02.01–09.01', open: '10:00', close: '22:00', endDate: '2027-01-09' },
  { days: '10.01', open: '10:00', close: '21:00', endDate: '2027-01-10' },
]

const OKHTA_HOLIDAYS = [
  { days: '31.12', open: '11:00', close: '21:00', endDate: '2026-12-31' },
  { days: '01.01', open: '11:00', close: '22:30', endDate: '2027-01-01' },
  { days: '02.01–10.01', open: '09:00', close: '22:30', endDate: '2027-01-10' },
]

describe('Holiday row expiry at MSK midnight', () => {
  it('drops the 31.12 row at 01.01 00:00 MSK for both resorts', () => {
    assert.deepEqual(parsePuhtolovaHolidayPeriods(puhtHtml, MSK_DEC31_LAST_MINUTE), PUHT_HOLIDAYS)
    assert.deepEqual(parsePuhtolovaHolidayPeriods(puhtHtml, MSK_JAN1), PUHT_HOLIDAYS.slice(1))
    assert.deepEqual(parseOkhtaHolidayPeriods(okhtaHtml, MSK_DEC31_LAST_MINUTE), OKHTA_HOLIDAYS)
    assert.deepEqual(parseOkhtaHolidayPeriods(okhtaHtml, MSK_JAN1), OKHTA_HOLIDAYS.slice(1))
  })
})

describe('Puhtolova New Year holiday hours', () => {
  it('parses the visible 2026–27 holiday table and ignores the commented archive', () => {
    assert.deepEqual(parsePuhtolovaHolidayPeriods(puhtHtml, DEC29), PUHT_HOLIDAYS)
  })

  it('includes holidayPeriods in scrape output while keeping regular periods', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: DEC29 })
    t.mock.method(globalThis, 'setTimeout', (fn) => fn())
    t.mock.method(globalThis, 'fetch', async (url) => {
      if (String(url) === 'https://puhgora.ru/o-kurorte/chasy-raboty') {
        return new Response(puhtHtml)
      }
      return new Response('<body/>')
    })
    const result = await scrapePuhtolovaGora()
    assert.equal(result.error, undefined)
    assert.deepEqual(result.hours.holidayPeriods, PUHT_HOLIDAYS)
    assert.equal(result.hours.periods.length, 5)
    assert.ok(!result.hours.periods.some((p) => /31\.12|01\.01|январ|декабр/i.test(p.days)))
  })

  it('keeps holidayPeriods through the last MSK minute and omits it after expiry', async (t) => {
    assert.deepEqual(parsePuhtolovaHolidayPeriods(puhtHtml, MSK_LAST_MINUTE), PUHT_HOLIDAYS.slice(-1))
    assert.deepEqual(parsePuhtolovaHolidayPeriods(puhtHtml, MSK_EXPIRED), [])

    t.mock.timers.enable({ apis: ['Date'], now: MSK_EXPIRED })
    t.mock.method(globalThis, 'setTimeout', (fn) => fn())
    t.mock.method(globalThis, 'fetch', async (url) => {
      if (String(url) === 'https://puhgora.ru/o-kurorte/chasy-raboty') {
        return new Response(puhtHtml)
      }
      return new Response('<body/>')
    })
    const result = await scrapePuhtolovaGora()
    assert.equal(result.hours.status, 'ok')
    assert.equal('holidayPeriods' in result.hours, false)
    assert.equal(result.hours.periods.length, 5)
  })

  it('does not resurrect an undated table without an explicit season/year or from a past season', () => {
    const noSeason = puhtHtml.replace('в зимний сезон 2026-2027', '')
    assert.deepEqual(parsePuhtolovaHolidayPeriods(noSeason, DEC29), [])
    const lastSeason = puhtHtml.replace('2026-2027', '2025-2026')
    assert.deepEqual(parsePuhtolovaHolidayPeriods(lastSeason, DEC29), [])
  })

  it('returns nothing when only a commented holiday table is present', () => {
    const visibleRemoved = puhtHtml.replace(/<h3>Часы работы курорта в новогодние праздники[\s\S]*?<\/table>\s*<h3>/, '<h3>')
    assert.deepEqual(parsePuhtolovaHolidayPeriods(visibleRemoved, DEC29), [])
  })
})

describe('Okhta Park New Year holiday hours', () => {
  it('parses the visible widget schedule and ignores the commented duplicate', () => {
    assert.deepEqual(parseOkhtaHolidayPeriods(okhtaHtml, DEC29), OKHTA_HOLIDAYS)
  })

  it('includes holidayPeriods in scrape output while keeping regular periods', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: DEC29 })
    t.mock.method(globalThis, 'setTimeout', (fn) => fn())
    t.mock.method(globalThis, 'fetch', async (url) => {
      if (String(url) === 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/') {
        return new Response(okhtaHtml)
      }
      return new Response('<body/>')
    })
    const result = await scrapeOkhtaPark()
    assert.equal(result.error, undefined)
    assert.deepEqual(result.hours.holidayPeriods, OKHTA_HOLIDAYS)
    assert.deepEqual(result.hours.periods, [
      { days: 'пн–пт', open: '11:00', close: '22:30' },
      { days: 'сб–вс', open: '9:00', close: '22:30' },
    ])
  })

  it('expires after the last holiday date in MSK and drops the field from scrape output', async (t) => {
    assert.deepEqual(parseOkhtaHolidayPeriods(okhtaHtml, MSK_LAST_MINUTE), OKHTA_HOLIDAYS.slice(-1))
    assert.deepEqual(parseOkhtaHolidayPeriods(okhtaHtml, MSK_EXPIRED), [])

    t.mock.timers.enable({ apis: ['Date'], now: MSK_EXPIRED })
    t.mock.method(globalThis, 'setTimeout', (fn) => fn())
    t.mock.method(globalThis, 'fetch', async (url) => {
      if (String(url) === 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/') {
        return new Response(okhtaHtml)
      }
      return new Response('<body/>')
    })
    const result = await scrapeOkhtaPark()
    assert.equal(result.hours.status, 'ok')
    assert.equal('holidayPeriods' in result.hours, false)
    assert.equal(result.hours.periods.length, 2)
  })

  it('requires an explicit current year anchor and rejects a past-year publication', () => {
    const noAnchor = okhtaHtml.replace('Новый год 2027', 'Новый год')
    assert.deepEqual(parseOkhtaHolidayPeriods(noAnchor, DEC29), [])
    const lastYear = okhtaHtml.replace('Новый год 2027', 'Новый год 2026')
    assert.deepEqual(parseOkhtaHolidayPeriods(lastYear, DEC29), [])
  })
})
