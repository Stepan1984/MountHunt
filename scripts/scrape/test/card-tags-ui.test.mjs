/**
 * Client card-tag clock: the nearest badge expiry drives a re-render timer,
 * so expired badges disappear without navigation.
 *
 * Imports the real client helper (Node strips the type-only import).
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  cardBadgeSlots,
  cardTagBadgeClass,
  collectSlopeSignals,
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

const ALPINE = 'okhta-park'

function importantItem(id, title, extra = {}) {
  return {
    id,
    resortId: ALPINE,
    title,
    body: '',
    severity: 'info',
    updatedAt: '2026-12-02T06:00:00Z',
    publishedAt: '2026-12-02T06:00:00Z',
    ...extra,
  }
}

describe('slopes status: only the newest signal wins', () => {
  it('has no status without any signal', () => {
    assert.equal(resolveSlopesStatus([]), null)
  })

  it('shows «Работает» for a positive signal', () => {
    assert.equal(resolveSlopesStatus([{ open: true, ts: 10 }]), 'Работает')
  })

  it('a newer closed news signal beats an older open scrape flag', () => {
    assert.equal(
      resolveSlopesStatus([
        { open: true, ts: 10 },
        { open: false, ts: 20 },
      ]),
      'Склоны закрыты',
    )
  })

  it('a newer opening signal beats an older closed news', () => {
    assert.equal(
      resolveSlopesStatus([
        { open: false, ts: 10 },
        { open: true, ts: 20 },
      ]),
      'Работает',
    )
  })
})

describe('slopes signals: scrape false is not a closure', () => {
  it('scrape «closed» without news gives no status', () => {
    const hours = { scrapedAt: '2026-12-02T10:00:00Z', slopesOpen: false }
    assert.deepEqual(collectSlopeSignals(ALPINE, hours, []), [])
    assert.equal(resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, [])), null)
  })

  it('scrape «open» is a signal stamped with scrapedAt', () => {
    const hours = { scrapedAt: '2026-12-02T10:00:00Z', slopesOpen: true }
    assert.deepEqual(collectSlopeSignals(ALPINE, hours, []), [
      { open: true, ts: Date.parse('2026-12-02T10:00:00Z') },
    ])
  })

  it('a live closure news (warn) gives «Склоны закрыты» with its publication time', () => {
    const important = [
      importantItem('closed-news', 'Склоны закрыты', { severity: 'warn' }),
    ]
    const hours = { scrapedAt: '2026-12-02T08:00:00Z', slopesOpen: false }
    assert.equal(resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, important)), 'Склоны закрыты')
  })

  it('closure news newer than a scrape «open» wins; older one loses', () => {
    const closed = importantItem('closed-news', 'Склоны закрыты', {
      severity: 'warn',
      publishedAt: '2026-12-02T12:00:00Z',
    })
    const hours = { scrapedAt: '2026-12-02T10:00:00Z', slopesOpen: true }
    assert.equal(resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, [closed])), 'Склоны закрыты')
    const older = { ...closed, publishedAt: '2026-12-02T09:00:00Z' }
    assert.equal(
      resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, [older])),
      'Работает',
    )
  })

  it('a closure text that also says «открыт» and non-warn news are not closures', () => {
    const important = [
      importantItem('mixed', 'Склоны закрыты, трасса открыта', { severity: 'warn' }),
      importantItem('info-closed', 'Склоны закрыты', { severity: 'info' }),
    ]
    assert.deepEqual(collectSlopeSignals(ALPINE, undefined, important), [])
  })

  it('a managed season-open item is an opening signal at its publication time', () => {
    const important = [
      importantItem('closed-news', 'Склоны закрыты', {
        severity: 'warn',
        publishedAt: '2026-12-01T10:00:00Z',
      }),
      importantItem('okhta-season-open', 'Охта: сезон', {
        publishedAt: '2026-12-02T09:00:00Z',
      }),
    ]
    const hours = { scrapedAt: '2026-12-02T08:00:00Z', slopesOpen: false }
    assert.equal(
      resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, important)),
      'Работает',
    )
  })

  it('zoldol-season-open is an opening signal even when hours.slopesOpen is false', () => {
    const important = [
      importantItem('zoldol-season-open', 'Золотая Долина: открытие сезона', {
        publishedAt: '2026-12-02T00:00:00Z',
      }),
    ]
    const hours = { scrapedAt: '2026-12-02T08:00:00Z', slopesOpen: false }
    assert.equal(
      resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, important)),
      'Работает',
    )
  })

  it('ignores news of other resorts', () => {
    const important = [
      { ...importantItem('closed-news', 'Склоны закрыты', { severity: 'warn' }), resortId: 'snezhny' },
    ]
    assert.deepEqual(collectSlopeSignals(ALPINE, undefined, important), [])
  })
})

describe('card badge slots', () => {
  const OPEN = { label: 'Работает', className: 'badge badge--open' }
  const CLOSED = { label: 'Склоны закрыты', className: 'badge badge--warn' }
  const base = {
    status: OPEN,
    brushesLabel: null,
    partialLabel: null,
    untilSeason: false,
  }

  it('shows nothing without a status, whatever else is known', () => {
    assert.deepEqual(
      cardBadgeSlots({
        ...base,
        status: null,
        brushesLabel: 'Щётки открыты',
        partialLabel: 'Частичное ограничение',
      }),
      [],
    )
  })

  it('keeps the status first and a partial restriction next to it', () => {
    assert.deepEqual(
      cardBadgeSlots({ ...base, partialLabel: 'Частичное ограничение' }),
      [
        { key: 'status', className: 'badge badge--open', label: 'Работает' },
        { key: 'partial', className: 'badge badge--warn', label: 'Частичное ограничение' },
      ],
    )
  })

  it('orders status, brushes, partial', () => {
    assert.deepEqual(
      cardBadgeSlots({
        status: OPEN,
        brushesLabel: 'Щётки закрыты',
        partialLabel: 'Частичное ограничение',
        untilSeason: false,
      }).map((s) => s.key),
      ['status', 'brushes', 'partial'],
    )
  })

  it('has no season date slot: brushes stay next to the status without a partial', () => {
    assert.deepEqual(
      cardBadgeSlots({ ...base, brushesLabel: 'Щётки закрыты' }).map((s) => s.key),
      ['status', 'brushes'],
    )
  })

  it('gives brush badges the open / closed classes', () => {
    const slots = cardBadgeSlots({ ...base, brushesLabel: 'Щётки закрыты' })
    assert.deepEqual(slots[1], { key: 'brushes', className: 'badge badge--warn', label: 'Щётки закрыты' })
    assert.equal(
      cardBadgeSlots({ ...base, brushesLabel: 'Щётки открыты' })[1].className,
      'badge badge--open',
    )
  })

  it('keeps brushes next to «Закрыто до сезона» and hides the partial there', () => {
    assert.deepEqual(
      cardBadgeSlots({
        status: { label: 'Закрыто до сезона', className: 'badge badge--warn' },
        brushesLabel: 'Щётки закрыты',
        partialLabel: 'Частичное ограничение',
        untilSeason: true,
      }).map((s) => s.label),
      ['Закрыто до сезона', 'Щётки закрыты'],
    )
  })

  it('hides partial next to «Склоны закрыты», keeps brushes', () => {
    assert.deepEqual(
      cardBadgeSlots({
        status: CLOSED,
        brushesLabel: 'Щётки закрыты',
        partialLabel: 'Частичное ограничение',
        untilSeason: false,
      }).map((s) => s.label),
      ['Склоны закрыты', 'Щётки закрыты'],
    )
  })
})
