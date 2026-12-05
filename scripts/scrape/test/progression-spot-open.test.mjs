/**
 * MH-422: Progression Spot «Работаем без перерывов» VK clip → open signal.
 * Offline fixtures only (no network).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  detectChannelNewsFromVk,
  resortChannelPostRelevant,
} from '../lib/channel-news.mjs'
import { classifyItem, buildResortTags } from '../lib/card-tags.mjs'
import { enrichHoursFromImportant } from '../lib/news-hours.mjs'
import {
  listVkWallPostRefs,
  mergeVkCommunityWithWallHydration,
  parseVkCommunityHtml,
} from '../lib/vk.mjs'
import {
  collectSlopeSignals,
  parseOpeningDayYmd,
  resolveSlopesStatus,
} from '../../../src/lib/card-tags.ts'

const root = dirname(fileURLToPath(import.meta.url))
const communityFixture = join(root, 'fixtures/progression-spot-vk.html')
const wall200Fixture = join(root, 'fixtures/progression-spot-vk-wall-200.html')

describe('Progression Spot open (MH-422)', () => {
  const communityHtml = readFileSync(communityFixture, 'utf8')
  const wall200Html = readFileSync(wall200Fixture, 'utf8')

  it('lists video-only community refs; hydrates caption from /wall HTML', () => {
    const communityOnly = parseVkCommunityHtml(communityHtml)
    assert.ok(!communityOnly.some((p) => p.postId === '200'), 'clip has no post_text on community wall')
    const refs = listVkWallPostRefs(communityHtml)
    assert.ok(refs.some((r) => r.postId === '200' && r.publishedAt === '2026-12-03T00:00:00Z'))

    const posts = mergeVkCommunityWithWallHydration(communityHtml, {
      '-218828447_200': wall200Html,
    })
    const open = posts.find((p) => p.postId === '200')
    assert.ok(open)
    assert.equal(open.publishedAt, '2026-12-03T00:00:00Z')
    assert.match(open.text, /Работаем без перерывов/i)
    assert.match(open.text, /щетках будет работать постоянно/i)

    const schedule = posts.find((p) => p.postId === '188')
    assert.ok(schedule)
    assert.equal(schedule.publishedAt, '2026-09-07T00:00:00Z')
  })

  it('treats без перерывов / щетках…работать as channel-relevant', () => {
    assert.equal(
      resortChannelPostRelevant(
        'Работаем без перерывов! Большой трамплин на щетках будет работать постоянно.',
      ),
      true,
    )
  })

  it('VK news → brushes.open classify; sticky Работает from published day', () => {
    const items = detectChannelNewsFromVk(communityHtml, {
      resortId: 'progression-spot',
      resortName: 'Progression Spot',
      idPrefix: 'progression',
      wallHtmlByFullId: { '-218828447_200': wall200Html },
    })
    const open = items.find((i) => i.id === 'progression-vk-200')
    assert.ok(open, `ids=${items.map((i) => i.id)}`)
    assert.equal(open.publishedAt, '2026-12-03T00:00:00Z')
    assert.match(`${open.title} ${open.body}`, /Работаем без перерывов/i)
    assert.deepEqual(classifyItem(open, 'progression-spot'), ['brushes.open'])

    assert.equal(parseOpeningDayYmd(open), '2026-12-03')
    const now = new Date('2026-12-06T12:00:00+03:00')
    const signals = collectSlopeSignals('progression-spot', { slopesOpen: false }, [open], now)
    assert.equal(resolveSlopesStatus(signals), 'Работает')

    const sameDay = buildResortTags(
      'progression-spot',
      [open],
      new Date('2026-12-03T15:00:00+03:00'),
      { brushes: true },
    )
    assert.deepEqual(
      sameDay.map((t) => t.id),
      ['brushes.open'],
    )
    const hours = enrichHoursFromImportant(
      [
        {
          resortId: 'progression-spot',
          summary: 'пн–вт: выходной\nср–вс: 10:45–20:45',
          periods: [],
          status: 'ok',
          scrapedAt: null,
        },
      ],
      [open],
    )
    const spot = hours.find((h) => h.resortId === 'progression-spot')
    assert.equal(spot?.brushesOpen, true)
  })
})
