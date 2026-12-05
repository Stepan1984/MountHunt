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
  const dataSrc = readFileSync(join(root, 'src/lib/data.ts'), 'utf8')
  const cardSrc = readFileSync(join(root, 'src/components/ResortCard.tsx'), 'utf8')
  const pageSrc = readFileSync(join(root, 'src/pages/ResortPage.tsx'), 'utf8')
  const typesSrc = readFileSync(join(root, 'src/types.ts'), 'utf8')
  const dropSrc = readFileSync(join(root, 'scripts/scrape/resorts/drop-park.mjs'), 'utf8')
  const krasSrc = readFileSync(join(root, 'scripts/scrape/resorts/krasnoe-ozero.mjs'), 'utf8')
  const parseSrc = readFileSync(join(root, 'scripts/scrape/lib/parse.mjs'), 'utf8')
  const resorts = JSON.parse(readFileSync(join(root, 'public/data/resorts.json'), 'utf8'))
  const hours = JSON.parse(readFileSync(join(root, 'public/data/hours.json'), 'utf8'))

  it('only Drop Park seeds an in-page brush feature; Progression Spot is whole-resort', () => {
    const withFeature = resorts.filter((r) =>
      (r.features ?? []).some((f) =>
        /щ[её]тк|джиб|jib\s*palace|brushes|подушк/i.test(`${f.id} ${f.title} ${f.summary ?? ''}`),
      ),
    )
    assert.deepEqual(
      withFeature.map((r) => r.id).sort(),
      ['drop-park'],
    )
    const spot = resorts.find((r) => r.id === 'progression-spot')
    assert.ok(spot)
    assert.match(`${spot.name} ${spot.notes ?? ''}`, /щ[её]тк|подушк/i)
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

  it('UI helpers + card/page wire brush badges', () => {
    assert.match(dataSrc, /export function resortHasBrushes/)
    assert.match(dataSrc, /export function brushesBadgeLabel/)
    assert.match(dataSrc, /Щётки открыты/)
    assert.match(dataSrc, /Щётки закрыты/)
    assert.match(dataSrc, /brushesOpen === true/)
    assert.match(cardSrc, /brushesBadgeLabel/)
    assert.match(cardSrc, /brushBadge/)
    assert.match(pageSrc, /brushesBadgeLabel/)
    assert.match(pageSrc, /resort-detail__badges/)
    assert.match(typesSrc, /brushesOpen\?:/)
  })

  it('scrape persists brushesOpen for Drop Park (not Krasnoe alpine)', () => {
    assert.match(parseSrc, /partial\.brushesOpen/)
    assert.match(dropSrc, /brushesOpen:\s*slopeStatus\.brushesOpen/)
    assert.doesNotMatch(krasSrc, /brushesOpen:\s*slopeStatus\.brushesOpen/)
  })

  it('public hours: Drop Park brushesOpen true from scrape signal', () => {
    const drop = hours.find((h) => h.resortId === 'drop-park')
    assert.ok(drop)
    assert.equal(drop.brushesOpen, true)
    assert.match(drop.summary || '', /щ[её]тк/i)
  })
})
