/**
 * Facility flags from news/site copy → ResortFacilityStatus → restriction.partial.
 * Offline fixtures only (TDD for MH-452).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  buildCardTagsDocument,
  buildResortTags,
  classifyItem,
  endOfMskDay,
} from '../lib/card-tags.mjs'
import { getResortFacilities } from '../lib/facility-catalog.mjs'
import {
  facilityStatusDetail,
  inferResortFacilityStatus,
  isPartialFacilityStatus,
} from '../lib/facility-status.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const fixtures = join(root, 'fixtures')

function loadFixture(name) {
  return readFileSync(join(fixtures, name), 'utf8')
}

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

describe('facility-status mapping (igora)', () => {
  it('maps «склон №4 и инструкторский» → open flags; partial when not all open', () => {
    const text = '4 декабря в 18:00 открываем склоны №4 и инструкторский.'
    const status = inferResortFacilityStatus('igora', text, {
      updatedAt: '2026-12-06T08:00:00Z',
    })
    assert.ok(status)
    assert.equal(status.resortId, 'igora')
    assert.equal(status.slopes?.['slope-4'], 'open')
    assert.equal(status.slopes?.['slope-1'], 'open')
    assert.ok(isPartialFacilityStatus(status, getResortFacilities('igora')))
    assert.equal(
      facilityStatusDetail(status, getResortFacilities('igora')),
      'работают только склон №4 и инструкторский',
    )
  })

  it('maps Igora /slopes/ fixture hero copy to the same flags', () => {
    const text = stripHtml(loadFixture('igora-slopes.html'))
    const status = inferResortFacilityStatus('igora', text, {
      updatedAt: '2026-12-04T00:00:00Z',
    })
    assert.equal(status?.slopes?.['slope-4'], 'open')
    assert.equal(status?.slopes?.['slope-1'], 'open')
    assert.ok(isPartialFacilityStatus(status, getResortFacilities('igora')))
  })

  it('weekly schedule naming instructor + склон №4 + 4-кресельный → open subset', () => {
    const text =
      'СКЛОНЫ И ПОДЪЁМНИКИ Инструкторский склон, склон № 4 и 4-кресельный подъёмник Пн–Пт: 11:00–22:00'
    const status = inferResortFacilityStatus('igora', text, {
      updatedAt: '2026-12-07T17:04:19Z',
    })
    assert.equal(status?.slopes?.['slope-4'], 'open')
    assert.equal(status?.slopes?.['slope-1'], 'open')
    assert.equal(status?.lifts?.['chair-4'], 'open')
    // Full Igora catalog: only a subset open → flags alone are partial.
    assert.ok(isPartialFacilityStatus(status, getResortFacilities('igora')))
    assert.equal(
      facilityStatusDetail(status, getResortFacilities('igora')),
      'работают только склон №4 и инструкторский',
    )
  })

  it('does not force-open склон №4 when it is locally closed', () => {
    const text = 'Открыт инструкторский склон. Склон №4 закрыт.'
    const status = inferResortFacilityStatus('igora', text, {
      updatedAt: '2026-12-12T00:00:00Z',
    })
    assert.equal(status?.slopes?.['slope-1'], 'open')
    assert.equal(status?.slopes?.['slope-4'], 'closed')
  })

  it('maps «Открыты склоны №2, №4 и инструкторский» → №2 + №4 + instructor', () => {
    const text = 'Открыты склоны №2, №4 и инструкторский.'
    const status = inferResortFacilityStatus('igora', text, {
      updatedAt: '2026-12-15T02:59:18Z',
    })
    assert.equal(status?.slopes?.['slope-1'], 'open')
    assert.equal(status?.slopes?.['slope-2'], 'open')
    assert.equal(status?.slopes?.['slope-4'], 'open')
    assert.ok(isPartialFacilityStatus(status, getResortFacilities('igora')))
    assert.match(
      facilityStatusDetail(status, getResortFacilities('igora')) || '',
      /склон №2/i,
    )
    assert.match(
      facilityStatusDetail(status, getResortFacilities('igora')) || '',
      /склон №4/i,
    )
    assert.match(
      facilityStatusDetail(status, getResortFacilities('igora')) || '',
      /инструкторск/i,
    )
  })
})

describe('facility-status mapping (tuutari-park)', () => {
  it('maps weekday training open and lifts №3/№4 demand → partial flags', () => {
    const text = stripHtml(loadFixture('tuutari-lift-partial.html'))
    const status = inferResortFacilityStatus('tuutari-park', text, {
      updatedAt: '2026-12-05T10:00:00Z',
    })
    assert.ok(status)
    assert.equal(status.slopes?.training, 'open')
    assert.equal(status.lifts?.['tow-1'], 'open')
    assert.equal(status.lifts?.['tow-2'], 'open')
    // Demand-based lifts are not open yet.
    assert.ok(
      status.lifts?.['tow-3'] === 'closed' || status.lifts?.['tow-3'] === 'unknown',
    )
    assert.ok(
      status.lifts?.['tow-4'] === 'closed' || status.lifts?.['tow-4'] === 'unknown',
    )
    assert.ok(isPartialFacilityStatus(status, getResortFacilities('tuutari-park')))
    const detail = facilityStatusDetail(status, getResortFacilities('tuutari-park'))
    assert.match(detail || '', /учебн/i)
    // Slope-only summary must not hide the open/closed lift regime.
    assert.match(detail || '', /подъ[её]мник/i)
  })

  it('maps «открыт учебный склон» (+ central wait wording) → training open; partial vs full legend', () => {
    const text =
      'Сейчас в Парке открыт учебный склон и работает инструкторская служба. Для открытия центрального склона требуется чуть больше времени.'
    const status = inferResortFacilityStatus('tuutari-park', text, {
      updatedAt: '2026-12-08T12:00:00Z',
    })
    assert.equal(status?.slopes?.training, 'open')
    // Legend has no «центральный» entity — do not invent it.
    assert.equal(status?.slopes?.central, undefined)
    assert.ok(isPartialFacilityStatus(status, getResortFacilities('tuutari-park')))
    assert.match(
      facilityStatusDetail(status, getResortFacilities('tuutari-park')) || '',
      /учебн/i,
    )
  })

  it('does not treat «для открытия учебного» as training open', () => {
    const text =
      'Открыты центральные подъёмники №1 и №2. Для открытия учебного склона требуется чуть больше времени.'
    const status = inferResortFacilityStatus('tuutari-park', text, {
      updatedAt: '2026-12-12T00:00:00Z',
    })
    assert.equal(status?.lifts?.['tow-1'], 'open')
    assert.equal(status?.lifts?.['tow-2'], 'open')
    assert.equal(status?.slopes?.training, 'closed')
  })
})

describe('facility-status mapping (okhta-park)', () => {
  it('maps «первый и второй склоны» → trail-1/trail-2 open; partial vs full trail table', () => {
    const text = stripHtml(loadFixture('okhta-trails-partial.html'))
    const status = inferResortFacilityStatus('okhta-park', text, {
      updatedAt: '2026-11-28T10:00:00Z',
    })
    assert.equal(status?.slopes?.['trail-1'], 'open')
    assert.equal(status?.slopes?.['trail-2'], 'open')
    // Full map catalog: only a subset open → flags alone are partial.
    assert.equal(isPartialFacilityStatus(status, getResortFacilities('okhta-park')), true)
    assert.match(
      facilityStatusDetail(status, getResortFacilities('okhta-park')) || '',
      /трасс[аы]\s*1|перв/i,
    )
  })

  it('does not force-open first+second when they are closed', () => {
    const text = 'Первый и второй склоны закрыты до субботы.'
    const status = inferResortFacilityStatus('okhta-park', text, {
      updatedAt: '2026-12-12T00:00:00Z',
    })
    assert.equal(status?.slopes?.['trail-1'], 'closed')
    assert.equal(status?.slopes?.['trail-2'], 'closed')
  })
})

describe('facility-status guards', () => {
  it('empty catalog resorts skip (no status / not partial)', () => {
    const status = inferResortFacilityStatus('severny-sklon', 'открыт учебный склон', {
      updatedAt: '2026-12-01T00:00:00Z',
    })
    assert.equal(status, null)
    assert.equal(isPartialFacilityStatus(null, getResortFacilities('severny-sklon')), false)
    assert.equal(facilityStatusDetail(null, getResortFacilities('severny-sklon')), null)
  })

  it('all-open status is not partial; all-closed is not partial', () => {
    const catalog = getResortFacilities('lazurnye-ozera')
    assert.equal(
      isPartialFacilityStatus(
        {
          resortId: 'lazurnye-ozera',
          slopes: { kids: 'open', main: 'open', snowpark: 'open' },
          lifts: { 'tow-kids': 'open', 'tow-main': 'open' },
        },
        catalog,
      ),
      false,
    )
    assert.equal(
      isPartialFacilityStatus(
        {
          resortId: 'lazurnye-ozera',
          slopes: { kids: 'closed', main: 'closed', snowpark: 'closed' },
          lifts: { 'tow-kids': 'closed', 'tow-main': 'closed' },
        },
        catalog,
      ),
      false,
    )
  })
})

describe('facility-status → card-tags wiring', () => {
  it('Igora flags produce restriction.partial + facility detail (sticky)', () => {
    const notice = {
      id: 'igora-slopes-partial',
      resortId: 'igora',
      title: 'Игора: открытие склонов',
      body: '4 декабря в 18:00 открываем склоны №4 и инструкторский.',
      severity: 'warn',
      publishedAt: '2026-12-06T08:00:00Z',
      sourceUrl: 'https://igora.ru/slopes/',
    }
    assert.deepEqual(classifyItem(notice, 'igora'), ['restriction.partial'])
    const live = buildResortTags('igora', [notice], new Date('2026-12-06T12:00:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.equal(tag.detail, 'работают только склон №4 и инструкторский')
    assert.equal(tag.facilities?.slopes?.['slope-4'], 'open')
    assert.equal(tag.facilities?.slopes?.['slope-1'], 'open')
  })

  it('Tuutari training-only flags keep partial even without PARTIAL_RE-style filler', () => {
    // Catalog-driven: «открыт учебный» + «центральный … требуется» → flags → partial.
    const notice = {
      id: 'tuutari-tg-882',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: ЗИМА В ТУУТАРИ НАБИРАЕТ ОБОРОТЫ!',
      body:
        'Сейчас в Парке открыт учебный склон и работает инструкторская служба. Для открытия центрального склона требуется чуть больше времени, но мы делаем всё возможное.',
      severity: 'info',
      publishedAt: '2026-12-08T09:00:00Z',
    }
    const live = buildResortTags(
      'tuutari-park',
      [notice],
      new Date('2026-12-08T15:00:00+03:00'),
    )
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.facilities?.slopes?.training, 'open')
    assert.equal(tag.facilities?.slopes?.central, undefined)
    assert.match(tag.detail || '', /учебн/i)
  })

  it('until_season still drops partial even when facility flags look partial', () => {
    const items = [
      {
        id: 'igora-until',
        resortId: 'igora',
        title: 'Игора: сезон закрыт',
        body: 'Склоны закрыты до сезона.',
        severity: 'warn',
        publishedAt: '2026-04-01T10:00:00Z',
      },
      {
        id: 'igora-slopes-partial',
        resortId: 'igora',
        title: 'Игора: открытие склонов',
        body: 'Открыты склоны №4 и инструкторский.',
        severity: 'warn',
        publishedAt: '2026-04-01T09:00:00Z',
      },
    ]
    const tags = buildResortTags('igora', items, new Date('2026-04-01T15:00:00+03:00'))
    assert.ok(tags.some((t) => t.id === 'closure.until_season'))
    assert.equal(
      tags.find((t) => t.id === 'restriction.partial'),
      undefined,
    )
  })

  it('buildCardTagsDocument stores per-resort facilities for nonempty catalogs', () => {
    const important = [
      {
        id: 'igora-slopes-partial',
        resortId: 'igora',
        title: 'Игора: открытие склонов',
        body: 'Открыты склоны №4 и инструкторский.',
        severity: 'warn',
        publishedAt: '2026-12-11T00:00:00Z',
        sourceUrl: 'https://igora.ru/slopes/',
      },
      {
        id: 'tuutari-lifts-partial',
        resortId: 'tuutari-park',
        title: 'Туутари-парк: частичная работа подъёмников',
        body:
          'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон. Подъёмники №3 и №4 будут включаться по мере наполняемости.',
        severity: 'warn',
        publishedAt: '2026-12-05T10:00:00Z',
      },
    ]
    const resorts = [
      { id: 'igora', status: 'active' },
      { id: 'tuutari-park', status: 'active' },
      { id: 'snezhny', status: 'active' },
    ]
    const doc = buildCardTagsDocument({
      important,
      resorts,
      now: new Date('2026-12-11T12:00:00+03:00'),
    })
    assert.equal(doc.facilities?.igora?.slopes?.['slope-4'], 'open')
    assert.equal(doc.facilities?.igora?.slopes?.['slope-1'], 'open')
    assert.equal(doc.facilities?.['tuutari-park']?.slopes?.training, 'open')
    assert.equal(doc.facilities?.snezhny, undefined)
    // UI must still get essence via tag.detail — not a full lifts/slopes list.
    const igoraPartial = doc.resorts.igora.find((t) => t.id === 'restriction.partial')
    assert.equal(igoraPartial?.detail, 'работают только склон №4 и инструкторский')
    assert.ok(!JSON.stringify(igoraPartial?.detail || '').includes('Горнолыжная трасса'))
  })
})
