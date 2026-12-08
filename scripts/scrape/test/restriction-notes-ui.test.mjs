/**
 * Resort page «Ограничения»: deterministic excerpts from the linked news item.
 * No LLM and no new card-tags fields — text comes from important.json.
 *
 * Imports the real client helper (Node strips the type-only imports).
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  restrictionExcerpt,
  restrictionNoteRows,
  restrictionNoteText,
} from '../../../src/lib/restriction-notes.ts'

const tag = (id, sourceItemIds, extra = {}) => ({
  id,
  kind: 'warning',
  label: 'Частичное ограничение',
  severity: 'warn',
  sourceItemIds,
  expiresAt: '2026-12-02T20:59:59.999Z',
  ...extra,
})

const closure = (sourceItemIds, extra = {}) => ({
  id: 'closure.until_season',
  kind: 'closure',
  label: 'Закрыто до сезона',
  severity: 'warn',
  sourceItemIds,
  expiresAt: '2026-12-02T20:59:59.999Z',
  ...extra,
})

describe('restriction excerpt', () => {
  it('keeps the first sentence that names a restriction, date or lift', () => {
    assert.equal(
      restrictionExcerpt(
        'Охта-Парк: ограничения',
        'Спасибо за терпение. Кресельный подъёмник №1 закрыт на техническое обслуживание.',
      ),
      'Кресельный подъёмник №1 закрыт на техническое обслуживание.',
    )
  })

  it('skips sentences without a hint and takes the next matching one', () => {
    assert.equal(
      restrictionExcerpt(
        'Красное озеро: UPD',
        'Добрый день, друзья. Завтра открывается учебный склон. Погода в норме.',
      ),
      'Завтра открывается учебный склон.',
    )
  })

  it('drops leftover HTML markup from scraped bodies', () => {
    assert.equal(
      restrictionExcerpt(
        'Лазурные озёра',
        'Погодные условия: склон закрыт <div class="vkit-x" role="button" tabindex="-1">',
      ),
      'Погодные условия: склон закрыт',
    )
  })

  it('falls back to the title when no sentence matches', () => {
    assert.equal(restrictionExcerpt('Заголовок новости', 'Приветствуем вас всех.'), 'Заголовок новости')
    assert.equal(restrictionExcerpt('Заголовок новости', null), 'Заголовок новости')
  })

  it('strips raw URLs and cuts long text at a word boundary near 140 characters', () => {
    const long =
      'Подробности на сайте https://example.com/x/y и в группе, но подъёмник закрыт ' +
      'на весь день из-за ветра и обледенения трассы, просим учитывать это при планировании поездки заранее'
    const out = restrictionExcerpt('Новость', long)
    assert.doesNotMatch(out, /https?:/)
    assert.ok(out.endsWith('…'))
    assert.ok(out.length <= 141, String(out.length))
    const body = out.slice(0, -1)
    assert.ok(!body.endsWith(' '))
    const flat = long.replace(/https?:\/\/\S+/, '').replace(/\s+/g, ' ')
    assert.ok(flat.startsWith(body), 'cut is a prefix of the source')
  })
})

describe('restriction note rows', () => {
  const important = [
    { id: 'lift', resortId: 'okhta-park', title: 'Охта-Парк: ограничения', body: 'Подъёмник закрыт.', severity: 'warn', updatedAt: '2026-12-02T09:00:00Z', sourceUrl: 'https://t.me/x/1' },
    { id: 'closed', resortId: 'okhta-park', title: 'Охта: закрыто до сезона', body: 'Склоны закрыты до сезона.', severity: 'warn', updatedAt: '2026-12-02T09:00:00Z', sourceUrl: 'https://t.me/x/2' },
    { id: 'other', resortId: 'igora', title: 'Игора', body: '', severity: 'info', updatedAt: '2026-12-02T09:00:00Z' },
  ]

  it('lists «Закрыто до сезона» first, then partial restrictions, each with its source item', () => {
    const rows = restrictionNoteRows(
      [tag('restriction.partial', ['lift']), closure(['closed'])],
      important,
      'okhta-park',
    )
    assert.deepEqual(
      rows.map((r) => [r.tag.id, r.item?.id ?? null]),
      [
        ['closure.until_season', 'closed'],
        ['restriction.partial', 'lift'],
      ],
    )
  })

  it('keeps «Закрыто до сезона» without a usable source item (label and link only)', () => {
    const rows = restrictionNoteRows(
      [closure(['gone'], { sourceUrl: 'https://t.me/x/9' })],
      important,
      'okhta-park',
    )
    assert.deepEqual(
      rows.map((r) => [r.tag.id, r.item]),
      [['closure.until_season', null]],
    )
  })

  it('does not take a source item from another resort', () => {
    const rows = restrictionNoteRows([closure(['other'])], important, 'okhta-park')
    assert.deepEqual(rows.map((r) => [r.tag.id, r.item]), [['closure.until_season', null]])
  })

  it('skips a partial restriction whose source is missing (fail-soft)', () => {
    assert.deepEqual(restrictionNoteRows([tag('restriction.partial', ['gone'])], important, 'okhta-park'), [])
    assert.deepEqual(restrictionNoteRows([tag('restriction.partial', undefined)], important, 'okhta-park'), [])
  })

  it('keeps a partial with scrape detail when the source item is gone', () => {
    const rows = restrictionNoteRows(
      [tag('restriction.partial', ['gone'], { detail: 'Открыты только склоны №4 и инструкторский.' })],
      important,
      'okhta-park',
    )
    assert.equal(rows.length, 1)
    assert.equal(rows[0].tag.detail, 'Открыты только склоны №4 и инструкторский.')
    assert.equal(rows[0].item, null)
  })

  it('ignores tags that are neither a closure nor a partial restriction', () => {
    assert.deepEqual(
      restrictionNoteRows(
        [{ id: 'unknown.tag', kind: 'status', label: 'Неизвестный', severity: 'info', sourceItemIds: ['lift'], expiresAt: '2026-12-02T20:59:59.999Z' }],
        important,
        'okhta-park',
      ),
      [],
    )
  })
})

describe('restriction note text', () => {
  it('prefers durable tag.detail over a live important excerpt', () => {
    const item = {
      id: 'lift',
      resortId: 'okhta-park',
      title: 'Охта-Парк: ограничения',
      body: 'Подъёмник закрыт.',
      severity: 'warn',
      updatedAt: '2026-12-02T09:00:00Z',
    }
    assert.equal(
      restrictionNoteText(
        tag('restriction.partial', ['lift'], { detail: 'Работают только склоны №1 и №4.' }),
        item,
      ),
      'Работают только склоны №1 и №4.',
    )
  })

  it('falls back to the important excerpt when detail is absent', () => {
    const item = {
      id: 'lift',
      resortId: 'okhta-park',
      title: 'Охта-Парк: ограничения',
      body: 'Кресельный подъёмник №1 закрыт на обслуживание.',
      severity: 'warn',
      updatedAt: '2026-12-02T09:00:00Z',
    }
    assert.equal(
      restrictionNoteText(tag('restriction.partial', ['lift']), item),
      'Кресельный подъёмник №1 закрыт на обслуживание.',
    )
  })

  it('uses tag.detail alone when the source item is missing', () => {
    assert.equal(
      restrictionNoteText(
        tag('restriction.partial', ['gone'], { detail: 'Открыты центральные склоны.' }),
        null,
      ),
      'Открыты центральные склоны.',
    )
    assert.equal(restrictionNoteText(tag('restriction.partial', ['gone']), null), null)
  })
})
