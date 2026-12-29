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
  mergeFacilityStatusFromImportantItems,
  mergeFacilityStatusWithPrevious,
} from '../lib/facility-status.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const fixtures = join(root, 'fixtures')

function loadFixture(name) {
  return readFileSync(join(fixtures, name), 'utf8')
}

const krasnoeTg1976 = JSON.parse(loadFixture('krasnoe-tg-1976.json'))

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
    assert.match(detail || '', /трасса\s*№\s*1|№\s*1/i)
    // Slope-only summary must not hide the open/closed lift regime.
    assert.match(detail || '', /подъ[её]мник/i)
    assert.equal(status.slopes?.['trail-1'], 'open')
    assert.equal(status.slopes?.['trail-2'], 'open')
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

describe('facility-status mapping (krasnoe-ozero)', () => {
  /** Live TG daily schedule shape (redlakeclub/1927), no open verbs. */
  const KRASNOE_TG_DAILY =
    'График работы горнолыжного курорта «Красное Озеро» на 15 декабря ' +
    'Время работы: с 11:00 до 19:45 ' +
    'Трассы: 🟢 Учебная (№10) 🔵 Основной склон (№4) ' +
    'Подъёмники: 6⃣ Бугельный подъемник №2 8⃣ Ленточный №6 (учебный склон) ' +
    '✅ Основной прокат горнолыжного оборудования ✅ Служба инструкторов ✅ Кафе'

  /** Site grafik summary lines (hours.json), mixed open hours + closed. */
  const KRASNOE_GRAFIK_SUMMARY =
    'Ленточный подъемник №6: 11:00–19:45\n' +
    'Кресельный подъемник №1: Закрыто\n' +
    'Бугельный подъемник №2: 11:00–19:45'

  it('maps emoji TG daily listing → open subset; partial vs full intermap catalog', () => {
    const status = inferResortFacilityStatus('krasnoe-ozero', KRASNOE_TG_DAILY, {
      updatedAt: '2026-12-15T07:30:01Z',
    })
    assert.ok(status)
    assert.equal(status.slopes?.['trail-10'], 'open')
    assert.equal(status.slopes?.['trail-4'], 'open')
    assert.equal(status.lifts?.['tow-2'], 'open')
    assert.equal(status.lifts?.['magic-carpet-6'], 'open')
    assert.ok(isPartialFacilityStatus(status, getResortFacilities('krasnoe-ozero')))
    const detail = facilityStatusDetail(status, getResortFacilities('krasnoe-ozero'))
    assert.match(detail || '', /трасс|№\s*4|учебн|№\s*10/i)
    assert.match(detail || '', /подъ[её]мник\s*№\s*2/i)
    assert.match(detail || '', /ленточн[а-я]*\s+подъ[её]мник\s*№\s*6/i)
  })

  it('maps site grafik summary → open lifts with hours + closed chair; partial', () => {
    const status = inferResortFacilityStatus('krasnoe-ozero', KRASNOE_GRAFIK_SUMMARY, {
      updatedAt: '2026-12-15T14:33:27Z',
    })
    assert.equal(status?.lifts?.['magic-carpet-6'], 'open')
    assert.equal(status?.lifts?.['tow-2'], 'open')
    assert.equal(status?.lifts?.['chair-1'], 'closed')
    assert.ok(isPartialFacilityStatus(status, getResortFacilities('krasnoe-ozero')))
  })

  it('does not treat bare «учебный склон» under carpet №6 as trail-10 open alone', () => {
    const text = 'Работает ленточный №6 (учебный склон). Остальные трассы закрыты.'
    const status = inferResortFacilityStatus('krasnoe-ozero', text, {
      updatedAt: '2026-12-15T12:00:00Z',
    })
    assert.equal(status?.slopes?.['trail-10'], undefined)
    assert.notEqual(status?.slopes?.['trail-10'], 'open')
  })

  /** Live TG daily 28.12 (redlakeclub/1976): Кулуар №1 + lifts №1/№6 only. */
  const KRASNOE_TG_1976_BODY = krasnoeTg1976.body

  /** Live TG daily 26.12 (redlakeclub/1969): same trails, lifts №1/№2/№6. */
  const KRASNOE_TG_1969_BODY =
    'Время работы: с 10:00 до 21:45 Трассы: 🟢 Кулуар (№1) 🟢 Учебная (№10) 🔵 Основной склон (№4) ' +
    'Подъёмники: 6\u20E3 Кресельный подъемник №1 9\u20E3 Бугельный подъемник №2 8\u20E3 Ленточный №6 (учебный склон) ' +
    '✅ Основной прокат горнолыжного оборудования ✅ Служба инструкторов ✅ Кафе'

  it('maps live 28.12 daily: «Кулуар (№1)» → trail-1; no lift №2/№10, no trail-11', () => {
    const status = inferResortFacilityStatus('krasnoe-ozero', KRASNOE_TG_1976_BODY, {
      updatedAt: '2026-12-28T06:03:25Z',
    })
    assert.ok(status)
    assert.equal(status.slopes?.['trail-1'], 'open')
    assert.equal(status.slopes?.['trail-10'], 'open')
    assert.equal(status.slopes?.['trail-4'], 'open')
    assert.equal(status.slopes?.['trail-11'], undefined)
    assert.equal(status.lifts?.['chair-1'], 'open')
    assert.equal(status.lifts?.['magic-carpet-6'], 'open')
    assert.equal(status.lifts?.['tow-2'], undefined)
    assert.equal(status.lifts?.['chair-10'], undefined)
  })

  it('newer daily listing replaces lifts/slopes from an older daily listing', () => {
    const older = {
      id: 'krasnoe-tg-1969',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: График работы курорта на субботу, 26 декабря',
      body: KRASNOE_TG_1969_BODY,
      publishedAt: '2026-12-26T06:00:00Z',
      sourceUrl: 'https://t.me/redlakeclub/1969',
    }
    const pack = mergeFacilityStatusFromImportantItems('krasnoe-ozero', [
      older,
      krasnoeTg1976,
    ])
    assert.ok(pack)
    assert.equal(pack.replaceLifts, true)
    assert.equal(pack.replaceSlopes, true)
    assert.deepEqual(pack.status.lifts, { 'chair-1': 'open', 'magic-carpet-6': 'open' })
    assert.deepEqual(pack.status.slopes, {
      'trail-1': 'open',
      'trail-4': 'open',
      'trail-10': 'open',
    })
  })

  it('short «Трассы: открыт основной склон» after full daily keeps the rest of the inventory', () => {
    const short = {
      id: 'krasnoe-tg-1977',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: открыт основной склон',
      body: 'Трассы: открыт основной склон',
      publishedAt: '2026-12-28T09:30:00Z',
      sourceUrl: 'https://t.me/redlakeclub/1977',
    }
    const pack = mergeFacilityStatusFromImportantItems('krasnoe-ozero', [
      krasnoeTg1976,
      short,
    ])
    assert.ok(pack)
    assert.equal(pack.replaceSlopes, true)
    assert.equal(pack.replaceLifts, true)
    assert.equal(pack.status.slopes?.['trail-1'], 'open')
    assert.equal(pack.status.slopes?.['trail-4'], 'open')
    assert.equal(pack.status.slopes?.['trail-10'], 'open')
    assert.deepEqual(pack.status.lifts, { 'chair-1': 'open', 'magic-carpet-6': 'open' })
  })

  it('stale previousFacilities (lift №2/№10, trail №11) do not leak into the fresh daily tag', () => {
    const fresh = {
      id: 'krasnoe-tg-1976',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: График работы курорта «Красное Озеро» на 28 декабря',
      body: KRASNOE_TG_1976_BODY,
      severity: 'warn',
      publishedAt: '2026-12-28T06:03:25Z',
      sourceUrl: 'https://t.me/redlakeclub/1976',
    }
    const tags = buildResortTags('krasnoe-ozero', [fresh], new Date('2026-12-29T12:00:00+03:00'), {
      previousFacilities: {
        'krasnoe-ozero': {
          slopes: { 'trail-11': 'open' },
          lifts: { 'tow-2': 'open', 'chair-10': 'open' },
        },
      },
    })
    const tag = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.deepEqual(tag.facilities?.lifts, { 'chair-1': 'open', 'magic-carpet-6': 'open' })
    assert.deepEqual(tag.facilities?.slopes, {
      'trail-1': 'open',
      'trail-4': 'open',
      'trail-10': 'open',
    })
    assert.doesNotMatch(tag.detail || '', /трасса\s*№\s*11|подъ[её]мник\s*№\s*2\b|подъ[её]мник\s*№\s*10\b/)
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

  it('Krasnoe emoji TG daily → restriction.partial + open trails/lifts (sticky)', () => {
    const notice = {
      id: 'krasnoe-tg-1927',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: График работы горнолыжного курорта «Красное Озеро» на 15 декабря',
      body:
        'Время работы: с 11:00 до 19:45 Трассы: 🟢 Учебная (№10) 🔵 Основной склон (№4) ' +
        'Подъёмники: 6⃣ Бугельный подъемник №2 8⃣ Ленточный №6 (учебный склон) ' +
        '✅ Основной прокат горнолыжного оборудования ✅ Служба инструкторов ✅ Кафе',
      severity: 'warn',
      publishedAt: '2026-12-15T07:30:01Z',
      sourceUrl: 'https://t.me/redlakeclub/1927',
    }
    assert.deepEqual(classifyItem(notice, 'krasnoe-ozero'), ['restriction.partial'])
    const live = buildResortTags(
      'krasnoe-ozero',
      [notice],
      new Date('2026-12-15T18:00:00+03:00'),
    )
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.equal(tag.facilities?.slopes?.['trail-10'], 'open')
    assert.equal(tag.facilities?.slopes?.['trail-4'], 'open')
    assert.equal(tag.facilities?.lifts?.['tow-2'], 'open')
    assert.equal(tag.facilities?.lifts?.['magic-carpet-6'], 'open')
    assert.match(tag.detail || '', /трасс|№\s*4|учебн|№\s*10/i)
    assert.match(tag.detail || '', /подъ[её]мник\s*№\s*2/i)
    assert.match(tag.detail || '', /ленточн[а-я]*\s+подъ[её]мник\s*№\s*6/i)
    const later = buildResortTags(
      'krasnoe-ozero',
      [notice],
      new Date('2026-12-25T12:00:00+03:00'),
    )
    assert.ok(later.find((t) => t.id === 'restriction.partial'), 'flag partial stays sticky')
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

describe('facility-driven restriction.partial (FACILITY_CATALOG)', () => {
  const KRASNOE_TG_ITEM = {
    id: 'krasnoe-tg-1927',
    resortId: 'krasnoe-ozero',
    title: 'Красное озеро: график на 15 декабря',
    body:
      'Время работы: с 11:00 до 19:45 Трассы: 🟢 Учебная (№10) 🔵 Основной склон (№4) ' +
      'Подъёмники: 6⃣ Бугельный подъемник №2 8⃣ Ленточный №6 (учебный склон)',
    publishedAt: '2026-12-15T07:30:01Z',
    sourceUrl: 'https://t.me/redlakeclub/1927',
  }

  const IGORA_MANAGED = {
    id: 'igora-slopes-partial',
    resortId: 'igora',
    title: 'Игора: частичная работа склонов',
    body: 'Открыты склоны №2, №4 и инструкторский.',
    publishedAt: '2026-12-16T02:44:26Z',
    sourceUrl: 'https://igora.ru/slopes/',
  }

  it('mergeFacilityStatusFromImportantItems reads open subset from TG listing', () => {
    const pack = mergeFacilityStatusFromImportantItems('krasnoe-ozero', [KRASNOE_TG_ITEM])
    assert.ok(pack)
    assert.equal(pack.status.slopes?.['trail-4'], 'open')
    assert.deepEqual(pack.sourceItemIds, ['krasnoe-tg-1927'])
  })

  it('buildResortTags keeps Krasnoe partial past dated-news TTL via facility flags', () => {
    const weather = {
      id: 'krasnoe-weather-old',
      resortId: 'krasnoe-ozero',
      title: 'погодные условия',
      body: 'Завтра возможны ограничения по погодным условиям на склоне с 10:00 до 18:00',
      publishedAt: '2026-11-27T12:00:00Z',
    }
    const tags = buildResortTags(
      'krasnoe-ozero',
      [weather, KRASNOE_TG_ITEM],
      new Date('2026-12-22T12:00:00+03:00'),
    )
    const partial = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(partial)
    assert.equal(partial.expiresAt, endOfMskDay('9999-12-31'))
    assert.equal(partial.facilities?.slopes?.['trail-4'], 'open')
    assert.match(partial.detail || '', /трасс|№\s*10|ленточн/i)
  })

  it('retains partial from previousFacilities when hourly drops news tags', () => {
    const prevFac = {
      slopes: { 'trail-4': 'open', 'trail-10': 'open' },
      lifts: { 'tow-2': 'open', 'magic-carpet-6': 'open' },
    }
    const tags = buildResortTags('krasnoe-ozero', [], new Date('2026-12-22T12:00:00+03:00'), {
      previousFacilities: { 'krasnoe-ozero': prevFac },
    })
    assert.ok(tags.find((t) => t.id === 'restriction.partial'))
  })

  it('mergeFacilityStatusWithPrevious keeps flags not mentioned in latest post', () => {
    const newer = {
      title: 'Игора',
      body: 'Открыт склон №4.',
      publishedAt: '2026-12-17T10:00:00Z',
    }
    const pack = mergeFacilityStatusFromImportantItems('igora', [newer])
    const merged = mergeFacilityStatusWithPrevious('igora', pack?.status ?? null, {
      slopes: { 'slope-2': 'open', 'slope-4': 'open', 'slope-1': 'open' },
    })
    assert.equal(merged?.slopes?.['slope-4'], 'open')
    assert.equal(merged?.slopes?.['slope-2'], 'open')
  })

  it('Igora managed slopes partial maps to facility-driven tag with detail', () => {
    const tags = buildResortTags(
      'igora',
      [IGORA_MANAGED],
      new Date('2026-12-16T12:00:00+03:00'),
    )
    const partial = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(partial)
    assert.match(partial.detail || '', /склон\s*№\s*2|№\s*4|инструкторск/i)
    assert.equal(partial.facilities?.slopes?.['slope-4'], 'open')
  })

  it('Tuutari lifts partial stays on facility flags after post publication day', () => {
    const notice = {
      id: 'tuutari-lifts-partial',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: частичная работа подъёмников',
      body:
        'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон. ' +
        'Подъёмники №3 и №4 будут включаться по мере наполняемости подъёмников №1 и №2.',
      severity: 'warn',
      publishedAt: '2026-12-05T10:00:00Z',
      sourceUrl: 'https://www.2-park.ru/prices/lift/',
    }
    const tags = buildResortTags(
      'tuutari-park',
      [notice],
      new Date('2026-12-20T12:00:00+03:00'),
    )
    const partial = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(partial)
    assert.equal(partial.expiresAt, endOfMskDay('9999-12-31'))
    assert.equal(partial.facilities?.lifts?.['tow-3'], 'closed')
    assert.match(partial.detail || '', /подъ[её]мник/i)
  })

  it('Okhta: previousFacilities keep partial when important is empty', () => {
    const prevFac = {
      slopes: { 'trail-1': 'open', 'trail-2': 'open' },
      lifts: { 'lift-chair-23': 'open', 'lift-chair-4': 'closed' },
    }
    const tags = buildResortTags('okhta-park', [], new Date('2026-12-20T12:00:00+03:00'), {
      previousFacilities: { 'okhta-park': prevFac },
    })
    const partial = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(partial)
    assert.equal(partial.facilities?.slopes?.['trail-1'], 'open')
    assert.equal(partial.facilities?.lifts?.['lift-chair-4'], 'closed')
  })

  it('Zolotaya: facility flags yield partial, not full-catalog open only', () => {
    const notice = {
      id: 'zoldol-test-partial',
      resortId: 'zolotaya-dolina',
      title: 'Золотая Долина',
      body: 'Открыты склоны: 2, учебный. Работают подъёмники: 2. Сноуборд парк: закрыт.',
      severity: 'warn',
      publishedAt: '2026-12-15T10:00:00Z',
    }
    const tags = buildResortTags(
      'zolotaya-dolina',
      [notice],
      new Date('2026-12-20T12:00:00+03:00'),
    )
    assert.ok(tags.find((t) => t.id === 'restriction.partial'))
  })
})
