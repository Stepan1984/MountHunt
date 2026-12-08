import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseSnezhnySlopeHours } from '../resorts/snezhny.mjs'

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
