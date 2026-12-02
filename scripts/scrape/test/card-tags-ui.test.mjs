/**
 * Client card-tag clock: the nearest badge expiry drives a re-render timer,
 * so expired badges disappear without navigation.
 *
 * Imports the real client helper (Node strips the type-only import).
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  cardTagBadgeClass,
  liveBrushNews,
  liveCardTags,
  nextCardTagExpiryDelayMs,
  resolveBrushesStatus,
  resolveSlopesStatus,
} from '../../../src/lib/card-tags.ts'

const NOW = new Date('2026-12-02T12:00:00Z')

function docWith(tags) {
  return { updatedAt: '2026-12-02T06:00:00Z', mode: 'rules', resorts: { test: tags } }
}

function tag(id, expiresAt, extra = {}) {
  return {
    id,
    kind: 'warning',
    label: 'Тест',
    severity: 'warn',
    expiresAt,
    ...extra,
  }
}

describe('card-tag expiry clock', () => {
  it('returns the delay to the nearest still-live badge', () => {
    const doc = docWith([
      tag('a', '2026-12-02T11:00:00Z'), // already expired
      tag('b', '2026-12-02T12:05:00Z'),
      tag('c', '2026-12-02T13:00:00Z'),
    ])
    assert.equal(nextCardTagExpiryDelayMs(doc, 'test', NOW), 5 * 60_000)
  })

  it('ignores malformed expiries and resorts without badges', () => {
    assert.equal(
      nextCardTagExpiryDelayMs(docWith([tag('a', 'not-a-date')]), 'test', NOW),
      null,
    )
    assert.equal(nextCardTagExpiryDelayMs(docWith([]), 'test', NOW), null)
    assert.equal(nextCardTagExpiryDelayMs(docWith([]), 'missing', NOW), null)
    assert.equal(nextCardTagExpiryDelayMs(null, 'test', NOW), null)
  })

  it('returns null when every badge has already expired', () => {
    const doc = docWith([
      tag('a', '2026-12-01T20:59:59.999Z'),
      tag('b', '2026-12-02T11:59:59.999Z'),
    ])
    assert.equal(nextCardTagExpiryDelayMs(doc, 'test', NOW), null)
  })

  it('rejects an invalid clock', () => {
    const doc = docWith([tag('a', '2026-12-02T13:00:00Z')])
    assert.equal(nextCardTagExpiryDelayMs(doc, 'test', new Date('nope')), null)
  })
})

describe('live card tags', () => {
  it('hides expired, malformed and duplicate badges', () => {
    const doc = docWith([
      tag('a', '2026-12-02T13:00:00Z'),
      tag('a', '2026-12-02T14:00:00Z'),
      tag('b', '2026-12-02T11:00:00Z'),
      tag('c', ''),
      tag('d', 'garbage'),
    ])
    assert.deepEqual(
      liveCardTags(doc, 'test', NOW).map((t) => t.id),
      ['a'],
    )
  })
})

describe('brush status: scrape vs news by time', () => {
  const SCRAPE_10 = Date.parse('2026-12-02T10:00:00Z')
  const NEWS_11 = Date.parse('2026-12-02T11:00:00Z')
  const NEWS_09 = Date.parse('2026-12-02T09:00:00Z')

  it('falls back to closed when nothing is known (never invent open)', () => {
    assert.equal(resolveBrushesStatus(null, 0, null), 'Щётки закрыты')
  })

  it('uses the scrape flag when there is no news', () => {
    assert.equal(resolveBrushesStatus(true, SCRAPE_10, null), 'Щётки открыты')
    assert.equal(resolveBrushesStatus(false, SCRAPE_10, null), 'Щётки закрыты')
  })

  it('uses news when the scrape flag is unknown', () => {
    assert.equal(resolveBrushesStatus(null, 0, { open: true, ts: NEWS_09 }), 'Щётки открыты')
  })

  it('lets a newer news post override an older scrape flag', () => {
    assert.equal(
      resolveBrushesStatus(true, SCRAPE_10, { open: false, ts: NEWS_11 }),
      'Щётки закрыты',
    )
  })

  it('keeps the scrape flag when it is newer than the news post', () => {
    assert.equal(
      resolveBrushesStatus(true, SCRAPE_10, { open: false, ts: NEWS_09 }),
      'Щётки открыты',
    )
  })

  it('prefers scrape on an exact timestamp tie', () => {
    assert.equal(
      resolveBrushesStatus(true, SCRAPE_10, { open: false, ts: SCRAPE_10 }),
      'Щётки открыты',
    )
  })

  it('picks the newest live brush tag by its source publication date', () => {
    const tags = [
      { id: 'brushes.open', kind: 'status', sourceItemIds: ['old'] },
      { id: 'brushes.closed', kind: 'status', sourceItemIds: ['new'] },
    ]
    const important = [
      { id: 'old', publishedAt: '2026-12-01T10:00:00Z', title: 'a', severity: 'info', updatedAt: '' },
      { id: 'new', publishedAt: '2026-12-02T10:00:00Z', title: 'b', severity: 'warn', updatedAt: '' },
    ]
    assert.deepEqual(liveBrushNews(tags, important), {
      open: false,
      ts: Date.parse('2026-12-02T10:00:00Z'),
    })
    assert.equal(liveBrushNews([], important), null)
  })

  it('maps brush tags to the status badge classes', () => {
    assert.equal(cardTagBadgeClass({ id: 'brushes.open', kind: 'status' }), 'badge badge--open')
    assert.equal(cardTagBadgeClass({ id: 'brushes.closed', kind: 'status' }), 'badge badge--warn')
    assert.equal(
      cardTagBadgeClass({ id: 'restriction.partial', kind: 'warning' }),
      'badge badge--warn',
    )
  })
})

describe('slopes status: newest signal wins, restriction hides open', () => {
  it('is closed without any signal', () => {
    assert.equal(resolveSlopesStatus([], false), 'Склоны закрыты')
  })

  it('shows «Работает по расписанию» for a positive signal', () => {
    assert.equal(
      resolveSlopesStatus([{ open: true, ts: 10 }], false),
      'Работает по расписанию',
    )
  })

  it('hides the open status while a partial restriction is live', () => {
    assert.equal(resolveSlopesStatus([{ open: true, ts: 10 }], true), null)
  })

  it('a newer closed news signal beats an older open scrape flag', () => {
    assert.equal(
      resolveSlopesStatus(
        [
          { open: true, ts: 10 },
          { open: false, ts: 20 },
        ],
        false,
      ),
      'Склоны закрыты',
    )
  })

  it('a newer opening news beats an older closed signal', () => {
    assert.equal(
      resolveSlopesStatus(
        [
          { open: false, ts: 10 },
          { open: true, ts: 20 },
        ],
        false,
      ),
      'Работает по расписанию',
    )
  })
})
