/**
 * Brush open/closed card/page badges for resorts with щётки features.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

describe('brush status badges', () => {
  const dataSrc = readFileSync(join(root, 'src/lib/slopes.ts'), 'utf8')
  const cardSrc = readFileSync(join(root, 'src/components/ResortCard.tsx'), 'utf8')
  const pageSrc = readFileSync(join(root, 'src/pages/ResortPage.tsx'), 'utf8')
  const typesSrc = readFileSync(join(root, 'src/types.ts'), 'utf8')
  const dropSrc = readFileSync(join(root, 'scripts/scrape/resorts/drop-park.mjs'), 'utf8')
  const krasSrc = readFileSync(join(root, 'scripts/scrape/resorts/krasnoe-ozero.mjs'), 'utf8')
  const parseSrc = readFileSync(join(root, 'scripts/scrape/lib/parse.mjs'), 'utf8')
  const resorts = JSON.parse(readFileSync(join(root, 'public/data/resorts.json'), 'utf8'))
  const hours = JSON.parse(readFileSync(join(root, 'public/data/hours.json'), 'utf8'))

  it('no resort seeds an in-page brush feature; Jib Palace + Progression Spot are whole-resort', () => {
    const withFeature = resorts.filter((r) =>
      (r.features ?? []).some((f) =>
        /щ[её]тк|джиб|jib\s*palace|brushes|подушк/i.test(`${f.id} ${f.title} ${f.summary ?? ''}`),
      ),
    )
    assert.deepEqual(withFeature.map((r) => r.id).sort(), [])
    const spot = resorts.find((r) => r.id === 'progression-spot')
    assert.ok(spot)
    assert.match(`${spot.name} ${spot.notes ?? ''}`, /щ[её]тк|подушк/i)
    const jib = resorts.find((r) => r.id === 'jib-palace')
    assert.ok(jib)
    assert.match(`${jib.name} ${jib.notes ?? ''}`, /щ[её]тк|джиб/i)
  })

  it('Красное озеро has no brushes feature (alpine must not default «Щётки закрыты»)', () => {
    const kras = resorts.find((r) => r.id === 'krasnoe-ozero')
    assert.ok(kras)
    assert.equal(
      (kras.features ?? []).some((f) =>
        /щ[её]тк|джиб|jib\s*palace|brushes|подушк|cushion/i.test(
          `${f.id} ${f.title} ${f.summary ?? ''}`,
        ),
      ),
      false,
    )
    assert.equal(
      (kras.sources ?? []).some((s) => /progression_spot|naduvnoe-prizemlenie/i.test(s)),
      false,
    )
  })

  it('Progression Spot is active with VK + taplink sources; no feature block', () => {
    const spot = resorts.find((r) => r.id === 'progression-spot')
    assert.ok(spot)
    assert.equal(spot.status, 'active')
    assert.ok(Number.isFinite(spot.lat) && Number.isFinite(spot.lon))
    assert.ok((spot.sources ?? []).some((s) => /vk\.(com|ru)\/progression_spot/i.test(s)))
    assert.ok((spot.sources ?? []).some((s) => /taplink\.cc\/progression_spot/i.test(s)))
    assert.equal((spot.features ?? []).length, 0)
    assert.match(spot.notes || '', /щ[её]тк|подушк/i)
    assert.ok((spot.community_links ?? []).some((s) => /progression_spot/i.test(s)))
    assert.match(spot.phone || '', /916/)
  })

  it('UI no longer renders щётки open/closed badges', () => {
    assert.doesNotMatch(dataSrc, /export function brushesBadgeLabel/)
    assert.doesNotMatch(dataSrc, /Щётки открыты/)
    assert.doesNotMatch(dataSrc, /Щётки закрыты/)
    assert.doesNotMatch(cardSrc, /brushesBadgeLabel/)
    assert.doesNotMatch(cardSrc, /brushBadge/)
    assert.doesNotMatch(cardSrc, /Щётки/)
    assert.doesNotMatch(pageSrc, /brushesBadgeLabel/)
    assert.doesNotMatch(pageSrc, /brushBadge/)
    assert.doesNotMatch(pageSrc, /Щётки/)
    assert.match(pageSrc, /resort-detail__badges/)
    assert.match(typesSrc, /brushesOpen\?:/)
  })

  it('scrape keeps brushesOpen field support but Drop alpine no longer writes it', () => {
    assert.match(parseSrc, /partial\.brushesOpen/)
    assert.doesNotMatch(dropSrc, /brushesOpen:\s*slopeStatus\.brushesOpen/)
    assert.doesNotMatch(krasSrc, /brushesOpen:\s*slopeStatus\.brushesOpen/)
  })

  it('public hours: Drop Park has no brushesOpen; alpine slopesOpen remains', () => {
    const drop = hours.find((h) => h.resortId === 'drop-park')
    assert.ok(drop)
    assert.equal(Object.hasOwn(drop, 'brushesOpen'), false)
    assert.doesNotMatch(drop.summary || '', /щ[её]тк|джиб\s*палас/i)
    assert.equal(typeof drop.slopesOpen, 'boolean')
  })
})
