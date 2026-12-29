/**
 * Alpine slope open/closed detectors for hours.slopesOpen.
 *
 * Badge rule (UI): only claim «Работает» when slopesOpen === true.
 * Fail-soft: missing/unknown → not open (never invent «open»).
 *
 * Collision policy (shared across resorts):
 * - Trust official widgets / fresh managed «Важное» ids over page noise.
 * - Ignore stale news-archive HTML (old «открыты склоны» posts).
 * - Leftover «предпродажа» stays closed unless a *clear* open signal exists
 *   (service widget, season-open match, or fresh important open id).
 * - Explicit closed / closed-until-season beats weak alpine phrase matches.
 *
 * Non-alpine extras (щётки, подушка/airbag) are NOT alpine slopes — keep
 * slopesOpen false and surface them in hours.summary when detected.
 */
import { cleanText, loadHtml } from './parse.mjs'
import { detectLazurnyeImportant, isFreshPublishedAt, okhtaSeasonOpenMatch, zoldolSeasonOpenMatch } from './important.mjs'

/** Managed important ids that mean slopes/park are open (fresh sources). */
export const SLOPE_OPEN_IMPORTANT_IDS = Object.freeze([
  'okhta-season-open',
  'tuutari-season-open',
  'puhtolova-season-open',
  'lazurnye-season-open',
  'igora-season-open',
  'zoldol-season-open',
  // Drop winter spot/park — UI «Работает» even when alpine slopesOpen stays false.
  'drop-season-open',
  // Progression Spot brush/cushion — sticky «Работает» without alpine slopes.
  'progression-season-open',
])

/**
 * @param {boolean | null | undefined} slopesOpen
 * @returns {boolean | undefined}
 */
export function normalizeSlopesOpen(slopesOpen) {
  if (slopesOpen === true) return true
  if (slopesOpen === false) return false
  return undefined
}

/**
 * @param {string} text
 */
export function hasPresaleSignal(text) {
  return /предпродаж/i.test(cleanText(text))
}

/**
 * Fresh managed «Важное» season-open id present.
 * @param {object[]} importantItems
 * @param {string | string[]} openIds
 */
export function hasFreshImportantOpen(importantItems = [], openIds) {
  const ids = new Set(Array.isArray(openIds) ? openIds : [openIds])
  return importantItems.some((i) => i?.id && ids.has(i.id))
}

/**
 * Resolve open vs closed when signals collide.
 *
 * Clear open (widget / season-open copy / fresh important) wins over predprodazh.
 * Weak alpine phrase alone does NOT override predprodazh or explicit closed.
 *
 * @param {{
 *   clearOpen?: boolean,
 *   weakOpen?: boolean,
 *   closed?: boolean,
 *   dayClosed?: boolean,
 *   presale?: boolean,
 * }} signals
 * @returns {boolean}
 */
export function resolveSlopeOpenCollision(signals = {}) {
  const closed = Boolean(signals.closed || signals.dayClosed)
  const clearOpen = Boolean(signals.clearOpen)
  const weakOpen = Boolean(signals.weakOpen)
  const presale = Boolean(signals.presale)

  // Explicit closed / day-tariff closed always wins (fail-soft closed badge).
  if (closed) return false
  // Widget / fresh season-open / managed important — open even with leftover predprodazh.
  if (clearOpen) return true
  // Predprodazh without a clear open signal → closed (not «Склоны открыты»).
  if (presale) return false
  // Weak alpine phrase only when nothing contradicts it.
  if (weakOpen) return true
  return false
}

/**
 * Positive alpine-open phrases (news / banners). Brushes/airbag alone do not match.
 * @param {string} text
 */
export function alpineSlopesOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  // Exclude brush / airbag-only announcements from alpine-open.
  if (isBrushesOnlyOpenText(t) || isAirbagOnlyOpenText(t)) return false
  // Avoid \w for Cyrillic — JS \w is ASCII-only without the unicode flag.
  return (
    /горнолыжн(?:ый|ого|ому|ым|ом)?\s+сезон\s+открыт/i.test(t) ||
    /сезон\s+20\d{2}\s*[–\-—/]\s*20\d{2}\s+открыт/i.test(t) ||
    /сезон\s+открыт/i.test(t) ||
    /открыт\s+первый\s+склон/i.test(t) ||
    /будет\s+открыт\s+первый\s+склон/i.test(t) ||
    /открываем\s+(?:горнолыжный\s+)?склон/i.test(t) ||
    /открыт[ыа]?\s+(?:детский|учебный|центральный|первый).{0,40}склон/i.test(t) ||
    /склон(?:ы|ов|а)?\s+открыт/i.test(t) ||
    /стартует\s+сезон/i.test(t)
  )
}

/**
 * Strong alpine-closed phrases.
 * @param {string} text
 */
export function alpineSlopesClosedMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /горнолыжн(?:ые|ых|ыми)?\s+склон(?:ы|ов)?\s+закрыт/i.test(t) ||
    /склон(?:ы|ов|а)?\s+закрыт(?:ы|а|о)?\s+на\s+летн/i.test(t) ||
    /склон(?:ы|ов|а)?\s+закрыт(?:ы|а|о)?\s+до\s+сезон/i.test(t) ||
    /закрыт(?:ы|а|о)?\s+до\s+сезон/i.test(t) ||
    /сезон\s+20\d{2}\s*закрыт/i.test(t) ||
    /сезон\s+закрыт/i.test(t) ||
    /сезон\s+[\d/]+\s+закончен/i.test(t) ||
    /сезон\s+закончен/i.test(t)
  )
}

/**
 * @param {string} text
 */
export function isBrushesOnlyOpenText(text) {
  const t = cleanText(text)
  if (!t) return false
  const brushes =
    /щ[её]тк/i.test(t) ||
    /джиб\s*палас/i.test(t) ||
    /jib\s*palace/i.test(t) ||
    /пластиков\w*\s+склон/i.test(t)
  if (!brushes) return false
  // Mentions alpine snow season opening → not brushes-only.
  if (/горнолыжн(?:ый|ого)?\s+сезон\s+открыт|снежн(?:ый|ого)?\s+сезон\s+открыт/i.test(t)) {
    return false
  }
  return /открыт|открыли|работа|ждём\s+в/i.test(t)
}

/**
 * @param {string} text
 */
export function isAirbagOnlyOpenText(text) {
  const t = cleanText(text)
  if (!t) return false
  const airbag = /подушк/i.test(t) || /airbag/i.test(t) || /воздушн\w*\s+подушк/i.test(t)
  if (!airbag) return false
  if (
    /горнолыжн(?:ый|ого)?\s+сезон\s+открыт|склон(?:ы|ов|а)?\s+открыт/i.test(t) &&
    !/подушк|airbag/i.test(t)
  ) {
    return false
  }
  return /открыт|работает|доступн/i.test(t)
}

/**
 * Drop Park: brushes / Jib Palace signals from TG + page (not alpine slopes).
 * @param {string} pageHtml
 * @param {string} tgHtml
 * @returns {{ brushesOpen: boolean, note: string | null }}
 */
export function detectDropParkBrushExtras(pageHtml, tgHtml) {
  const pageText = cleanText(loadHtml(pageHtml || '<body></body>')('body').text())
  const tgText = cleanText(loadHtml(tgHtml || '<body></body>')('body').text())
  const combined = [tgText, pageText].filter(Boolean).join('\n')

  const brushesOpen =
    (/открыли\s+втор/i.test(tgText) && /джиб\s*палас/i.test(tgText)) ||
    (/щ[её]тк/i.test(tgText) && /(?:тренер|открыл|работа|джиб)/i.test(tgText)) ||
    (/джиб\s*палас/i.test(tgText) &&
      /(?:открыли|ждём\s+в\s+джиб|работа)/i.test(tgText) &&
      !/джиб\s*палас.{0,40}закрыт/i.test(tgText)) ||
    isBrushesOnlyOpenText(combined)

  if (!brushesOpen) return { brushesOpen: false, note: null }
  return {
    brushesOpen: true,
    note: 'Щётки (Джиб Палас) работают',
  }
}

/**
 * @param {string} pageHtml
 * @param {string} tgHtml
 * @returns {{ slopesOpen: boolean, brushesOpen: boolean, note: string | null }}
 */
export function detectDropParkSlopeStatus(pageHtml, tgHtml) {
  const pageText = cleanText(loadHtml(pageHtml || '<body></body>')('body').text())
  const tgText = cleanText(loadHtml(tgHtml || '<body></body>')('body').text())
  const combined = [pageText, tgText].filter(Boolean).join('\n')
  const extras = detectDropParkBrushExtras(pageHtml, tgHtml)

  // Alpine / snow season: off-season or finished → closed. Do not treat brush open as slopes.
  const seasonFinished =
    /сезон\s+[\d/]+\s+закончен/i.test(combined) ||
    /сезон\s+закрыт/i.test(combined) ||
    /снежн(?:ый|ого)?\s+сезон.{0,20}закончен/i.test(combined)
  const alpineOpen =
    alpineSlopesOpenMatch(combined) &&
    !seasonFinished &&
    !/сезон\s+[\d/]+\s+закончен/i.test(combined)

  return {
    slopesOpen: resolveSlopeOpenCollision({
      clearOpen: Boolean(alpineOpen),
      closed: seasonFinished,
    }),
    brushesOpen: extras.brushesOpen,
    note: extras.note,
  }
}

/**
 * Okhta trails page marks alpine service with Bitrix widget class
 * `service_widget_status--open` (caption «Горнолыжные трассы»).
 * @param {string} trailsHtml
 */
export function okhtaTrailsServiceOpen(trailsHtml) {
  const html = String(trailsHtml || '')
  if (
    /Горнолыжные\s+трассы[\s\S]{0,500}service_widget_status--open/i.test(html) ||
    /service_widget_status--open[\s\S]{0,500}Горнолыжные\s+трассы/i.test(html)
  ) {
    return true
  }
  const trailsText = cleanText(loadHtml(html || '<body></body>')('body').text())
  return /горнолыжные\s+трассы\s+открыто/i.test(trailsText)
}

/**
 * Okhta: trust trails widget + season-open copy; day-closed / no clear open → closed.
 * Clear open wins over leftover «предпродажа»; weak alpine alone does not.
 * @param {{ trailsHtml?: string, lentaHtml?: string, homeHtml?: string }} pages
 * @param {{ dayClosed?: boolean }} [opts]
 */
export function detectOkhtaSlopeStatus(pages, opts = {}) {
  const trailsHtml = pages.trailsHtml || ''
  const trailsText = cleanText(loadHtml(trailsHtml || '<body></body>')('body').text())
  const lentaText = cleanText(loadHtml(pages.lentaHtml || '<body></body>')('body').text())
  const homeText = cleanText(loadHtml(pages.homeHtml || '<body></body>')('body').text())
  const combined = [trailsText, lentaText, homeText].filter(Boolean).join('\n')

  const widgetOpen = okhtaTrailsServiceOpen(trailsHtml)
  const seasonOpen = okhtaSeasonOpenMatch(combined)
  const weakOpen = alpineSlopesOpenMatch(combined) && !seasonOpen && !widgetOpen

  return {
    slopesOpen: resolveSlopeOpenCollision({
      clearOpen: widgetOpen || seasonOpen,
      weakOpen,
      dayClosed: opts.dayClosed,
      closed: alpineSlopesClosedMatch(combined),
      presale: hasPresaleSignal(combined),
    }),
  }
}

/**
 * Krasnoe schedule CSV flags + optional щётки / airbag/подушка rows for today's column.
 * Brush feature on the resort page covers both щётки and прыжковая подушка.
 * Working alpine (daytime periods / open lifts-slopes) beats leftover until_season
 * cells on other trails — partial closure is not resort-wide season closed.
 * @param {{ closedUntilSeason: boolean, allClosed: boolean, slopesCount: number, dateCol: string, hasWorkingAlpine?: boolean }} pack
 * @param {{ header?: string[], rows?: Record<string, string>[], dateCol?: string }} [csv]
 * @returns {{ slopesOpen: boolean, brushesOpen?: boolean, note: string | null }}
 */
export function detectKrasnoeSlopeStatus(pack, csv = {}) {
  const hasWorking = Boolean(pack.hasWorkingAlpine)
  // Prefer working schedule over until_season / all-closed flags (stale pack safe).
  const alpineClosed =
    !hasWorking &&
    (pack.closedUntilSeason || (pack.allClosed && pack.slopesCount > 0))
  const alpineOpen =
    hasWorking || (!alpineClosed && pack.slopesCount > 0 && !pack.allClosed)

  let airbagNote = null
  /** @type {boolean | undefined} */
  let brushesOpen
  const dateCol = csv.dateCol || pack.dateCol
  const rows = Array.isArray(csv.rows) ? csv.rows : []
  if (dateCol && rows.length) {
    for (const r of rows) {
      const name = cleanText(r['Наименование'] || '')
      const isBrushFeature = /щ[её]тк|подушк|airbag|воздушн/i.test(name)
      if (!isBrushFeature) continue
      const val = cleanText(r[dateCol] || '')
      if (!val) continue
      if (/закрыт|выход/i.test(val)) {
        if (brushesOpen !== true) brushesOpen = false
        continue
      }
      if (
        /\d{1,2}[:.]\d{2}/.test(val) ||
        /открыт|работа/i.test(val)
      ) {
        brushesOpen = true
        if (/подушк|airbag|воздушн/i.test(name) && !airbagNote) {
          airbagNote = `Подушка/airbag: ${val} (${dateCol}) — не горнолыжные склоны`
        } else if (/щ[её]тк/i.test(name) && !airbagNote) {
          airbagNote = `Щётки: ${val} (${dateCol}) — не горнолыжные склоны`
        }
      }
    }
  }

  return {
    slopesOpen: resolveSlopeOpenCollision({
      clearOpen: Boolean(alpineOpen) && !alpineClosed,
      closed: alpineClosed,
    }),
    ...(brushesOpen === true || brushesOpen === false ? { brushesOpen } : {}),
    note: airbagNote,
  }
}

/**
 * True when the slopes week table has at least one daytime open slot.
 * @param {string} hoursHtml
 */
function zoldolHasWorkingAlpineSchedule(hoursHtml) {
  const $ = loadHtml(hoursHtml || '<body></body>')
  const tableText = cleanText($('.t431__data-part2').first().text())
  const text = tableText || cleanText($('body').text())
  if (!text) return false
  // Day row with HH:MM–HH:MM (not «закрыты») under slopes schedule.
  return /(?:Понедельник|Вторник|Среда|Четверг|Пятница|Суббота|Воскресенье)\s*;\s*[\d.]+\s*;\s*\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}/i.test(
    text,
  )
}

/**
 * Zolotaya Dolina: home opening + working slopes schedule → open.
 * Accepts hours HTML string (legacy) or `{ homeHtml, hoursHtml }`.
 * @param {string | { homeHtml?: string, hoursHtml?: string }} htmlOrPages
 * @param {object[]} [importantItems]
 */
export function detectZoldolSlopeStatus(htmlOrPages, importantItems = []) {
  if (hasFreshImportantOpen(importantItems, 'zoldol-season-open')) {
    return { slopesOpen: true }
  }
  const pages =
    typeof htmlOrPages === 'string'
      ? { hoursHtml: htmlOrPages, homeHtml: '' }
      : {
          homeHtml: htmlOrPages?.homeHtml || '',
          hoursHtml: htmlOrPages?.hoursHtml || '',
        }
  const homeText = cleanText(loadHtml(pages.homeHtml || '<body></body>')('body').text())
  const hoursText = cleanText(loadHtml(pages.hoursHtml || '<body></body>')('body').text())
  const homeOpen = zoldolSeasonOpenMatch(homeText)
  const hasWorking = zoldolHasWorkingAlpineSchedule(pages.hoursHtml)
  const closedBanner = /Горнолыжные склоны закрыты/i.test(hoursText)
  return {
    slopesOpen: resolveSlopeOpenCollision({
      clearOpen: homeOpen || hasWorking || (alpineSlopesOpenMatch(hoursText) && !closedBanner),
      // Working daytime rows / home opening beat a leftover summer closed banner.
      closed: closedBanner && !homeOpen && !hasWorking,
      weakOpen: alpineSlopesOpenMatch(hoursText) || alpineSlopesOpenMatch(homeText),
    }),
  }
}

/**
 * Lazurnye: trust fresh important ids and the dated home ribbon.
 * Do not invent open from home alpine phrases (stale footer / old news).
 * @param {string} homeHtml
 * @param {object[]} [importantItems]
 */
export function detectLazurnyeSlopeStatus(homeHtml, importantItems = []) {
  const signals = importantItems.some(i => i?.id === 'lazurnye-season-open' || i?.id === 'lazurnye-season-closed')
    ? importantItems
    : detectLazurnyeImportant(homeHtml || '', 'https://lazoorsnow.ru/')
  if (hasFreshImportantOpen(signals, 'lazurnye-season-open')) {
    return { slopesOpen: true }
  }
  if (signals.some((i) => i?.id === 'lazurnye-season-closed')) {
    return { slopesOpen: false }
  }
  const text = cleanText(loadHtml(homeHtml || '<body></body>')('body').text())
  if (alpineSlopesClosedMatch(text) || /Сезон\s*20\d{2}\s*закрыт/i.test(text)) {
    return { slopesOpen: false }
  }
  // No evidence of a seasonal closure.
  return { slopesOpen: undefined }
}

/**
 * Tuutari from important detectors only.
 * Do not scan the full news archive HTML: old «открыты … склоны» posts
 * (2021+) false-trigger alpineSlopesOpenMatch and invent «Склоны открыты».
 * @param {object[]} importantItems
 * @param {string} [_newsHtml] unused; kept for call-site compatibility
 */
export function detectTuutariSlopeStatus(importantItems = [], _newsHtml = '') {
  if (hasFreshImportantOpen(importantItems, 'tuutari-season-open')) {
    return { slopesOpen: true }
  }
  // Prep / unknown / stale archive → closed (fail-soft).
  return { slopesOpen: false }
}

// Only a positive statement can establish the status. Keep the date of the
// source so that a retained VK post cannot override a newer table reading.
export function detectPuhtolovaSlopeStatus(importantItems = [], nowMs = Date.now()) {
  let latest = 0
  let slopesOpen
  for (const item of importantItems) {
    const ts = Date.parse(item.publishedAt)
    if (!isFreshPublishedAt(item.publishedAt, undefined, nowMs) || ts > nowMs || ts <= latest) continue
    const text = cleanText(item.title + ' ' + (item.body || ''))
    const vk = item.id?.startsWith('puhtolova-vk-')
    if (item.id === 'puhtolova-season-open' || (vk &&
      /горнолыжный сезон (?:на Пухтолов[а-я]+ Гор[а-я]+ )?(?:уже )?открыт|основной склон (?:работает|открыт)|работа(?:ет|ют):? основной склон/i.test(text))) {
      slopesOpen = true
    } else if (['puhtolova-off-season', 'puhtolova-slopes-closed'].includes(item.id)
      || (vk && /(?:горнолыжный|зимний) сезон закрыт|все склоны закрыты/i.test(text))) {
      slopesOpen = false
    } else continue
    latest = ts
  }
  return { slopesOpen }
}

/**
 * Snezhny: do not scan the news archive for alpine-open phrases.
 * Homepage «режим работы склонов» table is the primary in-season signal;
 * `/режим-работы/` may still host stale weather posts from last year.
 * @param {{ newsHtml?: string, hoursNoticeHtml?: string, homeHasSlopeSchedule?: boolean }} pages
 */
export function detectSnezhnySlopeStatus(pages = {}) {
  // News listing is a multi-year archive — ignore for slopesOpen.
  const homeHasSlopeSchedule = Boolean(pages.homeHasSlopeSchedule)
  const noticeText = cleanText(
    loadHtml(pages.hoursNoticeHtml || '<body></body>')('body').text(),
  )
  if (!noticeText && !homeHasSlopeSchedule) return { slopesOpen: false }
  return {
    slopesOpen: resolveSlopeOpenCollision({
      clearOpen: homeHasSlopeSchedule || alpineSlopesOpenMatch(noticeText),
      closed: !homeHasSlopeSchedule && alpineSlopesClosedMatch(noticeText),
      presale: hasPresaleSignal(noticeText),
    }),
  }
}

/**
 * Alpine slope cards on /work/ (not lifts, rental, or admin offices).
 * Moved from igora.mjs to avoid a circular import; igora.mjs re-exports it.
 * @param {string} title
 */
export function isIgoraAlpineSlopeCardTitle(title) {
  const t = cleanText(title)
  if (!/склон/i.test(t)) return false
  if (/отдел/i.test(t)) return false
  if (/подъ[её]мник|канат|дорог/i.test(t)) return false
  return true
}

/** Dated working-hours line on /work/: «28, 29, 30 декабря – 11:00–22:00». */
const IGORA_DATED_HOURS_LINE_RE =
  /^(.+?)\s*[-–—]?\s*(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/

const IGORA_MONTHS = {
  января: 1,
  февраля: 2,
  марта: 3,
  апреля: 4,
  мая: 5,
  июня: 6,
  июля: 7,
  августа: 8,
  сентября: 9,
  октября: 10,
  ноября: 11,
  декабря: 12,
}

const IGORA_DAYS_IN_MONTH = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** @param {string} name */
function igoraMonthNum(name) {
  return IGORA_MONTHS[String(name || '').trim().toLowerCase()] ?? null
}

/** Validated «MM-DD» key (no year: Feb allows 29), or null for impossible days. */
function igoraMdy(month, day) {
  const d = Number(day)
  if (!month || !Number.isInteger(d) || d < 1 || d > IGORA_DAYS_IN_MONTH[month]) return null
  return `${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/**
 * Inclusive «MM-DD» ranges of a dated-hours spec:
 * «28, 29, 30 декабря», «31 декабря», «1 – 9 января», «30 декабря – 2 января».
 * Only explicit December → January wrapping is allowed; other reversed ranges
 * and impossible calendar days return null.
 * @param {string} spec
 * @returns {{ start: string, end: string }[] | null}
 */
function igoraDateSpecRanges(spec) {
  const norm = cleanText(spec).toLowerCase().replace(/\s*[-–—]\s*/g, '-')
  // Comma list or single date with one trailing month: «28, 29, 30 декабря», «31 декабря».
  let m = norm.match(/^(\d{1,2}(?:\s*,\s*\d{1,2})*)\s+([а-я]+)$/)
  if (m) {
    const month = igoraMonthNum(m[2])
    const days = m[1].split(',').map((d) => igoraMdy(month, d.trim()))
    return month && days.every(Boolean) ? days.map((md) => ({ start: md, end: md })) : null
  }
  // Range with month on either side: «1-9 января», «1 – 9 января», «30 декабря – 2 января».
  m = norm.match(/^(\d{1,2})(?:\s+([а-я]+))?\s*-\s*(\d{1,2})(?:\s+([а-я]+))?$/)
  if (m) {
    const monthB = m[4] ? igoraMonthNum(m[4]) : igoraMonthNum(m[2])
    const monthA = m[2] ? igoraMonthNum(m[2]) : monthB
    const a = igoraMdy(monthA, m[1])
    const b = igoraMdy(monthB, m[3])
    if (!a || !b) return null
    // Yearless wrap is only unambiguous for December → January.
    if (a > b && !(monthA === 12 && monthB === 1)) return null
    return [{ start: a, end: b }]
  }
  return null
}

/** True when «MM-DD» falls inside an inclusive range (Dec–Jan wraps the year). */
function igoraRangesCoverDate(ranges, mdy) {
  return ranges.some(({ start, end }) =>
    start <= end ? mdy >= start && mdy <= end : mdy >= start || mdy <= end,
  )
}

/**
 * Parse a dated working-hours line («28, 29, 30 декабря – 11:00–22:00»,
 * «1 – 9 января – 11:00–22:00», «31 декабря – 01 января 10:00 – 20:00»).
 * Closed/off lines return null.
 * @param {string} text
 * @returns {{ days: string, open: string, close: string, ranges: { start: string, end: string }[] } | null}
 */
export function parseIgoraDatedSlopeHoursLine(text) {
  const raw = cleanText(text)
  const m = raw.match(IGORA_DATED_HOURS_LINE_RE)
  if (!m) return null
  if (/закрыт|не\s*работа|выходн/i.test(raw)) return null
  const days = cleanText(m[1])
  const ranges = igoraDateSpecRanges(days)
  if (!ranges?.length) return null
  return { days, open: m[2], close: m[3], ranges }
}

/** Current day in Europe/Moscow as YYYY-MM-DD. */
function igoraTodayYmd() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

/**
 * True when an alpine slope card on /work/ has a dated working-hours line
 * covering the current day (explicit date only — no weekday extrapolation).
 */
function igoraDatedAlpineSchedule(hoursHtml) {
  const $ = loadHtml(hoursHtml || '<body></body>')
  const todayMdy = igoraTodayYmd().slice(5)
  let found = false
  $('.ui-worktime-card').each((_, card) => {
    if (found) return
    const title = cleanText($(card).find('.ui-worktime-card__title').first().text())
    if (!isIgoraAlpineSlopeCardTitle(title)) return
    $(card)
      .find('.ui-worktime-card__info li, li')
      .each((__, li) => {
        const parsed = parseIgoraDatedSlopeHoursLine($(li).text())
        if (parsed && igoraRangesCoverDate(parsed.ranges, todayMdy)) found = true
      })
  })
  return found
}

/**
 * Igora: prefer /slopes/ opening copy; hours page is a fallback.
 * Dated alpine slope working hours on /work/ count as clear open too.
 * Fresh managed `igora-season-open` also counts as clear open.
 * @param {{ slopesHtml?: string, hoursHtml?: string }} pages
 * @param {object[]} [importantItems]
 */
export function detectIgoraSlopeStatus(pages = {}, importantItems = []) {
  if (hasFreshImportantOpen(importantItems, 'igora-season-open')) {
    return { slopesOpen: true }
  }
  const slopesText = cleanText(
    loadHtml(pages.slopesHtml || '<body></body>')('body').text(),
  )
  const hoursText = cleanText(
    loadHtml(pages.hoursHtml || '<body></body>')('body').text(),
  )
  const combined = [slopesText, hoursText].filter(Boolean).join('\n')
  if (!combined) return { slopesOpen: false }
  return {
    slopesOpen: resolveSlopeOpenCollision({
      clearOpen: alpineSlopesOpenMatch(combined) || igoraDatedAlpineSchedule(pages.hoursHtml),
      closed: alpineSlopesClosedMatch(combined),
      presale: hasPresaleSignal(combined),
    }),
  }
}

/**
 * Generic fail-soft: open only on positive alpine match; else closed.
 * Prefer resort-specific detectors when a page may embed a news archive.
 * @param {string} htmlOrText
 * @param {{ asText?: boolean, allowWeakOpen?: boolean }} [opts]
 */
export function detectGenericSlopeStatus(htmlOrText, opts = {}) {
  const text = opts.asText
    ? cleanText(htmlOrText)
    : cleanText(loadHtml(htmlOrText || '<body></body>')('body').text())
  const closed = alpineSlopesClosedMatch(text)
  const open = alpineSlopesOpenMatch(text)
  return {
    slopesOpen: resolveSlopeOpenCollision({
      // Generic pages rarely have a widget — treat season-open copy as clear
      // when there is no closed signal; still fail-soft when both/neither.
      clearOpen: open && !closed,
      weakOpen: opts.allowWeakOpen === true && open,
      closed,
      presale: hasPresaleSignal(text),
    }),
  }
}

/**
 * Append extras note to hours summary without duplicating.
 * Keeps card-hours `\n` line breaks in the base schedule (do not collapse via cleanText).
 * @param {string} summary
 * @param {string | null | undefined} note
 */
export function appendHoursExtraNote(summary, note) {
  const base = String(summary || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
  const extra = cleanText(note || '')
  if (!extra) return base
  if (base.includes(extra)) return base
  return base ? `${base}. ${extra}` : extra
}
