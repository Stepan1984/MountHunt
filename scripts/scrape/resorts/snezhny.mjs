import { fetchUrl, sleep } from '../lib/http.mjs'
import {
  formatCardHoursFromPeriods,
  groupHoursPeriods,
  normalizeCardTime,
} from '../lib/card-hours-format.mjs'
import { detectSnezhnyImportant } from '../lib/important.mjs'
import {
  cleanText,
  extractIframeSrcs,
  hoursSnapshot,
  loadHtml,
  parsePrice,
  priceSnapshot,
  tableRows,
} from '../lib/parse.mjs'
import { detectSnezhnySlopeStatus } from '../lib/slope-status.mjs'

const PRICES_URL = 'https://snegny.ru/%d1%81%d0%ba%d0%b8-%d0%bf%d0%b0%d1%81%d1%81%d1%8b/'
const TWOCAM_URL = 'https://snegny.ru/wp-content/themes/snegny/twocam.php'
export const SNEZHNY_HOME_URL = 'https://snegny.ru/'
const HOME_URL = SNEZHNY_HOME_URL
export const SNEZHNY_NEWS_URL = 'https://snegny.ru/category/news/'
export const SNEZHNY_HOURS_URL = 'https://snegny.ru/режим-работы/'
const NEWS_URL = SNEZHNY_NEWS_URL
const HOURS_NOTICE_URL = SNEZHNY_HOURS_URL

const DAY_COLUMNS = [
  'Будни, льготный',
  'Будни, взрослый',
  'Выходные, льготный',
  'Выходные, взрослый',
]

const DAY_ABBR = {
  пн: 'пн',
  вт: 'вт',
  ср: 'ср',
  чт: 'чт',
  пт: 'пт',
  сб: 'сб',
  вс: 'вс',
  понедельник: 'пн',
  вторник: 'вт',
  среда: 'ср',
  четверг: 'чт',
  пятница: 'пт',
  суббота: 'сб',
  воскресенье: 'вс',
}

/**
 * Weekly slope hours from homepage «Режим работы склонов» table.
 * `/режим-работы/` is notices only — schedule lives on the home page.
 * @param {string} homeHtml
 * @returns {{ summary: string, periods: { days: string, open: string, close: string }[] }}
 */
export function parseSnezhnySlopeHours(homeHtml) {
  const $ = loadHtml(homeHtml || '<body></body>')
  /** @type {{ days: string, open: string, close: string }[]} */
  const rawPeriods = []
  const seen = new Set()

  const $box = $('.box_slope_timing').filter((_, el) =>
    /режим\s+работы\s+склон/i.test($(el).find('h3').first().text()),
  )
  const $table = ($box.length ? $box : $.root()).find('table').first()
  for (const row of tableRows($, $table)) {
    if (row.length < 2) continue
    const dayRaw = cleanText(row[0]).toLowerCase().replace(/\./g, '')
    const days = DAY_ABBR[dayRaw]
    if (!days || seen.has(days)) continue
    const openClose = cleanText(row[1]).match(
      /(\d{1,2}[:.]\d{2})\s*(?:[-–—]|до)\s*(\d{1,2}[:.]\d{2})/,
    )
    if (!openClose) continue
    seen.add(days)
    rawPeriods.push({
      days,
      open: normalizeCardTime(openClose[1].replace('.', ':')),
      close: normalizeCardTime(openClose[2].replace('.', ':')),
    })
  }

  if (!rawPeriods.length) {
    return { summary: 'Нет данных о режиме склонов', periods: [] }
  }
  const periods = groupHoursPeriods(rawPeriods) || rawPeriods
  const summary = formatCardHoursFromPeriods(periods) || 'Нет данных о режиме склонов'
  return { summary, periods }
}

/** Follow the holiday schedule link only from the official slope-hours block. */
export function findSnezhnyHolidayHoursUrl(homeHtml) {
  const $ = loadHtml(homeHtml || '<body></body>')
  const links = $('.box_slope_timing').filter((_, el) =>
    /режим\s+работы\s+склон/i.test($(el).find('h3').first().text()),
  ).find('a[href]')
  for (const link of links.toArray()) {
    if (!/режим\s+работы.*новогодн/i.test(cleanText($(link).text()))) continue
    try {
      const url = new URL($(link).attr('href'), HOME_URL)
      if (url.origin === new URL(HOME_URL).origin) return url.href
    } catch { /* malformed link */ }
  }
  return null
}

/** Explicit dated holiday rows, not restaurant hours or an inferred season year. */
export function parseSnezhnyHolidayPeriods(html, nowMs = Date.now()) {
  const $ = loadHtml(html || '<body></body>')
  const article = $('.full_text').filter((_, el) =>
    /режим\s+работы\s+склон/i.test(cleanText($(el).find('h1').first().text())),
  ).first()
  if (!article.length) return []
  const today = new Date(nowMs + 3 * 3600_000).toISOString().slice(0, 10)
  const records = new Map()
  article.find('table').first().each((_, table) => {
    for (const row of tableRows($, $(table))) {
      if (row.length < 2) continue
      const date = cleanText(row[0]).match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})(?:\s*\([^)]*\))?$/)
      const clock = cleanText(row[1]).match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})$/)
      if (!date || !clock) continue
      const [, day, month, rawYear] = date
      const year = rawYear.length === 2 ? `20${rawYear}` : rawYear
      const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
      const timestamp = Date.parse(iso)
      if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== iso || iso < today) continue
      if (!clock.slice(1).every((v) => /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(v))) continue
      records.set(iso, { open: clock[1].padStart(5, '0'), close: clock[2].padStart(5, '0') })
    }
  })
  const periods = []
  const label = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
  for (const [iso, clock] of [...records].sort(([a], [b]) => a.localeCompare(b))) {
    const prev = periods.at(-1)
    if (prev && prev.open === clock.open && prev.close === clock.close &&
        prev.endDate.slice(0, 7) === iso.slice(0, 7) && Date.parse(iso) - Date.parse(prev.endDate) === 86400_000) {
      prev.days = `${prev.days.split('–')[0]}–${label(iso)}`
      prev.endDate = iso
    } else {
      periods.push({ days: label(iso), ...clock, endDate: iso })
    }
  }
  return periods
}

/**
 * @param {import('cheerio').CheerioAPI} $
 * @param {import('cheerio').Element} table
 */
function parseLiftGroup($, table) {
  /** @type {{ name: string, duration?: string, prices: object[] }[]} */
  const rowsOut = []
  const rows = tableRows($, $(table))
  for (const row of rows) {
    if (row.length < 5) continue
    const name = cleanText(row[0])
    if (!name || /будни|суббота|дети|взрослые|количество|почасов/i.test(name)) continue
    if (!/\d/.test(name)) continue
    const prices = []
    let any = false
    for (let i = 0; i < 4; i++) {
      const price = parsePrice(row[i + 1])
      if (price != null) any = true
      prices.push({ price, rawText: row[i + 1] })
    }
    if (!any) continue
    rowsOut.push({
      name: 'Ски-пасс',
      duration: name,
      prices,
    })
  }
  if (!rowsOut.length) return null
  return {
    category: 'Ски-пассы (часы и проходы)',
    columns: [...DAY_COLUMNS],
    rows: rowsOut,
  }
}

/**
 * @param {import('cheerio').CheerioAPI} $
 * @param {import('cheerio').Element} table
 * @param {string} category
 */
function parseNamePriceGroup($, table, category) {
  /** @type {{ name: string, duration?: string, prices: object[] }[]} */
  const rowsOut = []
  for (const row of tableRows($, $(table))) {
    if (row.length < 2) continue
    const name = cleanText(row[0])
    const price = parsePrice(row[1])
    if (!name || price == null) continue
    rowsOut.push({
      name,
      duration: 'сезон',
      prices: [{ price, rawText: row[1] }],
    })
  }
  if (!rowsOut.length) return null
  return {
    category,
    columns: ['Цена'],
    rows: rowsOut,
  }
}

/**
 * @returns {Promise<object>}
 */
export async function scrapeSnezhny() {
  const resortId = 'snezhny'
  try {
    let homeHtml = ''
    try {
      homeHtml = await fetchUrl(HOME_URL)
    } catch {
      homeHtml = ''
    }
    await sleep()
    const pricesHtml = await fetchUrl(PRICES_URL)
    await sleep()
    let newsHtml = ''
    try {
      newsHtml = await fetchUrl(NEWS_URL)
    } catch {
      newsHtml = ''
    }
    await sleep()
    let hoursNoticeHtml = ''
    try {
      hoursNoticeHtml = await fetchUrl(HOURS_NOTICE_URL)
    } catch {
      hoursNoticeHtml = ''
    }
    await sleep()
    let camHtml = ''
    try {
      camHtml = await fetchUrl(TWOCAM_URL)
    } catch {
      camHtml = ''
    }

    const $ = loadHtml(pricesHtml)
    const tables = $('table').toArray()
    /** @type {object[]} */
    const groups = []
    if (tables[0]) {
      const g = parseLiftGroup($, tables[0])
      if (g) groups.push(g)
    }
    if (tables[1]) {
      const g = parseNamePriceGroup($, tables[1], 'Абонементы')
      if (g) groups.push(g)
    }
    if (tables[2]) {
      const g = parseNamePriceGroup($, tables[2], 'Единый ски-пасс Снежный/Золотая Долина')
      if (g) groups.push(g)
    }

    const embeds = []
    if (camHtml) {
      const $c = loadHtml(camHtml)
      embeds.push(...extractIframeSrcs($c, TWOCAM_URL))
      $c('[data-cam]').each((_, el) => {
        const cam = $c(el).attr('data-cam')
        if (cam) {
          try {
            embeds.push(new URL(cam, TWOCAM_URL).href)
          } catch {
            /* ignore */
          }
        }
      })
    }
    const uniqueEmbeds = [...new Set(embeds)].filter((u) => /exdesign|webcam/i.test(u))

    const importantFromNews = newsHtml ? detectSnezhnyImportant(newsHtml, NEWS_URL) : []
    const importantFromHours = hoursNoticeHtml
      ? detectSnezhnyImportant(hoursNoticeHtml, HOURS_NOTICE_URL)
      : []
    const important = importantFromNews.length ? importantFromNews : importantFromHours

    // Main schedule from home table; news/important stay additive overlays.
    const { summary, periods } = parseSnezhnySlopeHours(homeHtml)
    const holidayUrl = findSnezhnyHolidayHoursUrl(homeHtml)
    let holidayPeriods = []
    let holidayFailed = false
    if (holidayUrl) {
      try {
        await sleep()
        const holidayHtml = await fetchUrl(holidayUrl)
        holidayPeriods = parseSnezhnyHolidayPeriods(holidayHtml)
        // A linked table may legitimately be expired; an unreadable table is a failed attempt.
        holidayFailed = !parseSnezhnyHolidayPeriods(holidayHtml, 0).length
      } catch {
        holidayFailed = true
      }
    }
    // News listing is a multi-year archive — ignore for slopesOpen (Tuutari-class false open).
    const slopeStatus = detectSnezhnySlopeStatus({
      newsHtml,
      hoursNoticeHtml,
      homeHasSlopeSchedule: periods.some((p) => p.open && p.close),
    })

    return {
      resortId,
      prices: priceSnapshot({
        resortId,
        sourceUrl: decodeURI(PRICES_URL),
        groups,
        status: groups.length ? 'ok' : 'partial',
        note: groups.length
          ? 'Сезонные/подъёмные тарифы со страницы ски-пассов'
          : 'Таблицы ски-пассов не удалось прочитать',
      }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: HOME_URL,
        summary,
        periods,
        status: holidayFailed ? 'failed' : periods.length ? 'ok' : 'partial',
        ...(holidayFailed ? { note: 'Не удалось прочитать праздничное расписание склонов' } : {}),
        ...(holidayPeriods.length ? { holidayPeriods } : {}),
        slopesOpen: slopeStatus.slopesOpen,
      }),
      webcamUrl: HOME_URL,
      // exdesign iframes render empty black boxes on MountHunt — link-only.
      cameraEmbeds: uniqueEmbeds.filter(() => false),
      important,
    }
  } catch (err) {
    return {
      resortId,
      error: String(err?.message || err),
      prices: priceSnapshot({
        resortId,
        sourceUrl: decodeURI(PRICES_URL),
        items: [],
        status: 'failed',
        note: String(err?.message || err),
      }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: HOME_URL,
        summary: 'Не удалось обновить часы',
        status: 'failed',
      }),
    }
  }
}
