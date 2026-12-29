/**
 * Igora weekly TG inventory (offline fixture = igora-tg-5179 body snapshot).
 * Bare list «склоны № 2, 4, 5» must read as slopes 2+4+5, and a dated
 * weekly schedule (no «Пн–Пт» shorthand) must replace stale previous flags
 * — same replacement pattern as Okhta slopes / Zoldol lifts widgets.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildResortTags,
  partialRestrictionDetail,
} from '../lib/card-tags.mjs'
import { getResortFacilities } from '../lib/facility-catalog.mjs'
import {
  facilityStatusDetail,
  igoraListedSlopeIds,
  inferResortFacilityStatus,
  mergeFacilityStatusFromImportantItems,
} from '../lib/facility-status.mjs'

const TG5179 = {
  id: 'igora-tg-5179',
  resortId: 'igora',
  title: 'Режим работы курорта «Игора» с 28 декабря по 3 января',
  body:
    '🔴 СКЛОНЫ И ПОДЪЁМНИКИ Инструкторский склон, склоны № 2, 4, 5 ' +
    '28-30 декабря: 11:00-22:00 31 декабря: 10:00-20:00 1-3 января: 10:00-23:00 ' +
    '4-кресельный подъемник 28 декабря: 15:00-22:00 29-30 декабря: 11:00-22:00 ' +
    '31 декабря: 10:00-20:00 1-3 января: 10:00-23:00 ' +
    'Бугель-швабра 28-29 декабря: 11:00-21:00 30 декабря: 11:00-22:00 ' +
    '31 декабря: 10:00-20:00 1-3 января: 10:00-23:00 ' +
    'Посадка на подъемники заканчивается за 15 мин…',
  publishedAt: '2026-12-28T13:04:50Z',
  sourceUrl: 'https://t.me/igora_kurort/5179',
}

describe('igora weekly tg5179 recognition', () => {
  it('bare «№ 2, 4, 5» → slopes 2,4,5 + instructor; lifts chair-4 + швабра only', () => {
    const status = inferResortFacilityStatus('igora', `${TG5179.title} ${TG5179.body}`, {
      updatedAt: TG5179.publishedAt,
    })
    assert.ok(status)
    assert.deepEqual(Object.keys(status.slopes || {}).sort(), [
      'slope-1',
      'slope-2',
      'slope-4',
      'slope-5',
    ])
    assert.equal(status.slopes?.['slope-3'], undefined)
    assert.deepEqual(Object.keys(status.lifts || {}).sort(), ['chair-4', 'tow-mop'])
    assert.equal(status.lifts?.['tow-platter'], undefined)
    assert.equal(
      facilityStatusDetail(status, getResortFacilities('igora')),
      'работают только склон №2, склон №4, склон №5 и инструкторский',
    )
  })

  it('source-sentence detail uses the same bare list (no №3, no missing 4/5)', () => {
    const detail = partialRestrictionDetail(
      TG5179.title,
      TG5179.body,
      new Date('2026-12-28T18:45:10Z'),
      TG5179.publishedAt,
    )
    assert.equal(detail, 'работают только склон №2, склон №4, склон №5 и инструкторский')
  })

  it('does not open a locally closed bare list', () => {
    const closed = inferResortFacilityStatus('igora', 'Закрыты склоны №2, 4, 5.', {
      updatedAt: '2026-12-28T00:00:00Z',
    })
    assert.notEqual(closed?.slopes?.['slope-2'], 'open')
    assert.notEqual(closed?.slopes?.['slope-4'], 'open')
    assert.notEqual(closed?.slopes?.['slope-5'], 'open')

    const mixed = inferResortFacilityStatus(
      'igora',
      'Открыт инструкторский склон. Склон №4 закрыт.',
      { updatedAt: '2026-12-28T00:00:00Z' },
    )
    assert.equal(mixed?.slopes?.['slope-1'], 'open')
    assert.equal(mixed?.slopes?.['slope-4'], 'closed')
  })
})

describe('igoraListedSlopeIds segment parsing (concrete strings)', () => {
  it('«и 4-кресельный подъёмник» is a lift, not slope №4', () => {
    assert.deepEqual(igoraListedSlopeIds('склоны №2 и 4-кресельный подъёмник'), ['slope-2'])
    assert.deepEqual(igoraListedSlopeIds('склоны №2, 4-кресельный подъёмник'), ['slope-2'])
    assert.deepEqual(
      igoraListedSlopeIds('Инструкторский склон, склон № 4 и 4-кресельный подъёмник Пн–Пт'),
      ['slope-4'],
    )
  })

  it('date range after the list is not a slope continuation', () => {
    assert.deepEqual(igoraListedSlopeIds('склоны №2, 4, 5, 1-3 января'), [
      'slope-2',
      'slope-4',
      'slope-5',
    ])
    assert.deepEqual(igoraListedSlopeIds('склоны №2, 4, 5, 31 декабря: 10:00'), [
      'slope-2',
      'slope-4',
      'slope-5',
    ])
  })

  it('glued «склоны№2» still parses', () => {
    assert.deepEqual(igoraListedSlopeIds('склоны№2, №4'), ['slope-2', 'slope-4'])
  })

  it('attested shapes still parse', () => {
    assert.deepEqual(igoraListedSlopeIds('склоны № 2, 4, 5 28-30 декабря: 11:00'), [
      'slope-2',
      'slope-4',
      'slope-5',
    ])
    assert.deepEqual(igoraListedSlopeIds('Открыты склоны №2, №4 и инструкторский.'), [
      'slope-2',
      'slope-4',
    ])
    assert.deepEqual(igoraListedSlopeIds('открываем склоны №4 и инструкторский'), ['slope-4'])
    assert.deepEqual(igoraListedSlopeIds('склоны №2 и 4'), ['slope-2', 'slope-4'])
    assert.deepEqual(igoraListedSlopeIds('склоны № 2, 4 и 5'), ['slope-2', 'slope-4', 'slope-5'])
    assert.deepEqual(igoraListedSlopeIds('склон № 2 и склон № 4'), ['slope-2', 'slope-4'])
    assert.deepEqual(igoraListedSlopeIds('склоны №2 и №4'), ['slope-2', 'slope-4'])
  })

  it('infer/detail do not mint slope №4 from the chair lift', () => {
    const status = inferResortFacilityStatus(
      'igora',
      'Открыты склоны №2 и 4-кресельный подъёмник.',
      { updatedAt: '2026-12-28T00:00:00Z' },
    )
    assert.equal(status?.slopes?.['slope-2'], 'open')
    assert.equal(status?.slopes?.['slope-4'], undefined)
    assert.equal(status?.lifts?.['chair-4'], 'open')
    assert.equal(
      partialRestrictionDetail(
        'Игора',
        'Открыты склоны №2 и 4-кресельный подъёмник.',
        new Date('2026-12-28T12:00:00+03:00'),
        '2026-12-28T00:00:00Z',
      ),
      'работают только склон №2',
    )
  })
})

describe('igora weekly inventory replacement (dated schedule, no Пн–Пт)', () => {
  it('pack replaces slopes and lifts (Okhta slopes + Zoldol lifts combined)', () => {
    const pack = mergeFacilityStatusFromImportantItems('igora', [TG5179])
    assert.ok(pack)
    assert.equal(pack.replaceSlopes, true)
    assert.equal(pack.replaceLifts, true)
    assert.deepEqual(pack.status.slopes, {
      'slope-1': 'open',
      'slope-2': 'open',
      'slope-4': 'open',
      'slope-5': 'open',
    })
    assert.deepEqual(pack.status.lifts, { 'chair-4': 'open', 'tow-mop': 'open' })
  })

  it('stale previous slope №3 / тарелка do not leak into the fresh tag', () => {
    const tags = buildResortTags('igora', [TG5179], new Date('2026-12-28T18:45:10Z'), {
      previousFacilities: {
        igora: {
          slopes: { 'slope-3': 'open' },
          lifts: { 'tow-platter': 'open' },
        },
      },
    })
    const tag = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.detail, 'работают только склон №2, склон №4, склон №5 и инструкторский')
    assert.equal(tag.facilities?.slopes?.['slope-3'], undefined)
    assert.equal(tag.facilities?.lifts?.['tow-platter'], undefined)
    assert.deepEqual(tag.facilities?.slopes, {
      'slope-1': 'open',
      'slope-2': 'open',
      'slope-4': 'open',
      'slope-5': 'open',
    })
  })

  it('an arbitrary date without a listed slope segment does not replace the inventory', () => {
    const old = {
      id: 'igora-old-slope3',
      resortId: 'igora',
      title: 'Открыты склоны №3',
      body: 'Открыты склоны №3.',
      publishedAt: '2026-12-20T08:00:00Z',
      sourceUrl: 'https://t.me/igora_kurort/5100',
    }
    const promo = {
      id: 'igora-tg-promo',
      resortId: 'igora',
      title: 'Режим работы курорта «Игора»',
      body: 'СКЛОНЫ И ПОДЪЁМНИКИ Акция действует до 31 декабря. Открыт инструкторский склон.',
      publishedAt: '2026-12-28T08:00:00Z',
      sourceUrl: 'https://t.me/igora_kurort/5170',
    }
    const pack = mergeFacilityStatusFromImportantItems('igora', [old, promo])
    assert.ok(pack)
    assert.equal(pack.replaceSlopes, undefined)
    assert.equal(pack.status.slopes?.['slope-3'], 'open')
  })

  it('a newer single-slope update after the weekly list still applies', () => {
    const update = {
      id: 'igora-tg-later',
      resortId: 'igora',
      title: 'Игора: дополнительно открыт склон №3',
      body: 'Открыт склон №3.',
      publishedAt: '2026-12-29T08:00:00Z',
      sourceUrl: 'https://t.me/igora_kurort/5180',
    }
    const pack = mergeFacilityStatusFromImportantItems('igora', [TG5179, update])
    assert.equal(pack?.status.slopes?.['slope-3'], 'open')
  })
})
