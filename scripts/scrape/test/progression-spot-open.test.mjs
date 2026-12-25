/**
 * MH-422: Progression Spot «Работаем без перерывов» VK clip → «Работает».
 * No brushes.open (removed in MH-427). Offline fixtures only.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeEach, describe, it } from 'node:test'
import { freezeNewsClock } from './fixture-clock.mjs'
import { fileURLToPath } from 'node:url'
import {
  detectChannelNewsFromVk,
  resortChannelPostRelevant,
} from '../lib/channel-news.mjs'
import { buildResortTags, classifyItem } from '../lib/card-tags.mjs'
import { detectProgressionSpotImportant, mergeImportantFailSoft } from '../lib/important.mjs'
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
  beforeEach(freezeNewsClock)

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

  it('VK news → sticky Работает; no brushes.open / brushesOpen', () => {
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

    assert.deepEqual(classifyItem(open, 'progression-spot'), [])
    assert.deepEqual(
      buildResortTags('progression-spot', [open], new Date('2026-12-03T15:00:00+03:00')),
      [],
    )

    assert.equal(parseOpeningDayYmd(open), '2026-12-03')
    const now = new Date('2026-12-06T12:00:00+03:00')
    const signals = collectSlopeSignals('progression-spot', { slopesOpen: false }, [open], now)
    assert.equal(resolveSlopesStatus(signals), 'Работает')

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
    assert.equal(Object.hasOwn(spot ?? {}, 'brushesOpen'), false)
  })

  it('progression-season-open managed id → sticky Работает when clip caption drops off VK wall', () => {
    // Live VK clip pages no longer SSR the «без перерывов» caption; keep a
    // managed open id (like drop-season-open) so the card status survives.
    const important = [
      {
        id: 'progression-season-open',
        resortId: 'progression-spot',
        title: 'Progression Spot: спот открыт',
        body: 'Спот работает (режим из официального VK).',
        severity: 'info',
        updatedAt: '2026-12-11T00:00:00Z',
        publishedAt: '2026-12-03T00:00:00Z',
        sourceUrl: 'https://vk.com/wall-218828447_200',
      },
      {
        id: 'progression-vk-201',
        resortId: 'progression-spot',
        title: 'Progression Spot: Наш режим работы и цены',
        body: 'Крутая новость: мы не повышаем цены на зиму',
        severity: 'info',
        publishedAt: '2026-12-07T00:00:00Z',
      },
    ]
    assert.equal(parseOpeningDayYmd(important[0]), null)
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals(
          'progression-spot',
          { slopesOpen: false },
          important,
          new Date('2026-12-20T12:00:00+03:00'),
        ),
      ),
      'Работает',
    )
  })

  it('failed VK read preserves both the managed opening and the last channel posts', () => {
    const resortId = 'progression-spot'
    const prior = [
      { resortId, id: 'progression-season-open', publishedAt: '2026-12-01T00:00:00Z' },
      { resortId, id: 'progression-vk-201', publishedAt: '2026-12-01T00:00:00Z' },
    ]
    const packed = detectProgressionSpotImportant([], { vkFetched: false })
    const merged = mergeImportantFailSoft(prior, [{ resortId, ok: true, ...packed }])
    assert.deepEqual(merged, prior)

    const closed = detectProgressionSpotImportant([
      { resortId, id: 'progression-vk-202', title: 'Сезон закрыт' },
    ], { vkFetched: true })
    assert.deepEqual(mergeImportantFailSoft(merged, [{ resortId, ok: true, ...closed }]), closed.items)
  })

  it('winter «режим работы» VK card seeds progression-season-open', () => {
    const packed = detectProgressionSpotImportant([
      {
        id: 'progression-vk-201',
        resortId: 'progression-spot',
        title: 'Progression Spot: Наш режим работы и цены',
        body: 'Крутая новость: мы не повышаем цены на зиму. Если приезжаете катать…',
        severity: 'info',
        publishedAt: '2026-12-07T00:00:00Z',
        sourceUrl: 'https://vk.com/wall-218828447_201',
      },
    ])
    assert.ok(packed.items.some((i) => i.id === 'progression-season-open'))
    assert.deepEqual(packed.preserveManagedIds || [], [])
  })

  it('without open/schedule cue and without closure → preserve progression-season-open', () => {
    const packed = detectProgressionSpotImportant([
      {
        id: 'progression-vk-197',
        resortId: 'progression-spot',
        title: 'Progression Spot: Как мы прыгаем в подушку?',
        body: 'Сделали подробный гайд, из чего состоит цикл прыжка в подушку.',
        severity: 'info',
        publishedAt: '2026-10-27T00:00:00Z',
      },
    ])
    assert.equal(
      packed.items.some((i) => i.id === 'progression-season-open'),
      false,
    )
    assert.deepEqual(packed.preserveManagedIds, ['progression-season-open'])
  })
})
