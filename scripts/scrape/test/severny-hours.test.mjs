import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { hoursSnapshot, mergeSnapshot } from '../lib/parse.mjs'
import { parseSevernyHours, scrapeSevernySklon } from '../resorts/severny-sklon.mjs'

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const restaurantHtml = readFileSync(
  join(fixtures, 'severny-home-restaurant-hours.html'),
  'utf8',
)
const slopeHtml = readFileSync(join(fixtures, 'severny-home-slope-hours.html'), 'utf8')

const UNKNOWN_SUMMARY = 'Часы горнолыжного склона на сайте не опубликованы'

describe('Severny slope hours (official severnysklon.ru)', () => {
  it('does not expose restaurant/bar hours as slope schedule (real homepage fragment)', async () => {
    const { summary, periods } = parseSevernyHours(restaurantHtml)
    assert.deepEqual(periods, [])
    assert.equal(summary, UNKNOWN_SUMMARY)
    assert.doesNotMatch(summary, /бар|ресторан|10:00|11:00|22:00/i)

    const result = await scrapeSevernySklon({ html: restaurantHtml })
    assert.equal(result.hours.status, 'partial')
    assert.deepEqual(result.hours.periods, [])
    assert.equal(result.hours.summary, UNKNOWN_SUMMARY)
    assert.equal(result.importantInconclusive, true)
    assert.equal(result.website, 'https://severnysklon.ru/')
  })

  it('keeps a genuine slope schedule and ignores the restaurant block', async () => {
    const { summary, periods } = parseSevernyHours(slopeHtml)
    assert.deepEqual(periods, [
      { days: 'пн–чт', open: '10:00', close: '21:00' },
      { days: 'пт', open: '10:00', close: '22:00' },
      { days: 'сб–вс', open: '09:00', close: '22:00' },
    ])
    assert.equal(
      summary,
      'пн–чт: 10:00–21:00\nпт: 10:00–22:00\nсб–вс: 9:00–22:00',
    )
    assert.ok(!periods.some((p) => /бар|ресторан/i.test(p.days)))

    const result = await scrapeSevernySklon({ html: slopeHtml })
    assert.equal(result.hours.status, 'partial')
    assert.equal(result.hours.slopesOpen, false)
    assert.deepEqual(result.hours.periods, periods)
    assert.equal(result.importantInconclusive, true)
  })

  it('accepts «Часы катания» without repeating «склона» and ignores restaurant hours', () => {
    const html =
      '<div>Часы катания:<br />Понедельник — Пятница: с 10:00 – 21:00<br />Суббота, Воскресенье: с 09:00 – 22:00</div>' +
      '<div>Ресторан<br />Понедельник — Воскресенье: с 11:00 – 23:00</div>'
    const { summary, periods } = parseSevernyHours(html)
    assert.deepEqual(periods, [
      { days: 'пн–пт', open: '10:00', close: '21:00' },
      { days: 'сб–вс', open: '09:00', close: '22:00' },
    ])
    assert.equal(summary, 'пн–пт: 10:00–21:00\nсб–вс: 9:00–22:00')
  })

  it('ignores a separate «Ресторан» heading and its hours when slope hours are absent', () => {
    const html =
      '<div>Ресторан<br />Понедельник — Четверг: с 11:00 – 21:00<br />Суббота и Воскресенье: с 10:00 – 22:00</div>'
    const { summary, periods } = parseSevernyHours(html)
    assert.deepEqual(periods, [])
    assert.equal(summary, UNKNOWN_SUMMARY)
  })

  it('partial scrape with unknown slope hours replaces stale restaurant periods', async () => {
    const prev = hoursSnapshot({
      resortId: 'severny-sklon',
      scrapedAt: '2026-12-28T07:00:00Z',
      sourceUrl: 'https://severnysklon.ru/',
      summary: 'пн–чт (бар): 11:00–21:00\nпт: 11:00–21:00\nсб–вс: 10:00–22:00',
      periods: [
        { days: 'пн–чт (бар)', open: '11:00', close: '21:00' },
        { days: 'пт', open: '11:00', close: '21:00' },
        { days: 'сб–вс', open: '10:00', close: '22:00' },
      ],
      status: 'partial',
      slopesOpen: false,
    })
    const result = await scrapeSevernySklon({ html: restaurantHtml })
    assert.equal(result.hours.status, 'partial')
    const merged = mergeSnapshot(prev, result.hours, 'severny-sklon', () => prev)
    assert.equal(merged.status, 'partial')
    assert.deepEqual(merged.periods, [])
    assert.equal(merged.summary, UNKNOWN_SUMMARY)
    assert.doesNotMatch(merged.summary, /бар|ресторан|11:00|22:00/i)
  })
})
