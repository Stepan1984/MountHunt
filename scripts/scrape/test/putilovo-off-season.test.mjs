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

it('Putilovo session supersedes last winter closure without claiming an open slope', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-25T02:00:00Z') })
  const { detectPutilovoSlopeStatus } = await import('../resorts/putilovo-park.mjs')
  const post = (id, day, text) => `<div class="tgme_widget_message" data-post="SPORTPARKPUTILOVO/${id}">
    <div class="tgme_widget_message_text">${text}</div>
    <time datetime="${day}T16:01:27Z"></time></div>`
  const session = post(50, '2026-12-22', 'Салют райдеры! Завтра вечерняя сессия с 16:00-22:00 ! Всех ждем на катку')
  const lastSeason = post(45, '2026-03-20', CLOSED_POST)
  const nextClosure = post(51, '2026-12-24', CLOSED_POST)
  for (const [html, closed] of [[session, false], [lastSeason + session, false], [session + nextClosure, true]]) {
    assert.equal(detectPutilovoSlopeStatus('', html).slopesOpen, closed ? false : undefined)
    const items = detectPutilovoTelegramImportant(html, 'https://t.me/s/SPORTPARKPUTILOVO')
    assert.equal(items.some((item) => item.id === 'putilovo-off-season'), closed)
  }
})

it('hourly sync clears an inferred closure from the same Putilovo session source', async () => {
  const { enrichHoursFromImportant } = await import('../lib/news-hours.mjs')
  const resortId = 'putilovo-park'
  const sourceUrl = 'https://t.me/SPORTPARKPUTILOVO/50'
  const hours = { resortId, sourceUrl, slopesOpen: false, summary: 'по сеансам: 16:00–22:00' }
  const session = {
    id: 'putilovo-tg-50', resortId, sourceUrl, publishedAt: '2026-12-22T16:01:27Z',
    title: 'Салют райдеры!', body: 'Завтра вечерняя сессия с 16:00-22:00 ! Всех ждем на катку',
  }
  const refresh = (items) => enrichHoursFromImportant([hours], items, {
    nowMs: Date.parse('2026-12-25T02:00:00Z'),
  })[0]
  assert.equal(refresh([session]).slopesOpen, undefined)
  assert.equal(refresh([{ ...session, sourceUrl: 'https://t.me/SPORTPARKPUTILOVO/49' }]).slopesOpen, false)
  assert.equal(refresh([session, { resortId, id: 'putilovo-off-season' }]).slopesOpen, false)
})

it('a Putilovo technical stop today cannot imply off-season without session history', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-25T14:00:00Z') })
  const { detectPutilovoSlopeStatus } = await import('../resorts/putilovo-park.mjs')
  const html = `<div class="tgme_widget_message" data-post="SPORTPARKPUTILOVO/60">
    <div class="tgme_widget_message_text">По техническим причинам сегодня не можем запустить канат!СНОУПАРК сегодня НЕ РАБОТАЕТ</div>
    <time datetime="2026-12-25T10:30:13Z"></time></div>`
  const items = detectPutilovoTelegramImportant(html, 'https://t.me/s/SPORTPARKPUTILOVO')
  assert.deepEqual(items.map(i => [i.id, i.severity]), [['putilovo-tg-60', 'warn']])
  assert.equal(detectPutilovoSlopeStatus('', html).slopesOpen, undefined)
})
