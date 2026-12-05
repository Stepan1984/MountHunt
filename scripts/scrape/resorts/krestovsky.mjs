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
 */
export async function fetchKrestovskyTelegramImportant() {
  try {
    const { body } = await fetchUrlResult(KRESTOVSKY_TG_URL)
    const items = detectKrestovskyTelegramImportant(body, KRESTOVSKY_TG_URL)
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

    const hoursPack = siteHtml ? parseKrestovskyHoursFromHtml(siteHtml) : null
    const pricesPack = siteHtml ? parseKrestovskyPricesFromHtml(siteHtml) : null
    const contacts = siteHtml ? parseKrestovskyContactsFromHtml(siteHtml) : null
    const important = tgFetched
      ? detectKrestovskyTelegramImportant(tgHtml, KRESTOVSKY_TG_URL)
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
        status: hoursPack ? 'ok' : siteFetched || tgFetched ? 'partial' : 'failed',
        slopesOpen: slopeStatus.slopesOpen,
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
