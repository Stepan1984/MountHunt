import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchUrl, sleep } from '../lib/http.mjs'
import { detectTuutariImportant } from '../lib/important.mjs'
import { formatCardHoursFromPeriods } from '../lib/card-hours-format.mjs'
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
import { detectTuutariSlopeStatus } from '../lib/slope-status.mjs'

export const TUUTARI_PRICES_URL = 'https://tyytari.ru/prices/lift/'
export const TUUTARI_PRICES_FALLBACK_URL = 'https://tuutari.ru/price.html'
export const TUUTARI_HOURS_URL = 'https://tyytari.ru/'
export const TUUTARI_NEWS_URL = 'https://tyytari.ru/about/news/'
export const TUUTARI_WEBCAM_URL = 'https://tyytari.ru/about/webcam/'

const PRICES_URL = TUUTARI_PRICES_URL
const HOURS_URL = TUUTARI_HOURS_URL
const WEBCAM_URL = TUUTARI_WEBCAM_URL
const NEWS_URL = TUUTARI_NEWS_URL

/** Offline OCR board for per-ride tariffs (not on live 2-park.ru). */
const TUUTARI_LIFT_FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../test/fixtures/tuutari-lift-prices.html',
)

const RIDES_NOTE =
  'Действует только в день покупки. Билет действителен на все подъёмники.'

/**
 * Day label from section heading / nearby copy around a price board.
 * @param {string} blob
 * @param {number} fallbackIndex
 */
function tuutariDayLabel(blob, fallbackIndex = 0) {
  const t = String(blob || '').toLowerCase()
  if (/будн/.test(t)) return 'Будни'
  if (/выходн|празднич/.test(t)) return 'Выходной/праздник'
  return fallbackIndex === 0 ? 'Выходной/праздник' : 'Будни'
}

/**
 * @param {{ category?: string, rows?: { duration?: string }[] } | null | undefined} group
 */
export function isTuutariRideGroup(group) {
  if (!group) return false
  if (/разов/i.test(group.category || '')) return true
  return (group.rows || []).some((r) => /подъ[её]м/i.test(r.duration || ''))
}

/**
 * Prefer live hourly; fill per-ride boards from fixture when live lacks them.
 * @param {{ category: string, columns: string[], rows: object[], note?: string }[]} live
 * @param {{ category: string, columns: string[], rows: object[], note?: string }[]} fixture
 */
export function mergeTuutariPriceGroups(live, fixture) {
  const liveGroups = Array.isArray(live) ? live : []
  const fixtureGroups = Array.isArray(fixture) ? fixture : []
  const liveHourly = liveGroups.filter((g) => !isTuutariRideGroup(g))
  const liveRides = liveGroups.filter((g) => isTuutariRideGroup(g))
  const fixtureHourly = fixtureGroups.filter((g) => !isTuutariRideGroup(g))
  const fixtureRides = fixtureGroups.filter((g) => isTuutariRideGroup(g))
  const hourly = liveHourly.length ? liveHourly : fixtureHourly
  const rides = liveRides.length ? liveRides : fixtureRides
  return [...hourly, ...rides]
}

/**
 * Current 2-park.ru lift board: `.rent-card` grids (no HTML tables).
 * @param {import('cheerio').CheerioAPI} $
 * @returns {{ category: string, columns: string[], rows: object[], note?: string }[]}
 */
function parseTuutariRentCardGroups($) {
  /** @type {{ category: string, columns: string[], rows: object[], note?: string }[]} */
  const groups = []
  const grids = $('.rent-card-grid').toArray()
  for (let gi = 0; gi < grids.length; gi++) {
    const grid = grids[gi]
    const $grid = $(grid)
    const heading = cleanText(
      $grid.prevAll('h1,h2,h3,h4,.rent-section-title').first().text() ||
        $grid.parent().prevAll('h1,h2,h3,h4,.rent-section-title').first().text(),
    )
    const extra = cleanText($grid.prevAll('.rent-extra-info,p').first().text())
    const dayLabel = tuutariDayLabel(`${heading} ${extra}`, gi)
    const isRides =
      /разов/i.test(heading) ||
      $grid.find('.rent-price-row span').toArray().some((el) => /подъ[её]м/i.test(cleanText($(el).text())))

    /** @type {string[]} */
    const columns = []
    /** @type {Map<string, ({ price: number | null, rawText?: string } | null)[]>} */
    const byDuration = new Map()

    $grid.find('.rent-card').each((_, card) => {
      const $card = $(card)
      const colName = cleanText($card.find('h4,h3,.rent-card-title').first().text())
      if (!colName) return
      const colIdx = columns.length
      columns.push(colName)

      $card.find('.rent-price-row').each((__, row) => {
        const spans = $(row)
          .children('span')
          .toArray()
          .map((el) => cleanText($(el).text()))
          .filter(Boolean)
        if (spans.length < 2) return
        const duration = spans[0]
        const rawPrice = spans[spans.length - 1]
        if (!duration || !/\d/.test(duration)) return
        const price = parsePrice(rawPrice)
        if (!byDuration.has(duration)) byDuration.set(duration, [])
        const slot = byDuration.get(duration)
        while (slot.length < colIdx) slot.push({ price: null })
        slot[colIdx] = price == null ? { price: null } : { price, rawText: rawPrice }
      })
    })

    if (!columns.length || !byDuration.size) continue

    /** @type {{ name: string, duration?: string, prices: object[] }[]} */
    const skipassRows = []
    for (const [duration, prices] of byDuration) {
      while (prices.length < columns.length) prices.push({ price: null })
      if (!prices.some((p) => p && p.price != null)) continue
      skipassRows.push({
        name: 'Ски-пасс',
        duration,
        prices: prices.slice(0, columns.length),
      })
    }
    if (skipassRows.length) {
      /** @type {{ category: string, columns: string[], rows: object[], note?: string }} */
      const group = {
        category: isRides ? `Разовые подъёмы · ${dayLabel}` : dayLabel,
        columns,
        rows: skipassRows,
      }
      if (isRides) group.note = RIDES_NOTE
      groups.push(group)
    }
  }
  return groups
}

/**
 * Legacy HTML `<table>` lift tariffs (kept for older snapshots / fallback pages).
 * @param {import('cheerio').CheerioAPI} $
 * @returns {{ category: string, columns: string[], rows: object[] }[]}
 */
function parseTuutariTableGroups($) {
  /** @type {{ category: string, columns: string[], rows: object[] }[]} */
  const groups = []

  $('table').each((ti, table) => {
    const rows = tableRows($, $(table))
    if (rows.length < 2) return
    const header = rows[0].map((h) => h.toLowerCase())
    if (!header.some((h) => /час|взрослый|детск/.test(h))) return

    const prevText = cleanText($(table).prevAll().first().text() || $(table).parent().prev().text())
    const section = cleanText(
      $(table)
        .closest('div')
        .prevAll('h1,h2,h3,h4,p,div')
        .first()
        .text(),
    )
    const dayLabel = tuutariDayLabel(
      `${prevText} ${section} ${$(table).parent().text().slice(0, 200)}`,
      ti,
    )

    const columns = rows[0].slice(1).map((c) => cleanText(c)).filter(Boolean)
    if (!columns.length) return

    /** @type {{ name: string, duration?: string, prices: object[] }[]} */
    const skipassRows = []
    for (const row of rows.slice(1)) {
      const unit = row[0]
      if (!unit || !/\d/.test(unit)) continue
      const prices = []
      let any = false
      for (let c = 1; c < row.length && c - 1 < columns.length; c++) {
        const price = parsePrice(row[c])
        if (price == null) {
          prices.push({ price: null })
          continue
        }
        any = true
        prices.push({ price, rawText: row[c] })
      }
      if (!any) continue
      skipassRows.push({
        name: 'Ски-пасс',
        duration: cleanText(unit),
        prices,
      })
    }
    if (skipassRows.length) {
      groups.push({
        category: dayLabel,
        columns,
        rows: skipassRows,
      })
    }
  })
  return groups
}

/**
 * @param {string} pricesHtml
 */
export function parseTuutariPriceGroups(pricesHtml) {
  const $p = loadHtml(pricesHtml)
  const fromCards = parseTuutariRentCardGroups($p)
  if (fromCards.length) return fromCards
  return parseTuutariTableGroups($p)
}

const TUUTARI_TIME_RANGE =
  '(\\d{1,2})[-.:](\\d{2})\\s*до\\s*(\\d{1,2})[-.:](\\d{2})'

/**
 * @param {string} days
 * @param {RegExpMatchArray} m
 */
function tuutariHoursPeriod(days, m) {
  return {
    days,
    open: `${m[1].padStart(2, '0')}:${m[2]}`,
    close: `${m[3].padStart(2, '0')}:${m[4]}`,
  }
}

/**
 * Parse the homepage «Режим работы парка» block.
 * Current tyytari.ru copy may show weather-dependent «Ближайшие дни»
 * instead of the legacy weekday/weekend lines.
 * @param {string} hoursHtml
 */
export function parseTuutariHours(hoursHtml) {
  const $h = loadHtml(hoursHtml || '<body></body>')
  const body = cleanText($h('body').text())
  const infoText = cleanText($h('.index-info-text').first().text())
  const periods = []
  const idx = body.toLowerCase().lastIndexOf('режим работы парка')
  const slice = idx >= 0 ? body.slice(idx, idx + 280) : body
  const scope = infoText || (idx >= 0 ? slice : '')
  /** @param {string} text @param {string} label */
  const matchIn = (text, label) =>
    text.match(new RegExp(`${label}\\s+с\\s*${TUUTARI_TIME_RANGE}`, 'i'))

  if (scope) {
    const wd = matchIn(scope, 'Будние дни')
    const we = matchIn(scope, 'Выходные дни')
    if (wd) periods.push(tuutariHoursPeriod('будни', wd))
    if (we) periods.push(tuutariHoursPeriod('выходные', we))
    if (!periods.length) {
      const nearest = matchIn(scope, 'Ближайшие дни')
      if (nearest) periods.push(tuutariHoursPeriod('ближайшие дни', nearest))
    }
  }
  if (!periods.length && !infoText) {
    const weekday = matchIn(body, 'Будние дни')
    const weekend = matchIn(body, 'Выходные дни')
    if (weekday && weekend) {
      periods.push(tuutariHoursPeriod('будни', weekday))
      periods.push(tuutariHoursPeriod('выходные', weekend))
    }
  }

  const summary = formatCardHoursFromPeriods(periods) || 'Нет данных о режиме парка'
  return { summary, periods }
}

/**
 * @returns {Promise<{resortId: string, prices: object, hours: object, webcamUrl?: string, cameraEmbeds?: string[], important?: object[], error?: string}>}
 */
export async function scrapeTuutari() {
  const resortId = 'tuutari-park'
  try {
    let pricesHtml = ''
    let pricesSource = PRICES_URL
    try {
      pricesHtml = await fetchUrl(PRICES_URL)
    } catch {
      await sleep()
      pricesHtml = await fetchUrl(TUUTARI_PRICES_FALLBACK_URL)
      pricesSource = TUUTARI_PRICES_FALLBACK_URL
    }
    await sleep()
    const hoursHtml = await fetchUrl(HOURS_URL)
    await sleep()
    let newsHtml = ''
    try {
      newsHtml = await fetchUrl(NEWS_URL)
    } catch {
      newsHtml = ''
    }
    await sleep()
    let camHtml = ''
    try {
      camHtml = await fetchUrl(WEBCAM_URL)
    } catch {
      camHtml = await fetchUrl('https://tuutari.ru/webcam.html')
    }

    let groups = parseTuutariPriceGroups(pricesHtml)
    try {
      const fixtureHtml = readFileSync(TUUTARI_LIFT_FIXTURE, 'utf8')
      groups = mergeTuutariPriceGroups(groups, parseTuutariPriceGroups(fixtureHtml))
    } catch {
      // Fixture missing — keep live parse only.
    }

    const { summary, periods } = parseTuutariHours(hoursHtml)

    const $c = loadHtml(camHtml)
    const embeds = extractIframeSrcs($c, WEBCAM_URL)
    const important = detectTuutariImportant(
      { newsHtml, pricesHtml },
      NEWS_URL,
      { pricesUrl: pricesSource, scrapedAt: nowIso() },
    )
    const slopeStatus = detectTuutariSlopeStatus(important, newsHtml)

    return {
      resortId,
      prices: priceSnapshot({
        resortId,
        sourceUrl: pricesSource,
        groups,
        status: groups.length ? 'ok' : 'partial',
        note: groups.length ? undefined : 'Таблицы цен не удалось прочитать',
      }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: HOURS_URL,
        summary,
        periods,
        status: periods.length || summary.includes('будни') ? 'ok' : 'partial',
        slopesOpen: slopeStatus.slopesOpen,
      }),
      webcamUrl: WEBCAM_URL,
      cameraEmbeds: embeds,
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
        sourceUrl: HOURS_URL,
        summary: 'Не удалось обновить часы',
        status: 'failed',
      }),
    }
  }
}
