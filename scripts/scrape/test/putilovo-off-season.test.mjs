/**
 * MH-430: Спортпарк Путилово — снежный сезон закрыт до следующего.
 * Sticky managed off-season → closure.until_season (как Крестовский / Джиб Палас).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeEach, describe, it } from 'node:test'
import { freezeNewsClock } from './fixture-clock.mjs'
import { fileURLToPath } from 'node:url'
import { buildResortTags, classifyItem } from '../lib/card-tags.mjs'
import {
  detectPutilovoTelegramImportant,
  MANAGED_IMPORTANT_IDS,
  putilovoOffSeasonMatch,
  putilovoSeasonOpenMatch,
} from '../lib/important.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const fixture = readFileSync(
  join(root, 'scripts/scrape/test/fixtures/sportparkputilovo-tg.html'),
  'utf8',
)

const CLOSED_POST =
  'Грустно сообщать об этом ,но увидимся в следующем сезоне — вы лучшие. Растопили весь парк.'

describe('Putilovo off-season (MH-430)', () => {
  beforeEach(freezeNewsClock)

  it('matches season finished / see you next season', () => {
    assert.equal(putilovoOffSeasonMatch(CLOSED_POST), true)
    assert.equal(
      putilovoOffSeasonMatch('Ждём завтра с 12:00 — регистрация открыта'),
      false,
      'session schedule is not until-season',
    )
    assert.equal(putilovoSeasonOpenMatch(CLOSED_POST), false)
    assert.equal(
      putilovoSeasonOpenMatch('Открытые дни в новом сноупарке Спортпарк Путилово'),
      true,
    )
  })

  it('emits sticky putilovo-off-season with refreshed publishedAt', () => {
    assert.deepEqual(MANAGED_IMPORTANT_IDS['putilovo-park'], ['putilovo-off-season'])
    const scrapedAt = '2026-12-06T01:00:00Z'
    const items = detectPutilovoTelegramImportant(fixture, 'https://t.me/s/SPORTPARKPUTILOVO', {
      maxAgeDays: 400,
      scrapedAt,
    })
    const off = items.find((i) => i.id === 'putilovo-off-season')
    assert.ok(off, `expected putilovo-off-season, got ${items.map((i) => i.id)}`)
    assert.equal(off.resortId, 'putilovo-park')
    assert.equal(off.severity, 'warn')
    assert.equal(off.publishedAt, scrapedAt)
    assert.match(off.title, /сезон\s+закрыт|Путилово/i)
    assert.match(`${off.title} ${off.body || ''}`, /сезон\s+закрыт|закрыто\s+до\s+сезон/i)
    assert.match(off.sourceUrl || '', /SPORTPARKPUTILOVO\/\d+/i)
  })

  it('managed off-season → live closure.until_season; March stamp expires by December', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const items = detectPutilovoTelegramImportant(fixture, 'https://t.me/s/SPORTPARKPUTILOVO', {
      maxAgeDays: 400,
      scrapedAt,
    })
    const off = items.find((i) => i.id === 'putilovo-off-season')
    assert.ok(off)
    assert.deepEqual(classifyItem(off, 'putilovo-park'), ['closure.until_season'])
    const live = buildResortTags('putilovo-park', [off], new Date('2026-12-06T12:00:00+03:00'))
    assert.deepEqual(
      live.map((t) => t.id),
      ['closure.until_season'],
    )
    assert.equal(live[0].expiresAt, '2026-12-06T20:59:59.999Z')

    const stale = {
      ...off,
      publishedAt: '2026-03-14T18:10:20Z',
    }
    const gone = buildResortTags('putilovo-park', [stale], new Date('2026-12-06T12:00:00+03:00'))
    assert.deepEqual(gone, [])
  })
})
