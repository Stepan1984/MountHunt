import { fetchUrl, sleep } from '../lib/http.mjs'
import { detectPuhtolovaImportant } from '../lib/important.mjs'
import {
  formatCardHoursFromPeriods,
  stripWeekdayAbbrDots,
} from '../lib/card-hours-format.mjs'
import {
  cleanText,
  extractIframeSrcs,
  hoursSnapshot,
  loadHtml,
  nowIso,
  parsePrice,
  priceSnapshot,
  tableRows,
} from '../lib/parse.mjs'
import { PUHT_HOURS_URL } from '../lib/puhtolova-working.mjs'
import { detectPuhtolovaSlopeStatus } from '../lib/slope-status.mjs'

const PRICES_URL = 'https://puhgora.ru/uslugi/ceny-na-podyomniki'
const WEBCAM_URL = 'https://puhgora.ru/web-camera'
export const PUHT_NEWS_URL = 'https://puhgora.ru/o-kurorte/novosti-i-akcii'
export { PUHT_HOURS_URL }

const WEEKDAY = 'Будние дни'
const WEEKEND = 'Выходные и праздничные дни'

/**
 * Closest preceding h3 (tables may sit inside wrappers — walk parents).
 * @param {import('cheerio').CheerioAPI} $
 * @param {import('cheerio').Cheerio} $table
 */
function precedingH3($, $table) {
  let $el = $table
  for (let i = 0; i < 8; i++) {
    const $h = $el.prevAll('h3').first()
    if ($h.length) {
      const text = cleanText($h.text())
      if (text) return text
    }
    const parent = $el.parent()
    if (!parent.length || parent.is('body') || parent.is('html')) break
    $el = parent
  }
  return ''
}

/** Soften ALL-CAPS site labels for visitor UI. */
function softenLabel(raw) {
  const t = cleanText(String(raw || ''))
  if (!t) return t
  if (t.length > 4 && t === t.toLocaleUpperCase('ru')) {
    return t.charAt(0) + t.slice(1).toLocaleLowerCase('ru')
  }
  return t
}

/** Strip footnote stars like «3 *» / «3*» from age-band headers. */
function cleanAgeLabel(raw) {
  const t = softenLabel(String(raw || '').replace(/\s*\d+\s*\*+\s*$/g, '').trim())
  if (!t) return t
  return t.charAt(0).toLocaleUpperCase('ru') + t.slice(1)
}

/**
 * Parse one tariff cell: plain RUB, «N руб. в час», «+80 в час», «Бесплатно…».
 * @param {string} cell
 * @returns {{ price: number | null, rawText?: string, note?: string } | null}
 */
function parseTariffCell(cell) {
  const raw = cleanText(cell)
  if (!raw) return { price: null }

  if (/бесплат/i.test(raw)) {
    return { price: null, rawText: raw, note: raw }
  }

  const plusHour = raw.match(/^\+\s*(\d[\d\s]*)\s*(?:руб\.?)?\s*в\s*час/i)
  if (plusHour) {
    const price = parsePrice(plusHour[1])
    return {
      price: price ?? null,
      rawText: raw,
      note: price != null ? `+${price.toLocaleString('ru-RU')} ₽/час после 3 ч` : raw,
    }
  }

  const perHour = raw.match(/^(\d[\d\s]*)\s*руб\.?\s*в\s*час/i)
  if (perHour) {
    const price = parsePrice(perHour[1])
    return price == null
      ? { price: null, rawText: raw }
      : { price, rawText: raw, note: '₽/час' }
  }

  const flatRub = raw.match(/^(\d[\d\s]*)\s*руб\.?\s*$/i)
  if (flatRub) {
    const price = parsePrice(flatRub[1])
    return price == null ? { price: null, rawText: raw } : { price, rawText: raw }
  }

  if (/^\d[\d\s.,]*$/.test(raw.replace(/руб\.?/gi, '').trim())) {
    const price = parsePrice(raw)
    // Keep cheap lift tickets (e.g. учебный 40 ₽); reject noise only.
    if (price == null || price < 1 || price > 200000) return { price: null, rawText: raw }
    return { price, rawText: raw }
  }

  return { price: null, rawText: raw }
}

function isSectionHeaderRow(label) {
  return /^(цены по|сезонные абонементы|бугельн)/i.test(cleanText(label || ''))
}

/**
 * Pad/truncate price cells to column count; colspan-collapsed single values
 * (учебный склон) fill both day columns when only one price cell is present.
 * @param {string[]} cells
 * @param {number} colCount
 */
function cellsToPrices(cells, colCount) {
  /** @type {{ price: number | null, rawText?: string, note?: string }[]} */
  const prices = []
  const values = cells.map((c) => parseTariffCell(c))
  if (colCount === 2 && values.length === 1 && values[0] && (values[0].price != null || values[0].note)) {
    return [values[0], { ...values[0] }]
  }
  for (let i = 0; i < colCount; i++) {
    prices.push(values[i] || { price: null })
  }
  return prices
}

function rowHasPrice(prices) {
  return prices.some((p) => p.price != null || (p.note && /бесплат|\+|₽/i.test(p.note)))
}

/**
 * Main slopes: nested Будние/Выходные × детский/взрослый.
 * @param {string[][]} rows
 * @param {string} category
 */
function parseMainSlopesTable(rows, category) {
  const ageIdx = rows.findIndex(
    (r) =>
      r.filter((c) => /детск/i.test(c)).length >= 1 &&
      r.filter((c) => /взросл/i.test(c)).length >= 1 &&
      r.length >= 5,
  )
  if (ageIdx < 0) return null

  const ageRow = rows[ageIdx]
  const leaf = ageRow.slice(1).map(cleanAgeLabel)
  if (leaf.length < 4) return null
  const columns = leaf.slice(0, 4)
  const columnGroups = [
    { label: WEEKDAY, span: 2 },
    { label: WEEKEND, span: 2 },
  ]

  /** @type {{ name: string, prices: object[], note?: string }[]} */
  const out = []
  for (const row of rows.slice(ageIdx + 1)) {
    const name = cleanText(row[0] || '')
    if (!name || isSectionHeaderRow(name)) continue
    const prices = cellsToPrices(row.slice(1), columns.length)
    if (!rowHasPrice(prices)) continue
    out.push({ name, prices })
  }
  if (!out.length) return null
  return {
    category,
    columns,
    columnGroups,
    rows: out,
    note: 'Оформление бесконтактной карты (ски-пасса) — 150 ₽; карта остаётся у гостя.',
  }
}

/**
 * Simple weekday/weekend table (учебный / ватрушки).
 * @param {string[][]} rows
 * @param {string} category
 */
function parseDayBandTable(rows, category) {
  const headerIdx = rows.findIndex((r) =>
    r.some((c) => /будн/i.test(c)) && r.some((c) => /выходн|празднич/i.test(c)),
  )
  if (headerIdx < 0) return null
  const columns = [WEEKDAY, WEEKEND]
  /** @type {{ name: string, prices: object[] }[]} */
  const out = []
  for (const row of rows.slice(headerIdx + 1)) {
    const name = cleanText(row[0] || '')
    if (!name || isSectionHeaderRow(name)) continue
    // Duration-only labels («3 часа», «Один подъём») stay as the tariff name.
    const prices = cellsToPrices(row.slice(1), columns.length)
    if (!rowHasPrice(prices)) continue
    out.push({ name, prices })
  }
  if (!out.length) return null
  return { category, columns, rows: out }
}

/**
 * Rental: nested Будние/Выходные × duration bands; flat «N руб. в час» rows keep
 * prices in the matching day columns.
 * @param {string[][]} rows
 * @param {string} category
 */
function parseRentalTable(rows, category) {
  const durIdx = rows.findIndex(
    (r) => r.filter((c) => /час/i.test(c)).length >= 3 && !/будн|выходн/i.test(r[0] || ''),
  )
  if (durIdx < 0) return null

  const durations = rows[durIdx].map(cleanText).filter(Boolean)
  // Expect 8 leaf bands (4 weekday + 4 weekend); tolerate slight site quirks.
  const columns = durations.slice(0, 8)
  if (columns.length < 4) return null
  const mid = Math.floor(columns.length / 2)
  const columnGroups = [
    { label: WEEKDAY, span: mid },
    { label: WEEKEND, span: columns.length - mid },
  ]

  /** @type {{ name: string, prices: object[] }[]} */
  const out = []
  for (const row of rows.slice(durIdx + 1)) {
    const name = cleanText(row[0] || '')
    if (!name) continue
    const cells = row.slice(1)
    // Flat «N руб. в час» / single flat RUB — place under weekday (+ weekend if two).
    if (
      cells.length <= 2 &&
      cells.every((c) => /руб/i.test(c) || /^\d/.test(c))
    ) {
      const prices = Array.from({ length: columns.length }, () => ({ price: null }))
      const first = parseTariffCell(cells[0] || '')
      const second = cells[1] ? parseTariffCell(cells[1]) : null
      if (first.price != null || first.note) prices[0] = first
      if (second && (second.price != null || second.note)) {
        prices[mid] = second
      } else if (first.price != null || first.note) {
        // Same flat rate both day bands when site shows one value.
        prices[mid] = { ...first }
      }
      if (!rowHasPrice(prices)) continue
      out.push({ name, prices })
      continue
    }

    const prices = cellsToPrices(cells, columns.length)
    if (!rowHasPrice(prices)) continue
    out.push({ name, prices })
  }
  if (!out.length) return null
  return { category, columns, columnGroups, rows: out }
}

/** @param {number} n */
function pad2(n) {
  return String(n).padStart(2, '0')
}

/**
 * Visible page text without scripts, styles or HTML comments.
 * @param {import('cheerio').CheerioAPI} $
 */
function visiblePageText($) {
  const $body = $('body').clone()
  $body.find('script, style, noscript, template').remove()
  return cleanText($body.text())
}

/**
 * Explicit winter season heading, e.g. «в зимний сезон 2026-2027».
 * Undated tables must not be moved to an arbitrary next year.
 * @param {string} html
 * @returns {{ startYear: number, endYear: number } | null}
 */
function parseSeasonAnchor(html) {
  const $ = loadHtml(String(html || '').replace(/<!--[\s\S]*?-->/g, ''))
  const text = visiblePageText($)
  const m = text.match(/сезон[^\d]{0,20}(\d{4})\s*[-–—/]\s*(\d{2,4})/i)
  if (!m) return null
  const startYear = Number(m[1])
  let endYear = Number(m[2])
  if (m[2].length === 2) endYear = Math.floor(startYear / 100) * 100 + endYear
  if (endYear <= startYear) endYear += 100
  if (endYear !== startYear + 1) return null
  return { startYear, endYear }
}

/**
 * Parse a holiday date label like «31 декабря», «1 января», «2 - 9 января».
 * @param {string} raw
 * @param {{ startYear: number, endYear: number }} anchor
 */
function parseHolidayDateLabel(raw, anchor) {
  const text = cleanText(raw).replace(/\.$/, '')
  const m = text.match(
    /^(\d{1,2})(?:\s*[–—−-]\s*(\d{1,2}))?\s+(январ[яь]|декабр[яь])(?:\s+(\d{4}))?$/i,
  )
  if (!m) return null
  const dd1 = Number(m[1])
  const dd2 = m[2] ? Number(m[2]) : dd1
  const mm = /^январ/i.test(m[3]) ? 1 : 12
  const explicitYear = m[4] ? Number(m[4]) : null
  const year1 = explicitYear ?? (mm === 12 ? anchor.startYear : anchor.endYear)
  const year2 = year1
  const isoFor = (y, d) => {
    const dt = new Date(Date.UTC(y, mm - 1, d))
    if (
      dt.getUTCFullYear() !== y ||
      dt.getUTCMonth() !== mm - 1 ||
      dt.getUTCDate() !== d
    ) {
      return null
    }
    return `${y}-${pad2(mm)}-${pad2(d)}`
  }
  const startDate = isoFor(year1, dd1)
  const endDate = isoFor(year2, dd2)
  if (!startDate || !endDate || endDate < startDate) return null
  const seasonStart = `${anchor.startYear}-12-01`
  const seasonEnd = `${anchor.endYear}-01-31`
  if (startDate < seasonStart || endDate > seasonEnd) return null
  const days = dd1 === dd2 ? `${pad2(dd1)}.${pad2(mm)}` : `${pad2(dd1)}.${pad2(mm)}–${pad2(dd2)}.${pad2(mm)}`
  return { days, startDate, endDate }
}

/**
 * @param {{ label: string, open: string, close: string }[]} rows
 * @param {{ startYear: number, endYear: number }} anchor
 * @param {number} nowMs
 */
function buildHolidayPeriods(rows, anchor, nowMs) {
  const periods = []
  for (const row of rows) {
    const date = parseHolidayDateLabel(row.label, anchor)
    if (!date) continue
    const open = cleanText(row.open)
    const close = cleanText(row.close)
    if (!open || !close) continue
    periods.push({ days: date.days, open, close, endDate: date.endDate })
  }
  if (!periods.length) return []
  const todayMsk = new Date(nowMs + 3 * 3600_000).toISOString().slice(0, 10)
  const lastEndDate = periods.reduce((max, p) => (p.endDate > max ? p.endDate : max), '')
  return todayMsk <= lastEndDate ? periods : []
}

/**
 * Holiday hours from the visible official New Year table (2026–27 season only).
 * @param {string} html
 * @param {number} [nowMs]
 * @returns {{ days: string, open: string, close: string, endDate: string }[]}
 */
export function parsePuhtolovaHolidayPeriods(html, nowMs = Date.now()) {
  const anchor = parseSeasonAnchor(html)
  if (!anchor) return []
  const $ = loadHtml(String(html || '').replace(/<!--[\s\S]*?-->/g, ''))
  /** @type {{ label: string, open: string, close: string }[]} */
  const rows = []
  $('h1, h2, h3, h4, h5').each((_, el) => {
    if (rows.length) return false
    const heading = cleanText($(el).text())
    if (!/новогодн|праздничн/i.test(heading)) return
    let $cur = $(el).next()
    while ($cur.length) {
      if ($cur.is('h1, h2, h3, h4, h5')) break
      const $table = $cur.is('table') ? $cur : $cur.find('table').first()
      if ($table.length) {
        for (const row of tableRows($, $table)) {
          if (row.length < 2) continue
          const hours = cleanText(row[1])
          const tm = hours.match(/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/)
          if (!tm) continue
          rows.push({ label: row[0], open: tm[1], close: tm[2] })
        }
        break
      }
      $cur = $cur.next()
    }
  })
  return buildHolidayPeriods(rows, anchor, nowMs)
}

/**
 * Parse all price tables from the Puhtolova lifts/rental page HTML.
 * @param {string} html
 * @returns {{ groups: object[] }}
 */
export function parsePuhtolovaPriceGroups(html) {
  const $ = loadHtml(html)
  /** @type {object[]} */
  const groups = []

  $('table').each((_, table) => {
    const $table = $(table)
    const rows = tableRows($, $table)
    if (rows.length < 2) return

    const heading =
      precedingH3($, $table) ||
      (groups.length === 0 ? 'Подъёмники основные склоны' : '')
    const category = softenLabel(heading) || 'Тарифы'

    let parsed = null
    if (/прокат/i.test(category)) {
      parsed = parseRentalTable(rows, category)
    } else if (
      rows.some(
        (r) =>
          r.filter((c) => /детск/i.test(c)).length &&
          r.filter((c) => /взросл/i.test(c)).length,
      )
    ) {
      parsed = parseMainSlopesTable(rows, category)
    } else {
      parsed = parseDayBandTable(rows, category)
    }

    if (parsed?.rows?.length) groups.push(parsed)
  })

  return { groups }
}

/**
 * @returns {Promise<object>}
 */
export async function scrapePuhtolovaGora() {
  const resortId = 'puhtolova-gora'
  try {
    const pricesHtml = await fetchUrl(PRICES_URL)
    await sleep()
    const hoursHtml = await fetchUrl(PUHT_HOURS_URL)
    await sleep()
    let newsHtml = ''
    try {
      newsHtml = await fetchUrl(PUHT_NEWS_URL)
    } catch {
      newsHtml = ''
    }
    await sleep()
    const camHtml = await fetchUrl(WEBCAM_URL)

    const { groups } = parsePuhtolovaPriceGroups(pricesHtml)

    const $h = loadHtml(hoursHtml)
    const periods = []
    // The summer section also contains the administration's weekly schedule.
    const winter = $h('.text-page__part.win table')
    const tables = winter.length ? winter : $h('table')
    tables.each((ti, table) => {
      const rows = tableRows($h, $h(table))
      if (periods.length) return false
      // Schedule table usually has day names
      const looksLikeSchedule = rows.some((r) => /пн|вт|ср|чт|пт|сб|вс|будн|выходн/i.test(r.join(' ')))
      if (!looksLikeSchedule) return
      for (const row of rows) {
        const days = row[0]
        const hours = row[1] || ''
        if (!days) continue
        if (/25-26\.12|праздничн|каникулы/i.test(days)) continue // skip dated holiday archive noise if mixed
        const oc = hours.match(/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/)
        if (oc) {
          periods.push({ days: cleanText(days), open: oc[1], close: oc[2] })
        } else if (/выходн/i.test(hours) || /выходн/i.test(days)) {
          periods.push({ days: cleanText(days), open: '', close: '' })
        }
      }
    })

    const trimmed = periods.map((p) => ({
      ...p,
      // «пн., вт.» → «пн, вт» (keep commas, drop abbr dots)
      days: stripWeekdayAbbrDots(p.days),
    }))
    const summary =
      formatCardHoursFromPeriods(trimmed) || 'Часто пн–вт выходной'
    const holidayPeriods = parsePuhtolovaHolidayPeriods(hoursHtml)

    const embeds = extractIframeSrcs(loadHtml(camHtml), WEBCAM_URL)
    const important = detectPuhtolovaImportant(newsHtml, PUHT_NEWS_URL, {
      hoursHtml,
      scrapedAt: nowIso(),
    })
    const slopeStatus = detectPuhtolovaSlopeStatus(important)

    return {
      resortId,
      prices: priceSnapshot({
        resortId,
        sourceUrl: PRICES_URL,
        groups,
        status: groups.length ? 'ok' : 'partial',
        note: groups.length
          ? undefined
          : 'Таблица подъёмников на сайте без числовых тарифов (вне сезона?) — смотрите официальную страницу',
      }),
      hours: {
        ...hoursSnapshot({
          resortId,
          sourceUrl: PUHT_HOURS_URL,
          summary,
          periods: trimmed.slice(0, 12),
          status: trimmed.length ? 'ok' : 'partial',
          slopesOpen: slopeStatus.slopesOpen,
        }),
        ...(holidayPeriods.length ? { holidayPeriods } : {}),
      },
      webcamUrl: WEBCAM_URL,
      // ipeye iframe: codec unsupported / no playable stream — link-only.
      cameraEmbeds: embeds.filter(() => false),
      important,
    }
  } catch (err) {
    return {
      resortId,
      error: String(err?.message || err),
      prices: priceSnapshot({
        resortId,
        sourceUrl: PRICES_URL,
        items: [],
        status: 'failed',
        note: String(err?.message || err),
      }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: PUHT_HOURS_URL,
        summary: 'Не удалось обновить часы',
        status: 'failed',
      }),
    }
  }
}

// Both jobs merge managed items and retained VK posts before deciding the flag.
// Do not change timestamps belonging to the primary schedule.
export function reconcilePuhtolova(important, hours, nowMs = Date.now()) {
  const cleaned = important.filter(item => !(item.id === 'puhtolova-off-season'
    && item.body?.startsWith('Сезон закрыт / закрыто до сезона. Горнолыжные склоны откроются')))
  const { slopesOpen } = detectPuhtolovaSlopeStatus(cleaned, nowMs)
  return {
    important: cleaned,
    hours: hours.map(row => {
      if (row.resortId !== 'puhtolova-gora') return row
      const next = { ...row }
      if (slopesOpen === undefined) delete next.slopesOpen
      else next.slopesOpen = slopesOpen
      return next
    }),
  }
}
