import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { detectKrasnoeImportantFromFlags } from '../lib/important.mjs'
import {
  KRASNOE_HOURS_CSV_URL,
  parseHoursFromCsv,
} from '../resorts/krasnoe-ozero.mjs'

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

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
    const { hours, important } = parseHoursFromCsv(csv)
    assert.equal(hours.slopesOpen, true)
    assert.equal(important.length, 0)
    assert.ok(
      hours.periods.some(
        (p) =>
          /Кресельный подъемник №1/i.test(p.days) &&
          p.open === '11:00' &&
          p.close === '17:45',
      ),
      `expected chair №1 11:00–17:45, got ${JSON.stringify(hours.periods)}`,
    )
    assert.ok(
      hours.periods.some(
        (p) =>
          /Ленточный подъемник №6/i.test(p.days) &&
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
