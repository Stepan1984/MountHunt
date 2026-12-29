import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fetchUrl, sleep } from '../lib/http.mjs'
import { detectOkhtaImportant } from '../lib/important.mjs'
import { formatCardHoursFromPeriods } from '../lib/card-hours-format.mjs'
import {
  cleanText,
  hoursSnapshot,
  loadHtml,
  parsePrice,
  priceSnapshot,
} from '../lib/parse.mjs'
import { detectOkhtaSlopeStatus } from '../lib/slope-status.mjs'

export const OKHTA_TRAILS_URL =
  'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/'
export const OKHTA_WINTER_URL = 'https://winter.ohtapark.ru/'
export const OKHTA_LENTA_URL = 'https://www.ohtapark.ru/lenta/'
export const OKHTA_HOME_URL = 'https://www.ohtapark.ru/'
/** Official ski-service page (заточка / парафин) — not rental/prokat. */
export const OKHTA_SKI_SERVICE_URL = 'https://www.ohtapark.ru/services/others/ski-servis/'
const TRAILS_URL = OKHTA_TRAILS_URL
const WINTER_URL = OKHTA_WINTER_URL
const WEBCAM_URL = 'https://www.ohtapark.ru/webcam/'
const SKI_SERVICE_URL = OKHTA_SKI_SERVICE_URL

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
 * Text of an element with <br> converted to line breaks.
 * @param {import('cheerio').CheerioAPI} $
 * @param {import('cheerio').Cheerio} $el
 */
function elementLines($, $el) {
  const html = ($el.html() || '').replace(/<br\s*\/?>/gi, '\n')
  return loadHtml(`<div>${html}</div>`)
    .root()
    .find('div')
    .first()
    .text()
    .split(/\r?\n+/)
    .map(cleanText)
    .filter(Boolean)
}

/**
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
  const year = explicitYear ?? (mm === 12 ? anchor.startYear : anchor.endYear)
  const isoFor = (d) => {
    const dt = new Date(Date.UTC(year, mm - 1, d))
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() !== mm - 1 ||
      dt.getUTCDate() !== d
    ) {
      return null
    }
    return `${year}-${pad2(mm)}-${pad2(d)}`
  }
  const startDate = isoFor(dd1)
  const endDate = isoFor(dd2)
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
 * Holiday hours from the visible «График работы в новогодние праздники»
 * block, anchored to the explicit «Новый год YYYY» publication year.
 * @param {string} html
 * @param {number} [nowMs]
 * @returns {{ days: string, open: string, close: string, endDate: string }[]}
 */
export function parseOkhtaHolidayPeriods(html, nowMs = Date.now()) {
  const cleanHtml = String(html || '').replace(/<!--[\s\S]*?-->/g, '')
  const $ = loadHtml(cleanHtml)
  const anchorMatch = visiblePageText($).match(/Новый\s+год\s+(\d{4})/i)
  if (!anchorMatch) return []
  const newYear = Number(anchorMatch[1])
  const anchor = { startYear: newYear - 1, endYear: newYear }
  /** @type {{ label: string, open: string, close: string }[]} */
  const rows = []
  $('.service_widget_opening_row').each((_, el) => {
    const lines = elementLines($, $(el))
    const headingIdx = lines.findIndex((line) => /новогодн/i.test(line))
    if (headingIdx < 0) return
    for (const line of lines.slice(headingIdx + 1)) {
      const m = line.match(
        /^(.+?)\s*[—–-]\s*(\d{1,2}:\d{2})\s*[–—−-]\s*(\d{1,2}:\d{2})$/,
      )
      if (!m) continue
      rows.push({ label: m[1], open: m[2], close: m[3] })
    }
  })
  return buildHolidayPeriods(rows, anchor, nowMs)
}

function which(bin) {
  const r = spawnSync('which', [bin], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

/**
 * Alpine (горные лыжи / сноуборд) tariff poster on the ski-service page.
 * Беговые лыжи image is intentionally ignored.
 * @param {string} html
 * @param {string} [baseUrl]
 * @returns {string | null}
 */
export function extractOkhtaSkiServiceAlpineImageUrl(html, baseUrl = SKI_SERVICE_URL) {
  const $ = loadHtml(html)
  /** @type {string | null} */
  let alpine = null
  /** @type {string | null} */
  let fallback = null
  $('.service_price_additional a[href], .service_price_additional img[src]').each((_, el) => {
    const raw = $(el).attr('href') || $(el).attr('src') || ''
    if (!/\.(jpe?g|png|webp)(?:$|\?)/i.test(raw)) return
    let abs
    try {
      abs = new URL(raw, baseUrl).href
    } catch {
      return
    }
    const label = decodeURIComponent(abs)
    if (/бег/i.test(label)) return
    if (/горн/i.test(label)) {
      alpine = abs
      return false
    }
    if (!fallback) fallback = abs
  })
  return alpine || fallback
}

/**
 * OCR a ski-service tariff JPEG/PNG (optional tesseract).
 * @param {Buffer} imgBuf
 * @returns {string}
 */
export function ocrOkhtaSkiServiceImage(imgBuf) {
  const tesseract = which('tesseract')
  if (!tesseract || !imgBuf?.length) return ''
  const dir = mkdtempSync(join(tmpdir(), 'okhta-ski-'))
  try {
    const imgPath = join(dir, 'tariff.jpg')
    writeFileSync(imgPath, imgBuf)
    const ocr = spawnSync(tesseract, [imgPath, 'stdout', '-l', 'rus+eng'], {
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    })
    if (ocr.status !== 0 || !ocr.stdout) return ''
    return ocr.stdout
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * @param {string} slice
 * @returns {number | null}
 */
function firstRubPrice(slice) {
  const m = String(slice || '').match(/(\d{3,5})\s*руб/i)
  return m ? parsePrice(m[1]) : null
}

/**
 * Ski-service tariffs for Горные лыжи / сноуборд from OCR (or fixture) text.
 * Not rental/prokat — заточка, парафин, восстановительные комплексы.
 * @param {string} text
 * @returns {{ category: string, columns: string[], rows: object[], note?: string }[]}
 */
export function parseOkhtaSkiServiceAlpineGroups(text) {
  const compact = cleanText(String(text || '')).replace(/\s+/g, ' ')
  if (!compact || !/ски\s*сервис|горн(ые|ых)?\s*лыж|сноуборд/i.test(compact)) {
    // Still allow pure service-name OCR without the poster header.
    if (!/заточк|парафин|восстановительн/i.test(compact)) return []
  }

  /** @type {{ key: string, name: string, re: RegExp }[]} */
  const services = [
    {
      key: 'handEdge',
      name: 'Ручная заточка кантов',
      re: /Ручная\s+заточка\s+кантов(?!\s+боковой)/i,
    },
    {
      key: 'handSide',
      name: 'Ручная заточка боковой поверхности канта',
      re: /Ручная\s+заточка\s+боковой\s+поверхности\s+канта/i,
    },
    {
      key: 'mechSide',
      name: 'Механическая заточка боковой поверхности канта',
      re: /Механическая\s+заточка\s+боковой\s+поверхности\s+канта/i,
    },
    {
      key: 'baseWax',
      name: 'Обработка базовым парафином',
      re: /Обработка\s+базовым\s+парафином(?!\s*\+)/i,
    },
    { key: 'conserve', name: 'Консервация', re: /Консервация/i },
    { key: 'deconserve', name: 'Расконсервация', re: /Расконсервация/i },
    {
      key: 'extraWax',
      name: 'EXTRA_WAX',
      re: /Обработка\s+базовым\s+парафином\s*\+\s*доп/i,
    },
    {
      key: 'structure',
      name: 'Структура штайншлифт',
      re: /Структура\s+штайншлифт/i,
    },
    {
      key: 'stdComplex',
      name: 'Стандартный восстановительный комплекс',
      re: /Стандартный\s+восстановительный\s+комплекс/i,
    },
    {
      key: 'fullComplex',
      name: 'Полный восстановительный комплекс',
      re: /Полный\s+восстановительный\s+комплекс/i,
    },
    {
      key: 'bindings',
      name: 'Установка и регулировка креплений',
      re: /Установка\s+и\s+регули[а-яё]*\s+креплений/i,
    },
  ]

  /** @type {{ key: string, name: string, index: number }[]} */
  const hits = []
  for (const s of services) {
    const m = s.re.exec(compact)
    if (m) hits.push({ key: s.key, name: s.name, index: m.index })
  }
  hits.sort((a, b) => a.index - b.index)

  /** @type {{ name: string, prices: object[] }[]} */
  const rows = []
  const push = (name, price, rawText) => {
    if (price == null || price < 100 || price > 20000) return
    if (rows.some((r) => r.name === name)) return
    rows.push({
      name,
      prices: [{ price, rawText: rawText || `${price} руб.` }],
    })
  }

  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i]
    const end = hits[i + 1]?.index ?? compact.length
    const slice = compact.slice(hit.index, end)

    if (hit.key === 'extraWax') {
      const prices = [...slice.matchAll(/(\d{3,5})\s*руб/gi)].map((m) => parsePrice(m[1]))
      const ch = prices[0] ?? null
      const lf = prices[1] ?? null
      const hf = prices[2] ?? null
      push('Обработка базовым парафином + доп. · CH без фтора', ch)
      push('Обработка базовым парафином + доп. · LF низкофтористый', lf)
      push('Обработка базовым парафином + доп. · HF высокофтористый', hf)
      continue
    }

    const price = firstRubPrice(slice)
    push(hit.name, price, slice.match(/(\d{3,5}\s*руб\.?)/i)?.[1])
  }

  if (!rows.length) return []
  return [
    {
      category: 'Ски-сервис · Горные лыжи / сноуборд',
      columns: ['Цена'],
      rows,
      note: 'Услуги ски-сервиса (не прокат) — прайс на странице СКИ сервис',
    },
  ]
}

/**
 * Seasonal skipasses from the Tilda winter landing (often still online during season).
 * @param {string} html
 */
export function parseOkhtaSeasonalGroups(html) {
  const $ = loadHtml(html)
  const text = cleanText($('body').text())
  /** @type {{ name: string, duration?: string, prices: object[] }[]} */
  const rows = []

  // «ВЗРОСЛЫЙ Сезонный ски-пасс [2 часа] … 45 000 р. 56 250 р.»
  const re =
    /(ВЗРОСЛЫЙ|ДЕТСКИЙ)\s+сезонный\s+ски-пасс\s*\[([^\]]+)\]\s*Любой день\s*([\d\s]+)\s*р\.?\s*([\d\s]+)\s*р\.?/gi
  let m
  while ((m = re.exec(text))) {
    const kind = cleanText(m[1])
    const window = cleanText(m[2])
    const sale = parsePrice(m[3])
    const full = parsePrice(m[4])
    if (sale == null) continue
    rows.push({
      name: `Сезонный ски-пасс ${kind.toLowerCase()}`,
      duration: window,
      prices: [
        {
          price: sale,
          note: full != null ? `Цена без скидки ~${full} ₽` : undefined,
          rawText: m[0],
        },
      ],
    })
  }

  const seen = new Set()
  const deduped = rows.filter((it) => {
    const key = `${it.name}|${it.duration}|${it.prices[0]?.price}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  if (!deduped.length) return []
  return [
    {
      category: 'Сезонные ски-пассы',
      columns: ['Цена'],
      rows: deduped,
    },
  ]
}

/**
 * @param {string} name
 * @returns {{ kind: 'lift' | 'extraHour' | 'combo' | 'comboExtra' | 'comboFine' | 'locker' | 'card' | 'other', duration?: string }}
 */
function classifyOkhtaDayRow(name) {
  const n = cleanText(name)
  if (/смарт-карт|смарт\s*карт/i.test(n)) return { kind: 'card' }
  if (/камер[ыа]\s+хранен/i.test(n)) {
    const hm = n.match(/(\d+)\s*час/i)
    const duration = /4\s*час|и более/i.test(n)
      ? '4 часа и более'
      : hm
        ? `${hm[1]} ${hm[1] === '1' ? 'час' : 'часа'}`
        : undefined
    return { kind: 'locker', duration }
  }
  if (/ски\s*пасс.+бассейн/i.test(n)) {
    if (/штраф|утер/i.test(n)) return { kind: 'comboFine', duration: '2 часа + бассейн' }
    if (/доплат/i.test(n)) return { kind: 'comboExtra', duration: 'каждый следующий час' }
    return { kind: 'combo', duration: '2 часа + 2 часа бассейн' }
  }
  if (/доплат.+подъ[её]мник/i.test(n)) {
    return { kind: 'extraHour', duration: 'каждый следующий час' }
  }
  if (/подъ[её]мник/i.test(n)) {
    const hm = n.match(/(\d+)\s*час/i)
    return { kind: 'lift', duration: hm ? `${hm[1]} ${hm[1] === '1' ? 'час' : 'часа'}` : undefined }
  }
  return { kind: 'other' }
}

/**
 * @param {string} priceText
 * @returns {{ adult: number | null, child: number | null, single: number | null, raw: string }}
 */
function parseAdultChildPrice(priceText) {
  const raw = cleanText(priceText)
  const pair = raw.match(/(\d[\d\s]*)\s*₽\s*\/\s*(\d[\d\s]*)\s*₽/)
  if (pair) {
    return {
      adult: parsePrice(pair[1]),
      child: parsePrice(pair[2]),
      single: null,
      raw,
    }
  }
  const single = raw.match(/(\d[\d\s]*)\s*₽/)
  return {
    adult: null,
    child: null,
    single: single ? parsePrice(single[1]) : null,
    raw,
  }
}

/**
 * Day tariffs from `#service_price` tabs on the trails page (open-season board).
 * @param {string} html
 */
export function parseOkhtaDayTariffGroups(html) {
  const $ = loadHtml(html)
  const root = $('#service_price')
  if (!root.length) return []

  const tabLabels = root
    .find('.service_price_tag')
    .map((_, el) => cleanText($(el).text()))
    .get()
  const blocks = root.find('.service_price_block').toArray()

  /** @type {Map<string, { weekday?: ReturnType<typeof parseAdultChildPrice>, weekend?: ReturnType<typeof parseAdultChildPrice>, name: string }>} */
  const byName = new Map()
  let guestFree = false

  for (let i = 0; i < blocks.length; i++) {
    const label = tabLabels[i] || ''
    const isWeekday = /пн/i.test(label) && /чт/i.test(label)
    const isWeekend = /пт/i.test(label) || /выходн|празднич/i.test(label)
    const isGuest = /проживающ/i.test(label)
    const block = blocks[i]

    $(block)
      .find('.service_price_list_row')
      .each((_, row) => {
        if ($(row).hasClass('service_price_list_row--headline')) return
        const name = cleanText($(row).find('.service_price_list_row_caption--name').first().text())
        if (!name) return
        const priceText = cleanText(
          $(row).find('.service_price_list_row_wrap .service_price_list_row_caption').last().text(),
        )
        if (isGuest) {
          if (/ски-?пасс|безлимит/i.test(name) && /бесплатн/i.test(priceText)) guestFree = true
          return
        }
        if (!isWeekday && !isWeekend) return
        const parsed = parseAdultChildPrice(priceText)
        const prev = byName.get(name) || { name }
        if (isWeekday) prev.weekday = parsed
        if (isWeekend) prev.weekend = parsed
        byName.set(name, prev)
      })
  }

  /** @type {{ name: string, duration?: string, prices: object[] }[]} */
  const liftRows = []
  /** @type {{ name: string, duration?: string, prices: object[] }[]} */
  const comboRows = []
  /** @type {{ name: string, duration?: string, prices: object[] }[]} */
  const lockerRows = []
  /** @type {{ name: string, duration?: string, prices: object[] }[]} */
  const cardRows = []

  const colWeekday = 'Пн–чт'
  const colWeekend = 'Пт–вс и праздники'

  for (const entry of byName.values()) {
    const info = classifyOkhtaDayRow(entry.name)
    const wd = entry.weekday
    const we = entry.weekend

    const pushAdultChild = (bucket, nameAdult, nameChild, duration) => {
      if (wd?.adult != null || we?.adult != null) {
        bucket.push({
          name: nameAdult,
          duration,
          prices: [
            { price: wd?.adult ?? null, rawText: wd?.raw },
            { price: we?.adult ?? null, rawText: we?.raw },
          ],
        })
      }
      if (wd?.child != null || we?.child != null) {
        bucket.push({
          name: nameChild,
          duration,
          prices: [
            { price: wd?.child ?? null, rawText: wd?.raw },
            { price: we?.child ?? null, rawText: we?.raw },
          ],
        })
      }
    }

    if (info.kind === 'lift') {
      pushAdultChild(liftRows, 'Взрослый', 'Детский', info.duration)
    } else if (info.kind === 'extraHour') {
      pushAdultChild(liftRows, 'Доплата · взрослый', 'Доплата · детский', info.duration)
    } else if (info.kind === 'combo') {
      pushAdultChild(comboRows, 'Входной билет · взрослый', 'Входной билет · детский', info.duration)
    } else if (info.kind === 'comboExtra') {
      pushAdultChild(comboRows, 'Доплата · взрослый', 'Доплата · детский', info.duration)
    } else if (info.kind === 'comboFine') {
      pushAdultChild(comboRows, 'Штраф за утерю · взрослый', 'Штраф за утерю · детский', info.duration)
    } else if (info.kind === 'locker') {
      const priceWd = wd?.single ?? wd?.adult ?? null
      const priceWe = we?.single ?? we?.adult ?? null
      if (priceWd != null || priceWe != null) {
        lockerRows.push({
          name: 'Камера хранения',
          duration: info.duration,
          prices: [
            { price: priceWd, rawText: wd?.raw },
            { price: priceWe, rawText: we?.raw },
          ],
        })
      }
    } else if (info.kind === 'card') {
      const price = wd?.single ?? we?.single ?? wd?.adult ?? we?.adult ?? null
      if (price != null) {
        cardRows.push({
          name: 'Многоразовая смарт-карта',
          prices: [{ price, rawText: wd?.raw || we?.raw }],
        })
      }
    }
  }

  /** @type {{ category: string, columns: string[], rows: object[], note?: string }[]} */
  const groups = []
  if (liftRows.length) {
    groups.push({
      category: 'Ски-пасс',
      columns: [colWeekday, colWeekend],
      rows: liftRows,
    })
  }
  if (comboRows.length) {
    groups.push({
      category: 'Ски-пасс + бассейн',
      columns: [colWeekday, colWeekend],
      rows: comboRows,
    })
  }
  if (lockerRows.length) {
    groups.push({
      category: 'Камера хранения',
      columns: [colWeekday, colWeekend],
      rows: lockerRows,
    })
  }
  if (cardRows.length) {
    groups.push({
      category: 'Карта доступа',
      columns: ['Цена'],
      rows: cardRows,
    })
  }
  // Guest free ski-pass is documented on the page but has no numeric tariff —
  // surface it via scrape note instead of a 0 ₽ row (would break card hints).
  if (guestFree && groups.length) {
    groups[0] = {
      ...groups[0],
      note: 'Проживающим на курорте — безлимитный ски-пасс бесплатно',
    }
  }
  return groups
}

/**
 * @param {string} html
 */
function parseTrailHours(html) {
  const $ = loadHtml(html)
  const text = cleanText($('body').text())
  const periods = []
  let summary = 'Нет данных о часах трасс'

  const compact = text.match(
    /Время работы\s*Пн[–\-]?Пт:\s*([\d:]+)[–\-]([\d:]+)\s*Сб[–\-]?Вс:\s*([\d:]+)[–\-]([\d:]+)/i,
  )
  const prose = text.match(
    /понедельник[–\-]?пятница\s+с\s+([\d:]+)\s+до\s+([\d:]+)[,\s]+суббота и воскресенье\s+с\s+([\d:]+)\s+до\s+([\d:]+)/i,
  )
  const hit = compact || prose
  if (hit) {
    periods.push({ days: 'пн–пт', open: hit[1], close: hit[2] })
    periods.push({ days: 'сб–вс', open: hit[3], close: hit[4] })
    summary =
      formatCardHoursFromPeriods(periods) ||
      `пн–пт: ${hit[1]}–${hit[2]}\nсб–вс: ${hit[3]}–${hit[4]}`
  } else if (/11:00\s*[-–—]\s*21:00/.test(text) || /с 11:00 до 21:00/.test(text)) {
    periods.push({ days: 'ежедневно', open: '11:00', close: '21:00' })
    summary = formatCardHoursFromPeriods(periods) || 'ежедневно: 11:00–21:00'
  }

  const dayClosed =
    /дневн[^\.]{0,40}закрыт|прейскурант[^\.]{0,40}закрыт|закрыто до сезона/i.test(text)

  return {
    summary,
    periods,
    status: periods.length ? 'ok' : 'partial',
    dayClosed,
    preSale: /предпродаж/i.test(text),
  }
}

/**
 * @param {string} html
 */
function extractHlsRefs(html) {
  const $ = loadHtml(html)
  const refs = []
  $('.web-camera_card[data-url]').each((_, el) => {
    const url = $(el).attr('data-url')
    const name = cleanText($(el).find('.web-camera_card_name').text()) || 'камера'
    if (url) refs.push({ name, hlsUrl: url })
  })
  if (!refs.length) {
    $('[data-url]').each((_, el) => {
      const url = $(el).attr('data-url')
      if (url && /\.m3u8/i.test(url)) refs.push({ name: 'камера', hlsUrl: url })
    })
  }
  return refs
}

/**
 * @returns {Promise<object>}
 */
/**
 * Fetch ski-service alpine tariff groups (Горные лыжи / сноуборд) via page → image → OCR.
 * Soft-fails to [] when page/image/OCR unavailable — never blocks lift/season scrape.
 * @returns {Promise<object[]>}
 */
async function scrapeOkhtaSkiServiceAlpineGroups() {
  try {
    const skiHtml = await fetchUrl(SKI_SERVICE_URL)
    const imgUrl = extractOkhtaSkiServiceAlpineImageUrl(skiHtml, SKI_SERVICE_URL)
    if (!imgUrl) return []
    await sleep()
    const imgBuf = await fetchUrl(imgUrl, { as: 'buffer' })
    const ocrText = ocrOkhtaSkiServiceImage(imgBuf)
    return parseOkhtaSkiServiceAlpineGroups(ocrText)
  } catch {
    return []
  }
}

export async function scrapeOkhtaPark() {
  const resortId = 'okhta-park'
  try {
    const trailsHtml = await fetchUrl(TRAILS_URL)
    await sleep()
    let winterHtml = ''
    try {
      winterHtml = await fetchUrl(WINTER_URL)
    } catch {
      winterHtml = ''
    }
    await sleep()
    let lentaHtml = ''
    try {
      lentaHtml = await fetchUrl(OKHTA_LENTA_URL)
    } catch {
      lentaHtml = ''
    }
    await sleep()
    let camHtml = ''
    try {
      camHtml = await fetchUrl(WEBCAM_URL)
    } catch {
      camHtml = ''
    }
    await sleep()
    const skiServiceGroups = await scrapeOkhtaSkiServiceAlpineGroups()

    const dayGroups = parseOkhtaDayTariffGroups(trailsHtml)
    const seasonalGroups = winterHtml ? parseOkhtaSeasonalGroups(winterHtml) : []
    const groups = [...dayGroups, ...seasonalGroups, ...skiServiceGroups]
    const trailHours = parseTrailHours(trailsHtml)
    const holidayPeriods = parseOkhtaHolidayPeriods(trailsHtml)
    const hls = camHtml ? extractHlsRefs(camHtml) : []
    const guestNote = dayGroups.find((g) => g.note)?.note

    const notes = []
    if (!dayGroups.length && trailHours.dayClosed) {
      notes.push('Дневной прейскурант подъёмников часто закрыт до сезона — смотрите страницу трасс')
    }
    if (trailHours.preSale && !dayGroups.length) notes.push('Открыта предпродажа сезонных ски-пассов')
    if (guestNote) notes.push(guestNote)
    if (skiServiceGroups.length) {
      notes.push('Ски-сервис (горные лыжи / сноуборд) — услуги, не прокат')
    }

    const important = detectOkhtaImportant(
      { trailsHtml, lentaHtml },
      TRAILS_URL,
      {
        trailsUrl: TRAILS_URL,
        lentaUrl: OKHTA_LENTA_URL,
        winterUrl: WINTER_URL,
      },
    )
    const slopeStatus = detectOkhtaSlopeStatus(
      { trailsHtml, lentaHtml },
      { dayClosed: trailHours.dayClosed },
    )

    return {
      resortId,
      prices: priceSnapshot({
        resortId,
        sourceUrl: dayGroups.length ? TRAILS_URL : WINTER_URL,
        groups,
        status: groups.length ? 'ok' : 'partial',
        note: notes.join('. ') || undefined,
      }),
      hours: {
        ...hoursSnapshot({
          resortId,
          sourceUrl: TRAILS_URL,
          summary: trailHours.summary,
          periods: trailHours.periods,
          status: trailHours.status,
          slopesOpen: slopeStatus.slopesOpen,
        }),
        ...(holidayPeriods.length ? { holidayPeriods } : {}),
      },
      webcamUrl: WEBCAM_URL,
      cameraEmbeds: hls.slice(0, 12).map((c) => c.hlsUrl),
      important,
    }
  } catch (err) {
    return {
      resortId,
      error: String(err?.message || err),
      prices: priceSnapshot({
        resortId,
        sourceUrl: TRAILS_URL,
        items: [],
        status: 'failed',
        note: String(err?.message || err),
      }),
      hours: hoursSnapshot({
        resortId,
        sourceUrl: TRAILS_URL,
        summary: 'Не удалось обновить часы',
        status: 'failed',
      }),
      webcamUrl: WEBCAM_URL,
    }
  }
}
