#!/usr/bin/env node
/**
 * Подготовка public/data перед сборкой Pages:
 * - копирует/чинит seed-каталог курортов;
 * - дополняет hours/prices/important заглушками только для новых id;
 * - НЕ затирает meta.json от scrape job (source scrape-*).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  SCHEDULE_CONTEXT_BY_RESORT,
  withScheduleContext,
} from './scrape/lib/schedule-context.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'data')
const seedCandidates = [
  join(root, 'data', 'seed', 'resorts.json'),
  join(root, 'public', 'data', 'resorts.json'),
]

mkdirSync(outDir, { recursive: true })

const seedPath = seedCandidates.find((p) => existsSync(p))
if (!seedPath) {
  console.error('Не найден seed resorts.json')
  process.exit(1)
}

/** Seed corrections that should always land in public/data. */
function applySeedFixes(resorts) {
  return resorts.map((r) => {
    if (r.id === 'igora') {
      return {
        ...r,
        sources: [
          ...new Set(
            (r.sources || []).map((s) =>
              s
                .replace(/https?:\/\/igora\.ru\/(?:en\/)?working-hours\/?/gi, 'https://igora.ru/work/')
                .replace(/https?:\/\/igora\.ru\/price\/?/gi, 'https://igora.ru/slopes/'),
            ),
          ),
        ],
      }
    }
    if (r.id !== 'krasnoe-ozero') return r
    return {
      ...r,
      webcam_url: 'https://krasnoeozero.ru/cam/',
      prices_format: 'csv',
      sources: [...new Set(['https://krasnoeozero.ru/', 'https://krasnoeozero.ru/cam/', ...(r.sources || [])])].filter(
        (s) => !/cam\.html/.test(s),
      ),
    }
  })
}

const resorts = applySeedFixes(JSON.parse(readFileSync(seedPath, 'utf8')))
writeFileSync(join(outDir, 'resorts.json'), `${JSON.stringify(resorts, null, 2)}\n`)
writeFileSync(seedPath, `${JSON.stringify(resorts, null, 2)}\n`)

const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

/** Static hours for Progression Spot (no dedicated scraper yet). */
const PROGRESSION_SPOT_HOURS = Object.freeze({
  scrapedAt: null,
  sourceUrl: 'https://taplink.cc/progression_spot',
  summary: 'пн–вт: выходной\nср–вс: 10:45–20:45',
  scheduleContext: SCHEDULE_CONTEXT_BY_RESORT['progression-spot'],
  periods: Object.freeze([
    Object.freeze({ days: 'пн–вт', open: '', close: '' }),
    Object.freeze({ days: 'ср–вс', open: '10:45', close: '20:45' }),
  ]),
  status: 'ok',
})

/** Static prices for Progression Spot; note shows under the Цены table. */
const PROGRESSION_SPOT_PRICES = Object.freeze({
  scrapedAt: null,
  sourceUrl: 'https://krasnoeozero.ru/winter/winter-activities/naduvnoe-prizemlenie/',
  currency: 'RUB',
  items: Object.freeze([
    Object.freeze({ title: 'Разовое пользование', price: 500 }),
    Object.freeze({ title: '1 час', price: 1950 }),
    Object.freeze({ title: '2 часа', price: 2400 }),
    Object.freeze({ title: '3 часа', price: 2800 }),
    Object.freeze({ title: '1 день', price: 4750 }),
  ]),
  status: 'ok',
  note: 'Перед катанием нужна проверка инвентаря у сотрудника (справа от основных касс, ближе к 5-й трассе) и соглашение о правилах. Острые или повреждённые канты могут порвать подушку.',
})

/** Static hours for Джиб Палас (щётки; TG @jibpalas, no dedicated scraper yet). */
const JIB_PALACE_HOURS = Object.freeze({
  scrapedAt: null,
  sourceUrl: 'https://t.me/jibpalas',
  summary: 'пн: техдень\nвт–вс: 11:00–19:00',
  scheduleContext: SCHEDULE_CONTEXT_BY_RESORT['jib-palace'],
  periods: Object.freeze([
    Object.freeze({ days: 'пн', open: '', close: 'техдень' }),
    Object.freeze({ days: 'вт–вс', open: '11:00', close: '19:00' }),
  ]),
  status: 'ok',
})

/** Static prices for Джиб Палас from TG ops posts. */
const JIB_PALACE_PRICES = Object.freeze({
  scrapedAt: null,
  sourceUrl: 'https://t.me/jibpalas',
  currency: 'RUB',
  items: Object.freeze([
    Object.freeze({ title: 'День в будни', price: 2000 }),
    Object.freeze({ title: 'День в выходной', price: 2600 }),
    Object.freeze({ title: 'Абонемент на 30 дней', price: 13000 }),
  ]),
  status: 'ok',
})

function scrubDropParkBrushFields(prev) {
  if (!prev || prev.resortId !== 'drop-park') return prev
  let summary = prev.summary
  if (typeof summary === 'string') {
    summary = summary
      .replace(/\.\s*Щётки\s*\(Джиб\s*Палас\)\s*работают\.?/gi, '')
      .replace(/\s*Щётки\s*\(Джиб\s*Палас\)\s*работают\.?/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
  }
  const { brushesOpen: _removed, ...rest } = prev
  if (summary === prev.summary && !Object.hasOwn(prev, 'brushesOpen')) return prev
  return { ...rest, summary }
}

function ensureHours() {
  const path = join(outDir, 'hours.json')
  const existing = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : []
  const byId = new Map(existing.map((h) => [h.resortId, h]))
  const next = resorts.map((r) => {
    // No dedicated scraper yet — keep seed hours for the card + «Часы» block.
    if (r.id === 'progression-spot') {
      return { resortId: r.id, ...PROGRESSION_SPOT_HOURS, periods: [...PROGRESSION_SPOT_HOURS.periods] }
    }
    if (r.id === 'jib-palace') {
      return { resortId: r.id, ...JIB_PALACE_HOURS, periods: [...JIB_PALACE_HOURS.periods] }
    }
    const prev = byId.get(r.id)
    if (prev) {
      let nextPrev = r.id === 'drop-park' ? scrubDropParkBrushFields(prev) : prev
      let summary = nextPrev.summary
      let sourceUrl = nextPrev.sourceUrl
      // Keep scrape data; scrub raw URLs / EN paths from visitor-facing summary.
      if (typeof summary === 'string') {
        summary = summary
          .replaceAll('https://igora.ru/en/working-hours/', 'https://igora.ru/work/')
          .replaceAll('https://igora.ru/working-hours/', 'https://igora.ru/work/')
          .replace(
            /Часы склонов уточняйте на https?:\/\/igora\.ru\/(?:en\/)?(?:working-hours|work)\/?/gi,
            'Нет данных о часах склонов',
          )
          .replace(
            /Режим склонов уточняйте на главной snegny\.ru[^.!]*/gi,
            'Нет данных о режиме склонов',
          )
          .replace(/\s*[—–\-;:]?\s*[^.—–;:\n]*уточняйте[^.\n]*/gi, '')
          .replace(/https?:\/\/[^\s]+/gi, '')
          .replace(/\s{2,}/g, ' ')
          .replace(/\s+([.,;:!?])/g, '$1')
          .trim()
        if (!summary) summary = 'Нет данных о часах'
      }
      if (typeof sourceUrl === 'string') {
        sourceUrl = sourceUrl
          .replace(/\/(?:en\/)?working-hours\/?/i, '/work/')
          .replace(/https?:\/\/igora\.ru\/price\/?/i, 'https://igora.ru/slopes/')
      }
      if (
        summary !== nextPrev.summary ||
        sourceUrl !== nextPrev.sourceUrl ||
        nextPrev !== prev
      ) {
        return { ...nextPrev, summary, sourceUrl }
      }
      return nextPrev
    }
    return {
      resortId: r.id,
      scrapedAt: null,
      sourceUrl: r.website ?? null,
      summary: 'Часы работы появятся после ежедневного обновления данных',
      periods: [],
      status: 'pending',
    }
  })
  writeFileSync(
    path,
    `${JSON.stringify(withScheduleContext(next, existing), null, 2)}\n`,
  )
}

function ensurePrices() {
  const path = join(outDir, 'prices.json')
  const existing = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : []
  const byId = new Map(existing.map((p) => [p.resortId, p]))
  const next = resorts.map((r) => {
    if (r.booking_url) {
      return {
        resortId: r.id,
        scrapedAt: null,
        sourceUrl: r.booking_url,
        currency: 'RUB',
        items: [],
        status: 'unavailable',
        note: 'Цены на странице не публикуем — бронирование и оплата по ссылке на сайте курорта',
      }
    }
    // No dedicated scraper yet — keep seed prices for the «Цены» block.
    if (r.id === 'progression-spot') {
      return {
        resortId: r.id,
        ...PROGRESSION_SPOT_PRICES,
        items: PROGRESSION_SPOT_PRICES.items.map((item) => ({ ...item })),
      }
    }
    if (r.id === 'jib-palace') {
      return {
        resortId: r.id,
        ...JIB_PALACE_PRICES,
        items: JIB_PALACE_PRICES.items.map((item) => ({ ...item })),
      }
    }
    const prev = byId.get(r.id)
    if (prev) return prev
    return {
      resortId: r.id,
      scrapedAt: null,
      sourceUrl: r.prices_url || r.website || null,
      currency: 'RUB',
      items: [],
      status: 'pending',
      note: 'Цены пока не собраны — смотрите на официальном сайте курорта',
    }
  })
  writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`)
}

function ensureImportant() {
  const path = join(outDir, 'important.json')
  if (!existsSync(path)) {
    writeFileSync(path, `${JSON.stringify([], null, 2)}\n`)
    return
  }
  // Do not invent chrome notes on every deploy; leave file as committed.
}

function writeMeta() {
  const path = join(outDir, 'meta.json')
  if (existsSync(path)) {
    const existing = JSON.parse(readFileSync(path, 'utf8'))
    const source = String(existing.source || '')
    // Preserve scrape job metadata (and any non-seed snapshot).
    if (source.startsWith('scrape') || source === 'manual' || existing.resortsScraped) {
      console.log(`meta.json сохранён (source=${source})`)
      return
    }
  }

  writeFileSync(
    path,
    `${JSON.stringify(
      {
        updatedAt: now,
        source: 'seed-refresh',
        note: 'Каталог курортов из seed. Цены и часы — из последнего scrape в public/data (если есть).',
      },
      null,
      2,
    )}\n`,
  )
}

ensureHours()
ensurePrices()
ensureImportant()
writeMeta()

console.log(`Обновлено ${resorts.length} курортов → public/data`)
