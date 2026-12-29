/**
 * Client hours edge labels: «ближайшие дни» keeps its qualifier on card/detail;
 * Severny partial with no slope hours never substitutes restaurant/bar clocks.
 * Offline fixture only.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import {
  aggregateFacilityHoursForCard,
  cardHoursText,
  cardNewsHoursOverlayText,
  formatFacilityHoursCards,
  formatHoursTablePeriods,
  hoursLeadText,
  hoursTableLabelColumn,
  isNamedFacilityPeriod,
} from '../../../src/lib/hours.ts'

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/hours-edge-labels.json', import.meta.url), 'utf8'),
)
const tuutari = fixture.find((h) => h.resortId === 'tuutari-park')
const severny = fixture.find((h) => h.resortId === 'severny-sklon')
const NOW_MS = Date.parse('2026-12-29T10:00:00+03:00')

describe('«ближайшие дни» stays visible in card and detail schedule', () => {
  it('is not treated as a named facility aggregate', () => {
    assert.equal(isNamedFacilityPeriod('ближайшие дни'), false)
    assert.equal(isNamedFacilityPeriod('Ближайшие дни'), false)
    assert.equal(aggregateFacilityHoursForCard(tuutari.periods), null)
    assert.equal(formatFacilityHoursCards(tuutari.periods), null)
  })

  it('card keeps the qualifier instead of a bare clock range', () => {
    assert.equal(cardHoursText(tuutari), 'ближайшие дни: 17:00–21:00')
  })

  it('detail table keeps the qualifier and uses the days column', () => {
    assert.equal(hoursTableLabelColumn(tuutari.periods), 'Дни')
    assert.deepEqual(formatHoursTablePeriods(tuutari.periods), [
      { days: 'ближайшие дни', open: '17:00', close: '21:00' },
    ])
    assert.equal(hoursLeadText(tuutari.summary, tuutari.periods), null)
  })
})

describe('Северный склон partial without slope hours', () => {
  it('does not show restaurant/bar clocks on the card or in the detail table', () => {
    const card = cardHoursText(severny)
    assert.doesNotMatch(card, /бар|ресторан|11:00|21:00|22:00|10:00/i)
    assert.equal(card, 'нет данных')
    assert.equal(formatHoursTablePeriods(severny.periods), null)
    assert.equal(
      hoursLeadText(severny.summary, severny.periods),
      'Часы горнолыжного склона на сайте не опубликованы',
    )
    assert.equal(cardNewsHoursOverlayText(severny, NOW_MS), null)
  })
})
