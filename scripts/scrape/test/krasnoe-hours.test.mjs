import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import {
  facilityHoursPillLabel,
  formatCardHoursFromPeriods,
  formatFacilityHoursCards,
} from '../lib/card-hours-format.mjs'
import { detectKrasnoeImportantFromFlags } from '../lib/important.mjs'
import {
  KRASNOE_HOURS_CSV_URL,
  parseHoursFromCsv,
} from '../resorts/krasnoe-ozero.mjs'
import { cardHoursText } from '../../../src/lib/hours.ts'

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

/** Mid-week anchor so week columns 14.12–20.12.2026 resolve in fixtures. */
const MID_DEC_2026 = new Date('2026-12-16T12:00:00+03:00')

/**
 * Minimal grafik CSV: some trails still «закрыта до сезона», main slope open,
 * chair + magic carpet with daytime hours. Date col is far in the past so
 * pickScheduleDateColumn stays stable regardless of wall-clock «today».
 */
function partialSeasonCsv(dateCol = '01.01.2020') {
  return [
    `отображение,Категория,ID,Наименование,Комментарий,${dateCol}`,
    `нет,Инфраструктура,33,Трасса 2 - кросс,,закрыта до сезона`,
    `да,Инфраструктура,35,Основной склон (трасса №4),,открыта`,
    `нет,Инфраструктура,36,Трасса 5,,закрыта до сезона`,
    `да,Инфраструктура,41,Учебный склон (трасса №10),,открыта`,
    `нет,Активности и развлечения,2,Подъемник кресельный №10,,закрыт`,
    `да,Активности и развлечения,55,Кресельный подъемник №1,,11:00-17:45`,
    `да,Активности и развлечения,56,Ленточный подъемник № 6,,11:00-17:45`,
  ].join('\n')
}

describe('Krasnoe hours CSV source', () => {
  it('points at the grafik staff CSV (not the stale Google Sheet)', () => {
    // Break: grafik/ loads staff.krasnoeozero.ru; Google pub CSV froze at 06.12.
    assert.match(
      KRASNOE_HOURS_CSV_URL,
      /staff\.krasnoeozero\.ru\/public\.php\?format=csv/,
    )
    assert.equal(/docs\.google\.com/i.test(KRASNOE_HOURS_CSV_URL), false)
  })
})

describe('Krasnoe hours CSV → slopesOpen', () => {
  it('daytime lift periods + open slopes → slopesOpen true; no until_season important', () => {
    // Break: .some(закрыт.*сезон) on leftover trails forced closedUntilSeason /
    // slopesOpen false / krasnoe-slopes-closed while grafik had 11:00–17:45.
    const { hours, important } = parseHoursFromCsv(partialSeasonCsv())
    assert.equal(hours.slopesOpen, true)
    assert.ok(
      hours.periods.some((p) => p.open === '11:00' && p.close === '17:45'),
      `expected daytime periods, got ${JSON.stringify(hours.periods)}`,
    )
    assert.equal(
      important.some((i) => i.id === 'krasnoe-slopes-closed'),
      false,
      'partial until_season trails must not emit resort-wide closed card',
    )
  })

  it('all alpine closed until season → slopesOpen false + closed important', () => {
    const dateCol = '01.01.2020'
    const csv = [
      `отображение,Категория,ID,Наименование,Комментарий,${dateCol}`,
      `нет,Инфраструктура,35,Основной склон (трасса №4),,закрыта до сезона`,
      `нет,Инфраструктура,41,Учебный склон (трасса №10),,закрыта до сезона`,
      `нет,Активности и развлечения,55,Кресельный подъемник №1,,закрыт до сезона`,
    ].join('\n')
    const { hours, important } = parseHoursFromCsv(csv)
    assert.equal(hours.slopesOpen, false)
    assert.equal(important.length, 1)
    assert.equal(important[0].id, 'krasnoe-slopes-closed')
  })

  it('detectKrasnoeImportantFromFlags skips when hasWorkingAlpine', () => {
    const items = detectKrasnoeImportantFromFlags(
      {
        closedUntilSeason: false,
        allClosed: false,
        slopesCount: 4,
        dateCol: '03.12.2026',
        hasWorkingAlpine: true,
      },
      'https://krasnoeozero.ru/grafik/',
    )
    assert.equal(items.length, 0)
  })

  it('staff CSV open day (en-dash times, visible rows) → periods + slopesOpen', () => {
    // Break: old Google sheet left MountHunt on 06.12 10:00–19:45 while
    // grafik staff CSV had current week columns and 11:00–17:45 on open days.
    const csv = readFileSync(
      join(fixturesDir, 'krasnoe-hours-staff.csv'),
      'utf8',
    )
    const { hours, important } = parseHoursFromCsv(csv, {
      now: new Date('2020-01-01T12:00:00+03:00'),
    })
    assert.equal(hours.slopesOpen, true)
    assert.equal(important.length, 0)
    assert.ok(
      hours.periods.some(
        (p) =>
          /Кресельный подъемник №1 ·/i.test(p.days) &&
          p.open === '11:00' &&
          p.close === '17:45',
      ),
      `expected chair №1 11:00–17:45, got ${JSON.stringify(hours.periods)}`,
    )
    assert.ok(
      hours.periods.some(
        (p) =>
          /Ленточный подъемник №6 ·/i.test(p.days) &&
          p.open === '11:00' &&
          p.close === '17:45',
      ),
      `expected magic carpet №6, got ${JSON.stringify(hours.periods)}`,
    )
    // Hidden «закрыта до сезона» / closed lifts must not clutter the summary.
    assert.equal(/кросс|Бугельный|до сезона/i.test(hours.summary), false)
  })

  it('day-closed «Закрыто» (not until season) → slopesOpen false, no until_season important', () => {
    // Break: allClosed alone emitted krasnoe-slopes-closed («до сезона») for
    // ordinary closed weekdays on the staff feed.
    const dateCol = '01.01.2020'
    const csv = [
      `отображение,Категория,ID,Наименование,Комментарий,${dateCol}`,
      `да,Активности и развлечения,2,Ленточный подъемник №6,,Закрыто`,
      `да,Активности и развлечения,55,Кресельный подъемник №1,,Закрыто`,
      `да,Инфраструктура,35,Трасса №4,,Закрыто`,
      `да,Инфраструктура,41,Трасса №10 (учебная),,Закрыто`,
    ].join('\n')
    const { hours, important } = parseHoursFromCsv(csv)
    assert.equal(hours.slopesOpen, false)
    assert.equal(
      important.some((i) => i.id === 'krasnoe-slopes-closed'),
      false,
      'weekday Закрыто must not become until_season',
    )
    assert.match(hours.summary, /Закрыто/i)
  })
})

describe('Krasnoe weekly schedule from grafik CSV', () => {
  it('parses lifts and trails into Igora-style bands (no dates in pills)', () => {
    const csv = readFileSync(join(fixturesDir, 'krasnoe-hours-week.csv'), 'utf8')
    const { hours, important } = parseHoursFromCsv(csv, { now: MID_DEC_2026 })
    assert.equal(important.length, 0)
    assert.equal(hours.slopesOpen, true)
    assert.ok(hours.periods.length >= 8)
    assert.ok(hours.periods.every((p) => p.days.includes('·')))
    assert.doesNotMatch(
      hours.periods.map((p) => p.days).join('\n'),
      /\d{1,2}\.\d{1,2}/,
    )

    const trail4 = hours.periods.filter((p) => /^Трасса №4 ·/.test(p.days))
    assert.deepEqual(trail4, [
      { days: 'Трасса №4 · пн–чт', open: '11:00', close: '19:45' },
      { days: 'Трасса №4 · пт', open: '11:00', close: '20:45' },
      { days: 'Трасса №4 · сб', open: '10:00', close: '21:45' },
      { days: 'Трасса №4 · вс', open: '10:00', close: '20:45' },
    ])

    assert.ok(hours.cardPeriods?.length >= 4)
    const card = formatCardHoursFromPeriods(hours.cardPeriods)
  // Card = intersection of hours across facilities that work that day (Игора #203).
    assert.match(card, /пн.*11:00–19:45/)
    assert.match(card, /пт.*11:00–20:45/)
    assert.match(card, /сб.*11:00–20:00/)
    assert.match(card, /вс.*11:00–19:00/)

    const rows = formatFacilityHoursCards(hours.periods)
    const t4 = rows?.find((c) => c.name === 'Трасса №4')
    assert.ok(t4)
    assert.equal(
      facilityHoursPillLabel(t4.slots[0].days, t4.slots[0].open, t4.slots[0].close),
      'Пн–Чт 11:00–19:45',
    )
    assert.ok(rows?.some((c) => /Ленточный подъемник №6/i.test(c.name)))
    assert.ok(rows?.some((c) => /Кресельный подъемник №1/i.test(c.name)))
  })

  it('weekly CSV keeps positive intersection, bridges windows, merges touching and shows real gaps', () => {
    const csv = readFileSync(
      join(fixturesDir, 'krasnoe-hours-window-merge.csv'),
      'utf8',
    )
    const { hours } = parseHoursFromCsv(csv, {
      now: new Date('2026-12-29T12:00:00+03:00'),
    })
    assert.equal(hours.slopesOpen, true)
    const expected = [
      { days: 'пн', open: '11:00', close: '18:00' },
      { days: 'вт', open: '10:00', close: '16:00' },
      { days: 'ср', open: '10:00', close: '12:00' },
      { days: 'ср', open: '14:00', close: '16:00' },
      { days: 'чт', open: '11:00', close: '19:45' },
      { days: 'сб', open: '11:00', close: '20:00' },
      { days: 'вс', open: '11:00', close: '19:00' },
    ]
    assert.deepEqual(hours.cardPeriods, expected)
    const expectedText = [
      'пн: 11:00–18:00',
      'вт: 10:00–16:00',
      'ср: 10:00–12:00, 14:00–16:00',
      'чт: 11:00–19:45',
      'сб: 11:00–20:00',
      'вс: 11:00–19:00',
    ].join('\n')
    assert.equal(hours.summary, expectedText)
    assert.equal(cardHoursText(hours), expectedText)
    assert.doesNotMatch(expectedText, /ср: 10:00–16:00/)
  })

  it('touching lift windows on Tue (№2 до 13:00, №1 с 13:00) → no zero-length card period', () => {
    // Fresh staff CSV week 28.12.2026–03.01.2027: intersection of all facilities
    // on Tue collapses to 13:00–13:00; card span falls back to the day union.
    const csv = [
      'отображение,Категория,ID,Наименование,Комментарий,28.12.2026,29.12.2026,30.12.2026,31.12.2026,01.01.2027,02.01.2027,03.01.2027',
      'да,Активности и развлечения,2,Ленточный подъемник №6,,11:00–19:45,11:00–19:45,11:00–19:45,10:00–19:45,13:00–21:45,10:00–21:45,10:00–21:45',
      'да,Активности и развлечения,55,Кресельный подъемник №1,,11:00–19:45,13:00–19:45,11:00–19:45,10:00–19:45,13:00–21:45,10:00–21:45,10:00–21:45',
      'да,Активности и развлечения,58,Бугельный подъемник №2,,Закрыто,11:00–13:00,Закрыто,Закрыто,Закрыто,Закрыто,Закрыто',
      'да,Инфраструктура,35,Трасса №4 (Основной склон),,11:00–19:45,11:00–19:45,11:00–19:45,10:00–19:45,13:00–21:45,10:00–21:45,10:00–21:45',
      'да,Инфраструктура,41,Трасса №10 (учебная),,11:00–19:45,11:00–19:45,11:00–19:45,10:00–19:45,13:00–21:45,10:00–21:45,10:00–21:45',
    ].join('\n')
    const { hours } = parseHoursFromCsv(csv, { now: new Date('2026-12-29T12:00:00+03:00') })
    assert.equal(hours.slopesOpen, true)
    assert.ok(
      hours.cardPeriods?.every((p) => p.open !== p.close),
      `zero-length card period: ${JSON.stringify(hours.cardPeriods)}`,
    )
    assert.doesNotMatch(hours.summary, /13:00–13:00/)
    assert.ok(hours.cardPeriods.some((p) => p.open === '11:00' && p.close === '19:45'))
    // Detail table keeps the per-facility Tue windows untouched.
    assert.ok(
      hours.periods.some(
        (p) => /Бугельный подъемник №2 · вт/.test(p.days) && p.open === '11:00' && p.close === '13:00',
      ),
    )
    assert.ok(
      hours.periods.some(
        (p) => /Кресельный подъемник №1 · вт/.test(p.days) && p.open === '13:00' && p.close === '19:45',
      ),
    )
  })
})
