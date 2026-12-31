/**
 * Sync operating hours from resort news («Важное» / TG / VK) into hours.json.
 *
 * Prefer labeled slope/resort clocks; skip vacancies, elections, café-only ranges.
 * News hours are additive: primary site scrape periods/summary stay intact;
 * overlay lives in `newsPeriods` / `newsSummary`; the label is the schedule date
 * («дд.мм» or «дд.мм–дд.мм»), never an opaque «по новости».
 */
import { hasRecentPutilovoSession, isFreshPublishedAt } from './important.mjs'
import {
  groupHoursPeriods,
  isNewsHoursRedundantWithPrimary,
  normalizeCardTime,
} from './card-hours-format.mjs'
import { cleanText, hoursSnapshot } from './parse.mjs'

/** @deprecated No longer written into hours.json or shown in UI. */
export const NEWS_HOURS_CARD_NOTE = 'из новости'

/**
 * Do not apply week-old schedule posts to live hours.
 * Applies to recurring labels too (`пн–пт`, `ежедневно`): they are not tied to
 * a calendar day, so the post age is their TTL — after this many days the
 * overlay is dropped on the next refresh.
 */
export const NEWS_HOURS_MAX_AGE_DAYS = 14

const CLOCK =
  /(\d{1,2})[.:](\d{2})\s*(?:[-–—]|до)\s*(\d{1,2})[.:](\d{2})/i

const VACANCY_NOISE =
  /ваканси|горничн|дворник|формат\s+работы\s*:|подработка|ищем\s+(?:в\s+)?команд|приглашаем\s+в\s+команд/i

const ELECTION_NOISE = /избирательн|участки\s+открыты|голосуй/i

const CAMP_NOISE = /лагер|lazoorka|спортивно-развлекательн\w*\s+лагер/i

/**
 * @param {string} h1
 * @param {string} m1
 * @param {string} h2
 * @param {string} m2
 */
function normClock(h1, m1, h2, m2) {
  const open = normalizeCardTime(`${h1}:${m1}`)
  const close = normalizeCardTime(`${h2}:${m2}`)
  if (!open || !close) return null
  return { open, close }
}

/**
 * True when a clock match sits next to café / spa / bar copy (not alpine hours).
 * @param {string} text
 * @param {number} index
 */
function isAmenityAdjacent(text, index) {
  const before = text.slice(Math.max(0, index - 48), index)
  return /кафе|ресторан|бар\b|спа\b|бассейн|бан[яи]\b/i.test(before)
}

/**
 * True when a match sits in a clause about an ice rink / non-slope event
 * («на Лесном катке с 23:00 до 01:30»). Clause-bounded so mixed posts with
 * an explicit slope schedule keep those periods.
 * @param {string} text
 * @param {number} index
 * @param {number} [length]
 */
function isIceRinkAdjacent(text, index, length = 0) {
  const boundary = /[.!?…;\n,]/
  const before = text.slice(0, index)
  let start = 0
  for (let i = before.length - 1; i >= 0; i--) {
    if (boundary.test(before[i])) {
      start = i + 1
      break
    }
  }
  const rest = text.slice(index + length)
  const next = rest.match(boundary)
  const end = next ? index + length + (next.index ?? 0) : text.length
  return /каток|катк|коньк|хокке/i.test(text.slice(start, end))
}

/**
 * True when clocks are explicitly weather-dependent («работаем по погоде с …»)
 * and must not be presented as guaranteed hours.
 * @param {string} text
 * @param {number} index
 * @param {number} [length]
 */
function isWeatherDependentAdjacent(text, index, length = 0) {
  const before = text.slice(Math.max(0, index - 48), index)
  if (/(?:по\s+погоде|при\s+наличии\s+снега)\s*(?:с|:)?\s*$/i.test(before)) {
    return true
  }
  const after = text.slice(index + length, index + length + 32)
  return /^\s*(?:по\s+погоде|при\s+наличии\s+снега)/i.test(after)
}

/**
 * Prefer clocks tied to schedule / slope cues; skip amenity-only ranges.
 * @param {string} text
 * @returns {{ open: string, close: string } | null}
 */
export function extractOperatingClockFromNewsText(text) {
  const t = cleanText(text)
  if (!t) return null

  const labeled =
    t.match(
      /график\s+работы\s*:?\s*(\d{1,2})[.:](\d{2})\s*[-–—]\s*(\d{1,2})[.:](\d{2})/i,
    ) ||
    t.match(
      /(?:на\s+склоне|ждём\s+вас.{0,48}склоне|работа(?:ем|ют|ет))\s+с\s+(\d{1,2})[.:](\d{2})\s+до\s+(\d{1,2})[.:](\d{2})/i,
    ) ||
    t.match(
      /с\s+(\d{1,2})[.:](\d{2})\s*[-–—]\s*(\d{1,2})[.:](\d{2})/,
    )

  if (
    labeled &&
    !isIceRinkAdjacent(t, labeled.index ?? 0, labeled[0].length) &&
    !isWeatherDependentAdjacent(t, labeled.index ?? 0, labeled[0].length)
  ) {
    const clock = normClock(labeled[1], labeled[2], labeled[3], labeled[4])
    if (clock) return clock
  }

  const re = new RegExp(CLOCK.source, 'gi')
  let m
  while ((m = re.exec(t))) {
    if (
      isAmenityAdjacent(t, m.index) ||
      isIceRinkAdjacent(t, m.index, m[0].length) ||
      isWeatherDependentAdjacent(t, m.index, m[0].length)
    ) {
      continue
    }
    const clock = normClock(m[1], m[2], m[3], m[4])
    if (clock) return clock
  }
  return null
}

/** Russian month names as printed in news schedules. */
const RU_MONTHS = {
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

const RU_MONTH_RE =
  '(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)'

/** Max days per month; February allows 29 (leap year is unknown without a year). */
const MONTH_MAX_DAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/**
 * Card date label `дд.мм`; null for impossible values (also filters clock
 * fragments like «12.00» that look like a date).
 * @param {string | number} day
 * @param {string | number} month
 */
function ddmm(day, month) {
  const d = Number(day)
  const m = Number(month)
  if (!Number.isFinite(d) || !Number.isFinite(m) || d < 1 || m < 1 || m > 12) {
    return null
  }
  if (d > MONTH_MAX_DAY[m - 1]) return null
  return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`
}

/**
 * Day-specific schedule lines like «4 декабря, пятница — 12:00–22:00».
 * Used for opening-weekend posts that list several calendar days with clocks.
 * @param {string} text
 * @returns {{ days: string, open: string, close: string }[]}
 */
export function extractDatedDayPeriodsFromNewsText(text) {
  const t = cleanText(text)
  if (!t) return []

  const weekday =
    '(?:понедельник|вторник|среда|четверг|пятница|суббота|воскресенье|пн|вт|ср|чт|пт|сб|вс)'
  const re = new RegExp(
    `(\\d{1,2})(?:[- ]?(?:го|ого|ое|е))?\\s+${RU_MONTH_RE}` +
      `(?:\\s*,\\s*${weekday})?` +
      `\\s*[—–\\-:]\\s*` +
      `(\\d{1,2})[.:](\\d{2})\\s*(?:[-–—]|до)\\s*(\\d{1,2})[.:](\\d{2})`,
    'gi',
  )
  const dateScheduleRe = new RegExp(
    `(?<!\\d)(\\d{1,2})(?:(\\s*[-–—]\\s*|\\s+и\\s+)(\\d{1,2})(?!\\d))?` +
      `(?:[- ]?(?:го|ого|ое|е))?\\s+${RU_MONTH_RE}` +
      `(?:\\s+мы)?\\s+работа(?:ем|ют|ет)\\s+с\\s+(\\d{1,2})[.:](\\d{2})\\s+до\\s+(\\d{1,2})[.:](\\d{2})`,
    'gi',
  )
  const dayOffRe = new RegExp(
    `(\\d{1,2})(?:[- ]?(?:го|ого|ое|е))?\\s+${RU_MONTH_RE}` +
      `\\s*(?:[—–\\-:]\\s*)?выходной(?:\\s+день)?`,
    'gi',
  )

  const skip = (m) => {
    const index = m.index ?? 0
    return (
      isAmenityAdjacent(t, index) ||
      isIceRinkAdjacent(t, index, m[0].length) ||
      isWeatherDependentAdjacent(t, index, m[0].length)
    )
  }

  /** @type {{ index: number, period: { days: string, open: string, close: string } }[]} */
  const found = []
  for (const m of t.matchAll(re)) {
    if (skip(m)) continue
    const days = ddmm(m[1], RU_MONTHS[m[2].toLowerCase()])
    const clock = normClock(m[3], m[4], m[5], m[6])
    if (!days || !clock) continue
    found.push({ index: m.index ?? 0, period: { days, open: clock.open, close: clock.close } })
  }
  for (const m of t.matchAll(dateScheduleRe)) {
    if (skip(m)) continue
    const month = RU_MONTHS[m[4].toLowerCase()]
    const first = ddmm(m[1], month)
    const second = m[3] ? ddmm(m[3], month) : null
    if (!first || (m[3] && !second)) continue
    const clock = normClock(m[5], m[6], m[7], m[8])
    if (!clock) continue
    const index = m.index ?? 0
    if (!second) {
      found.push({ index, period: { days: first, open: clock.open, close: clock.close } })
      continue
    }
    if (m[2].trim() === 'и') {
      if (Number(m[3]) === Number(m[1]) + 1) {
        found.push({ index, period: { days: `${first}–${second}`, ...clock } })
      } else {
        found.push({ index, period: { days: first, ...clock } })
        found.push({ index, period: { days: second, ...clock } })
      }
      continue
    }
    if (Number(m[3]) < Number(m[1])) continue
    found.push({ index, period: { days: `${first}–${second}`, ...clock } })
  }
  for (const m of t.matchAll(dayOffRe)) {
    if (skip(m)) continue
    const days = ddmm(m[1], RU_MONTHS[m[2].toLowerCase()])
    if (!days) continue
    found.push({ index: m.index ?? 0, period: { days, open: '', close: '' } })
  }

  found.sort((a, b) => a.index - b.index)
  /** @type {{ days: string, open: string, close: string }[]} */
  const periods = []
  const seen = new Set()
  for (const { period } of found) {
    const key = `${period.days}|${period.open}|${period.close}`
    if (seen.has(key)) continue
    seen.add(key)
    periods.push(period)
  }
  return periods
}

/**
 * «Пн–Пт: 11:00–22:00» / «Сб: 10:00–23:00» bullets (Игора weekly TG posts).
 * @param {string} text
 * @returns {{ days: string, open: string, close: string }[]}
 */
export function extractWeekdayBulletPeriodsFromNewsText(text) {
  const t = cleanText(text)
  if (!t) return []

  const re =
    /((?:пн|вт|ср|чт|пт|сб|вс)(?:\s*[–\-—,]\s*(?:пн|вт|ср|чт|пт|сб|вс))*)\s*[:：]?\s*(\d{1,2})[.:](\d{2})\s*[-–—]\s*(\d{1,2})[.:](\d{2})/gi
  /** @type {{ days: string, open: string, close: string }[]} */
  const raw = []
  const seen = new Set()
  for (const m of t.matchAll(re)) {
    if (isAmenityAdjacent(t, m.index ?? 0)) continue
    const days = m[1].replace(/\s+/g, ' ').trim()
    const clock = normClock(m[2], m[3], m[4], m[5])
    if (!clock) continue
    const key = `${days}|${clock.open}|${clock.close}`
    if (seen.has(key)) continue
    seen.add(key)
    raw.push({ days, open: clock.open, close: clock.close })
  }
  if (raw.length < 2) return []
  return groupHoursPeriods(raw) || raw
}

/** Calendar day (дд.мм) of the news post in Moscow time. */
function publishedDdmm(publishedAt) {
  const base = Date.parse(publishedAt || '')
  if (!Number.isFinite(base)) return null
  const msk = new Date(base + 3 * 3600_000)
  return ddmm(msk.getUTCDate(), msk.getUTCMonth() + 1)
}

/**
 * Bare «H.MM» that is a plausible clock in hours copy (not a calendar day).
 * Yearful tokens («12.12.2026») and impossible clocks («25.12») stay dates.
 * @param {string} text
 * @param {RegExpMatchArray} match
 */
function isBareClockToken(text, match) {
  const token = match[0]
  if (/\.\d{2,4}$/.test(token) && token.split('.').length >= 3) return false
  const h = Number(match[1])
  const min = Number(match[2])
  if (!(h <= 23 && min <= 59)) return false

  const idx = match.index ?? 0
  const before = text.slice(Math.max(0, idx - 32), idx)
  const after = text.slice(idx + token.length, idx + token.length + 40)

  if (/(?:график(?:\s+работы)?|режим(?:\s+работы)?|работаем|время\s+работы)\s*:?\s*$/i.test(before)) {
    return true
  }
  // «с 12.12, затем 19.45» / neighbouring clock after a bare token
  if (
    /(?:^|[\s,;:])с\s+$/i.test(before) &&
    /^\s*,?\s*(?:затем|потом)?\s*\d{1,2}[.:]\d{2}/i.test(after)
  ) {
    return true
  }
  if (/^\s*,?\s*(?:затем|потом)\s+\d{1,2}[.:]\d{2}/i.test(after)) return true
  return false
}

/**
 * First «дд.мм» that is a real calendar day (skips clock ranges like «12.00 - 21.45»
 * and bare H.MM in hours context like «Работаем 12.12»).
 * @param {string} text
 */
function firstDateLabel(text) {
  for (const m of text.matchAll(/(\d{1,2})\.(\d{1,2})(?:\.\d{2,4})?/g)) {
    const after = text.slice((m.index ?? 0) + m[0].length)
    if (/^\s*[-–—]\s*\d{1,2}[.:]\d{2}/.test(after)) continue
    if (isBareClockToken(text, m)) continue
    const label = ddmm(m[1], m[2])
    if (label) return label
  }
  return null
}

/**
 * True when «ежедневно» is part of an hours schedule near a clock range,
 * not occasional prose («кто ежедневно стоит на страже…»).
 * @param {string} text
 */
function hasDailyHoursCue(text) {
  const clock = '\\d{1,2}[.:]\\d{2}\\s*(?:[-–—]|до)\\s*\\d{1,2}[.:]\\d{2}'
  return new RegExp(
    `ежедневно[^.!?…\\n]{0,60}${clock}|${clock}[^.!?…\\n]{0,40}ежедневно`,
    'i',
  ).test(text)
}

/**
 * Day label for a one-shot news schedule: the date from the text («4 декабря»,
 * «с 30 ноября по 6 декабря», «28.11»), else the publication date. Cards show
 * the date, never an opaque «по новости». Null when no honest date exists.
 * @param {string} text
 * @param {string | null | undefined} publishedAt
 * @returns {string | null}
 */
export function extractNewsHoursDaysLabel(text, publishedAt) {
  const t = cleanText(text)

  const datedTomorrow = t.match(
    /завтра\s*,?\s*(\d{1,2}\.\d{1,2}(?:\.\d{2,4})?)/i,
  )
  if (datedTomorrow) {
    const label = ddmm(datedTomorrow[1].split('.')[0], datedTomorrow[1].split('.')[1])
    if (label) return label
  }

  // Weekly bulletin: «на неделю с 30 ноября по 6 декабря» → 30.11–06.12
  const monthRange = t.match(
    new RegExp(`с\\s+(\\d{1,2})\\s+${RU_MONTH_RE}\\s+по\\s+(\\d{1,2})\\s+${RU_MONTH_RE}`, 'i'),
  )
  if (monthRange) {
    const from = ddmm(monthRange[1], RU_MONTHS[monthRange[2].toLowerCase()])
    const to = ddmm(monthRange[3], RU_MONTHS[monthRange[4].toLowerCase()])
    if (from && to) return `${from}–${to}`
  }

  // Same month: «с 7 по 13 декабря» → 07.12–13.12 (prefer over weekday bullets inside).
  const sameMonthRange = t.match(
    new RegExp(`с\\s+(\\d{1,2})\\s+по\\s+(\\d{1,2})\\s+${RU_MONTH_RE}`, 'i'),
  )
  if (sameMonthRange) {
    const month = RU_MONTHS[sameMonthRange[3].toLowerCase()]
    const from = ddmm(sameMonthRange[1], month)
    const to = ddmm(sameMonthRange[2], month)
    if (from && to) return `${from}–${to}`
  }

  const bareDateLabel = firstDateLabel(t)
  // Prefer an explicit calendar day near the top (opening posts).
  if (/завтра|сегодня|открыва/i.test(t) && bareDateLabel) {
    return bareDateLabel
  }

  if (/завтра/i.test(t) && publishedAt) {
    const base = Date.parse(publishedAt)
    if (Number.isFinite(base)) {
      const d = new Date(base + 86_400_000)
      // Europe/Moscow ≈ UTC+3 for label (display date of the session day).
      const msk = new Date(d.getTime() + 3 * 3600_000)
      const dd = String(msk.getUTCDate()).padStart(2, '0')
      const mm = String(msk.getUTCMonth() + 1).padStart(2, '0')
      return `${dd}.${mm}`
    }
    return 'завтра'
  }

  if (hasDailyHoursCue(t)) return 'ежедневно'
  if (/по\s+сеансам|сеанс/i.test(t)) return 'по сеансам'

  // Concrete dates joined by «и»: adjacent → 26.12–27.12, else 26.12, 29.12.
  const monthDayAnd = t.match(
    new RegExp(`(?<!\\d)(\\d{1,2})\\s+и\\s+(\\d{1,2})(?!\\d)\\s+${RU_MONTH_RE}`, 'i'),
  )
  if (monthDayAnd) {
    const month = RU_MONTHS[monthDayAnd[3].toLowerCase()]
    const from = ddmm(monthDayAnd[1], month)
    const to = ddmm(monthDayAnd[2], month)
    if (from && to) {
      return Number(monthDayAnd[2]) === Number(monthDayAnd[1]) + 1
        ? `${from}–${to}`
        : `${from}, ${to}`
    }
  }

  const weekdays = t.match(
    /(?<![а-яё])(?:пн|вт|ср|чт|пт|сб|вс|будни|выходн(?:ые|ых|ым))(?:\s*[–\-−—,]\s*(?:пн|вт|ср|чт|пт|сб|вс|будни|выходн(?:ые|ых|ым)))?(?![а-яё])/i,
  )
  if (weekdays && /график|режим|работаем/i.test(t)) {
    const w = weekdays[0].toLowerCase()
    if (/будн/i.test(w)) return 'пн–пт'
    if (/выходн/i.test(w)) return 'сб–вс'
    return w.replace(/\s*[–\-−—]\s*/g, '–')
  }

  // Same-month numeric range: «28-30 декабря» → 28.12–30.12
  const monthDayRange = t.match(
    new RegExp(`(\\d{1,2})\\s*[–—\\-]\\s*(\\d{1,2})\\s+${RU_MONTH_RE}`, 'i'),
  )
  if (monthDayRange) {
    const month = RU_MONTHS[monthDayRange[3].toLowerCase()]
    const from = ddmm(monthDayRange[1], month)
    const to = ddmm(monthDayRange[2], month)
    if (from && to && Number(monthDayRange[2]) >= Number(monthDayRange[1])) {
      return `${from}–${to}`
    }
  }

  // «4 декабря» / «4-е декабря» / «4 ое декабря» → 04.12 (suffix synced with card-tags)
  const monthDay = t.match(
    new RegExp(`(\\d{1,2})(?:[- ]?(?:го|ого|ое|е))?\\s+${RU_MONTH_RE}`, 'i'),
  )
  if (monthDay) {
    const label = ddmm(monthDay[1], RU_MONTHS[monthDay[2].toLowerCase()])
    if (label) return label
  }

  if (bareDateLabel) return bareDateLabel

  // No date in the text: the post day is the only honest label.
  return publishedDdmm(publishedAt)
}

/**
 * Parse «DD.MM» / «DD.MM.YYYY» (or a range «DD.MM–DD.MM», last day wins)
 * with optional year from publishedAt → UTC midnight.
 * @param {string} label
 * @param {string | null | undefined} publishedAt
 * @returns {number | null} epoch ms at UTC midnight of that calendar day
 */
export function newsDayLabelToUtcMs(label, publishedAt) {
  const dates = [...String(label || '').matchAll(/(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/g)]
  if (!dates.length) return null
  const last = dates[dates.length - 1]
  const dd = Number(last[1])
  const mm = Number(last[2])
  let yyyy = last[3] != null ? Number(last[3]) : NaN
  if (!Number.isFinite(yyyy)) {
    const pub = publishedAt ? Date.parse(publishedAt) : Date.now()
    if (!Number.isFinite(pub)) return null
    // Year in Moscow time (a 22:00Z post on 31.12 is already 01.01 next year).
    const msk = new Date(pub + 3 * 3600_000)
    yyyy = msk.getUTCFullYear()
    // «30.12–06.01» ends in January of the next year.
    if (dates.length > 1 && mm < Number(dates[0][2])) yyyy += 1
  } else if (yyyy < 100) {
    yyyy += 2000
  }
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  const dt = new Date(Date.UTC(yyyy, mm - 1, dd))
  // Reject impossible days (31.02, 30.02, 31.04, 29.02 in a non-leap year).
  if (
    dt.getUTCFullYear() !== yyyy ||
    dt.getUTCMonth() !== mm - 1 ||
    dt.getUTCDate() !== dd
  ) {
    return null
  }
  return dt.getTime()
}

/**
 * Skip schedules whose named day (range → its last day) is already in the past.
 * @param {string} daysLabel
 * @param {string | null | undefined} publishedAt
 * @param {number} [nowMs]
 */
export function newsHoursDayIsPast(daysLabel, publishedAt, nowMs = Date.now()) {
  const dayMs = newsDayLabelToUtcMs(daysLabel, publishedAt)
  if (dayMs == null) return false
  const mskNow = new Date(nowMs + 3 * 3600_000)
  const todayMs = Date.UTC(mskNow.getUTCFullYear(), mskNow.getUTCMonth(), mskNow.getUTCDate())
  return dayMs < todayMs
}

/**
 * @param {string} text
 */
export function newsTextHasOperatingHours(text) {
  const t = cleanText(text)
  if (!t || t.length < 12) return false
  if (VACANCY_NOISE.test(t) || ELECTION_NOISE.test(t) || CAMP_NOISE.test(t)) return false
  if (!CLOCK.test(t)) return false

  const scheduleCue =
    /график\s+работ|режим\s+работ|час[ыа]?\s+работ|работаем\s+с\s+\d|на\s+склоне\s+с\s+\d|с\s+\d{1,2}[.:]\d{2}\s*(?:[-–—]|до)\s*\d{1,2}[.:]\d{2}/i.test(
      t,
    )
  const slopeCue = /склон|трасс|подъ[её]мник|сеанс|сноупарк|курорт/i.test(t)
  if (!(scheduleCue || slopeCue)) return false

  // Café-only weekly bulletin without alpine clocks.
  if (/кафе/i.test(t) && !slopeCue && !/график\s+работы\s*:?\s*\d/i.test(t)) return false

  return extractOperatingClockFromNewsText(t) != null
}

/**
 * @param {{ days: string, open: string, close: string }} p
 */
function formatNewsPeriodLine(p) {
  return p.open && p.close ? `${p.days}: ${p.open}–${p.close}` : `${p.days}: выходной`
}

/**
 * Mixed Igora weekly posts list dated slope hours and then separate dated
 * chair/tow lift clock blocks. The generic news parser cannot attribute those
 * lift clocks, so keep them out of the additive news-hours overlay. Only skip
 * lift labels that actually carry a clock range before the next lift label;
 * bare mentions like «работают по погоде» do not make slope hours ambiguous.
 * @param {{ title?: string, body?: string, resortId?: string, id?: string }} item
 */
function isMixedIgoraLiftSchedulePost(item) {
  const isIgora = item?.resortId === 'igora' || String(item?.id || '').startsWith('igora-')
  if (!isIgora) return false
  const t = cleanText(`${item?.title || ''}\n${item?.body || ''}`)
  const hasDatedSlopeSchedule =
    /склон/i.test(t) &&
    /\d{1,2}(?:\s*[-–—]\s*\d{1,2})?\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s*:/.test(
      t,
    )
  if (!hasDatedSlopeSchedule) return false
  const liftRe = /кресельн[а-яё]*\s+подъ[её]мник|бугел[а-яё-]*|швабра/gi
  const liftMatches = [...t.matchAll(liftRe)]
  const scheduledLifts = new Set()
  for (let i = 0; i < liftMatches.length; i++) {
    const match = liftMatches[i]
    const start = (match.index ?? 0) + match[0].length
    const next = liftMatches[i + 1]
    const end = next ? (next.index ?? t.length) : t.length
    if (!CLOCK.test(t.slice(start, end))) continue
    scheduledLifts.add(match[0].toLowerCase())
  }
  return scheduledLifts.size >= 2
}

/**
 * @param {{ title?: string, body?: string, publishedAt?: string | null, sourceUrl?: string, resortId?: string, id?: string }} item
 * @param {{ nowMs?: number, maxAgeDays?: number }} [opts]
 * @returns {{ summary: string, periods: { days: string, open: string, close: string }[], sourceUrl: string | null, publishedAt: string | null } | null}
 */
export function parseHoursFromImportantItem(item, opts = {}) {
  const title = item?.title || ''
  const body = item?.body || ''
  let text = `${title}\n${body}`
  // Snezhny holiday bulletins may mention slope dates but only supply clocks
  // in the restaurant section (VK 16154). Never infer slope hours from it.
  if (item?.resortId === 'snezhny' || String(item?.id || '').startsWith('snezhny-')) {
    const restaurantSection = text.search(/(?:режим|график)\s+работы\s+ресторан/i)
    if (restaurantSection >= 0) text = text.slice(0, restaurantSection)
  }
  if (isMixedIgoraLiftSchedulePost(item)) return null
  if (!newsTextHasOperatingHours(text)) return null

  const publishedAt = item.publishedAt || null
  const maxAge = opts.maxAgeDays ?? NEWS_HOURS_MAX_AGE_DAYS
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  if (publishedAt && !isFreshPublishedAt(publishedAt, maxAge, nowMs)) return null
  // Managed chrome / undated items: require a parseable clock but allow without date.

  // Prefer per-day lines («4 декабря — 12:00–22:00») so a weekend opening
  // post does not collapse to the first day and expire early.
  const datedPeriods = extractDatedDayPeriodsFromNewsText(text).filter(
    (p) => !newsHoursDayIsPast(p.days, publishedAt, nowMs),
  )
  if (datedPeriods.length) {
    const summary = datedPeriods.map(formatNewsPeriodLine).join('\n')
    return {
      summary,
      periods: datedPeriods,
      sourceUrl: item.sourceUrl || null,
      publishedAt,
    }
  }

  const daysLabel = extractNewsHoursDaysLabel(text, publishedAt)
  const hasCalendarRangeLabel =
    typeof daysLabel === 'string' && /\d{1,2}\.\d{1,2}\s*[–-]\s*\d{1,2}\.\d{1,2}/.test(daysLabel)
  const weekdayPeriods = extractWeekdayBulletPeriodsFromNewsText(text)
  if (weekdayPeriods.length && !hasCalendarRangeLabel) {
    const summary = weekdayPeriods.map(formatNewsPeriodLine).join('\n')
    return {
      summary,
      periods: weekdayPeriods,
      sourceUrl: item.sourceUrl || null,
      publishedAt,
    }
  }

  const clock = extractOperatingClockFromNewsText(text)
  if (!clock) return null

  const days = daysLabel ?? extractNewsHoursDaysLabel(text, publishedAt)
  // No date in text and no publication date → no honest label to show.
  if (!days) return null
  if (newsHoursDayIsPast(days, publishedAt, nowMs)) return null

  const summary = `${days}: ${clock.open}–${clock.close}`
  return {
    summary,
    periods: [{ days, open: clock.open, close: clock.close }],
    sourceUrl: item.sourceUrl || null,
    publishedAt,
  }
}

/**
 * Newest applicable news-hours pack per resortId.
 * @param {object[]} important
 * @param {{ nowMs?: number, maxAgeDays?: number }} [opts]
 * @returns {Map<string, ReturnType<typeof parseHoursFromImportantItem> & { resortId: string }>}
 */
export function collectNewsHoursByResort(important, opts = {}) {
  /** @type {Map<string, any>} */
  const byResort = new Map()
  const items = Array.isArray(important) ? important : []

  for (const item of items) {
    const resortId = item?.resortId
    if (!resortId || item.id === 'mvp-data-note') continue
    const parsed = parseHoursFromImportantItem(item, opts)
    if (!parsed) continue

    const prev = byResort.get(resortId)
    if (!prev) {
      byResort.set(resortId, { ...parsed, resortId })
      continue
    }
    const prevT = Date.parse(prev.publishedAt || '') || 0
    const nextT = Date.parse(parsed.publishedAt || '') || 0
    if (nextT >= prevT) byResort.set(resortId, { ...parsed, resortId })
  }
  return byResort
}

/**
 * Legacy wipe: news replaced primary periods (old `hoursNote: «из новости»`).
 * Some resorts (e.g. Putilovo) legitimately use TG as the primary schedule source —
 * only the deprecated hoursNote marker means primary was overwritten.
 * @param {object | undefined} prev
 */
export function isLegacyNewsWipedSnapshot(prev) {
  if (!prev || typeof prev !== 'object') return false
  if (Array.isArray(prev.newsPeriods) && prev.newsPeriods.length) return false
  return typeof prev.hoursNote === 'string' && Boolean(prev.hoursNote.trim())
}

/**
 * Drop additive news overlay fields (and deprecated hoursNote).
 * @param {object} snap
 */
function stripNewsOverlayFields(snap) {
  const next = { ...snap }
  delete next.newsPeriods
  delete next.newsSummary
  delete next.newsSourceUrl
  delete next.hoursNote
  return next
}

/**
 * Merge news-derived clocks into an hours snapshot without wiping primary schedule.
 * Keeps slopesOpen / brushesOpen from the previous scrape snapshot.
 * @param {object | undefined} prev
 * @param {object} newsPack
 * @param {string} resortId
 */
export function applyNewsHoursToSnapshot(prev, newsPack, resortId) {
  const slopesOpen =
    prev && (prev.slopesOpen === true || prev.slopesOpen === false)
      ? prev.slopesOpen
      : undefined
  const brushesOpen =
    prev && (prev.brushesOpen === true || prev.brushesOpen === false)
      ? prev.brushesOpen
      : undefined

  const wiped = isLegacyNewsWipedSnapshot(prev)

  // Primary site baseline — never replaced by news periods/summary.
  const primaryPeriods = wiped ? [] : Array.isArray(prev?.periods) ? [...prev.periods] : []
  const primarySummary = wiped ? '' : (prev?.summary ?? '')
  const primarySourceUrl = wiped ? null : (prev?.sourceUrl ?? null)
  const primaryStatus = wiped ? 'partial' : (prev?.status ?? 'ok')
  const primaryScrapedAt = wiped ? null : (prev?.scrapedAt ?? null)
  const cardPeriods =
    wiped || !Array.isArray(prev?.cardPeriods) || !prev.cardPeriods.length
      ? undefined
      : prev.cardPeriods
  const holidayPeriods =
    wiped || !Array.isArray(prev?.holidayPeriods) || !prev.holidayPeriods.length
      ? undefined
      : prev.holidayPeriods

  const snap = hoursSnapshot({
    resortId,
    scrapedAt: primaryScrapedAt,
    lastAttemptAt: prev?.lastAttemptAt,
    sourceUrl: primarySourceUrl,
    summary: primarySummary,
    periods: primaryPeriods,
    status: primaryStatus,
    slopesOpen,
    brushesOpen,
    cardPeriods,
    holidayPeriods,
    scheduleContext: prev?.scheduleContext,
    newsSummary: newsPack.summary,
    newsPeriods: newsPack.periods,
    newsSourceUrl: newsPack.sourceUrl || null,
  })
  return snap
}

/**
 * Enrich hours[] from important news items. Fail-soft: untouched resorts stay as-is.
 * Additive only — never overwrites primary periods/summary from the site scrape.
 * @param {object[]} hoursList
 * @param {object[]} important
 * @param {{ nowMs?: number, maxAgeDays?: number }} [opts]
 */
/**
 * Drop past named-day overlays (MSK «today»).
 * @param {object | null | undefined} hours
 * @param {number} [nowMs]
 */
export function filterLiveNewsHours(hours, nowMs = Date.now()) {
  if (!hours) return hours
  const publishedAt = hours.scrapedAt || null
  const newsPeriods = hours.newsPeriods
  if (Array.isArray(newsPeriods) && newsPeriods.length) {
    const live = newsPeriods.filter(
      (p) => !newsHoursDayIsPast(p.days, publishedAt, nowMs),
    )
    if (!live.length) {
      return stripNewsOverlayFields(hours)
    }
    if (live.length !== newsPeriods.length) {
      return {
        ...hours,
        newsPeriods: live,
        newsSummary: live.map(formatNewsPeriodLine).join('\n'),
      }
    }
    return hours
  }
  if (hours.newsSummary?.trim()) {
    const head = hours.newsSummary.trim().split(/\n+/)[0]
    const m = head.match(/^(.+?):\s*(?:\d{1,2}:\d{2}|выходной)/)
    const days = m?.[1]?.trim()
    if (days && newsHoursDayIsPast(days, publishedAt, nowMs)) {
      return stripNewsOverlayFields(hours)
    }
  }
  return hours
}

/**
 * Drop overlay fields when clocks repeat the site schedule or are past (MSK).
 * @param {object | null | undefined} hours
 * @param {number} [nowMs]
 */
export function finalizeNewsHoursOverlay(hours, nowMs = Date.now()) {
  const live = filterLiveNewsHours(hours, nowMs)
  if (
    (live?.newsPeriods?.length || live?.newsSummary?.trim()) &&
    isNewsHoursRedundantWithPrimary(live)
  ) {
    return stripNewsOverlayFields(live)
  }
  return live
}

const FACILITY_DAY_BAND_SEP = '·'

/**
 * @param {object[] | null | undefined} periods
 */
export function periodsUseFacilityDayBands(periods) {
  return (
    Array.isArray(periods) &&
    periods.length > 0 &&
    periods.every((p) => String(p.days || '').includes(FACILITY_DAY_BAND_SEP))
  )
}

/**
 * Hourly/daily enrich must not wipe weekly cardPeriods or per-facility page tables.
 * @param {object | undefined} prev snapshot before this enrich pass
 * @param {object} next candidate after news overlay
 * @param {number} [nowMs]
 */
export function stabilizeEnrichedHoursSnapshot(prev, next, nowMs = Date.now()) {
  if (!prev || !next || prev.resortId !== next.resortId) return next

  const prevBands = periodsUseFacilityDayBands(prev.periods)
  const nextBands = periodsUseFacilityDayBands(next.periods)
  const nextFlat =
    Array.isArray(next.periods) && next.periods.length > 0 && !nextBands

  if (prevBands && nextFlat) {
    const merged = {
      ...prev,
      slopesOpen:
        next.slopesOpen === true || next.slopesOpen === false
          ? next.slopesOpen
          : prev.slopesOpen,
      brushesOpen:
        next.brushesOpen === true || next.brushesOpen === false
          ? next.brushesOpen
          : prev.brushesOpen,
      newsPeriods: next.newsPeriods,
      newsSummary: next.newsSummary,
      newsSourceUrl: next.newsSourceUrl,
    }
    if (!Array.isArray(merged.cardPeriods) || !merged.cardPeriods.length) {
      if (prev.cardPeriods?.length) merged.cardPeriods = prev.cardPeriods
    }
    return finalizeNewsHoursOverlay(merged, nowMs)
  }

  const needCard =
    Array.isArray(prev.cardPeriods) &&
    prev.cardPeriods.length > 0 &&
    (!Array.isArray(next.cardPeriods) || next.cardPeriods.length === 0)
  const needPeriods =
    prevBands && (!nextBands || prev.periods.length > (next.periods?.length || 0))
  if (!needCard && !needPeriods) return next

  const out = { ...next }
  if (needCard) out.cardPeriods = prev.cardPeriods
  if (needPeriods) {
    out.periods = prev.periods
    if (prev.summary?.trim()) out.summary = prev.summary
    if (prev.sourceUrl) out.sourceUrl = prev.sourceUrl
    if (prev.scrapedAt) out.scrapedAt = prev.scrapedAt
  }
  return out
}

export function enrichHoursFromImportant(hoursList, important, opts = {}) {
  const list = Array.isArray(hoursList) ? hoursList.map((h) => ({ ...h })) : []
  const byId = new Map(list.map((h) => [h.resortId, h]))
  const newsByResort = collectNewsHoursByResort(important, opts)
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()

  for (const [resortId, pack] of newsByResort) {
    const prev = byId.get(resortId)
    const next = applyNewsHoursToSnapshot(prev, pack, resortId)
    byId.set(resortId, finalizeNewsHoursOverlay(next, nowMs))
  }

  // Drop stale news overlays when no fresh applicable post remains.
  for (const [resortId, h] of byId) {
    if (newsByResort.has(resortId)) continue
    if (!h?.newsPeriods && !h?.newsSummary && !h?.hoursNote) continue
    byId.set(resortId, stripNewsOverlayFields(h))
  }

  // Expire dated overlays on resorts that were not re-touched this run.
  for (const [resortId, h] of byId) {
    byId.set(resortId, finalizeNewsHoursOverlay(h, nowMs))
  }

  // Preserve original order; append any new resort ids at the end.
  const seen = new Set()
  const out = []
  for (const h of list) {
    const enriched = byId.get(h.resortId) || h
    out.push(stabilizeEnrichedHoursSnapshot(h, enriched, nowMs))
    seen.add(h.resortId)
  }
  for (const [resortId, h] of byId) {
    if (!seen.has(resortId)) out.push(h)
  }
  // A session announcement can supply the schedule without proving that
  // the park is closed for the season. Preserve independent closure signals.
  const park = out.find((h) => h.resortId === 'putilovo-park')
  if (park?.slopesOpen === false && park.sourceUrl && Array.isArray(important)) {
    const news = important.filter((item) => item?.resortId === park.resortId)
    const source = news.find((item) => item.sourceUrl === park.sourceUrl)
    if (source && !news.some((item) => item.id === 'putilovo-off-season') &&
        hasRecentPutilovoSession([{
          text: `${source.title} ${source.body ?? ''}`, publishedAt: source.publishedAt,
        }], nowMs)) {
      delete park.slopesOpen
    }
  }
  return out
}
