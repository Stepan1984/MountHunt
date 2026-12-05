/**
 * MH-421: Джиб Палас — летний щеточный сезон закрыт до весны (TG jibpalas/113).
 * Sticky managed off-season → closure.until_season (как Крестовский).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildResortTags, classifyItem } from '../lib/card-tags.mjs'
import {
  detectJibPalaceTelegramImportant,
  jibPalaceOffSeasonMatch,
  jibPalaceSeasonOpenMatch,
  MANAGED_IMPORTANT_IDS,
} from '../lib/important.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const fixture = readFileSync(
  join(root, 'scripts/scrape/test/fixtures/jibpalas-tg-off-season.html'),
  'utf8',
)

const CLOSED_POST = `Официально закрыт Наш летний щеточный сезон!

Джиб Палас теперь заснежен и простоит таким до весны в составе Дроп Парка.

С сегодняшнего дня спот работает уже по зимнему тарифу и оплата переезжает на сайт Дропа:
https://drop-park.ru

Все купленные ранее билеты сохраняются на следующий летний сезон.`

describe('Jib Palace off-season (MH-421)', () => {
  it('matches summer brush season closed until spring', () => {
    assert.equal(jibPalaceOffSeasonMatch(CLOSED_POST), true)
    assert.equal(
      jibPalaceOffSeasonMatch(
        'По техническим причинам Джиб Палас в четверг и пятницу не работает.',
      ),
      false,
      'dated mid-week closure is not until-season',
    )
    assert.equal(jibPalaceSeasonOpenMatch(CLOSED_POST), false)
    assert.equal(
      jibPalaceSeasonOpenMatch('Открыли летний щеточный сезон в Джиб Палас — ждём вас!'),
      true,
    )
  })

  it('emits sticky jib-palace-off-season with refreshed publishedAt', () => {
    assert.deepEqual(MANAGED_IMPORTANT_IDS['jib-palace'], ['jib-palace-off-season'])
    const scrapedAt = '2026-12-06T01:00:00Z'
    const items = detectJibPalaceTelegramImportant(fixture, 'https://t.me/s/jibpalas', {
      scrapedAt,
    })
    const off = items.find((i) => i.id === 'jib-palace-off-season')
    assert.ok(off, `expected jib-palace-off-season, got ${items.map((i) => i.id)}`)
    assert.equal(off.resortId, 'jib-palace')
    assert.equal(off.severity, 'warn')
    assert.equal(off.publishedAt, scrapedAt)
    assert.match(off.title, /Джиб Палас/i)
    assert.match(off.body, /закрыт/i)
    assert.match(off.sourceUrl || '', /jibpalas\/113/)
  })

  it('managed off-season classifies as closure.until_season and stays live past post day', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const items = detectJibPalaceTelegramImportant(fixture, 'https://t.me/s/jibpalas', {
      scrapedAt,
    })
    const off = items.find((i) => i.id === 'jib-palace-off-season')
    assert.ok(off)
    const ids = classifyItem(off, 'jib-palace')
    assert.ok(ids.includes('closure.until_season'), `got ${ids}`)
    const tags = buildResortTags('jib-palace', [off], new Date('2026-12-06T12:00:00+03:00'), {
      brushes: true,
    })
    assert.ok(
      tags.some((t) => t.id === 'closure.until_season'),
      `expected until_season in ${tags.map((t) => t.id)}`,
    )
    const until = tags.find((t) => t.id === 'closure.until_season')
    assert.equal(until.expiresAt, '2026-12-06T20:59:59.999Z')
  })

  it('raw closing post also classifies until_season (not only brushes.closed)', () => {
    const raw = {
      id: 'jib-tg-113',
      resortId: 'jib-palace',
      title: 'Джиб Палас: Официально закрыт Наш летний щеточный сезон!',
      body: CLOSED_POST,
      severity: 'warn',
      publishedAt: '2026-12-01T11:24:36Z',
      sourceUrl: 'https://t.me/jibpalas/113',
    }
    const ids = classifyItem(raw, 'jib-palace')
    assert.ok(ids.includes('closure.until_season'), `got ${ids}`)
  })
})
