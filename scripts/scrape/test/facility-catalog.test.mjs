/**
 * Facility catalog (lifts + slopes): static named entities per resort.
 * No UI wiring; runtime status is a separate type layer.
 */
import assert from 'node:assert/strict'
import { FACILITY_STATUS_VALUES as browserStatuses } from '../../../src/lib/facility-catalog.ts'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  FACILITY_STATUS_VALUES,
  getResortFacilities,
  listCatalogResortIds,
  validateFacilityCatalog,
} from '../lib/facility-catalog.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const resorts = JSON.parse(readFileSync(join(root, 'public/data/resorts.json'), 'utf8'))
const resortIds = resorts.map((r) => r.id)

const ID_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

/**
 * Resorts where named lifts/slopes are not yet attested in project fixtures —
 * catalog must keep empty arrays (do not invent trails).
 */
const INTENTIONALLY_EMPTY = Object.freeze([
  // Alpine active without attested named entities in fixtures/news yet:
  'severny-sklon',
  'putilovo-park', // rope-tow snowpark; no named lift/slope ids
  'krestovsky', // city jib spot; no alpine lifts/slopes
  'progression-spot', // brushes/cushion on Krasnoe trail №9 — not alpine catalog
  'drop-park', // brush/snowpark spot — no alpine facility catalog
  'jib-palace', // jib spot — no alpine facility catalog
  // Unclear / closed / historical — no attested facility names:
  'orekhovo',
  'andreevsky',
  'impuls',
  'poligon',
  'semeika',
  'u-tramplina',
  'voronya-gora',
  'pulkovo-slope',
  'mozhaiskaya',
  'orlinaya-gora',
])

describe('facility-catalog schema', () => {
  it('covers every resort id from public/data/resorts.json', () => {
    const catalogIds = listCatalogResortIds()
    assert.deepEqual([...catalogIds].sort(), [...resortIds].sort())
  })

  it('validateFacilityCatalog accepts the built-in catalog', () => {
    assert.doesNotThrow(() => validateFacilityCatalog())
  })

  it('each resort exposes lifts and slopes arrays of {id,label}', () => {
    for (const resortId of resortIds) {
      const entry = getResortFacilities(resortId)
      assert.ok(entry, `missing catalog entry for ${resortId}`)
      assert.equal(entry.resortId, resortId)
      assert.ok(Array.isArray(entry.lifts), `${resortId}.lifts`)
      assert.ok(Array.isArray(entry.slopes), `${resortId}.slopes`)
      for (const kind of ['lifts', 'slopes']) {
        for (const entity of entry[kind]) {
          assert.equal(typeof entity.id, 'string', `${resortId}.${kind} id`)
          assert.equal(typeof entity.label, 'string', `${resortId}.${kind} label`)
          assert.ok(entity.id.length > 0, `${resortId}.${kind} empty id`)
          assert.ok(entity.label.trim().length > 0, `${resortId}.${kind} empty label`)
          assert.match(entity.id, ID_RE, `${resortId}.${kind} id format: ${entity.id}`)
        }
      }
    }
  })

  it('ids are unique within lifts and within slopes per resort', () => {
    for (const resortId of resortIds) {
      const { lifts, slopes } = getResortFacilities(resortId)
      const liftIds = lifts.map((e) => e.id)
      const slopeIds = slopes.map((e) => e.id)
      assert.equal(new Set(liftIds).size, liftIds.length, `${resortId} duplicate lift ids`)
      assert.equal(new Set(slopeIds).size, slopeIds.length, `${resortId} duplicate slope ids`)
    }
  })

  it('unknown resort id returns empty lifts/slopes (fail-soft)', () => {
    const entry = getResortFacilities('no-such-resort')
    assert.deepEqual(entry, { resortId: 'no-such-resort', lifts: [], slopes: [] })
  })
})

describe('facility-catalog known entities (attested)', () => {
  it('igora: full slopes 1–8 + typed lifts', () => {
    const { lifts, slopes } = getResortFacilities('igora')
    assert.deepEqual(
      slopes.map((s) => s.id).sort(),
      [
        'slope-1',
        'slope-1a',
        'slope-1b',
        'slope-2',
        'slope-3',
        'slope-4',
        'slope-5',
        'slope-6',
        'slope-7',
        'slope-8',
      ].sort(),
    )
    assert.ok(slopes.some((s) => s.id === 'slope-1' && /инструкторск/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'slope-1a' && /детск/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'slope-1b' && /учебн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'slope-8' && /тюбинг/i.test(s.label)))
    assert.ok(lifts.some((l) => l.id === 'chair-4' && /4-х?\s*кресел/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'chair-2' && /2-х?\s*кресел/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'tow-mop' && /швабр/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'tow-platter' && /тарелк/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'carpet' && /ленточн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'tubing' && /тюбинг/i.test(l.label)))
    assert.equal(lifts.length, 6)
  })

  it('tuutari-park: legend trails №1–7 + xc/training/plushes; tows №1–5 + carpet', () => {
    const { lifts, slopes } = getResortFacilities('tuutari-park')
    assert.deepEqual(
      slopes.map((s) => s.id).sort(),
      [
        'plushes',
        'trail-1',
        'trail-2',
        'trail-3',
        'trail-4',
        'trail-5',
        'trail-6',
        'trail-7',
        'training',
        'xc',
      ].sort(),
    )
    assert.ok(slopes.some((s) => s.id === 'training' && /учебн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'plushes' && /плюш/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'xc' && /лыжн/i.test(s.label)))
    assert.ok(!slopes.some((s) => s.id === 'central'), 'no invented «центральный»')
    for (const n of [1, 2, 3, 4, 5]) {
      assert.ok(
        lifts.some((l) => l.id === `tow-${n}` && /бугельн/i.test(l.label)),
        `tuutari tow-${n}`,
      )
    }
    assert.ok(lifts.some((l) => l.id === 'tow-training' && /учебн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'carpet' && /ленточн/i.test(l.label)))
    assert.equal(lifts.length, 7)
  })

  it('okhta-park: full trail table from map + typed lifts (no invented lift numbers)', () => {
    const { lifts, slopes } = getResortFacilities('okhta-park')
    const slopeIds = slopes.map((s) => s.id).sort()
    assert.deepEqual(slopeIds, [
      'trail-1',
      'trail-1a',
      'trail-2',
      'trail-2a',
      'trail-3',
      'trail-4',
      'trail-4-1',
      'trail-4a',
      'trail-5',
      'trail-6',
      'trail-6a',
      'trail-7',
      'trail-8',
    ].sort())
    assert.ok(slopes.some((s) => s.id === 'trail-6' && /спортшкол/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'trail-7' && /ватрушк|тюбинг/i.test(s.label)))
    assert.ok(lifts.some((l) => l.id === 'lift-chair-23' && /кресельн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'lift-chair-4' && /кресельн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'lift-tow-3' && /бугельн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'lift-tow-8' && /бугельн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'lift-carpet-kids' && /ленточн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'lift-carpet-school' && /ленточн|спортшкол/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'lift-tubing' && /ватруш/i.test(l.label)))
    // No legacy stub ids; no invented per-lift numbers beyond typed disambiguators.
    assert.ok(!slopes.some((s) => s.id === 'slope-1' || s.id === 'slope-2'))
    assert.equal(lifts.length, 7)
  })

  it('krasnoe-ozero: numbered intermap lifts 1–10 + trails 1–17/20/21', () => {
    const { lifts, slopes } = getResortFacilities('krasnoe-ozero')
    assert.deepEqual(
      lifts.map((l) => l.id).sort(),
      [
        'baby-5',
        'baby-9',
        'chair-1',
        'chair-10',
        'magic-carpet-6',
        'tow-2',
        'tow-3',
        'tow-4',
        'tow-7',
        'tow-8',
      ].sort(),
    )
    assert.ok(lifts.some((l) => l.id === 'chair-1' && /кресельн|канатн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'chair-10' && /парнокресельн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'magic-carpet-6' && /ленточн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'baby-9' && /лис[её]нок|б[эе]би/i.test(l.label)))
    assert.ok(!lifts.some((l) => l.id === 'baby-11' || l.id === 'hotel-roof'))
    const slopeIds = slopes.map((s) => s.id).sort()
    const expectedSlopes = [
      ...Array.from({ length: 17 }, (_, i) => `trail-${i + 1}`),
      'trail-20',
      'trail-21',
    ].sort()
    assert.deepEqual(slopeIds, expectedSlopes)
    assert.ok(slopes.some((s) => s.id === 'trail-4' && /основн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'trail-10' && /учебн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'trail-21' && /ватруш/i.test(s.label)))
    assert.ok(!lifts.some((l) => /кафе|прокат|касс|парков|мед/i.test(l.label)))
    assert.equal(lifts.length, 10)
    assert.equal(slopes.length, 19)
  })

  it('puhtolova-gora: trails 1–4 + training; under-counted tow-main/west/training', () => {
    const { lifts, slopes } = getResortFacilities('puhtolova-gora')
    assert.deepEqual(
      slopes.map((s) => s.id).sort(),
      ['trail-1', 'trail-2', 'trail-3', 'trail-4', 'training'].sort(),
    )
    assert.ok(slopes.some((s) => s.id === 'trail-1' && /основн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'trail-3' && /западн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'training' && /учебн/i.test(s.label)))
    assert.deepEqual(
      lifts.map((l) => l.id).sort(),
      ['tow-main', 'tow-training', 'tow-west'].sort(),
    )
    assert.ok(lifts.some((l) => l.id === 'tow-training' && /учебн/i.test(l.label)))
    assert.ok(!lifts.some((l) => /^tow-\d+$/.test(l.id)), 'no invented numbered tows')
  })

  it('lazurnye-ozera: детский / основной / сноупарк + tow-kids / tow-main', () => {
    const { lifts, slopes } = getResortFacilities('lazurnye-ozera')
    assert.deepEqual(
      slopes.map((s) => s.id).sort(),
      ['kids', 'main', 'snowpark'].sort(),
    )
    assert.ok(slopes.some((s) => s.id === 'kids' && /детск/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'main' && /основн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'snowpark' && /сноупарк/i.test(s.label)))
    assert.deepEqual(lifts.map((l) => l.id).sort(), ['tow-kids', 'tow-main'].sort())
    assert.ok(lifts.some((l) => l.id === 'tow-kids' && /учебн|детск/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'tow-main' && /бугельн|основн/i.test(l.label)))
  })

  it('zolotaya-dolina: labeled slopes 1–5 + training; typed under-counted tows only', () => {
    const { lifts, slopes } = getResortFacilities('zolotaya-dolina')
    assert.deepEqual(
      slopes.map((s) => s.id).sort(),
      ['slope-1', 'slope-2', 'slope-3', 'slope-4', 'slope-5', 'training'].sort(),
    )
    assert.ok(slopes.some((s) => s.id === 'slope-3' && /склон\s*3/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'training' && /учебн/i.test(s.label)))
    assert.deepEqual(lifts.map((l) => l.id).sort(), ['tow-1', 'tow-2', 'tow-5', 'tow-training'].sort())
    assert.ok(!lifts.some((l) => /^tow-[34]$/.test(l.id)), 'no invented tow-3/4')
    assert.ok(lifts.some((l) => l.id === 'tow-2' && /№\s*2/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'tow-5' && /склон\s*5|бугельн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'tow-training' && /учебн|бесплатн/i.test(l.label)))
  })

  it('yukki: legend lifts МКД/БКД + trails 1–7 from VK scheme', () => {
    const { lifts, slopes } = getResortFacilities('yukki')
    assert.deepEqual(
      lifts.map((l) => l.id).sort(),
      ['bbkd-skado', 'bkd-leitner', 'mkd-1', 'mkd-2'].sort(),
    )
    assert.ok(lifts.some((l) => l.id === 'mkd-1' && /МКД-?1/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'bbkd-skado' && /Скадо/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'bkd-leitner' && /Лайтнер|Leitner/i.test(l.label)))
    assert.deepEqual(
      slopes.map((s) => s.id).sort(),
      ['trail-1', 'trail-2', 'trail-3', 'trail-4', 'trail-5', 'trail-6', 'trail-7'].sort(),
    )
    assert.ok(slopes.some((s) => s.id === 'trail-2' && /тюбинг/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'trail-3' && /сноупарк/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'trail-4' && /кросс/i.test(s.label)))
  })

  it('snezhny: named slopes from snegny.ru/склоны; typed under-counted tows only', () => {
    const { lifts, slopes } = getResortFacilities('snezhny')
    assert.deepEqual(
      slopes.map((s) => s.id).sort(),
      [
        'edelweiss',
        'funpark-crocodile',
        'main',
        'molniya',
        'sport',
        'trajectory',
        'training',
      ].sort(),
    )
    assert.ok(slopes.some((s) => s.id === 'training' && /учебн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'main' && /основн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'funpark-crocodile' && /крокодил/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'sport' && /спортивн/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'edelweiss' && /эдельвейс/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'trajectory' && /траектори/i.test(s.label)))
    assert.ok(slopes.some((s) => s.id === 'molniya' && /молни/i.test(s.label)))
    assert.deepEqual(lifts.map((l) => l.id).sort(), ['tow-main', 'tow-training'].sort())
    assert.ok(lifts.some((l) => l.id === 'tow-training' && /бесплатн|учебн/i.test(l.label)))
    assert.ok(lifts.some((l) => l.id === 'tow-main' && /двойн|основн/i.test(l.label)))
    assert.ok(!lifts.some((l) => /^tow-\d+$/.test(l.id)), 'no invented numbered tows')
  })

})

describe('facility-catalog intentionally empty', () => {
  it('listed resorts keep empty lifts and slopes (no invented names)', () => {
    for (const resortId of INTENTIONALLY_EMPTY) {
      assert.ok(resortIds.includes(resortId), `stale empty list id: ${resortId}`)
      const { lifts, slopes } = getResortFacilities(resortId)
      assert.deepEqual(lifts, [], `${resortId} lifts should be empty`)
      assert.deepEqual(slopes, [], `${resortId} slopes should be empty`)
    }
  })

  it('every resort is either attested-nonempty or listed as intentionally empty', () => {
    const emptySet = new Set(INTENTIONALLY_EMPTY)
    for (const resortId of resortIds) {
      const { lifts, slopes } = getResortFacilities(resortId)
      const nonempty = lifts.length > 0 || slopes.length > 0
      if (emptySet.has(resortId)) {
        assert.equal(nonempty, false, `${resortId} marked empty but has entities`)
      } else {
        assert.equal(nonempty, true, `${resortId} missing entities and not in INTENTIONALLY_EMPTY`)
      }
    }
  })
})

describe('facility-catalog runtime status vocabulary', () => {
  it('exposes closed status vocabulary for scrapers', () => {
    assert.equal(browserStatuses, FACILITY_STATUS_VALUES)
    assert.deepEqual([...FACILITY_STATUS_VALUES].sort(), ['closed', 'open', 'unknown'].sort())
  })
})

describe('facility-catalog not wired into UI', () => {
  it('src/pages and src/components do not import facility-catalog', () => {
    let out = ''
    try {
      out = execFileSync(
        'rg',
        ['-l', 'facility-catalog', 'src/pages', 'src/components'],
        { cwd: root, encoding: 'utf8' },
      ).trim()
    } catch (err) {
      // rg exit 1 = no matches
      if (err && typeof err === 'object' && 'status' in err && err.status === 1) {
        out = ''
      } else {
        throw err
      }
    }
    assert.equal(out, '', `UI imports facility-catalog:\n${out}`)
  })
})
