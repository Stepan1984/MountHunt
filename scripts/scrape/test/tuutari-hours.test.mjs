import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  parseTuutariHours,
  TUUTARI_HOURS_URL,
} from '../resorts/tuutari-park.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const homeHtml = readFileSync(join(root, 'fixtures/tuutari-home-hours.html'), 'utf8')
const legacyHtml = readFileSync(
  join(root, 'fixtures/tuutari-home-hours-legacy.html'),
  'utf8',
)
const staleWeeklyHtml = readFileSync(
  join(root, 'fixtures/tuutari-home-hours-stale-weekly.html'),
  'utf8',
)

describe('parseTuutariHours', () => {
  it('reads weather «Ближайшие дни» from the current homepage without inventing weekdays', () => {
    const { summary, periods } = parseTuutariHours(homeHtml)
    assert.deepEqual(periods, [
      { days: 'ближайшие дни', open: '17:00', close: '21:00' },
    ])
    assert.equal(summary, 'ближайшие дни: 17:00–21:00')
  })

  it('prefers the current «Ближайшие дни» info block over stale weekly lines elsewhere', () => {
    const { summary, periods } = parseTuutariHours(staleWeeklyHtml)
    assert.deepEqual(periods, [
      { days: 'ближайшие дни', open: '17:00', close: '21:00' },
    ])
    assert.equal(summary, 'ближайшие дни: 17:00–21:00')
  })

  it('keeps legacy weekday/weekend schedule parsing', () => {
    const { summary, periods } = parseTuutariHours(legacyHtml)
    assert.deepEqual(periods, [
      { days: 'будни', open: '12:00', close: '21:00' },
      { days: 'выходные', open: '10:00', close: '21:00' },
    ])
    assert.equal(summary, 'пн–пт: 12:00–21:00\nсб–вс: 10:00–21:00')
  })

  it('returns empty periods when the schedule block is absent', () => {
    const { summary, periods } = parseTuutariHours(
      '<html><body><h1>Новости</h1><p>В будние дни работаем с 17:00 до 21:00.</p></body></html>',
    )
    assert.deepEqual(periods, [])
    assert.equal(summary, 'Нет данных о режиме парка')
  })

  it('uses the canonical tyytari.ru source after the domain move', () => {
    assert.equal(TUUTARI_HOURS_URL, 'https://tyytari.ru/')
  })
})
