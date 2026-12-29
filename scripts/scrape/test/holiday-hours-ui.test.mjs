/**
 * Holiday hours exceptions (holidayPeriods) and scheduleContext client rendering helpers.
 * Offline only: fixture in scripts/scrape/test/fixtures/hours-holiday-context.json.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  cardHoursText,
  holidayHoursText,
  liveHolidayPeriods,
  nextHolidayExpiryDelayMs,
  scheduleContextText,
} from '../../../src/lib/hours.ts'
import { validDocument } from '../../../src/lib/data-validation.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const hoursFixture = JSON.parse(
  readFileSync(new URL('./fixtures/hours-holiday-context.json', import.meta.url), 'utf8'),
)
const okhta = hoursFixture.find((h) => h.resortId === 'okhta-park')
const puhtolova = hoursFixture.find((h) => h.resortId === 'puhtolova-gora')
const progression = hoursFixture.find((h) => h.resortId === 'progression-spot')

const DEC30_NOON_MSK = Date.parse('2026-12-30T12:00:00+03:00')
const DEC31_235959_MSK = Date.parse('2026-12-31T23:59:59.999+03:00')

describe('holiday hours exceptions (MSK inclusive endDate)', () => {
  it('shows upcoming rows before the holiday and keeps them through endDate MSK', () => {
    assert.deepEqual(
      liveHolidayPeriods(okhta, DEC30_NOON_MSK).map((p) => [p.days, p.endDate]),
      [
        ['31.12', '2026-12-31'],
        ['01.01', '2027-01-01'],
        ['02.01–09.01', '2027-01-09'],
      ],
    )
    assert.equal(liveHolidayPeriods(okhta, DEC31_235959_MSK).length, 3)
    // 2026-12-31T20:59:59Z is still 23:59:59 MSK on 31.12.
    assert.equal(
      liveHolidayPeriods(okhta, Date.parse('2026-12-31T20:59:59Z')).length,
      3,
    )
  })

  it('hides each row at midnight MSK after its endDate', () => {
    // 21:00Z on 31.12 is 00:00 MSK on 01.01.
    assert.deepEqual(
      liveHolidayPeriods(okhta, Date.parse('2026-12-31T21:00:00Z')).map((p) => p.days),
      ['01.01', '02.01–09.01'],
    )
    assert.deepEqual(
      liveHolidayPeriods(okhta, Date.parse('2027-01-02T00:00:00+03:00')).map((p) => p.days),
      ['02.01–09.01'],
    )
    assert.deepEqual(
      liveHolidayPeriods(okhta, Date.parse('2027-01-09T23:59:59.999+03:00')).map((p) => p.days),
      ['02.01–09.01'],
    )
    assert.deepEqual(liveHolidayPeriods(okhta, Date.parse('2027-01-10T00:00:00+03:00')), [])
  })

  it('formats holiday rows with a clear label and выходной for empty clocks', () => {
    assert.equal(
      holidayHoursText(okhta, DEC30_NOON_MSK),
      [
        'Праздничный график',
        '31.12: 10:00–18:00',
        '01.01: выходной',
        '02.01–09.01: 10:00–22:30',
      ].join('\n'),
    )
    assert.equal(holidayHoursText(okhta, Date.parse('2027-01-10T00:00:00+03:00')), null)
    assert.equal(holidayHoursText(puhtolova, DEC30_NOON_MSK)?.includes('31.12–08.01: 10:00–22:00'), true)
  })

  it('drops malformed rows and does not touch regular schedule formatting', () => {
    const malformed = {
      holidayPeriods: [
        { days: '31.12', open: '10:00', close: '18:00', endDate: 'not-a-date' },
        { days: '01.01', open: '10:00', close: '18:00', endDate: '2027-02-30' },
        { days: '', open: '10:00', close: '18:00', endDate: '2027-01-01' },
        null,
        { days: '02.01', open: '10:00', close: '18:00', endDate: '2027-01-02' },
      ],
    }
    assert.deepEqual(
      liveHolidayPeriods(malformed, DEC30_NOON_MSK).map((p) => p.days),
      ['02.01'],
    )
    assert.equal(
      cardHoursText(okhta),
      'пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30',
    )
  })

  it('schedules the open-tab clock to expire a row at midnight MSK', () => {
    assert.equal(
      nextHolidayExpiryDelayMs(okhta, new Date('2026-12-30T12:00:00+03:00')),
      Date.parse('2027-01-01T00:00:00+03:00') - DEC30_NOON_MSK,
    )
    assert.equal(
      nextHolidayExpiryDelayMs(okhta, new Date('2027-01-01T00:00:00+03:00')),
      24 * 60 * 60 * 1000,
    )
    assert.equal(
      nextHolidayExpiryDelayMs(okhta, new Date('2027-01-09T12:00:00+03:00')),
      12 * 60 * 60 * 1000,
    )
    assert.equal(nextHolidayExpiryDelayMs(okhta, new Date('2027-01-10T00:00:00+03:00')), null)
    assert.equal(nextHolidayExpiryDelayMs(okhta, new Date('nope')), null)
    assert.equal(nextHolidayExpiryDelayMs(undefined, new Date(DEC30_NOON_MSK)), null)
    assert.equal(
      nextHolidayExpiryDelayMs(
        { holidayPeriods: [{ days: '01.01', open: '', close: '', endDate: 'bad' }] },
        new Date(DEC30_NOON_MSK),
      ),
      null,
    )
  })
})

describe('scheduleContext text and dedupe', () => {
  it('trims and returns a non-empty schedule context', () => {
    assert.equal(
      scheduleContextText({ scheduleContext: '  График из Taplink на 5 декабря  ' }),
      'График из Taplink на 5 декабря',
    )
    assert.equal(
      scheduleContextText(progression, [cardHoursText(progression)]),
      'График из Taplink на 5 декабря',
    )
  })

  it('returns null for missing or blank context', () => {
    assert.equal(scheduleContextText(undefined), null)
    assert.equal(scheduleContextText({}), null)
    assert.equal(scheduleContextText({ scheduleContext: '   ' }), null)
    assert.equal(scheduleContextText({ scheduleContext: 42 }), null)
  })

  it('does not repeat context already present in the shown schedule text', () => {
    assert.equal(
      scheduleContextText(
        { scheduleContext: 'пн–пт: 11:00–22:30' },
        ['пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30'],
      ),
      null,
    )
    assert.equal(
      scheduleContextText(
        { scheduleContext: 'Пн–пт 11:00–22:30' },
        ['пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30'],
      ),
      null,
    )
    assert.equal(
      scheduleContextText(
        { scheduleContext: 'По данным сайта: пн–пт: 11:00–22:30' },
        ['пн–пт: 11:00–22:30', 'сб–вс: 9:00–22:30'],
      ),
      null,
    )
    assert.equal(
      scheduleContextText(
        { scheduleContext: 'График из Telegram' },
        [null, undefined, 'пн–пт: 11:00–22:30'],
      ),
      'График из Telegram',
    )
  })
})

describe('hours fixture validation and UI wiring', () => {
  it('accepts holidayPeriods and scheduleContext in hours validation', () => {
    assert.equal(validDocument('hours', hoursFixture), true)
    assert.equal(
      validDocument('hours', [
        {
          resortId: 'okhta-park',
          scrapedAt: null,
          sourceUrl: null,
          summary: 'пн–пт: 11:00–22:30',
          periods: [],
          status: 'ok',
          holidayPeriods: [{ days: '31.12', open: '10:00', close: '18:00' }],
        },
      ]),
      false,
    )
  })

  it('wires holidays and schedule context into card, detail and the MSK clock', () => {
    const cardSrc = readFileSync(join(root, 'src/components/ResortCard.tsx'), 'utf8')
    const pageSrc = readFileSync(join(root, 'src/pages/ResortPage.tsx'), 'utf8')
    const clockSrc = readFileSync(join(root, 'src/lib/use-card-tag-clock.ts'), 'utf8')
    const hoursSrc = readFileSync(join(root, 'src/lib/hours.ts'), 'utf8')
    const cssSrc = readFileSync(join(root, 'src/index.css'), 'utf8')

    assert.match(hoursSrc, /export function liveHolidayPeriods/)
    assert.match(hoursSrc, /export function holidayHoursText/)
    assert.match(hoursSrc, /export function nextHolidayExpiryDelayMs/)
    assert.match(hoursSrc, /export function scheduleContextText/)

    assert.match(cardSrc, /holidayHoursText/)
    assert.match(cardSrc, /scheduleContextText/)
    assert.match(cardSrc, /resort-card__hours-extra/)
    assert.match(cardSrc, /useCardTagClock\([\s\S]*?,\s*h\)/)

    assert.match(pageSrc, /holidayHoursText/)
    assert.match(pageSrc, /scheduleContextText/)
    assert.match(pageSrc, /detail-hours-extra/)
    assert.match(pageSrc, /detail-hours-note/)
    assert.match(pageSrc, /useCardTagClock\([\s\S]*?,\s*hours,?\s*\)/)

    assert.match(clockSrc, /nextHolidayExpiryDelayMs/)
    assert.match(clockSrc, /holidayPeriods/)

    // Reuses existing hour styles instead of adding a parallel holiday theme.
    assert.match(cssSrc, /\.resort-card__hours-extra/)
    assert.match(cssSrc, /\.detail-hours-extra/)
    assert.match(cssSrc, /\.detail-hours-note/)
  })
})
