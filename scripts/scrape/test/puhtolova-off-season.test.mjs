/**
 * MH-431: Пухтолова гора — вне сезона sticky «Закрыто до сезона».
 * Managed off-season → closure.until_season (как Путилово / Крестовский).
 * Без season.* в card-tags.
 */
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { freezeNewsClock } from './fixture-clock.mjs'
import { buildResortTags, classifyItem } from '../lib/card-tags.mjs'
import { detectPuhtolovaImportant, MANAGED_IMPORTANT_IDS } from '../lib/important.mjs'

describe('Puhtolova off-season (MH-431)', () => {
  beforeEach(freezeNewsClock)

  it('MANAGED_IMPORTANT_IDS includes sticky off-season', () => {
    assert.deepEqual(MANAGED_IMPORTANT_IDS['puhtolova-gora'], [
      'puhtolova-off-season',
      'puhtolova-season-open',
    ])
  })

  it('emits sticky puhtolova-off-season with refreshed publishedAt when no open', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const html =
      '<html><body><p>08.03.2026 SUPER четверг</p><p>Акция на коттеджи</p></body></html>'
    const items = detectPuhtolovaImportant(html, 'https://puhgora.ru/o-kurorte/novosti-i-akcii', {
      scrapedAt,
    })
    const off = items.find((i) => i.id === 'puhtolova-off-season')
    assert.ok(off, `expected puhtolova-off-season, got ${items.map((i) => i.id)}`)
    assert.equal(off.resortId, 'puhtolova-gora')
    assert.equal(off.severity, 'warn')
    assert.equal(off.publishedAt, scrapedAt)
    assert.match(off.title, /Пухтолова|сезон\s+закрыт/i)
    assert.match(`${off.title} ${off.body || ''}`, /сезон\s+закрыт|закрыто\s+до\s+сезон/i)
    assert.equal(
      items.some((i) => i.id === 'puhtolova-season-open'),
      false,
      'stale/no open must not emit season-open',
    )
  })

  it('fresh season-open wins over off-season sticky', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const html =
      '<html><body><p>05.12.2026 Открытие сезона: центральный склон открыт!</p></body></html>'
    const items = detectPuhtolovaImportant(html, 'https://puhgora.ru/o-kurorte/novosti-i-akcii', {
      scrapedAt,
    })
    assert.ok(
      items.some((i) => i.id === 'puhtolova-season-open'),
      `expected season-open, got ${items.map((i) => i.id)}`,
    )
    assert.equal(
      items.some((i) => i.id === 'puhtolova-off-season'),
      false,
      'open must clear sticky off-season',
    )
  })

  it('managed off-season → live closure.until_season; March stamp expires by December', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const items = detectPuhtolovaImportant(
      '<html><body><p>Летнее меню кафе</p></body></html>',
      'https://puhgora.ru/o-kurorte/novosti-i-akcii',
      { scrapedAt },
    )
    const off = items.find((i) => i.id === 'puhtolova-off-season')
    assert.ok(off)
    assert.deepEqual(classifyItem(off, 'puhtolova-gora'), ['closure.until_season'])
    const live = buildResortTags('puhtolova-gora', [off], new Date('2026-12-06T12:00:00+03:00'))
    assert.deepEqual(
      live.map((t) => t.id),
      ['closure.until_season'],
    )
    assert.equal(live[0].expiresAt, '2026-12-06T20:59:59.999Z')

    const stale = {
      ...off,
      publishedAt: '2026-03-14T18:10:20Z',
    }
    const gone = buildResortTags('puhtolova-gora', [stale], new Date('2026-12-06T12:00:00+03:00'))
    assert.deepEqual(gone, [])
  })
})
