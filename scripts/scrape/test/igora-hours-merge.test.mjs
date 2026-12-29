import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  formatCardHoursFromPeriods,
  formatHoursTablePeriods,
  mergeIgoraSlopeHoursForCard,
} from '../lib/card-hours-format.mjs'
import { parseIgoraHours } from '../resorts/igora.mjs'

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const fx = (name) => readFileSync(join(fixtures, name), 'utf8')

describe('mergeIgoraSlopeHoursForCard', () => {
  it('intersects hours and unions days across slopes', () => {
    const slopes = [
      {
        name: 'Склон №1',
        periods: [{ days: 'пн–пт', open: '11:00', close: '22:00' }],
      },
      {
        name: 'Склон №4',
        periods: [
          { days: 'пн–пт', open: '10:00', close: '22:00' },
          { days: 'сб', open: '10:00', close: '23:00' },
          { days: 'вс', open: '10:00', close: '21:00' },
        ],
      },
    ]
    const merged = mergeIgoraSlopeHoursForCard(slopes)
    assert.ok(merged?.length)
    const card = formatCardHoursFromPeriods(merged)
    assert.match(card, /пн.*11:00–22:00/)
    assert.match(card, /сб.*10:00–23:00/)
    assert.match(card, /вс.*10:00–21:00/)
  })

  it('touching windows span the per-day union (вт 11–13 + 13–19:45; ср 10–13 + 13–18:00)', () => {
    // Intersection of touching windows collapses to the 13:00 point on both
    // days; each day must fall back to its own union, not one mixed span.
    const merged = mergeIgoraSlopeHoursForCard([
      {
        name: 'Утренний подъёмник',
        periods: [
          { days: 'вт', open: '11:00', close: '13:00' },
          { days: 'ср', open: '10:00', close: '13:00' },
        ],
      },
      {
        name: 'Дневной подъёмник',
        periods: [
          { days: 'вт', open: '13:00', close: '19:45' },
          { days: 'ср', open: '13:00', close: '18:00' },
        ],
      },
    ])
    assert.deepEqual(merged, [
      { days: 'вт', open: '11:00', close: '19:45' },
      { days: 'ср', open: '10:00', close: '18:00' },
    ])
  })

  it('touching fallback does not depend on facility order (вт: 11–13, 13–19:45, 12–17)', () => {
    const morning = {
      name: 'Утренний подъёмник',
      periods: [{ days: 'вт', open: '11:00', close: '13:00' }],
    }
    const afternoon = {
      name: 'Дневной подъёмник',
      periods: [{ days: 'вт', open: '13:00', close: '19:45' }],
    }
    const midday = {
      name: 'Полуденный подъёмник',
      periods: [{ days: 'вт', open: '12:00', close: '17:00' }],
    }
    const expected = [{ days: 'вт', open: '11:00', close: '19:45' }]
    assert.deepEqual(mergeIgoraSlopeHoursForCard([morning, afternoon, midday]), expected)
    assert.deepEqual(mergeIgoraSlopeHoursForCard([midday, morning, afternoon]), expected)
  })
})

describe('parseIgoraHours slope merge', () => {
  it('parses all alpine slope cards; cardPeriods merged, periods per slope', () => {
    const hours = parseIgoraHours(fx('igora-work-hours.html'))
    assert.equal(hours.status, 'ok')
    assert.ok(hours.cardPeriods?.length >= 3)
    assert.ok(hours.periods.length >= 4)
    assert.ok(hours.periods.every((p) => /склон/i.test(p.days)))
    assert.ok(
      hours.periods.some((p) => /Склон №4/i.test(p.days) && /пн/i.test(p.days)),
    )
    assert.ok(
      hours.periods.some((p) => /Инструкторский/i.test(p.days) && /сб/i.test(p.days)),
    )
    const card = formatCardHoursFromPeriods(hours.cardPeriods)
    assert.match(card, /пн.*11:00–22:00/)
    assert.match(card, /сб.*10:00–23:00/)
    assert.doesNotMatch(card, /канатная|прокат/i)
    const table = formatHoursTablePeriods(hours.periods)
    assert.equal(table.length, hours.periods.length)
    assert.ok(table.some((r) => /^Склон №1 ·/i.test(r.days)))
  })
})