/**
 * Client card-tag clock: the nearest badge expiry drives a re-render timer,
 * so expired badges disappear without navigation.
 *
 * Imports the real client helper (Node strips the type-only import).
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { liveCardTags, nextCardTagExpiryDelayMs } from '../../../src/lib/card-tags.ts'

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
