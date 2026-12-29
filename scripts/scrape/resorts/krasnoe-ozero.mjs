import { fetchUrl, fetchUrlResult, sleep } from '../lib/http.mjs'
import {
  detectKrasnoeImportantFromFlags,
  detectKrasnoeTelegramImportant,
  parseKrasnoeSiteNewsTexts,
} from '../lib/important.mjs'
import {
  cleanText,
  hoursSnapshot,
  loadHtml,
  parseCsv,
  parsePrice,
  priceSnapshot,
} from '../lib/parse.mjs'
import { isSeasonOpeningAnnouncement } from '../lib/season-opening.mjs'
import { detectKrasnoeSlopeStatus } from '../lib/slope-status.mjs'
import {
  formatCardHoursFromPeriods,
  groupHoursPeriods,
  mergeIgoraSlopeHoursForCard,
  normalizeCardTime,
  parseCardDaysLabel,
  WEEKDAY_NAMES,
} from '../lib/card-hours-format.mjs'

const PAGE_URL = 'https://krasnoeozero.ru/winter/skipass-and-lifts'
const CSV_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vSuTEvLg230S45pOu7aSVs--gOtknAPG2vYD6HwVEMcwTHhAd33FlU6aGrWAmQB68F4uDWeYkgzuWbj/pub?gid=1912036084&single=true&output=csv'
export const KRASNOE_HOURS_PAGE_URL = 'https://krasnoeozero.ru/grafik/'
/** Same CSV the grafik/ Tilda widget loads (Google pub sheet went stale). */
export const KRASNOE_HOURS_CSV_URL =
  'https://staff.krasnoeozero.ru/public.php?format=csv'
/** Public TG preview (no Bot API). Channel @redlakeclub. */
export const KRASNOE_TG_URL = 'https://t.me/s/redlakeclub'
export const KRASNOE_NEWS_PAGE_URL = 'https://krasnoeozero.ru/events/news/'
/** Tilda feed JSON used by the site news listing (for TG↔site dedupe). */
export const KRASNOE_NEWS_FEED_URL =
  'https://feeds.tildacdn.com/api/getfeed/?feeduid=498258978831-727634401901&size=20&slice=1'
const HOURS_PAGE_URL = KRASNOE_HOURS_PAGE_URL
const HOURS_CSV_URL = KRASNOE_HOURS_CSV_URL
const WEBCAM_URL = 'https://krasnoeozero.ru/cam/'

/**
 * Fetch Krasnoe Telegram (+ optional site news texts for dedupe). Fail-soft per source.
 * @returns {Promise<{ items: object[], tgFetched: boolean }>}
 */
export async function fetchKrasnoeTelegramImportant() {
  let siteNewsTexts = []
  try {
    const { body } = await fetchUrlResult(KRASNOE_NEWS_FEED_URL)
    siteNewsTexts = parseKrasnoeSiteNewsTexts(body)
  } catch {
    siteNewsTexts = []
  }

  try {
    await sleep()
    const { body } = await fetchUrlResult(KRASNOE_TG_URL)
    const items = detectKrasnoeTelegramImportant(body, KRASNOE_TG_URL, { siteNewsTexts })
    return { items, tgFetched: true }
  } catch {
    return { items: [], tgFetched: false }
  }
}

/** @param {string} h */
function isDateHeader(h) {
  return /^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(cleanText(h))
}

/** Site widget «отображение» / «показывать» yes-values. */
function isDisplayYes(value) {
  const t = cleanText(value || '').toLowerCase()
  return t === 'да' || t === 'yes' || t === 'y' || t === 'true' || t === '1' || t === '+'
}

/** @param {string} h */
function parseDateHeader(h) {
  const m = cleanText(h).match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/)
  if (!m) return null
  const dd = Number(m[1])
  const mm = Number(m[2])
  let yyyy = Number(m[3])
  if (yyyy < 100) yyyy += 2000
  return new Date(Date.UTC(yyyy, mm - 1, dd))
}

/**
 * Moscow calendar Y/M/D for schedule column pick (resort is MSK, not UTC).
 * @param {Date} [now]
 */
function mskYmd(now = new Date()) {
  const msk = new Date(now.getTime() + 3 * 3600_000)
  return {
    y: msk.getUTCFullYear(),
    m: msk.getUTCMonth(),
    d: msk.getUTCDate(),
  }
}

/**
 * Pick today's date column, else the latest past/equal date, else last date col.
 * @param {string[]} header
 */
function pickScheduleDateColumn(header) {
  const dateCols = header.filter(isDateHeader)
  if (!dateCols.length) return null
  const { y, m, d } = mskYmd()
  const todayUtc = Date.UTC(y, m, d)
  const todayLabel = `${String(d).padStart(2, '0')}.${String(m + 1).padStart(2, '0')}.${y}`
  if (dateCols.includes(todayLabel)) return todayLabel

  let best = null
  let bestTs = -Infinity
  for (const col of dateCols) {
    const dt = parseDateHeader(col)
    if (!dt) continue
    const ts = dt.getTime()
    if (ts <= todayUtc && ts >= bestTs) {
      bestTs = ts
      best = col
    }
  }
  return best || dateCols[dateCols.length - 1]
}

/** @param {string} h @returns {number | null} Monday=0 … Sunday=6 */
function weekdayIndexFromDateHeader(h) {
  const dt = parseDateHeader(h)
  if (!dt) return null
  const dow = dt.getUTCDay()
  return dow === 0 ? 6 : dow - 1
}

/**
 * Mon–Sun grafik columns for the MSK week containing `now`.
 * @param {string[]} header
 * @param {Date} [now]
 */
function pickWeekDateColumns(header, now = new Date()) {
  const dateCols = header
    .filter(isDateHeader)
    .sort(
      (a, b) =>
        (parseDateHeader(a)?.getTime() ?? 0) - (parseDateHeader(b)?.getTime() ?? 0),
    )
  if (!dateCols.length) return []

  const { y, m, d } = mskYmd(now)
  const todayUtc = Date.UTC(y, m, d)
  const jsDow = new Date(todayUtc).getUTCDay()
  const mondayOffset = jsDow === 0 ? -6 : 1 - jsDow
  const mondayTs = todayUtc + mondayOffset * 86_400_000

  /** @type {string[]} */
  const week = []
  for (let i = 0; i < 7; i++) {
    const ts = mondayTs + i * 86_400_000
    const dd = new Date(ts)
    const label = `${String(dd.getUTCDate()).padStart(2, '0')}.${String(dd.getUTCMonth() + 1).padStart(2, '0')}.${dd.getUTCFullYear()}`
    if (dateCols.includes(label)) week.push(label)
  }
  if (week.length) return week
  return dateCols.slice(0, 7)
}

/** @param {string} val @returns {{ open: string, close: string } | null} */
function parseKrasnoeDayCell(val) {
  const v = cleanText(val || '')
  if (!v || /закрыт|выход/i.test(v)) return null
  if (/закрыт.*сезон/i.test(v)) return null
  const oc = v.match(/(\d{1,2}[:.]\d{2})\s*[-–—]\s*(\d{1,2}[:.]\d{2})/)
  if (oc) {
    return {
      open: oc[1].replace('.', ':'),
      close: oc[2].replace('.', ':'),
    }
  }
  if (/открыт/i.test(v) && !/закрыт/i.test(v)) return { open: '', close: '' }
  return null
}

/**
 * @param {string} name
 * @param {Record<string, string>} row
 * @param {string[]} weekCols
 */
function krasnoeFacilityWeekPeriods(name, row, weekCols) {
  /** @type {{ days: string, open: string, close: string }[]} */
  const raw = []
  for (const col of weekCols) {
    const wi = weekdayIndexFromDateHeader(col)
    if (wi == null) continue
    const cell = parseKrasnoeDayCell(row[col])
    if (!cell?.open || !cell?.close) continue
    raw.push({ days: WEEKDAY_NAMES[wi], open: cell.open, close: cell.close })
  }
  return groupHoursPeriods(raw) || []
}

/** @param {string} t @returns {number | null} */
function krasnoeTimeMins(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/**
 * Touching facility windows (№2 до 13:00, №1 с 13:00) intersect to a
 * zero-length point; fall back to that weekday's facility union instead of
 * showing «13:00–13:00» on the card.
 * @param {{ name: string, periods: { days: string, open: string, close: string }[] }[]} facilities
 * @param {{ days: string, open: string, close: string }[] | null} cardPeriods
 */
function repairKrasnoeZeroLengthCardPeriods(facilities, cardPeriods) {
  if (!cardPeriods?.length) return cardPeriods
  /** @type {({ open: number, close: number } | null)[]} */
  const union = Array.from({ length: 7 }, () => null)
  for (const f of facilities) {
    for (const p of f.periods || []) {
      const parsed = parseCardDaysLabel(p.days || '')
      if (!parsed.indices) continue
      const open = krasnoeTimeMins(normalizeCardTime(p.open))
      const close = krasnoeTimeMins(normalizeCardTime(p.close))
      if (open == null || close == null || open >= close) continue
      for (const i of parsed.indices) {
        const cur = union[i]
        union[i] = cur
          ? { open: Math.min(cur.open, open), close: Math.max(cur.close, close) }
          : { open, close }
      }
    }
  }

  let changed = false
  /** @type {{ days: string, open: string, close: string }[]} */
  const mapped = []
  const fmt = (mins) => `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`
  for (const row of cardPeriods) {
    const open = krasnoeTimeMins(row.open)
    const close = krasnoeTimeMins(row.close)
    if (open == null || close == null || open < close) {
      mapped.push(row)
      continue
    }
    changed = true
    const parsed = parseCardDaysLabel(row.days || '')
    if (!parsed.indices) continue
    let minOpen = Infinity
    let maxClose = -Infinity
    for (const i of parsed.indices) {
      const u = union[i]
      if (!u) continue
      minOpen = Math.min(minOpen, u.open)
      maxClose = Math.max(maxClose, u.close)
    }
    if (minOpen === Infinity || minOpen >= maxClose) continue
    mapped.push({ days: row.days, open: fmt(minOpen), close: fmt(maxClose) })
  }
  if (!changed) return cardPeriods
  return groupHoursPeriods(mapped) || (mapped.length ? mapped : null)
}

/**
 * @param {string} csv
 * @param {{ now?: Date }} [opts]
 */
export function parseHoursFromCsv(csv, opts = {}) {
  const now = opts.now instanceof Date ? opts.now : new Date()
  const { header, rows } = parseCsv(csv)
  const dateCol = pickScheduleDateColumn(header)
  if (!dateCol) {
    return {
      hours: hoursSnapshot({
        resortId: 'krasnoe-ozero',
        sourceUrl: HOURS_PAGE_URL,
        summary: 'Нет данных о режиме склонов',
        status: 'partial',
        // Unknown schedule → fail-soft closed for badges.
        slopesOpen: false,
      }),
      important: [],
    }
  }

  const allSkiRows = rows.filter((r) => {
    const name = cleanText(r['Наименование'] || '')
    const cat = cleanText(r['Категория'] || '')
    return (
      /подъем|подъём|трасс/i.test(name) ||
      (/инфраструктура/i.test(cat) && /трасс/i.test(name))
    )
  })
  // grafik/ widget hides non-«да» rows when no service-id filter — prefer those.
  const visibleSkiRows = allSkiRows.filter((r) => isDisplayYes(r['отображение']))
  const skiRows = visibleSkiRows.length ? visibleSkiRows : allSkiRows

  const lifts = []
  const slopes = []
  for (const r of skiRows) {
    const name = cleanText(r['Наименование'] || '')
    const val = cleanText(r[dateCol] || '')
    const entry = { name, val }
    if (/подъем|подъём/i.test(name)) lifts.push(entry)
    else slopes.push(entry)
  }

  const weekCols = pickWeekDateColumns(header, now)
  /** @type {{ name: string, periods: { days: string, open: string, close: string }[] }[]} */
  const facilities = []
  /** @type {{ days: string, open: string, close: string }[]} */
  const periods = []
  const bits = []
  // Daytime open/close or «открыт(а)» on a lift/slope = working alpine.
  // Leftover «закрыта до сезона» on other trails is partial, not resort-wide
  // until_season (evening close times ≠ season closed).
  const hasWorkingAlpine = [...lifts, ...slopes].some((e) => {
    const v = e.val
    if (!v) return false
    if (/\d{1,2}[:.]\d{2}\s*[-–—]\s*\d{1,2}[:.]\d{2}/.test(v)) return true
    return /открыт/i.test(v) && !/закрыт/i.test(v)
  })
  const anyUntilSeason = [...lifts, ...slopes].some((e) =>
    /закрыт.*сезон/i.test(e.val),
  )
  const closedUntilSeason = anyUntilSeason && !hasWorkingAlpine
  const allClosed = [...lifts, ...slopes].every(
    (e) => !e.val || /закрыт|выход/i.test(e.val),
  )

  for (const e of [...lifts, ...slopes].slice(0, 8)) {
    if (e.val) bits.push(`${e.name}: ${e.val}`)
  }

  for (const r of skiRows) {
    const name = cleanText(r['Наименование'] || '')
    if (!weekCols.length) continue
    const bands = krasnoeFacilityWeekPeriods(name, r, weekCols)
    if (!bands.length) continue
    facilities.push({ name, periods: bands })
    for (const p of bands) {
      periods.push({ days: `${name} · ${p.days}`, open: p.open, close: p.close })
    }
  }

  const cardPeriods = repairKrasnoeZeroLengthCardPeriods(
    facilities,
    mergeIgoraSlopeHoursForCard(facilities),
  )

  let summary = cardPeriods?.length
    ? formatCardHoursFromPeriods(cardPeriods) ||
      cardPeriods.map((p) => `${p.days}: ${p.open}–${p.close}`).join('\n')
    : bits.slice(0, 4).join('\n') || 'Нет данных о режиме склонов'
  if (!cardPeriods?.length && allClosed && /закрыт/i.test(bits.join(' '))) {
    summary = bits.slice(0, 4).join('\n') || 'Закрыто'
  }

  const pack = {
    closedUntilSeason,
    allClosed,
    slopesCount: slopes.length,
    dateCol,
    hasWorkingAlpine,
  }
  const important = detectKrasnoeImportantFromFlags(pack, HOURS_PAGE_URL)
  const slopeStatus = detectKrasnoeSlopeStatus(pack, { header, rows, dateCol })
  // Ignore slopeStatus.note / brushesOpen: cushion ops belong to Progression Spot.

  return {
    hours: hoursSnapshot({
      resortId: 'krasnoe-ozero',
      sourceUrl: HOURS_PAGE_URL,
      summary,
      periods,
      cardPeriods: cardPeriods || undefined,
      status: periods.length || bits.length || closedUntilSeason ? 'ok' : 'partial',
      slopesOpen: slopeStatus.slopesOpen,
    }),
    important,
  }
}

/**
 * @param {string} html
 */
function extractIvideon(html) {
  const $ = loadHtml(html)
  const urls = []
  $('[data-videolazy-id]').each((_, el) => {
    const id = $(el).attr('data-videolazy-id')
    if (id) urls.push(id)
  })
  return [...new Set(urls)].filter((u) => /ivideon/i.test(u))
}

/** Hourly columns on the ski-pass sheet (будни / выходные). */
const KRASNOE_HOUR_SLOTS = [
  { duration: '1 час', weekday: '1 час будни', weekend: '1 час выходные', weekdayAlt: '1 час' },
  { duration: '2 часа', weekday: '2 часа будни', weekend: '2 часа выходные', weekdayAlt: '2 часа' },
  { duration: '3 часа', weekday: '3 часа будни', weekend: '3 часа выходные' },
  { duration: '4 часа', weekday: '4 часа будни', weekend: '4 часа выходные' },
  { duration: '5 часов', weekday: '5 часов будни', weekend: '5 часов выходные' },
  { duration: '6 часов', weekday: '6 часов будни', weekend: '6 часов выходные' },
]

/** Pass-pack columns on the same sheet. */
const KRASNOE_PASS_SLOTS = [
  { duration: '1 проход', key: '1 проход' },
  { duration: '7 проходов', key: '7 проходов' },
  { duration: '15 проходов', key: '15 проходов' },
]

/** Card-price / pass-retention footnotes that belong in the top БСК table only. */
const KRASNOE_BSK_PRICE_RE =
  /стоимость\s+бск\s*[-–—:]?\s*(\d[\d\s]*)\s*(?:руб\.?|₽)?/i
const KRASNOE_PASS_RETENTION_RE =
  /проходы\s+сохраняются(?:\s+до\s+конца\s+сезона(?:\s+[\d/.]+)?)?/i

/**
 * Pull БСК card price from a CSV «Уточнение» footnote.
 * @param {string | undefined} note
 * @returns {number | null}
 */
export function extractKrasnoeBskPrice(note) {
  const m = String(note || '').match(KRASNOE_BSK_PRICE_RE)
  return m ? parsePrice(m[1]) : null
}

/**
 * Pull pass-retention caption (e.g. «проходы сохраняются до конца сезона 26/27»).
 * @param {string | undefined} note
 * @returns {string | undefined}
 */
export function extractKrasnoePassRetention(note) {
  const m = String(note || '').match(KRASNOE_PASS_RETENTION_RE)
  return m ? cleanText(m[0]) : undefined
}

/**
 * Drop БСК card-price and pass-retention captions from a footnote.
 * Shared so tariff tables do not repeat «Стоимость БСК…» / «проходы сохраняются…».
 * @param {string | null | undefined} note
 * @returns {string | undefined}
 */
export function stripKrasnoeBskCaptions(note) {
  if (!note?.trim()) return undefined
  let t = String(note)
  t = t.replace(new RegExp(KRASNOE_BSK_PRICE_RE.source, 'gi'), '')
  t = t.replace(new RegExp(KRASNOE_PASS_RETENTION_RE.source, 'gi'), '')
  t = t
    .replace(/\s*,\s*,+/g, ',')
    .replace(/^[\s,;.\-–—]+|[\s,;.\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return t || undefined
}

/**
 * Ensure a single top «Стоимость БСК» table and strip card/retention captions
 * from every other group (row + group notes). Idempotent for enrich / re-scrape.
 * @param {object[]} groups
 * @returns {object[]}
 */
export function ensureKrasnoeBskTopTable(groups) {
  if (!Array.isArray(groups) || !groups.length) return groups || []

  let bskPrice = null
  /** @type {string | undefined} */
  let retention

  const rest = []
  for (const group of groups) {
    if (/^стоимость\s+бск$/i.test(cleanText(group.category || ''))) {
      for (const row of group.rows || []) {
        const cell = row.prices?.find((p) => p?.price != null)
        if (cell?.price != null && bskPrice == null) bskPrice = cell.price
        const rowNote = row.note || group.note
        if (bskPrice == null) bskPrice = extractKrasnoeBskPrice(rowNote)
        retention = retention || extractKrasnoePassRetention(rowNote)
        // Already-normalized БСК table keeps the retention caption as row.note.
        if (!retention && row.note && !KRASNOE_BSK_PRICE_RE.test(row.note)) {
          retention = cleanText(row.note) || undefined
        }
      }
      continue
    }

    const nextRows = (group.rows || []).map((row) => {
      bskPrice = bskPrice ?? extractKrasnoeBskPrice(row.note)
      retention = retention || extractKrasnoePassRetention(row.note)
      const note = stripKrasnoeBskCaptions(row.note)
      const next = { ...row }
      if (note) next.note = note
      else delete next.note
      return next
    })
    bskPrice = bskPrice ?? extractKrasnoeBskPrice(group.note)
    retention = retention || extractKrasnoePassRetention(group.note)
    const groupNote = stripKrasnoeBskCaptions(group.note)
    const nextGroup = { ...group, rows: nextRows }
    if (groupNote) nextGroup.note = groupNote
    else delete nextGroup.note
    rest.push(nextGroup)
  }

  if (bskPrice == null) return rest

  const bskRow = {
    name: 'Ски-пасс',
    prices: [{ price: bskPrice, rawText: String(bskPrice) }],
  }
  if (retention) bskRow.note = retention

  return [
    {
      category: 'Стоимость БСК',
      columns: ['Цена'],
      rows: [bskRow],
    },
    ...rest,
  ]
}

/**
 * Build skipass groups from CSV rows (site widget structure).
 * Official sheet publishes 1–6 hour weekday/weekend cells and pass packs —
 * not only the 1-hour columns.
 * БСК card price + pass-retention caption live in one top table; other
 * tariff tables keep no БСК / «проходы сохраняются» captions under names.
 * @param {Record<string, string>[]} rows
 */
export function parseKrasnoeSkipassGroups(rows) {
  /** @type {{ category: string, columns: string[], rows: object[], note?: string }[]} */
  const groups = []
  const dayColumns = ['Будни', 'Выходные']

  for (const row of rows) {
    const pageKey = cleanText(row['Ключ страницы'] || '')
    const show = cleanText(row['Показывать'] || '').toLowerCase()
    if (pageKey !== 'ski-pass' || show !== 'yes') continue
    const name = cleanText(row['Название'] || '')
    if (!name) continue
    // Footnotes stay on the CSV row for БСК extraction; not copied onto tariffs.
    const note = cleanText(row['Уточнение'] || '') || undefined

    /** @type {{ name: string, duration?: string, prices: object[], note?: string }[]} */
    const hourRows = []
    for (const slot of KRASNOE_HOUR_SLOTS) {
      const wdRaw = row[slot.weekday] ?? (slot.weekdayAlt ? row[slot.weekdayAlt] : '') ?? ''
      const weRaw = row[slot.weekend] ?? ''
      const weekday = parsePrice(wdRaw)
      const weekend = parsePrice(weRaw)
      if (weekday == null && weekend == null) continue
      hourRows.push({
        name: 'Ски-пасс',
        duration: slot.duration,
        prices: [
          { price: weekday, rawText: String(wdRaw) },
          { price: weekend, rawText: String(weRaw) },
        ],
        // Keep raw footnote briefly so ensureKrasnoeBskTopTable can harvest БСК / retention.
        ...(note ? { note } : {}),
      })
    }
    if (hourRows.length) {
      const hourName = /проход/i.test(name)
        ? name
        : /час/i.test(name)
          ? name
          : `${name} (часы)`
      groups.push({
        category: hourName,
        columns: [...dayColumns],
        rows: hourRows,
      })
    }

    /** @type {{ name: string, duration?: string, prices: object[], note?: string }[]} */
    const passRows = []
    for (const slot of KRASNOE_PASS_SLOTS) {
      const raw = row[slot.key] ?? ''
      const price = parsePrice(raw)
      if (price == null) continue
      passRows.push({
        name: 'Ски-пасс',
        duration: slot.duration,
        prices: [{ price, rawText: String(raw) }],
        ...(note ? { note } : {}),
      })
    }
    if (passRows.length) {
      const passName = /\(проходы\)/i.test(name)
        ? name
        : /час/i.test(name)
          ? name.replace(/\(часы\)/i, '(проходы)').replace(/часы/i, 'проходы')
          : `${name} (проходы)`
      groups.push({
        category: passName,
        columns: ['Цена'],
        rows: passRows,
        ...(note ? { note } : {}),
      })
    }
  }

  return ensureKrasnoeBskTopTable(groups)
}

/**
 * Prices via public Google Sheets CSV; hours via schedule CSV (same workbook).
 * @returns {Promise<object>}
 */
export async function scrapeKrasnoeOzero() {
  const resortId = 'krasnoe-ozero'
  try {
    const csv = await fetchUrl(CSV_URL)
    await sleep()
    let hoursCsv = ''
    try {
      hoursCsv = await fetchUrl(HOURS_CSV_URL)
    } catch {
      hoursCsv = ''
    }
    await sleep()
    let camHtml = ''
    try {
      camHtml = await fetchUrl(WEBCAM_URL)
    } catch {
      camHtml = ''
    }

    const { header, rows } = parseCsv(csv)
    if (!header.length) throw new Error('CSV пустой')
    const groups = parseKrasnoeSkipassGroups(rows)

    const hoursPack = hoursCsv
      ? parseHoursFromCsv(hoursCsv)
      : {
          hours: hoursSnapshot({
            resortId,
            sourceUrl: HOURS_PAGE_URL,
            summary: 'Нет данных о режиме склонов',
            status: 'partial',
          }),
          important: [],
        }

    const embeds = camHtml ? extractIvideon(camHtml) : []

    let tgItems = []
    let tgFetched = false
    try {
      await sleep()
      const tg = await fetchKrasnoeTelegramImportant()
      tgItems = tg.items
      tgFetched = tg.tgFetched
    } catch {
      tgItems = []
      tgFetched = false
    }

    // Opening postponed: schedule still «закрыты до сезона» → drop TG season-open posts
    // so they cannot lift «Закрыто до сезона» on the card after the next scrape.
    const slopesClosed = (hoursPack.important || []).some(
      (i) => i && i.id === 'krasnoe-slopes-closed',
    )
    if (slopesClosed && tgItems.length) {
      tgItems = tgItems.filter(
        (i) => !isSeasonOpeningAnnouncement(`${i.title || ''} ${i.body || ''}`),
      )
    }

    return {
      resortId,
      prices: priceSnapshot({
        resortId,
        sourceUrl: PAGE_URL,
        groups,
        status: groups.length ? 'ok' : 'partial',
        note: groups.length
          ? undefined
          : 'Цены на ски-пассы на сайте не найдены',
      }),
      hours: hoursPack.hours,
      webcamUrl: WEBCAM_URL,
      // ivideon embed stays on splash / no playable video in-page — link-only.
      cameraEmbeds: embeds.filter(() => false),
      important: [...(hoursPack.important || []), ...tgItems],
      // Keep previous krasnoe-tg-* cards when the public TG preview is unreachable.
      clearImportantPrefixes: tgFetched,
    }
  } catch (err) {
    return {
      resortId,
      error: String(err?.message || err),
      prices: priceSnapshot({
        resortId,
        sourceUrl: PAGE_URL,
        items: [],
        status: 'failed',
        note: String(err?.message || err),
      }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: HOURS_PAGE_URL,
        summary: 'Не удалось обновить часы',
        status: 'failed',
      }),
      webcamUrl: WEBCAM_URL,
    }
  }
}
