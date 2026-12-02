/**
 * Card badges from «Важное»: closed taxonomy, rules only, MSK end-of-day expiry.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import {
  buildCardTagsDocument,
  buildResortTags,
  CARD_TAGS_MAX_PER_RESORT,
  classifyItem,
  endOfMskDay,
  parseEventYmd,
} from '../lib/card-tags.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const news = JSON.parse(readFileSync(join(root, 'fixtures/card-tags-news.json'), 'utf8'))

const resorts = [
  { id: 'krasnoe-ozero', status: 'active' },
  { id: 'zolotaya-dolina', status: 'active' },
  { id: 'okhta-park', status: 'active' },
  { id: 'snezhny', status: 'active' },
  { id: 'puhtolova-gora', status: 'active' },
  { id: 'igora', status: 'active' },
  { id: 'lazurnye-ozera', status: 'active' },
  { id: 'yukki', status: 'active' },
  { id: 'orekhovo', status: 'unclear' },
]

/** @param {string} id */
function item(id) {
  const found = news.find((n) => n.id === id)
  assert.ok(found, `fixture ${id}`)
  return found
}

describe('card-tags rules', () => {
  it('classifies closure, warnings and events from news text', () => {
    assert.deepEqual(classifyItem(item('krasnoe-closed'), 'krasnoe-ozero'), [
      'closure.until_season',
    ])
    assert.ok(
      classifyItem(item('krasnoe-weather'), 'krasnoe-ozero').includes('warning.weather'),
    )
    assert.ok(
      classifyItem(item('krasnoe-weather'), 'krasnoe-ozero').includes('warning.partial'),
    )
    assert.deepEqual(classifyItem(item('okhta-lift'), 'okhta-park'), ['warning.lift'])
    assert.deepEqual(classifyItem(item('festival-range'), 'puhtolova-gora'), [
      'event.festival',
    ])
    assert.deepEqual(classifyItem(item('competition-ski'), 'snezhny'), [
      'event.competition',
    ])
  })

  it('ignores giveaways, non-ski contests and season announcements', () => {
    assert.deepEqual(classifyItem(item('contest-guard'), 'krasnoe-ozero'), [])
    assert.deepEqual(classifyItem(item('yukki-dictation'), 'yukki'), [])
    assert.deepEqual(classifyItem(item('igora-season'), 'igora'), [])
  })

  it('never emits season tags (season badge is rendered separately)', () => {
    const doc = buildCardTagsDocument({
      important: news,
      resorts,
      now: new Date('2026-12-02T10:00:00+03:00'),
    })
    const ids = Object.values(doc.resorts).flatMap((tags) => tags.map((t) => t.id))
    assert.ok(ids.length > 0)
    assert.ok(ids.every((id) => !id.startsWith('season.')))
  })
})

describe('card-tags expiry', () => {
  it('parses a single date, a range and a dotted date (MSK year)', () => {
    assert.equal(parseEventYmd('12 декабря — зимний праздник', '2026-11-26T07:53:02Z'), '2026-12-12')
    assert.equal(parseEventYmd('с 3 по 14 августа', '2026-12-01T10:00:00Z'), '2026-08-14')
    assert.equal(parseEventYmd('с 30 ноября по 6 декабря', '2026-11-29T10:00:00Z'), '2026-12-06')
    assert.equal(parseEventYmd('27.11.2026 стартует сезон', '2026-11-01T10:00:00Z'), '2026-11-27')
  })

  it('rolls a January date to the next year when published in December', () => {
    assert.equal(parseEventYmd('5 января — праздник', '2026-12-20T10:00:00Z'), '2027-01-05')
  })

  it('does not mistake clock times for dates', () => {
    assert.equal(parseEventYmd('10.00 - 19.45', '2026-12-01T10:00:00Z'), null)
    assert.equal(parseEventYmd('12.12-19.45', '2026-12-01T10:00:00Z'), null)
    assert.equal(parseEventYmd('работаем с 12.12 до 19.45', '2026-12-01T10:00:00Z'), null)
  })

  it('prefers a named event date over a clock range', () => {
    assert.equal(
      parseEventYmd('Фестиваль 4 декабря. Работаем 12.12-19.45', '2026-12-01T10:00:00Z'),
      '2026-12-04',
    )
    assert.equal(
      parseEventYmd('4 декабря фестиваль, с 12.12 до 19.45', '2026-12-01T10:00:00Z'),
      '2026-12-04',
    )
  })

  it('takes the end of a dotted date range', () => {
    assert.equal(parseEventYmd('1.12-3.12', '2026-11-20T10:00:00Z'), '2026-12-03')
    assert.equal(parseEventYmd('01.12–03.12', '2026-11-20T10:00:00Z'), '2026-12-03')
    assert.equal(parseEventYmd('28.11-30.11', '2026-11-20T10:00:00Z'), '2026-11-30')
    assert.equal(parseEventYmd('28.11-1.12', '2026-11-20T10:00:00Z'), '2026-12-01')
    assert.equal(parseEventYmd('5.12.2026-7.12.2026', '2026-11-20T10:00:00Z'), '2026-12-07')
    assert.equal(parseEventYmd('30.12–06.01', '2026-12-20T10:00:00Z'), '2027-01-06')
    assert.equal(parseEventYmd('с 30.12 до 6.01', '2026-12-20T10:00:00Z'), '2027-01-06')
    assert.equal(parseEventYmd('с 30 декабря до 2 января', '2026-12-20T10:00:00Z'), '2027-01-02')
  })

  it('expires a tag at the end of the event day in Moscow time', () => {
    assert.equal(endOfMskDay('2026-12-12'), '2026-12-12T20:59:59.999Z')
    const live = buildResortTags('zolotaya-dolina', news, new Date('2026-12-12T23:59:00+03:00'))
    assert.ok(live.some((t) => t.id === 'event.holiday'))
    const gone = buildResortTags('zolotaya-dolina', news, new Date('2026-12-13T00:00:00+03:00'))
    assert.deepEqual(gone, [])
  })

  it('expires a warning at the end of its publication day in Moscow time', () => {
    const live = buildResortTags('krasnoe-ozero', [item('krasnoe-weather')], new Date('2026-11-27T22:00:00+03:00'))
    assert.ok(live.length > 0)
    const gone = buildResortTags('krasnoe-ozero', [item('krasnoe-weather')], new Date('2026-11-28T00:00:00+03:00'))
    assert.deepEqual(gone, [])
  })

  it('skips undated warnings (scrape stamp is not a publication date)', () => {
    assert.deepEqual(
      buildResortTags(
        'lazurnye-ozera',
        [item('undated-warning')],
        new Date('2026-12-01T12:00:00+03:00'),
      ),
      [],
    )
  })
})

describe('card-tags merge', () => {
  it('drops an earlier warning once a newer opening post is live', () => {
    const base = {
      resortId: 'okhta-park',
      updatedAt: '2026-12-02T06:00:00Z',
      publishedAt: '2026-12-02T06:00:00Z',
    }
    const closed = { ...base, id: 'closed', title: 'Склоны закрыты', body: 'Погодные условия.' }
    const open = {
      ...base,
      id: 'open',
      title: 'Второй склон открыт',
      body: 'Работаем.',
      publishedAt: '2026-12-02T07:00:00Z',
    }

    const before = buildResortTags('okhta-park', [closed], new Date('2026-12-02T09:00:00Z'))
    assert.ok(before.some((t) => t.id === 'warning.weather'))

    const after = buildResortTags('okhta-park', [closed, open], new Date('2026-12-02T09:00:00Z'))
    assert.deepEqual(after, [])

    const early = buildResortTags('okhta-park', [closed, open], new Date('2026-12-02T06:30:00Z'))
    assert.ok(early.some((t) => t.id === 'warning.weather'))
  })

  it('keeps only «Закрыто до сезона» when that state is present', () => {
    const tags = buildResortTags(
      'krasnoe-ozero',
      [item('krasnoe-closed')],
      new Date('2026-12-01T12:00:00+03:00'),
    )
    assert.deepEqual(
      tags.map((t) => t.id),
      ['closure.until_season'],
    )
  })

  it('caps badges by priority and keeps the card compact', () => {
    const multi = {
      id: 'multi',
      resortId: 'okhta-park',
      title: 'Склоны закрыты',
      body: 'Погодные условия: учебный склон закрыт, кресельный подъёмник №2 закрыт.',
      severity: 'warn',
      updatedAt: '2026-12-02T06:00:00Z',
      publishedAt: '2026-12-02T06:00:00Z',
    }
    const tags = buildResortTags('okhta-park', [multi], new Date('2026-12-02T09:00:00Z'))
    assert.equal(tags.length, CARD_TAGS_MAX_PER_RESORT)
    assert.deepEqual(
      tags.map((t) => t.id),
      ['closure.slopes', 'warning.weather'],
    )
  })
})

describe('card-tags safety', () => {
  it('does not turn a past-event report into a future badge', () => {
    const report = {
      id: 'past-competition',
      resortId: 'snezhny',
      title: 'Итоги сезона',
      body: '20 мая прошёл чемпионат по слалому на склоне.',
      severity: 'info',
      updatedAt: '2026-12-01T10:00:00Z',
      publishedAt: '2026-12-01T10:00:00Z',
    }
    assert.deepEqual(
      buildResortTags('snezhny', [report], new Date('2026-12-02T10:00:00Z')),
      [],
    )
  })

  it('only tags resorts explicitly marked active', () => {
    const important = [
      {
        id: 'unclear-closed',
        resortId: 'orekhovo',
        title: 'Склоны закрыты до сезона',
        severity: 'warn',
        updatedAt: '2026-12-02T06:00:00Z',
        publishedAt: '2026-12-02T06:00:00Z',
      },
    ]
    const now = new Date('2026-12-02T10:00:00Z')
    assert.deepEqual(buildCardTagsDocument({ important, now }).resorts, {})
    assert.deepEqual(
      buildCardTagsDocument({
        important,
        resorts: [{ id: 'orekhovo', status: 'unclear' }],
        now,
      }).resorts,
      {},
    )
  })

  it('is idempotent when the visible tags do not change', () => {
    const now = new Date('2026-12-02T10:00:00+03:00')
    const later = new Date('2026-12-02T11:00:00+03:00')
    const first = buildCardTagsDocument({ important: news, resorts, now })
    const second = buildCardTagsDocument({ important: news, resorts, now: later })
    assert.deepEqual(second.resorts, first.resorts)
    assert.equal(second.mode, first.mode)
  })
})

describe('card-tags document', () => {
  const now = new Date('2026-12-02T10:00:00+03:00')

  it('builds rules-mode tags for active resorts with live signals', () => {
    const doc = buildCardTagsDocument({ important: news, resorts, now })
    assert.equal(doc.mode, 'rules')
    assert.equal(doc.updatedAt, now.toISOString())
    assert.ok(doc.resorts['zolotaya-dolina'].some((t) => t.id === 'event.holiday'))
    assert.ok(doc.resorts['okhta-park'].some((t) => t.id === 'warning.lift'))
    assert.ok(doc.resorts['snezhny'].some((t) => t.id === 'event.competition'))
    assert.equal(doc.resorts['krasnoe-ozero'], undefined)
    assert.equal(doc.resorts['orekhovo'], undefined)
  })

  it('writes source ids, urls and nullable event dates', () => {
    const doc = buildCardTagsDocument({ important: news, resorts, now })
    const holiday = doc.resorts['zolotaya-dolina'].find((t) => t.id === 'event.holiday')
    assert.deepEqual(holiday.sourceItemIds, ['zolotaya-holiday'])
    assert.equal(holiday.eventDate, '2026-12-12')
    assert.equal(holiday.expiresAt, '2026-12-12T20:59:59.999Z')

    const lift = doc.resorts['okhta-park'].find((t) => t.id === 'warning.lift')
    assert.equal(lift.eventDate, undefined)
    assert.equal(lift.expiresAt, '2026-12-02T20:59:59.999Z')
  })
})
