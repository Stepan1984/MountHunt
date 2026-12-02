/**
 * Resort page «Ограничения»: deterministic excerpts from the linked news item.
 * No LLM and no new card-tags fields — text comes from important.json.
 *
 * Imports the real client helper (Node strips the type-only imports).
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { restrictionExcerpt, restrictionNewsItems } from '../../../src/lib/restriction-notes.ts'

const tag = (id, sourceItemIds) => ({
  id,
  kind: 'warning',
  label: 'Частичное ограничение',
  severity: 'warn',
  sourceItemIds,
  expiresAt: '2026-12-02T20:59:59.999Z',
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

describe('restriction news items', () => {
  const important = [
    { id: 'lift', resortId: 'okhta-park', title: 'Охта-Парк: ограничения', body: 'Подъёмник закрыт.', severity: 'warn', updatedAt: '2026-12-02T09:00:00Z', sourceUrl: 'https://t.me/x/1' },
    { id: 'other', resortId: 'igora', title: 'Игора', body: '', severity: 'info', updatedAt: '2026-12-02T09:00:00Z' },
  ]

  it('pairs live restriction tags with their source item for the same resort', () => {
    const rows = restrictionNewsItems(
      [tag('restriction.partial', ['lift']), tag('restriction.partial', ['other'])],
      important,
      'okhta-park',
    )
    assert.deepEqual(
      rows.map((r) => r.item.id),
      ['lift'],
    )
  })

  it('skips tags whose source item is missing (fail-soft)', () => {
    assert.deepEqual(
      restrictionNewsItems([tag('restriction.partial', ['gone'])], important, 'okhta-park'),
      [],
    )
    assert.deepEqual(
      restrictionNewsItems([tag('restriction.partial', undefined)], important, 'okhta-park'),
      [],
    )
  })

  it('ignores non-restriction tags', () => {
    assert.deepEqual(
      restrictionNewsItems([tag('closure.until_season', ['lift'])], important, 'okhta-park'),
      [],
    )
  })
})
