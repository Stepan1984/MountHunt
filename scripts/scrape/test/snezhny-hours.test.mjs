import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { findSnezhnyHolidayHoursUrl, parseSnezhnyHolidayPeriods, parseSnezhnySlopeHours, scrapeSnezhny } from '../resorts/snezhny.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const fixture = readFileSync(join(root, 'fixtures/snezhny-home-hours.html'), 'utf8')

describe('parseSnezhnySlopeHours', () => {
  it('reads Fri–Sun table from homepage despite HTML comments in cells', () => {
    const { summary, periods } = parseSnezhnySlopeHours(fixture)
    assert.deepEqual(periods, [
      { days: 'пт', open: '12:00', close: '22:00' },
      { days: 'сб', open: '9:00', close: '23:00' },
      { days: 'вс', open: '9:00', close: '21:00' },
    ])
    assert.match(summary, /пт:\s*12:00–22:00/)
    assert.match(summary, /сб:\s*9:00–23:00/)
    assert.match(summary, /вс:\s*9:00–21:00/)
  })

  it('returns empty periods when schedule table is missing', () => {
    const { summary, periods } = parseSnezhnySlopeHours(
      '<html><body><h3>Новости</h3><p>нет графика</p></body></html>',
    )
    assert.deepEqual(periods, [])
    assert.match(summary, /Нет данных о режиме склонов/)
  })
})

const holidayHtml = readFileSync(join(root, 'fixtures/snezhny-newyear-hours.html'), 'utf8')
const holidayUrl = 'https://snegny.ru/2026/12/28/holiday/'
const holidayHome = fixture.replace('</table>', `</table><a href="${holidayUrl}">Режим работы в новогодние каникулы</a>`)
const holidayRows = [
  { days: '31.12', open: '10:00', close: '16:00', endDate: '2026-12-31' },
  { days: '01.01', open: '14:00', close: '22:00', endDate: '2027-01-01' },
  { days: '02.01–09.01', open: '09:00', close: '22:00', endDate: '2027-01-09' },
  { days: '10.01', open: '09:00', close: '21:00', endDate: '2027-01-10' },
]

describe('Snezhny holiday hours from the linked slope table', () => {
  it('uses the link in the slope-hours block, not unrelated links', () => {
    assert.equal(findSnezhnyHolidayHoursUrl(holidayHome), holidayUrl)
    assert.equal(findSnezhnyHolidayHoursUrl('<a href="https://example.com/">Режим работы в новогодние каникулы</a>'), null)
  })
  it('keeps explicit years and expires dates at midnight Moscow time', () => {
    assert.deepEqual(parseSnezhnyHolidayPeriods(holidayHtml, Date.parse('2026-12-31T20:59:59Z')), holidayRows)
    assert.deepEqual(parseSnezhnyHolidayPeriods(holidayHtml, Date.parse('2026-12-31T21:00:00Z')), holidayRows.slice(1))
    assert.deepEqual(parseSnezhnyHolidayPeriods(holidayHtml, Date.parse('2027-01-10T21:00:00Z')), [])
    assert.deepEqual(parseSnezhnyHolidayPeriods(holidayHtml.replaceAll('режим работы склонов', 'режим работы ресторана').replace('Режим работы склонов', 'Режим работы ресторана'), Date.parse('2026-12-31T10:00:00Z')), [])
  })
  it('marks a failed holiday fetch as failed so the last good hours are retained', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T10:00:00Z') })
    t.mock.method(globalThis, 'setTimeout', (fn) => fn())
    t.mock.method(globalThis, 'fetch', async (url) => String(url) === holidayUrl ? new Response('', { status: 503 }) : new Response(String(url) === 'https://snegny.ru/' ? holidayHome : '<body/>'))
    const result = await scrapeSnezhny()
    assert.equal(result.hours.status, 'failed')
    assert.equal(result.hours.holidayPeriods, undefined)
  })
  it('scrapes holiday periods separately without replacing weekly hours', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T10:00:00Z') })
    t.mock.method(globalThis, 'setTimeout', (fn) => fn())
    t.mock.method(globalThis, 'fetch', async (url) => new Response(String(url) === 'https://snegny.ru/' ? holidayHome : String(url) === holidayUrl ? holidayHtml : '<body/>'))
    const result = await scrapeSnezhny()
    assert.equal(result.error, undefined)
    assert.deepEqual(result.hours.holidayPeriods, holidayRows)
    assert.deepEqual(result.hours.periods, parseSnezhnySlopeHours(fixture).periods)
  })
})
