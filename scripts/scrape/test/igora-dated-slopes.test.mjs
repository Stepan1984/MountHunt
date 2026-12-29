/**
 * Igora dated alpine slope working hours on /work/ (Dec 2026):
 * the /slopes/ hero opening banner is gone, but /work/ lists concrete dates
 * for Склон №2, №4, №5 and Инструкторский склон.
 *
 * RED cases (per review):
 * - only dated lines that explicitly contain the current MSK day open the slopes
 * - past/future-only date sets do not open
 * - when dated slope cards exist, office weekday hours must not leak into
 *   the daily hours (parseIgoraHours).
 *
 * Offline fixtures only — mirrors the live /work/ card markup without storing
 * a site snapshot in the repo.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  cardBadgeSlots,
  collectSlopeSignals,
  resolveActiveCardStatus,
  resolveSlopesStatus,
} from '../../../src/lib/card-tags.ts'
import {
  cardHoursText,
  formatCardHoursFromPeriods,
  formatFacilityHoursCards,
} from '../../../src/lib/hours.ts'
import { detectIgoraImportant } from '../lib/important.mjs'
import { applyNewsHoursToSnapshot, finalizeNewsHoursOverlay } from '../lib/news-hours.mjs'
import { hoursSnapshot } from '../lib/parse.mjs'
import {
  detectIgoraSlopeStatus,
  parseIgoraDatedSlopeHoursLine,
} from '../lib/slope-status.mjs'
import { parseIgoraHours } from '../resorts/igora.mjs'

const SCRAPED_AT = '2026-12-29T05:30:00Z'
// Fixed "today" for the date-aware open rule: 29.12.2026 MSK.
const MSK_NOW = Date.parse('2026-12-29T15:00:00Z')
// 31.12.2026 MSK, used by the cross-month range case.
const MSK_NOV30 = Date.parse('2026-12-31T15:00:00Z')

const SLOPES_HTML = `<html><body>
  <h1>Зимний сезон 2026/27</h1>
  <p>Ски-пассы. Абонемент можно приобрести в здании проката.</p>
</body></html>`

const slopeCard = (title, lines) => `<div class="ui-worktime-card">
  <h3 class="ui-worktime-card__title">${title}</h3>
  <ul class="ui-worktime-card__info">
    ${lines.map((l) => `<li>${l}</li>`).join('\n    ')}
  </ul>
</div>`

const officeCard = `<div class="ui-worktime-card">
  <h3 class="ui-worktime-card__title">Инструкторский отдел</h3>
  <ul class="ui-worktime-card__info">
    <li>Пн–Пт 11:00–22:00</li>
    <li>Сб 10:00–23:00</li>
    <li>Вс 10:00–21:00</li>
  </ul>
</div>`

const SLOPE_LINES = [
  '28, 29, 30 декабря – 11:00–22:00',
  '31 декабря – 10:00–20:00',
  '1-9 января – 10:00–23:00',
  '10 января – 10:00–21:00',
]
const FUTURE_ONLY_LINES = [
  '31 декабря – 10:00–20:00',
  '1-9 января – 10:00–23:00',
  '10 января – 10:00–21:00',
  '28 декабря – 15:00–22:00',
]

const WORK_HTML = `<html><body>
  ${['Склон №2', 'Склон №4', 'Склон №5', 'Инструкторский склон']
    .map((t) => slopeCard(t, SLOPE_LINES))
    .join('\n')}
  ${officeCard}
</body></html>`

const WORK_FUTURE_ONLY_HTML = `<html><body>
  ${slopeCard('Склон №2', FUTURE_ONLY_LINES)}
  ${officeCard}
</body></html>`

const WORK_SINGLE_DAY_HTML = `<html><body>
  ${slopeCard('Склон №2', ['29 декабря – 15:00–22:00'])}
  ${officeCard}
</body></html>`

const WORK_LIST_NO_TODAY_HTML = `<html><body>
  ${slopeCard('Склон №2', ['28, 30, 31 декабря – 11:00–22:00'])}
  ${officeCard}
</body></html>`

const WORK_RANGE_NO_TODAY_HTML = `<html><body>
  ${slopeCard('Склон №2', ['1-9 января – 10:00–23:00'])}
  ${officeCard}
</body></html>`

const WORK_CROSS_MONTH_HTML = `<html><body>
  ${slopeCard('Склон №2', ['31 декабря – 01 января 10:00 – 20:00'])}
  ${officeCard}
</body></html>`

const WORK_OFFICE_HTML = `<html><body>
  ${officeCard}
</body></html>`

const WORK_LIFT_DATED_HTML = `<html><body>
  ${slopeCard('Канатная дорога – 4-х кресельный подъёмник', ['29 декабря – 11:00–22:00'])}
  ${slopeCard('Бугель-швабра', ['29 декабря – 11:00–21:00'])}
  ${officeCard}
</body></html>`

const WORK_CLOSED_WORDING_HTML = `<html><body>
  ${slopeCard('Склон №2', [
    '29 декабря – закрыто',
    '29 декабря – не работает 11:00–22:00',
  ])}
  ${officeCard}
</body></html>`

const WORK_JAN1_ONLY_HTML = `<html><body>
  ${slopeCard('Склон №2', ['1 января – 10:00–23:00'])}
  ${officeCard}
</body></html>`

// 2026-12-31T20:30Z = 23:30 MSK, still 31 Dec; +1h = 00:30 MSK, 1 Jan.
const MSK_BEFORE_NEW_YEAR = Date.parse('2026-12-31T20:30:00Z')
const MSK_AFTER_NEW_YEAR = Date.parse('2026-12-31T21:30:00Z')

const mskNoon = (ymd) => Date.parse(`${ymd}T09:00:00Z`)

const WORK_SPACED_RANGE_HTML = `<html><body>
  ${slopeCard('Склон №2', ['1 – 9 января – 11:00–22:00'])}
  ${officeCard}
</body></html>`

const WORK_SPACED_CROSS_HTML = `<html><body>
  ${slopeCard('Склон №2', ['30 декабря – 2 января – 11:00–22:00'])}
  ${officeCard}
</body></html>`

const WORK_IMPOSSIBLE_RANGE_HTML = `<html><body>
  ${slopeCard('Склон №2', ['9 – 1 января – 11:00–22:00'])}
  ${officeCard}
</body></html>`

const WORK_IMPOSSIBLE_DAY_HTML = `<html><body>
  ${slopeCard('Склон №2', ['30 февраля – 11:00–22:00'])}
  ${officeCard}
</body></html>`

const IMPORTANT_5179 = {
  id: 'igora-tg-5179',
  resortId: 'igora',
  title: 'Режим работы курорта «Игора» с 28 декабря по 3 января',
  body:
    '🔴 СКЛОНЫ И ПОДЪЁМНИКИ Инструкторский склон, склоны № 2, 4, 5 ' +
    '28-30 декабря: 11:00-22:00 31 декабря: 10:00-20:00 1-3 января: 10:00-23:00. ' +
    '4-кресельный подъемник 28 декабря: 15:00-22:00 29-30 декабря: 11:00-22:00',
  severity: 'warn',
  publishedAt: '2026-12-28T13:04:50Z',
  updatedAt: '2026-12-28T18:44:29Z',
  sourceUrl: 'https://t.me/igora_kurort/5179',
}

const NEWS_PACK = {
  summary: '28.12: 15:00–22:00\n29.12: 11:00–21:00',
  periods: [
    { days: '28.12', open: '15:00', close: '22:00' },
    { days: '29.12', open: '11:00', close: '21:00' },
  ],
  sourceUrl: IMPORTANT_5179.sourceUrl,
}

const NOW = new Date('2026-12-29T12:00:00Z')

const mockMskDate = (t, time) => {
  t.mock.timers.enable({ apis: ['Date'] })
  t.mock.timers.setTime(time)
}

describe('Igora dated alpine slopes recognition', () => {
  it('daily: /slopes/ has no hero, /work/ dated slope schedule → slopesOpen true', (t) => {
    mockMskDate(t, MSK_NOW)
    const important = detectIgoraImportant(SLOPES_HTML, 'https://igora.ru/slopes/', {
      scrapedAt: SCRAPED_AT,
    })
    assert.equal(important.length, 0)
    const hours = parseIgoraHours(WORK_HTML)
    assert.equal(hours.status, 'ok')
    // Dated slope lines are parsed; office weekday hours must not leak.
    assert.equal(
      hours.periods.some(
        (p) => /Склон №2 · 28, 29, 30 декабря/.test(p.days) && p.open === '11:00' && p.close === '22:00',
      ),
      true,
    )
    assert.equal(hours.periods.some((p) => /Инструкторский отдел/.test(p.days)), false)
    assert.equal(hours.periods.some((p) => /Пн–Пт/.test(p.days)), false)
    const slopeStatus = detectIgoraSlopeStatus(
      { slopesHtml: SLOPES_HTML, hoursHtml: WORK_HTML },
      important,
    )
    assert.equal(slopeStatus.slopesOpen, true)
    const daily = hoursSnapshot({
      resortId: 'igora',
      scrapedAt: SCRAPED_AT,
      sourceUrl: 'https://igora.ru/work/',
      summary: hours.summary,
      periods: hours.periods,
      cardPeriods: hours.cardPeriods,
      status: hours.status,
      slopesOpen: slopeStatus.slopesOpen,
    })
    assert.equal(daily.slopesOpen, true)
  })

  it('dated slope card without today (future/past only) → slopesOpen false', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_FUTURE_ONLY_HTML }).slopesOpen,
      false,
    )
  })

  it('single day line matching today → slopesOpen true', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_SINGLE_DAY_HTML }).slopesOpen,
      true,
    )
  })

  it('list without today → slopesOpen false', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_LIST_NO_TODAY_HTML }).slopesOpen,
      false,
    )
  })

  it('range without today → slopesOpen false', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_RANGE_NO_TODAY_HTML }).slopesOpen,
      false,
    )
  })

  it('spaced range «1 – 9 января» covers every internal day, not only the end', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.deepEqual(parseIgoraDatedSlopeHoursLine('1 – 9 января – 11:00–22:00')?.ranges, [
      { start: '01-01', end: '01-09' },
    ])
    for (const day of ['2026-12-31', '2027-01-10']) {
      t.mock.timers.setTime(mskNoon(day))
      assert.equal(
        detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_SPACED_RANGE_HTML }).slopesOpen,
        false,
        day,
      )
    }
    for (const day of ['2027-01-01', '2027-01-05', '2027-01-09']) {
      t.mock.timers.setTime(mskNoon(day))
      assert.equal(
        detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_SPACED_RANGE_HTML }).slopesOpen,
        true,
        day,
      )
    }
  })

  it('spaced cross-month range «30 декабря – 2 января» covers internal days and wraps', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.deepEqual(parseIgoraDatedSlopeHoursLine('30 декабря – 2 января – 11:00–22:00')?.ranges, [
      { start: '12-30', end: '01-02' },
    ])
    for (const day of ['2026-12-29', '2027-01-03']) {
      t.mock.timers.setTime(mskNoon(day))
      assert.equal(
        detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_SPACED_CROSS_HTML }).slopesOpen,
        false,
        day,
      )
    }
    for (const day of ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']) {
      t.mock.timers.setTime(mskNoon(day))
      assert.equal(
        detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_SPACED_CROSS_HTML }).slopesOpen,
        true,
        day,
      )
    }
  })

  it('impossible ranges / calendar days are rejected', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.equal(parseIgoraDatedSlopeHoursLine('9 – 1 января – 11:00–22:00'), null)
    assert.equal(parseIgoraDatedSlopeHoursLine('30 февраля – 11:00–22:00'), null)
    assert.equal(parseIgoraDatedSlopeHoursLine('1-32 января – 11:00–22:00'), null)
    assert.equal(parseIgoraDatedSlopeHoursLine('31 апреля – 2 мая – 11:00–22:00'), null)
    for (const day of ['2027-01-01', '2027-01-05', '2027-01-09']) {
      t.mock.timers.setTime(mskNoon(day))
      assert.equal(
        detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_IMPOSSIBLE_RANGE_HTML }).slopesOpen,
        false,
        day,
      )
    }
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_IMPOSSIBLE_DAY_HTML }).slopesOpen,
      false,
    )
  })

  it('cross-month range containing today → open; without today → false', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_CROSS_MONTH_HTML }).slopesOpen,
      false,
    )
    t.mock.timers.setTime(MSK_NOV30)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_CROSS_MONTH_HTML }).slopesOpen,
      true,
    )
  })

  it('explicit season-closed copy still wins over dated schedule', () => {
    const closedWork = WORK_HTML.replace(
      '<body>',
      '<body><p>Горнолыжные склоны закрыты до сезона</p>',
    )
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: closedWork }).slopesOpen,
      false,
    )
  })

  it('weekday-only office card is not an alpine slope open signal', () => {
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_OFFICE_HTML }).slopesOpen,
      false,
    )
  })

  it('foreign objects (lifts) with dated hours do not open alpine slopes', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_LIFT_DATED_HTML }).slopesOpen,
      false,
    )
  })

  it('closed / not-working wording is not a working schedule', (t) => {
    mockMskDate(t, MSK_NOW)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_CLOSED_WORDING_HTML }).slopesOpen,
      false,
    )
    const hours = parseIgoraHours(WORK_CLOSED_WORDING_HTML)
    assert.equal(
      hours.periods.some((p) => /Склон №2/.test(p.days)),
      false,
    )
  })

  it('today is taken from Moscow time around midnight', (t) => {
    mockMskDate(t, MSK_BEFORE_NEW_YEAR)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_JAN1_ONLY_HTML }).slopesOpen,
      false,
    )
    t.mock.timers.setTime(MSK_AFTER_NEW_YEAR)
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_JAN1_ONLY_HTML }).slopesOpen,
      true,
    )
  })

  it('hourly: news overlay keeps daily slopesOpen true', () => {
    const daily = hoursSnapshot({
      resortId: 'igora',
      scrapedAt: SCRAPED_AT,
      summary: 'пн–пт: 11:00–22:00',
      periods: [{ days: 'Пн–Пт', open: '11:00', close: '22:00' }],
      status: 'ok',
      slopesOpen: true,
    })
    const hourly = applyNewsHoursToSnapshot(daily, NEWS_PACK, 'igora')
    assert.equal(hourly.slopesOpen, true)
    assert.equal(finalizeNewsHoursOverlay(hourly, NOW).slopesOpen, true)
  })

  it('client: Работает + partial restriction badge (not Закрыто до сезона)', () => {
    const hours = hoursSnapshot({
      resortId: 'igora',
      scrapedAt: SCRAPED_AT,
      summary: 'пн–пт: 11:00–22:00',
      periods: [{ days: 'Пн–Пт', open: '11:00', close: '22:00' }],
      status: 'ok',
      slopesOpen: true,
    })
    const signals = collectSlopeSignals('igora', hours, [IMPORTANT_5179], NOW)
    assert.equal(resolveSlopesStatus(signals), 'Работает')
    const active = resolveActiveCardStatus({
      resortId: 'igora',
      untilSeasonTag: null,
      hours,
      important: [IMPORTANT_5179],
      now: NOW,
    })
    assert.equal(active?.label, 'Работает')
    assert.equal(active?.untilSeason, false)
    const slots = cardBadgeSlots({
      status: active,
      partialLabel: 'Частичное ограничение',
      untilSeason: active?.untilSeason ?? false,
    })
    assert.deepEqual(
      slots.map((s) => s.key),
      ['status', 'partial'],
    )
  })

  it('hours.ts: facility cards keep dates and the card schedule keeps dated hours', () => {
    const hours = parseIgoraHours(WORK_HTML)
    const cards = formatFacilityHoursCards(hours.periods)
    assert.ok(cards)
    assert.deepEqual(
      cards.map((c) => c.name),
      ['Склон №2', 'Склон №4', 'Склон №5', 'Инструкторский склон'],
    )
    assert.deepEqual(
      cards[0].slots,
      [
        { days: '28, 29, 30 декабря', open: '11:00', close: '22:00' },
        { days: '31 декабря', open: '10:00', close: '20:00' },
        { days: '1-9 января', open: '10:00', close: '23:00' },
        { days: '10 января', open: '10:00', close: '21:00' },
      ],
    )
    const snap = hoursSnapshot({
      resortId: 'igora',
      scrapedAt: SCRAPED_AT,
      summary: hours.summary,
      periods: hours.periods,
      cardPeriods: hours.cardPeriods,
      status: hours.status,
      slopesOpen: true,
    })
    const line = cardHoursText(snap)
    assert.notEqual(line, '10:00–23:00')
    assert.equal(
      line,
      [
        '28.12: 11:00–22:00',
        '29.12: 11:00–22:00',
        '30.12: 11:00–22:00',
        '31.12: 10:00–20:00',
        '01.01–09.01: 10:00–23:00',
        '10.01: 10:00–21:00',
      ].join('\n'),
    )
    assert.equal(formatCardHoursFromPeriods(hours.cardPeriods), line)
  })

  it('hours.ts: spaced range fixture keeps its dates in cards and card schedule', () => {
    const hours = parseIgoraHours(WORK_SPACED_RANGE_HTML)
    const cards = formatFacilityHoursCards(hours.periods)
    assert.deepEqual(cards?.[0]?.slots, [
      { days: '1 – 9 января', open: '11:00', close: '22:00' },
    ])
    const card = formatCardHoursFromPeriods(hours.cardPeriods)
    assert.equal(card, '01.01–09.01: 11:00–22:00')
  })
})
