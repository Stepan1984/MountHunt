import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fetchUrl, sleep } from '../lib/http.mjs'
import { formatCardHoursFromPeriods, parseCardDaysLabel } from '../lib/card-hours-format.mjs'
import {
  cleanText,
  hoursSnapshot,
  loadHtml,
  parsePrice,
  priceSnapshot,
} from '../lib/parse.mjs'
import { detectGenericSlopeStatus } from '../lib/slope-status.mjs'

/** Preferred official site (Tilda). Seed historically pointed at sev-sklon.ru. */
export const SEVERNY_SITE_URL = 'https://severnysklon.ru/'
const SITE_URL = SEVERNY_SITE_URL

/** Tilda popup hooks for tariff posters (ski-pass / ski rental / snowboard rental). */
const SKIPASS_HOOK = 'rec6495905801'
const SKI_RENTAL_HOOK = '#rec6498526301'
const SNOWBOARD_RENTAL_HOOK = '#rec6498757401'

const LIFT_COUNTS = Object.freeze([1, 5, 10, 20, 50])

function which(bin) {
  const r = spawnSync('which', [bin], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

/**
 * Resolve absolute image URL from a Tilda popup block.
 * Prefer data-original full asset; skip thumbnail `/-/empty/` / `/-/resize/` paths.
 * @param {string} raw
 * @param {string} baseUrl
 * @returns {string | null}
 */
function absImageUrl(raw, baseUrl) {
  if (!raw || !/\.(jpe?g|png|webp)(?:$|\?)/i.test(raw)) return null
  if (/\/-\/(?:empty|resize|resizeb)\//i.test(raw)) return null
  try {
    return new URL(raw, baseUrl).href
  } catch {
    return null
  }
}

/**
 * Find tariff poster URL inside `.t-popup[data-tooltip-hook=…]`.
 * @param {import('cheerio').CheerioAPI} $
 * @param {string} hook
 * @param {string} baseUrl
 * @returns {string | null}
 */
function popupImageForHook($, hook, baseUrl) {
  const hooks = new Set([hook, hook.replace(/^#/, ''), `#${hook.replace(/^#/, '')}`])
  /** @type {string | null} */
  let found = null
  $('.t-popup[data-tooltip-hook]').each((_, el) => {
    const h = String($(el).attr('data-tooltip-hook') || '')
    if (!hooks.has(h)) return
    $(el)
      .find('img[data-original], img[src], meta[itemprop="image"]')
      .each((__, img) => {
        const raw =
          $(img).attr('data-original') || $(img).attr('content') || $(img).attr('src') || ''
        const abs = absImageUrl(raw, baseUrl)
        if (abs) {
          found = abs
          return false
        }
      })
    return found ? false : undefined
  })
  return found
}

/**
 * Official price-poster image URLs from the Tilda homepage.
 * @param {string} html
 * @param {string} [baseUrl]
 * @returns {{ skipass: string | null, skiRental: string | null, snowboardRental: string | null }}
 */
export function extractSevernyPriceImageUrls(html, baseUrl = SITE_URL) {
  const $ = loadHtml(html)
  return {
    skipass: popupImageForHook($, SKIPASS_HOOK, baseUrl),
    skiRental: popupImageForHook($, SKI_RENTAL_HOOK, baseUrl),
    snowboardRental: popupImageForHook($, SNOWBOARD_RENTAL_HOOK, baseUrl),
  }
}

/**
 * OCR a Severny tariff JPEG/PNG (optional tesseract). Uses PSM 6 for table layouts.
 * @param {Buffer} imgBuf
 * @returns {string}
 */
export function ocrSevernyPriceImage(imgBuf) {
  const tesseract = which('tesseract')
  if (!tesseract || !imgBuf?.length) return ''
  const dir = mkdtempSync(join(tmpdir(), 'sev-ocr-'))
  try {
    const imgPath = join(dir, 'tariff.jpg')
    writeFileSync(imgPath, imgBuf)
    const ocr = spawnSync(
      tesseract,
      [imgPath, 'stdout', '-l', 'rus+eng', '--psm', '6'],
      {
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
      },
    )
    if (ocr.status !== 0 || !ocr.stdout) return ''
    return ocr.stdout
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Parse OCR money cell; strip trailing OCR junk (`P`/`₽`/`?`/`2` from `1000P` → `10002`).
 * @param {string} raw
 * @returns {number | null}
 */
function ocrMoney(raw) {
  let s = cleanText(String(raw || ''))
  if (!s) return null
  s = s.replace(/[₽PРp]/g, ' ').replace(/[?гF]/g, ' ').trim()
  // Spaced thousands: "2 000"
  const spaced = s.match(/^(\d{1,3}(?:\s\d{3})+)$/)
  if (spaced) return parsePrice(spaced[1])
  // OCR often glues currency: "10002" ← "1000P", "15002" ← "1500P"
  const glued = s.match(/^(\d{3,4})2$/)
  if (glued) {
    const n = Number(glued[1])
    if (Number.isFinite(n) && n >= 100 && n % 50 === 0) return n
  }
  return parsePrice(s)
}

/**
 * Lift-count label for ski-pass rows.
 * @param {number} n
 */
function liftLabel(n) {
  if (n === 1) return '1 подъём'
  if (n >= 2 && n <= 4) return `${n} подъёма`
  return `${n} подъёмов`
}

/**
 * @param {number | null} price
 * @returns {{ price: number, rawText: string } | null}
 */
function priceCell(price) {
  if (price == null || price < 50 || price > 50000) return null
  return { price, rawText: `${price}` }
}

/**
 * Ski-pass poster → nested Будни/Выходные × Взрослый/Детский table + magnetic card fee.
 * @param {string} text
 * @returns {{ category: string, columns: string[], columnGroups?: object[], rows: object[], note?: string }[]}
 */
export function parseSevernySkipassGroups(text) {
  const raw = String(text || '')
  const compact = cleanText(raw)
  if (!compact) return []
  if (!/ски[-\s]?пасс|подъ[её]м/i.test(compact) && !/магнитн/i.test(compact)) return []

  /** @type {{ name: string, prices: object[] }[]} */
  const rows = []
  for (const line of raw.split(/\r?\n/)) {
    const cleaned = cleanText(line)
    const head = cleaned.match(/^(\d{1,3})\b(.*)$/)
    if (!head) continue
    const lifts = Number(head[1])
    if (!LIFT_COUNTS.includes(lifts)) continue
    /** @type {number[]} */
    const prices = []
    const moneyRe = /(\d{1,3}(?:\s\d{3})+|\d{3,5})\s*[₽PРp?гF]?/g
    let mm
    while ((mm = moneyRe.exec(head[2])) && prices.length < 4) {
      // Prefer full token (may be OCR `10002` ← `1000P`) when no space inside digits.
      const token = /\s/.test(mm[1]) ? mm[1] : mm[0]
      const n = ocrMoney(token)
      if (n != null) prices.push(n)
    }
    if (prices.length < 4) continue
    const cells = prices.slice(0, 4).map(priceCell)
    if (cells.some((c) => !c)) continue
    if (rows.some((r) => r.name === liftLabel(lifts))) continue
    rows.push({ name: liftLabel(lifts), prices: cells })
  }

  // Fallback: if row OCR failed, try reading four columns of five prices after «Взрослый».
  if (rows.length < 3) {
    const money = [...compact.matchAll(/(\d{1,3}(?:\s?\d{3})?)\s*[₽PРp]?/g)]
      .map((m) => ocrMoney(m[1]))
      .filter((n) => n != null && n >= 100 && n <= 10000)
    // Heuristic only when we see the classic 20-cell board (+ optional card 200).
    if (money.length >= 20) {
      const board = money.slice(0, 20)
      const rebuilt = []
      for (let i = 0; i < LIFT_COUNTS.length; i++) {
        const cells = [
          board[i],
          board[5 + i],
          board[10 + i],
          board[15 + i],
        ].map(priceCell)
        if (cells.every(Boolean)) {
          rebuilt.push({ name: liftLabel(LIFT_COUNTS[i]), prices: cells })
        }
      }
      if (rebuilt.length >= 3) {
        rows.length = 0
        rows.push(...rebuilt)
      }
    }
  }

  /** @type {object[]} */
  const groups = []
  if (rows.length) {
    groups.push({
      category: 'Ски-пасс',
      columns: ['Взрослый', 'Детский (5–12 лет)', 'Взрослый', 'Детский (5–12 лет)'],
      columnGroups: [
        { label: 'Будни', span: 2 },
        { label: 'Выходные и праздничные дни', span: 2 },
      ],
      rows,
      note: /обмену\s+и\s+возврату|возврату\s+не\s+подлежат/i.test(compact)
        ? 'Купленные абонементы обмену и возврату не подлежат'
        : undefined,
    })
  }

  const cardMatch = compact.match(
    /ски[-\s]?пасс\s*\(\s*магнитн[^)]*\)\s*[—–-]\s*(\d{2,4})\s*[₽PРp]?/i,
  )
  if (cardMatch) {
    const price = ocrMoney(cardMatch[1])
    const cell = priceCell(price)
    if (cell) {
      groups.push({
        category: 'Ски-пасс (магнитная карта)',
        columns: ['Цена'],
        rows: [{ name: 'Магнитная карта', prices: [cell] }],
        note: /обмену\s+и\s+возврату|возврату\s+не\s+подлежат/i.test(compact)
          ? 'Купленные абонементы обмену и возврату не подлежат'
          : undefined,
      })
    }
  }

  return groups
}

/**
 * @param {string} text
 * @returns {{ weekday: number, weekend: number }[]}
 */
function parseHourPricePairs(text) {
  /** @type {{ weekday: number, weekend: number }[]} */
  const pairs = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const cleaned = cleanText(line).replace(/\s+/g, ' ')
    // «Первый час 1500 P 2 000 P» / «Каждый следующий час 500 P 700 Р» / «1 час 500 P 700 P»
    // OCR may mangle «час» («чс») and currency (`100P = 200F`).
    const labeled = cleaned.match(
      /(?:первый\s+час|каждый\s+следующ[а-яё]*\s*ч[а-яё]*|1\s*час)\s+(.+)$/i,
    )
    const rest = labeled ? labeled[1] : cleaned
    if (!labeled && !/час/i.test(cleaned)) continue
    const moneyRe = /(\d{1,3}(?:\s\d{3})+|\d{3,5})\s*[₽PРp?гF=|]*/g
    /** @type {number[]} */
    const found = []
    let mm
    while ((mm = moneyRe.exec(rest)) && found.length < 2) {
      const token = /\s/.test(mm[1]) ? mm[1] : mm[0]
      const n = ocrMoney(token)
      if (n != null) found.push(n)
    }
    if (found.length < 2) continue
    pairs.push({ weekday: found[0], weekend: found[1] })
  }
  return pairs
}

/**
 * @param {{ weekday: number, weekend: number }} pair
 * @param {string} name
 * @param {string} duration
 */
function rentalRow(pair, name, duration) {
  const cells = [priceCell(pair.weekday), priceCell(pair.weekend)]
  if (cells.some((c) => !c)) return null
  return {
    name,
    duration,
    prices: cells,
  }
}

/**
 * Alpine ski rental poster (Первый час / Каждый следующий час × Будни / Выходные).
 * Section order on the season poster: комплект → лыжи → ботинки → палки.
 * @param {string} text
 * @returns {object[]}
 */
export function parseSevernySkiRentalGroups(text) {
  const compact = cleanText(String(text || ''))
  if (!compact) return []
  if (!/прокат|горн|лыж|комплект|палки|ботинки/i.test(compact)) return []

  const pairs = parseHourPricePairs(text)
  // Expect 8 lines: 4 sections × (first hour + next hour).
  if (pairs.length < 8) return []

  const sections = [
    'Горнолыжный комплект',
    'Горные лыжи',
    'Горнолыжные ботинки',
    'Горнолыжные палки',
  ]
  /** @type {object[]} */
  const rows = []
  for (let i = 0; i < sections.length; i++) {
    const first = pairs[i * 2]
    const next = pairs[i * 2 + 1]
    if (!first || !next) continue
    const r1 = rentalRow(first, sections[i], 'Первый час')
    const r2 = rentalRow(next, sections[i], 'Каждый следующий час')
    if (r1) rows.push(r1)
    if (r2) rows.push(r2)
  }
  if (!rows.length) return []
  return [
    {
      category: 'Прокат горных лыж',
      columns: ['Будни', 'Выходные и праздничные дни'],
      rows,
    },
  ]
}

/**
 * Snowboard rental poster. Sections: комплект → сноуборд → ботинки → шлем (1 час only).
 * @param {string} text
 * @returns {object[]}
 */
export function parseSevernySnowboardRentalGroups(text) {
  const compact = cleanText(String(text || ''))
  if (!compact) return []
  if (!/сноуборд|прокат/i.test(compact)) return []

  const pairs = parseHourPricePairs(text)
  // 3×(first+next) + helmet 1 час ≈ 7 pairs.
  if (pairs.length < 7) return []

  /** @type {object[]} */
  const rows = []
  const named = [
    ['Сноуборд-комплект', pairs[0], pairs[1]],
    ['Сноуборд', pairs[2], pairs[3]],
    ['Ботинки для сноуборда', pairs[4], pairs[5]],
  ]
  for (const [name, first, next] of named) {
    if (!first || !next) continue
    const r1 = rentalRow(first, name, 'Первый час')
    const r2 = rentalRow(next, name, 'Каждый следующий час')
    if (r1) rows.push(r1)
    if (r2) rows.push(r2)
  }
  const helm = pairs[6]
  if (helm) {
    const r = rentalRow(helm, 'Шлем', '1 час')
    if (r) rows.push(r)
  }
  if (!rows.length) return []
  return [
    {
      category: 'Прокат сноубордов',
      columns: ['Будни', 'Выходные и праздничные дни'],
      rows,
    },
  ]
}

/**
 * Soft-fail OCR of one poster URL → groups.
 * @param {string | null} imgUrl
 * @param {(text: string) => object[]} parse
 * @returns {Promise<object[]>}
 */
async function ocrGroupsFromUrl(imgUrl, parse) {
  if (!imgUrl) return []
  try {
    await sleep()
    const imgBuf = await fetchUrl(imgUrl, { as: 'buffer' })
    const ocrText = ocrSevernyPriceImage(imgBuf)
    if (!cleanText(ocrText)) return []
    return parse(ocrText) || []
  } catch {
    return []
  }
}

const SEVERNY_UNKNOWN_HOURS = 'Часы горнолыжного склона на сайте не опубликованы'

const SLOPE_BLOCK_RE =
  /^(?:(?:режим\s+работы|часы\s+работы|график\s+работы)\s+(?:горнолыжного\s+)?склон[а-яё]*|(?:часы|график)\s+катания)\s*:?/i
// No \b after Cyrillic: JS word boundaries are ASCII-only and miss «Ресторан».
const OTHER_BLOCK_RE =
  /^(?:(?:режим|часы|график)\s+(?:работы|катания)(?=\s|:|$)|(?:ресторан|бар|кафе|бан[яи]|гостиниц[аы]|прокат)(?=\s|:|$))/i

function pushSevernyPeriod(periods, line) {
  const pair =
    line.match(/^(.+?):\s*(.+)$/) ||
    line.match(/^(.+?)\s+((?:с\s+)?\d{1,2}:\d{2}\s*[–\-—]\s*\d{1,2}:\d{2})$/i)
  if (!pair) return
  const parsed = parseCardDaysLabel(pair[1].replace(/\s+и\s+/gi, ', '))
  if (!parsed.indices && !/^ежедневно$/i.test(parsed.label)) return
  const span = pair[2].match(/(\d{1,2}:\d{2})\s*[–\-—]\s*(\d{1,2}:\d{2})/)
  if (!span) return
  const period = { days: parsed.label, open: span[1], close: span[2] }
  if (
    periods.some(
      (p) => p.days === period.days && p.open === period.open && p.close === period.close,
    )
  ) {
    return
  }
  periods.push(period)
}

/**
 * Slope hours explicitly labeled on the official homepage.
 * Restaurant/bar hours are separate blocks and never count as slope hours.
 * @param {string} html
 * @returns {{ summary: string, periods: { days: string, open: string, close: string }[] }}
 */
export function parseSevernyHours(html) {
  const marked = String(html || '').replace(
    /<br\s*\/?>|<\/(?:div|p|li|h\d|tr|section)>/gi,
    '\n',
  )
  const $ = loadHtml(marked)
  const body = $('body').clone()
  body.find('script, style, noscript').remove()
  const lines = body.text().split(/\r?\n/).map(cleanText).filter(Boolean)

  const periods = []
  let inSlope = false
  for (const line of lines) {
    const heading = line.match(SLOPE_BLOCK_RE)
    if (heading) {
      inSlope = true
      const rest = cleanText(line.slice(heading[0].length))
      if (rest) pushSevernyPeriod(periods, rest)
      continue
    }
    if (!inSlope) continue
    if (OTHER_BLOCK_RE.test(line)) {
      inSlope = false
      continue
    }
    pushSevernyPeriod(periods, line)
  }

  if (!periods.length) return { summary: SEVERNY_UNKNOWN_HOURS, periods: [] }
  return {
    summary: formatCardHoursFromPeriods(periods) || SEVERNY_UNKNOWN_HOURS,
    periods,
  }
}

/**
 * Contacts (phone/email) go on the resort record — never into the prices note.
 * Address stays in resort.area (Location section); do not duplicate it here.
 * Ski-pass / rental tariffs come from official Tilda popup price posters via OCR.
 * @param {{ html?: string }} [options]
 * @returns {Promise<object>}
 */
export async function scrapeSevernySklon(options = {}) {
  const resortId = 'severny-sklon'
  try {
    const html = options.html ?? (await fetchUrl(SITE_URL))
    const $ = loadHtml(html)
    const text = cleanText($('body').text())

    // Contacts only from live DOM — do not invent phone/email on regex miss.
    const phoneMatch = text.match(/\+7\s*\(?\s*911\s*\)?\s*924[-\s]?81[-\s]?81/)
    const phone = phoneMatch ? cleanText(phoneMatch[0].replace(/\s+/g, ' ')) : null
    const emailMatch = text.match(/sevsklon_toxovo@mail\.ru/i)
    const email = emailMatch ? emailMatch[0] : null

    // Only real slope schedule counts; restaurant/bar hours on the site are ignored.
    const { summary, periods } = parseSevernyHours(html)

    const urls = extractSevernyPriceImageUrls(html, SITE_URL)
    const skipassGroups = await ocrGroupsFromUrl(urls.skipass, parseSevernySkipassGroups)
    const skiGroups = await ocrGroupsFromUrl(urls.skiRental, parseSevernySkiRentalGroups)
    const boardGroups = await ocrGroupsFromUrl(
      urls.snowboardRental,
      parseSevernySnowboardRentalGroups,
    )
    const groups = [...skipassGroups, ...skiGroups, ...boardGroups]

    const sourceUrl = urls.skipass || urls.skiRental || urls.snowboardRental || SITE_URL
    /** @type {string[]} */
    const notes = []
    if (groups.length) {
      notes.push('Цены со скана прейскуранта с официального сайта')
    } else {
      notes.push('Цены на ски-пассы и подъёмники на официальном сайте не опубликованы')
      const fakeSkiCta = /цены на ski pass/i.test(html) && /data-redactor-nohref/i.test(html)
      if (fakeSkiCta) notes.push('На сайте нет рабочей ссылки на тарифы')
    }

    return {
      resortId,
      contacts: {
        ...(phone ? { phone } : {}),
        ...(email ? { email } : {}),
      },
      prices: priceSnapshot({
        resortId,
        sourceUrl,
        groups,
        items: [],
        status: groups.length ? 'partial' : 'unavailable',
        note: notes.filter(Boolean).join('. '),
      }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: SITE_URL,
        summary,
        periods,
        status: 'partial',
        slopesOpen: detectGenericSlopeStatus(html).slopesOpen,
      }),
      webcamUrl: null,
      // Hint for seed patch in scrape.mjs
      website: SITE_URL,
      // Daily site pack never fetches TG/VK off-season detectors; keep hourly sticky.
      importantInconclusive: true,
    }
  } catch (err) {
    return {
      resortId,
      error: String(err?.message || err),
      prices: priceSnapshot({
        resortId,
        sourceUrl: SITE_URL,
        items: [],
        status: 'failed',
        note: String(err?.message || err),
      }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: SITE_URL,
        summary: 'Не удалось обновить данные',
        status: 'failed',
      }),
      website: SITE_URL,
    }
  }
}
