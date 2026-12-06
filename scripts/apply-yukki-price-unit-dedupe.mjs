#!/usr/bin/env node
/**
 * Strip Yukki tariff units that only repeat duration already in the title
 * (e.g. «Разовое посещение 30 минут · 30 мин»). Updates public/data/prices.json
 * via the shared helper — do not hand-edit that file.
 *
 *   node scripts/apply-yukki-price-unit-dedupe.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { yukkiPriceUnitDuplicatesTitle } from './scrape/resorts/yukki.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const path = join(root, 'public/data/prices.json')
const data = JSON.parse(readFileSync(path, 'utf8'))
const yukki = data.find((p) => p?.resortId === 'yukki')
if (!yukki || !Array.isArray(yukki.items)) {
  console.error('yukki prices block missing')
  process.exit(1)
}

let stripped = 0
yukki.items = yukki.items.map((item) => {
  if (!item?.unit || !yukkiPriceUnitDuplicatesTitle(item.title, item.unit)) return item
  stripped += 1
  const next = { ...item }
  delete next.unit
  return next
})

writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`)
console.log(`yukki: stripped ${stripped} redundant unit(s); wrote ${path}`)
