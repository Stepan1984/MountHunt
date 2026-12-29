/**
 * Крестовский — городской джиб-спот (jib.style / Федерация сноуборда СПб).
 *
 * Hours / free prices: http://jib.style/
 * Important / slope status: Telegram t.me/s/spotkrestovskiy
 * Fail-soft — empty/failed keeps last known hours/important snapshot.
 */
import { fetchUrl, fetchUrlResult, sleep } from '../lib/http.mjs'
import {
  detectKrestovskyTelegramImportant,
  krestovskyOffSeasonMatch,
  krestovskySeasonOpenMatch,
} from '../lib/important.mjs'
import {
  cleanText,
  hoursSnapshot,
  loadHtml,
  nowIso,
  priceSnapshot,
} from '../lib/parse.mjs'
import { parseTelegramChannelHtml } from '../lib/telegram.mjs'

export const KRESTOVSKY_SITE_URL = 'https://jib.style/'
export const KRESTOVSKY_TG_URL = 'https://t.me/s/spotkrestovskiy'

const RESORT_ID = 'krestovsky'

/** Riding streams published on jib.style (reshape breaks are not open periods). */
const RIDING_PERIODS = Object.freeze([
  { days: 'ежедневно', open: '10:00', close: '13:00' },
  { days: 'ежедневно', open: '14:00', close: '17:00' },
  { days: 'ежедневно', open: '18:00', close: '21:00' },
])

const RU_MONTH =
  'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря'

/**
 * Season window printed on jib.style («9 февраля — 25 марта»).
 * @param {string} html
 * @returns {{ startLabel: string, endLabel: string, summary: string } | null}
 */
export function parseKrestovskySeasonFromHtml(html) {
  if (!html) return null
  const text = cleanText(loadHtml(html)('body').text())
  if (!text) return null

  const dash = text.match(
    new RegExp(`(\\d{1,2}\\s+(?:${RU_MONTH}))\\s*[—–-]\\s*(\\d{1,2}\\s+(?:${RU_MONTH}))`, 'i'),
  )
  if (dash) {
    const startLabel = cleanText(dash[1])
    const endLabel = cleanText(dash[2])
    return { startLabel, endLabel, summary: `${startLabel} — ${endLabel}` }
  }

  const fromTo = text.match(
    new RegExp(
      `с\\s+(\\d{1,2}\\s+(?:${RU_MONTH}))\\s+по\\s+(\\d{1,2}\\s+(?:${RU_MONTH}))`,
      'i',
    ),
  )
  if (fromTo) {
    const startLabel = cleanText(fromTo[1])
    const endLabel = cleanText(fromTo[2])
    return { startLabel, endLabel, summary: `${startLabel} — ${endLabel}` }
  }

  return null
}

/**
 * Пометка к графику: сезон и источник с jib.style (например, «… 2026 по jib.style»).
 * Не подставляет прошлый сезон, если на странице уже другой период.
 * @param {string} html
 */
export function krestovskyScheduleContextFromHtml(html) {
  const season = parseKrestovskySeasonFromHtml(html)
  if (!season) return null
  const text = cleanText(loadHtml(html)('body').text())
  const endIcon = season.endLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const year = text.match(new RegExp(`${endIcon}\\s+(\\d{4})`, 'i'))?.[1]
  return `График сезона ${season.summary}${year ? ` ${year}` : ''} по jib.style`
}

/**
 * Hours for the spot: always prefer the published riding streams from jib.style.
 * Off-season keeps those periods and adds season window + «сейчас закрыто» in summary
 * (until_season badge is separate via important/card-tags).
 * @param {string} siteHtml
 * @param {string} tgHtml
 * @returns {{ summary: string, periods: object[], status: string, slopesOpen: boolean, scheduleContext?: string } | null}
 */
export function resolveKrestovskyHours(siteHtml, tgHtml) {
  const slope = detectKrestovskySlopeStatus(siteHtml, tgHtml)
  const season = parseKrestovskySeasonFromHtml(siteHtml)
  const scheduleContext = krestovskyScheduleContextFromHtml(siteHtml)

  const siteText = cleanText(loadHtml(siteHtml || '<body></body>')('body').text())
  const posts = parseTelegramChannelHtml(tgHtml || '')
  const tgText = posts.map((p) => p.text).join('\n')
  const combined = [siteText, tgText].filter(Boolean).join('\n')
  const offSeason = krestovskyOffSeasonMatch(combined)

  const hoursPack = parseKrestovskyHoursFromHtml(siteHtml)
  if (offSeason) {
    const seasonLabel = season?.summary || 'по сайту'
    // Session windows live in periods / the detail table — do not repeat them in summary.
    const closedLead = `Сезон: ${seasonLabel} · сейчас закрыто`
    if (hoursPack?.periods?.length) {
      return {
        summary: closedLead,
        periods: hoursPack.periods.map((p) => ({ ...p })),
        status: 'ok',
        slopesOpen: false,
        ...(scheduleContext ? { scheduleContext } : {}),
      }
    }
    return {
      summary: closedLead,
      periods: [],
      status: 'ok',
      slopesOpen: false,
      ...(scheduleContext ? { scheduleContext } : {}),
    }
  }

  if (!hoursPack) {
    if (season) {
      return {
        summary: `Сезон: ${season.summary}`,
        periods: [],
        status: 'partial',
        slopesOpen: slope.slopesOpen,
        ...(scheduleContext ? { scheduleContext } : {}),
      }
    }
    return null
  }
  return {
    ...hoursPack,
    slopesOpen: slope.slopesOpen,
    ...(scheduleContext ? { scheduleContext } : {}),
  }
}
/**
 * Three daily riding windows from site schedule; ignore «решейп» / technical breaks.
 * @param {string} html
 * @returns {{ summary: string, periods: object[], status: string } | null}
 */
export function parseKrestovskyHoursFromHtml(html) {
  if (!html) return null
  const text = cleanText(loadHtml(html)('body').text())
  if (!text) return null

  // Require at least one labelled riding window from the published schedule.
  const hasSchedule =
    /10:00\s*[-–—]\s*13:00/i.test(text) &&
    /14:00\s*[-–—]\s*17:00/i.test(text) &&
    /18:00\s*[-–—]\s*21:00/i.test(text)
  if (!hasSchedule) return null

  const periods = RIDING_PERIODS.map((p) => ({ ...p }))
  const summary = `ежедневно: ${periods.map((p) => `${p.open}–${p.close}`).join(', ')}`
  return { summary, periods, status: 'ok' }
}

/**
 * Free riding + free rental (when available) — publish a clear free note.
 * @param {string} html
 */
export function parseKrestovskyPricesFromHtml(html) {
  if (!html) return null
  const text = cleanText(loadHtml(html)('body').text())
  if (!text) return null

  // Avoid \\w on Cyrillic (ASCII-only without \\p{L}).
  const freeRide = /бесплатн\S{0,8}\s+катани/i.test(text)
  const freeRental = /бесплатн\S{0,8}\s*прокат/i.test(text)
  if (!freeRide && !freeRental) return null

  /** @type {{ title: string, price: number, unit?: string, note?: string }[]} */
  const items = []
  if (freeRide) {
    items.push({
      title: 'Катание на споте',
      price: 0,
      unit: 'сеанс',
      note: 'Бесплатно по регистрации',
    })
  }
  if (freeRental) {
    items.push({
      title: 'Прокат снаряжения',
      price: 0,
      unit: 'комплект',
      note: 'Бесплатный прокат при наличии',
    })
  }

  return priceSnapshot({
    resortId: RESORT_ID,
    sourceUrl: KRESTOVSKY_SITE_URL,
    items,
    status: 'ok',
    note: 'Бесплатное катание по регистрации; бесплатный прокат при наличии',
  })
}

/**
 * Prefer live TG for open/closed. Site schedule alone does not prove alpine-open.
 * @param {string} siteHtml
 * @param {string} tgHtml
 */
export function detectKrestovskySlopeStatus(siteHtml, tgHtml) {
  const siteText = cleanText(loadHtml(siteHtml || '<body></body>')('body').text())
  const posts = parseTelegramChannelHtml(tgHtml)
  const tgText = posts.map((p) => p.text).join('\n')
  const combined = [siteText, tgText].filter(Boolean).join('\n')

  if (krestovskyOffSeasonMatch(combined)) {
    return {
      slopesOpen: false,
      note: 'Сезон джиб-спота закрыт',
    }
  }
  if (krestovskySeasonOpenMatch(combined) && !krestovskyOffSeasonMatch(combined)) {
    return { slopesOpen: true, note: null }
  }
  return { slopesOpen: false, note: null }
}

/**
 * Contacts printed on jib.style.
 * @param {string} html
 */
export function parseKrestovskyContactsFromHtml(html) {
  if (!html) return null
  const text = cleanText(loadHtml(html)('body').text())
  const phoneM = text.match(/\+7\s*\(?\s*911\s*\)?\s*840[-\s]?89[-\s]?77/)
  const emailM = text.match(/contact@spbsnowboard\.ru/i)
  if (!phoneM && !emailM) return null
  return {
    ...(phoneM ? { phone: '+7 (911) 840-89-77' } : {}),
    ...(emailM ? { email: 'contact@spbsnowboard.ru' } : {}),
  }
}

/**
 * Fetch TG important cards. Fail-soft when preview unreachable.
 * @param {{ scrapedAt?: string, seasonSummary?: string }} [opts]
 */
export async function fetchKrestovskyTelegramImportant(opts = {}) {
  try {
    const { body } = await fetchUrlResult(KRESTOVSKY_TG_URL)
    const items = detectKrestovskyTelegramImportant(body, KRESTOVSKY_TG_URL, {
      scrapedAt: opts.scrapedAt || nowIso(),
      ...(opts.seasonSummary ? { seasonSummary: opts.seasonSummary } : {}),
    })
    return { items, tgFetched: true, tgHtml: body }
  } catch {
    return { items: [], tgFetched: false, tgHtml: '' }
  }
}

/**
 * @returns {Promise<object>}
 */
export async function scrapeKrestovsky() {
  const resortId = RESORT_ID
  const scrapedAt = nowIso()
  try {
    let siteHtml = ''
    let siteFetched = false
    try {
      siteHtml = await fetchUrl(KRESTOVSKY_SITE_URL)
      siteFetched = true
    } catch {
      try {
        // Prefer https; fall back to http if redirect/TLS path fails.
        siteHtml = await fetchUrl('http://jib.style/')
        siteFetched = true
      } catch {
        siteHtml = ''
        siteFetched = false
      }
    }

    let tgHtml = ''
    let tgFetched = false
    try {
      await sleep()
      tgHtml = await fetchUrl(KRESTOVSKY_TG_URL)
      tgFetched = true
    } catch {
      tgHtml = ''
      tgFetched = false
    }

    const season = siteHtml ? parseKrestovskySeasonFromHtml(siteHtml) : null
    const hoursPack = resolveKrestovskyHours(siteHtml, tgHtml)
    const pricesPack = siteHtml ? parseKrestovskyPricesFromHtml(siteHtml) : null
    const contacts = siteHtml ? parseKrestovskyContactsFromHtml(siteHtml) : null
    const important = tgFetched
      ? detectKrestovskyTelegramImportant(tgHtml, KRESTOVSKY_TG_URL, {
          scrapedAt,
          ...(season?.summary ? { seasonSummary: season.summary } : {}),
        })
      : []
    const slopeStatus = detectKrestovskySlopeStatus(siteHtml, tgHtml)

    const hoursSummary =
      hoursPack?.summary ||
      (siteFetched
        ? 'Часы потоков публикуют на jib.style'
        : 'Часы потоков уточняйте на сайте и в Telegram спота')

    return {
      resortId,
      prices:
        pricesPack ||
        priceSnapshot({
          resortId,
          sourceUrl: KRESTOVSKY_SITE_URL,
          items: [],
          status: siteFetched ? 'partial' : 'failed',
          note: 'Бесплатное катание по регистрации; актуальные условия — на jib.style',
        }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: hoursPack ? KRESTOVSKY_SITE_URL : tgFetched ? KRESTOVSKY_TG_URL : KRESTOVSKY_SITE_URL,
        summary: hoursSummary,
        periods: hoursPack?.periods || [],
        status: hoursPack ? hoursPack.status || 'ok' : siteFetched || tgFetched ? 'partial' : 'failed',
        slopesOpen: hoursPack?.slopesOpen ?? slopeStatus.slopesOpen,
        scheduleContext: hoursPack?.scheduleContext,
        scrapedAt,
      }),
      important,
      ...(contacts ? { contacts } : {}),
      importantInconclusive: !tgFetched,
      clearImportantPrefixes: tgFetched,
    }
  } catch (err) {
    return {
      resortId,
      error: String(err?.message || err),
      prices: priceSnapshot({
        resortId,
        sourceUrl: KRESTOVSKY_SITE_URL,
        items: [],
        status: 'failed',
        note: 'Не удалось обновить цены',
      }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: KRESTOVSKY_SITE_URL,
        summary: 'Не удалось обновить часы',
        status: 'failed',
      }),
    }
  }
}
