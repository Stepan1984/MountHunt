#!/usr/bin/env node
/**
 * Build public/data/card-tags.json from public/data/important.json (rules only).
 *
 * Fail-soft: unreadable important.json keeps the previous card-tags.json
 * untouched (exit 0), so a broken hourly scrape cannot wipe the file.
 *
 * Usage:
 *   npm run scrape:card-tags
 *   npm run scrape:card-tags -- --dry-run
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildCardTagsDocument,
  mergeStickyPartialsFromPreviousDocument,
} from './scrape/lib/card-tags.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = join(root, 'public', 'data')
const importantPath = join(dataDir, 'important.json')
const resortsPath = join(dataDir, 'resorts.json')
const cardTagsPath = join(dataDir, 'card-tags.json')
const metaPath = join(dataDir, 'meta.json')

const dryRun = process.argv.slice(2).includes('--dry-run')

/** @param {string} path */
function readJson(path) {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    console.warn(`[card-tags] не удалось прочитать ${path}: ${err?.message || err}`)
    return null
  }
}

/** @param {string} path @param {unknown} data */
function writeJson(path, data) {
  // Atomic replace: a crash mid-write must not truncate the committed JSON.
  const tmp = `${path}.tmp`
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`)
  renameSync(tmp, path)
}

function main() {
  const important = readJson(importantPath)
  if (!Array.isArray(important)) {
    console.warn('[card-tags] important.json отсутствует или не массив — файл не меняем')
    return
  }

  const resorts = readJson(resortsPath)
  if (!Array.isArray(resorts)) {
    console.warn('[card-tags] resorts.json отсутствует или не массив — файл не меняем')
    return
  }

  const prevCardTags = readJson(cardTagsPath)
  let doc = buildCardTagsDocument({
    important,
    resorts,
    previousFacilities: prevCardTags?.facilities,
  })
  doc = mergeStickyPartialsFromPreviousDocument(doc, prevCardTags, important)

  const resortCount = Object.keys(doc.resorts).length
  const tagCount = Object.values(doc.resorts).reduce((sum, tags) => sum + tags.length, 0)
  const summary = `курортов ${resortCount}, бейджей ${tagCount}`

  if (dryRun) {
    console.log(`[dry-run] ${summary}`)
    console.log(JSON.stringify(doc, null, 2))
    return
  }

  // Keep the file (and its updatedAt) stable when the visible tags did not change,
  // so the hourly job does not create an empty-content commit every hour.
  const prev = readJson(cardTagsPath)
  const unchanged =
    prev &&
    prev.mode === doc.mode &&
    JSON.stringify(prev.resorts || {}) === JSON.stringify(doc.resorts) &&
    JSON.stringify(prev.facilities || {}) === JSON.stringify(doc.facilities || {})
  if (unchanged) {
    console.log(`[card-tags] без изменений: ${summary}`)
    return
  }

  writeJson(cardTagsPath, doc)

  const meta = readJson(metaPath)
  if (meta && typeof meta === 'object') {
    writeJson(metaPath, { ...meta, cardTagsUpdatedAt: doc.updatedAt })
  }

  console.log(`[card-tags] записано: ${summary}`)
}

try {
  main()
} catch (err) {
  console.error(`[card-tags] ошибка: ${err?.stack || err}`)
  process.exitCode = 1
}
