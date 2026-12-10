/**
 * Client «Важное»/Новости feed: evergreen managed off-season stickies stay in
 * important.json for closure.until_season badges, but must not appear as
 * fresh-dated news (their publishedAt is refreshed from scrape time).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  filterImportantFeedItems,
  isEvergreenOffSeasonImportantId,
} from '../../../src/lib/important-feed.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

function item(partial) {
  return {
    severity: 'warn',
    updatedAt: '2026-12-10T16:33:00Z',
    sourceUrl: 'https://example.test/',
    body: 'Сезон закрыт / закрыто до сезона.',
    ...partial,
  }
}

describe('evergreen off-season feed exclusion', () => {
  it('recognizes managed off-season / Lazurnye season-closed status ids', () => {
    assert.equal(isEvergreenOffSeasonImportantId('krestovsky-off-season'), true)
    assert.equal(isEvergreenOffSeasonImportantId('putilovo-off-season'), true)
    assert.equal(isEvergreenOffSeasonImportantId('puhtolova-off-season'), true)
    assert.equal(isEvergreenOffSeasonImportantId('lazurnye-season-closed'), true)
    assert.equal(isEvergreenOffSeasonImportantId('severny-off-season'), true)
    assert.equal(isEvergreenOffSeasonImportantId('yukki-off-season'), true)
    assert.equal(isEvergreenOffSeasonImportantId('jib-palace-off-season'), true)
    assert.equal(isEvergreenOffSeasonImportantId('tuutari-lifts-partial'), false)
    assert.equal(isEvergreenOffSeasonImportantId('krestovsky-tg-48'), false)
    assert.equal(isEvergreenOffSeasonImportantId('okhta-season-open'), false)
    assert.equal(isEvergreenOffSeasonImportantId('lazurnye-season-open'), false)
  })

  it('drops status-only off-season cards but keeps real news and openings', () => {
    const feed = filterImportantFeedItems([
      item({
        id: 'mvp-data-note',
        resortId: null,
        title: 'chrome',
        publishedAt: '2026-12-10T12:00:00Z',
      }),
      item({
        id: 'krestovsky-off-season',
        resortId: 'krestovsky',
        title: 'Джиб Спот Крестовский: сезон закрыт',
        publishedAt: '2026-12-10T16:33:15Z',
      }),
      item({
        id: 'putilovo-off-season',
        resortId: 'putilovo-park',
        title: 'Спортпарк Путилово: сезон закрыт',
        publishedAt: '2026-12-10T16:33:14Z',
      }),
      item({
        id: 'puhtolova-off-season',
        resortId: 'puhtolova-gora',
        title: 'Пухтолова гора: сезон закрыт',
        publishedAt: '2026-12-10T16:33:07Z',
      }),
      item({
        id: 'lazurnye-season-closed',
        resortId: 'lazurnye-ozera',
        title: 'Лазурные озёра: сезон закрыт',
        publishedAt: '2026-12-10T16:32:15Z',
      }),
      item({
        id: 'krestovsky-tg-48',
        resortId: 'krestovsky',
        title: 'Спот закрыл сезон',
        body: 'Реальный пост канала о закрытии.',
        publishedAt: '2026-03-26T12:00:00Z',
        sourceUrl: 'https://t.me/spotkrestovskiy/48',
      }),
      item({
        id: 'tuutari-lifts-partial',
        resortId: 'tuutari-park',
        title: 'Туутари Парк: частичное ограничение',
        body: 'Работают не все подъёмники.',
        publishedAt: '2026-12-09T10:00:00Z',
      }),
      item({
        id: 'okhta-season-open',
        resortId: 'okhta-park',
        title: 'Охта-Парк: горнолыжный сезон открыт',
        body: 'На официальных страницах курорта объявлено открытие склонов.',
        severity: 'info',
        publishedAt: '2026-11-30T00:00:00Z',
      }),
    ])

    assert.deepEqual(
      feed.map((i) => i.id),
      ['krestovsky-tg-48', 'tuutari-lifts-partial', 'okhta-season-open'],
      'status-only off-season stickies must not surface as news',
    )
  })

  it('allImportantNews applies the evergreen off-season filter', () => {
    const dataSrc = readFileSync(join(root, 'src/lib/data.ts'), 'utf8')
    assert.match(
      dataSrc,
      /filterImportantFeedItems/,
      'News feed must route items through filterImportantFeedItems',
    )
  })
})
