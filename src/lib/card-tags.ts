import { isEvergreenOffSeasonImportantId } from './important-feed.ts'
import type { CardTag, CardTagsDocument, ImportantItem } from '../types'

/** Retired brush badge ids — drop even if still present in stale card-tags.json. */
const RETIRED_CARD_TAG_IDS = new Set(['brushes.open', 'brushes.closed'])

/**
 * Live resort card badges from public/data/card-tags.json (scrape/CI written).
 *
 * Taxonomy and rules live in scripts/scrape/lib/card-tags.mjs. This helper only
 * hides expired / retired tags — no resort-specific rules, so the server and
 * the client cannot drift.
 */
export function liveCardTags(
  doc: CardTagsDocument | null | undefined,
  resortId: string,
  now: Date = new Date(),
): CardTag[] {
  const list = doc?.resorts?.[resortId]
  if (!Array.isArray(list)) return []
  const nowMs = now.getTime()
  if (!Number.isFinite(nowMs)) return []
  const seen = new Set<string>()
  return list.filter((tag) => {
    if (
      !tag ||
      typeof tag.id !== 'string' ||
      !tag.id ||
      RETIRED_CARD_TAG_IDS.has(tag.id) ||
      typeof tag.label !== 'string' ||
      !tag.label ||
      typeof tag.expiresAt !== 'string' ||
      !tag.expiresAt
    ) {
      return false
    }
    const exp = Date.parse(tag.expiresAt)
    // Fail-closed: a missing/invalid expiry must not keep a badge forever.
    if (!Number.isFinite(exp) || exp <= nowMs) return false
    if (seen.has(tag.id)) return false
    seen.add(tag.id)
    return true
  })
}

/** CSS modifier for a card badge (all warnings/closures share one style). */
export function cardTagBadgeClass(_tag: Pick<CardTag, 'id' | 'kind'>): string {
  return 'badge badge--warn'
}

export type SlopeSignal = { open: boolean; ts: number }

export type SlopesLabel = 'Работает' | 'Склоны закрыты'

/** Managed «Важное» ids that mean slopes/park are open (info severity). Sticky until closed news. */
const SLOPES_OPEN_IMPORTANT_IDS = new Set([
  'okhta-season-open',
  'tuutari-season-open',
  'puhtolova-season-open',
  'lazurnye-season-open',
  'igora-season-open',
  'zoldol-season-open',
  // Drop: winter spot/park open (даже при alpine slopesOpen false).
  'drop-season-open',
  // Progression Spot: sticky when VK clip captions drop off the wall.
  'progression-season-open',
])

/** News «склоны закрыты» / «временно не работает» (warn «Важное»); newest signal wins. */
const NEWS_SLOPES_CLOSED_RE =
  /склон[а-я]*\s+закрыт|закрыт[а-я]*\s+склон|сезон\s+закрыт|закрыт[а-я]*\s+до\s+сезон|трасс[а-я]*.{0,20}закрыт|временно\s+не\s+работа/i
const NEWS_SLOPES_OPEN_RE = /склон[а-я]*\s+открыт|трасс[а-я]*\s+открыт|открыт[а-я]*\s+склон/i

const MSK_TZ = 'Europe/Moscow'
const DAY_MS = 24 * 60 * 60 * 1000

const RU_MONTHS: Record<string, number> = {
  января: 1,
  январь: 1,
  февраля: 2,
  февраль: 2,
  марта: 3,
  март: 3,
  апреля: 4,
  апрель: 4,
  мая: 5,
  май: 5,
  июня: 6,
  июнь: 6,
  июля: 7,
  июль: 7,
  августа: 8,
  август: 8,
  сентября: 9,
  сентябрь: 9,
  октября: 10,
  октябрь: 10,
  ноября: 11,
  ноябрь: 11,
  декабря: 12,
  декабрь: 12,
}

const RU_MONTH_RE =
  '(январ[ья]|феврал[ья]|март[а]?|апрел[ья]|ма[йя]|июн[ья]|июл[ья]|август[а]?|сентябр[ья]|октябр[ья]|ноябр[ья]|декабр[ья])'

/** Ordinal day suffix before a month: «4-е», «4го», «4 ое». */
const ORDINAL_DAY_SUFFIX = '(?:[- ]?(?:го|ого|ое|е))?'

const RU_WEEKDAY_INDEX: Record<string, number> = {
  понедельник: 0,
  вторник: 1,
  среда: 2,
  среды: 2,
  среду: 2,
  четверг: 3,
  пятница: 4,
  пятницы: 4,
  пятницу: 4,
  суббота: 5,
  субботы: 5,
  субботу: 5,
  воскресенье: 6,
  воскресенья: 6,
  пн: 0,
  вт: 1,
  ср: 2,
  чт: 3,
  пт: 4,
  сб: 5,
  вс: 6,
}

const VACANCY_RE = /приглашаем\s+в\s+команду|ваканси|резюме|собеседован/i
const GUESS_CONTEST_RE =
  /угадай|угадает|напиши\s+в\s+комментари|рос{1,2}ыгрыш.{0,100}дат[уеы]/i

type OpeningItem = Pick<ImportantItem, 'title' | 'body' | 'publishedAt' | 'updatedAt'>

function normalizeOpeningText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Season / slope opening announcement (widened vs scrape OPENING_RE so
 * «открываем зимний сезон» and «запускаем … склон» match; vacancies do not).
 */
function isOpeningAnnouncement(text: string): boolean {
  const t = normalizeOpeningText(text)
  if (!t || VACANCY_RE.test(t)) return false
  if (GUESS_CONTEST_RE.test(t) && !/\bстартует\b|\bоткрываемс|\bзапускаем\b/i.test(t)) {
    return false
  }
  return (
    /склон[а-я]*\s+открыт/i.test(t) ||
    /трасс[а-я]*\s+открыт/i.test(t) ||
    // Present tense: «открыт учебный склон», «открыты центральные склоны».
    /открыт[аы]?\s+(?:учебн[а-я]*\s+|центральн[а-я]*\s+|детск[а-я]*\s+)?склон/i.test(t) ||
    /сезон\s+открыт/i.test(t) ||
    (/(?:^|\s)открывает сезон(?![а-я])/i.test(t) &&
      !/не открывает сезон/i.test(t) &&
      /склон|горнолыж|сноуборд|трасс|подъемник/i.test(t)) ||
    /открываемс/i.test(t) ||
    /стартует\s+(?:\S+\s+){0,3}сезон/i.test(t) ||
    /сезон\s+стартует/i.test(t) ||
    /открытие\s+сезон/i.test(t) ||
    /открываем\s+(?:\S+\s+){0,3}(?:склон|трасс|сезон)/i.test(t) ||
    /запускаем.{0,80}(?:трасс|сезон|склон)/i.test(t) ||
    /с\s+\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s+будет\s+открыт/i.test(
      t,
    ) ||
    /открытие\s+\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i.test(
      t,
    ) ||
    /\d{1,2}\.\d{1,2}(?:\.\d{2,4})?\s+стартует/i.test(t) ||
    // Igora weekly / partial regime: «инструкторский склон, склон №4».
    (/инструкторск/i.test(t) && /склон\s*№\s*\d+/i.test(t)) ||
    // Progression Spot winter schedule card (not generic «график работы» promos).
    /наш\s+режим\s+работ/i.test(t) ||
    // Brush / cushion spots (Progression Spot): «Работаем без перерывов».
    /работаем\s+без\s+перерыв/i.test(t) ||
    (/щ[её]тк/i.test(t) && /работать\s+постоянн/i.test(t))
  )
}

function ymd(year: number, month: number, day: number): string | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Calendar day YYYY-MM-DD in Europe/Moscow for an ISO stamp. */
export function mskYmdFromIso(iso: string | null | undefined): string | null {
  const t = Date.parse(iso || '')
  if (!Number.isFinite(t)) return null
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: MSK_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(t))
}

function resolveYmd(
  day: number,
  month: number,
  refYmd: string | null | undefined,
  explicitYear: string | null | undefined,
): string | null {
  if (!refYmd && !explicitYear) return null
  let year = explicitYear ? Number(explicitYear) : Number(String(refYmd).slice(0, 4))
  if (year < 100) year += 2000
  let out = ymd(year, month, day)
  if (!out) return null
  if (!explicitYear && refYmd && Date.parse(refYmd) - Date.parse(out) > 183 * DAY_MS) {
    out = ymd(year + 1, month, day)
  }
  return out
}

function isClockRangeAt(text: string, match: RegExpMatchArray): boolean {
  if (match[3]) return false
  const token = match[0]
  const time = token.match(/^(\d{1,2})\.(\d{2})$/)
  if (!time) return false
  const after = text.slice((match.index ?? 0) + token.length)
  const next = after.match(/^\s*(?:[-–—]\s*|до\s+)(\d{1,2})[.:](\d{2})/)
  if (!next) return false
  const h1 = Number(time[1])
  const m1 = Number(time[2])
  const h2 = Number(next[1])
  const m2 = Number(next[2])
  return h1 <= 23 && m1 <= 59 && h2 <= 23 && m2 <= 59
}

function addMskDays(ymdStr: string, days: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymdStr) || !Number.isFinite(days)) return null
  const dt = new Date(`${ymdStr}T12:00:00+03:00`)
  if (!Number.isFinite(dt.getTime())) return null
  dt.setTime(dt.getTime() + days * DAY_MS)
  return mskYmdFromIso(dt.toISOString())
}

function mskYmdOnOrAfterWeekday(refYmd: string, targetIdx: number): string | null {
  const dt = new Date(`${refYmd}T12:00:00+03:00`)
  if (!Number.isFinite(dt.getTime())) return null
  const jsDay = dt.getUTCDay()
  const current = jsDay === 0 ? 6 : jsDay - 1
  const delta = (targetIdx - current + 7) % 7
  return addMskDays(refYmd, delta)
}

/** Relative day words → YMD from publication day (MSK). Includes «сегодня». */
function parseRelativeOpeningYmd(text: string, refYmd: string): string | null {
  if (!refYmd) return null
  if (/(?:^|[^а-яё])сегодня(?:[^а-яё]|$)/.test(text)) return refYmd
  if (/(?:^|[^а-яё])послезавтра(?:[^а-яё]|$)/.test(text)) return addMskDays(refYmd, 2)
  if (/(?:^|[^а-яё])завтра(?!ш)(?:[^а-яё]|$)/.test(text)) return addMskDays(refYmd, 1)
  const weekday = text.match(
    /(?:^|[^а-яё])(?:во?|на)\s+(понедельник|вторник|сред[ауы]|четверг|пятниц[ауы]|суббот[ауы]|воскресень[ея]|пн|вт|ср|чт|пт|сб|вс)(?![а-яё])/,
  )
  if (weekday) {
    const raw = weekday[1]
    const key =
      RU_WEEKDAY_INDEX[raw] != null
        ? raw
        : raw.startsWith('сред')
          ? 'среда'
          : raw.startsWith('пятниц')
            ? 'пятница'
            : raw.startsWith('суббот')
              ? 'суббота'
              : raw.startsWith('воскресень')
                ? 'воскресенье'
                : raw
    const idx = RU_WEEKDAY_INDEX[key]
    if (idx != null) return mskYmdOnOrAfterWeekday(refYmd, idx)
  }
  return null
}

/**
 * First explicit calendar date in an opening post (range **start**, not end).
 * Falls through to relative words only when no explicit date is found.
 */
function parseFirstOpeningCalendarYmd(text: string, refYmd: string | null): string | null {
  const t = normalizeOpeningText(text)
  if (!t) return null

  const twoMonths = t.match(
    new RegExp(
      `(\\d{1,2})\\s+${RU_MONTH_RE}\\s*(?:–|—|-|по|до)\\s*(\\d{1,2})\\s+${RU_MONTH_RE}(?:\\s+(\\d{4}))?`,
      'i',
    ),
  )
  if (twoMonths) {
    const out = resolveYmd(Number(twoMonths[1]), RU_MONTHS[twoMonths[2]], refYmd, twoMonths[5])
    if (out) return out
  }

  const dayRange = t.match(
    new RegExp(`(\\d{1,2})\\s*(?:–|—|-|по|до|и)\\s*(\\d{1,2})\\s+${RU_MONTH_RE}(?:\\s+(\\d{4}))?`, 'i'),
  )
  if (dayRange) {
    const out = resolveYmd(Number(dayRange[1]), RU_MONTHS[dayRange[3]], refYmd, dayRange[4])
    if (out) return out
  }

  const dottedRange = t.match(
    /(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?\s*(?:–|—|-|по|до)\s*(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/,
  )
  if (dottedRange) {
    const out = resolveYmd(
      Number(dottedRange[1]),
      Number(dottedRange[2]),
      refYmd,
      dottedRange[3],
    )
    if (out) return out
  }

  for (const m of t.matchAll(/(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/g)) {
    if (isClockRangeAt(t, m)) continue
    const out = resolveYmd(Number(m[1]), Number(m[2]), refYmd, m[3])
    if (out) return out
  }

  const named = t.match(
    new RegExp(`(\\d{1,2})${ORDINAL_DAY_SUFFIX}\\s+${RU_MONTH_RE}(?:\\s+(\\d{4}))?`, 'i'),
  )
  if (named) {
    const out = resolveYmd(Number(named[1]), RU_MONTHS[named[2]], refYmd, named[3])
    if (out) return out
  }

  return null
}

/**
 * Opening day (день открытия) as YYYY-MM-DD in Europe/Moscow.
 * Prefer the first explicit calendar date; else relative from publishedAt.
 * No publishedAt + only relative words → null (no updatedAt fallback).
 */
export function parseOpeningDayYmd(item: OpeningItem | null | undefined): string | null {
  if (!item) return null
  const raw = `${item.title ?? ''} ${item.body ?? ''}`
  if (!isOpeningAnnouncement(raw)) return null
  const publishedYmd = mskYmdFromIso(item.publishedAt)
  const explicit = parseFirstOpeningCalendarYmd(raw, publishedYmd)
  if (explicit) return explicit
  if (!publishedYmd) return null
  const relative = parseRelativeOpeningYmd(normalizeOpeningText(raw), publishedYmd)
  if (relative) return relative
  // No calendar day in copy → sticky from publishedAt for brush/cushion opens
  // and open-ended partial regimes («открыт учебный склон», «открыты центральные…»).
  const t = normalizeOpeningText(raw)
  if (/работаем\s+без\s+перерыв/i.test(t) || (/щ[её]тк/i.test(t) && /работать\s+постоянн/i.test(t))) {
    return publishedYmd
  }
  if (
    /открыт[аы]?\s+(?:учебн[а-я]*\s+|центральн[а-я]*\s+|детск[а-я]*\s+)?склон/i.test(t) ||
    /открыты\s+центральн/i.test(t)
  ) {
    return publishedYmd
  }
  // Igora-style numbered + instructor listing without «открываем/открыты».
  if (/инструкторск/i.test(t) && /склон\s*№\s*\d+/i.test(t)) {
    return publishedYmd
  }
  // Progression Spot winter «Наш режим работы и цены» (not generic site promos).
  if (/наш\s+режим\s+работ/i.test(t)) {
    return publishedYmd
  }
  return null
}

/** «открытые dd.mm» from the opening day, or null. */
export function openingDayLabel(item: OpeningItem | null | undefined): string | null {
  const day = parseOpeningDayYmd(item)
  if (!day) return null
  const parts = day.split('-')
  if (parts.length !== 3) return null
  return `открытые ${parts[2]}.${parts[1]}`
}

/**
 * Newest free-text opening with a resolvable day → «открытые dd.mm» for the
 * resort detail page while openYmd ≥ today (MSK). Hidden after the opening
 * day has passed; sticky «Работает» from collectSlopeSignals is separate.
 */
export function resortOpeningDayNote(
  resortId: string,
  important: ImportantItem[],
  now: Date = new Date(),
): string | null {
  const todayYmd = mskYmdFromIso(now.toISOString())
  let best: { label: string; ts: number } | null = null
  for (const item of important) {
    if (item.resortId !== resortId) continue
    const openYmd = parseOpeningDayYmd(item)
    if (!openYmd || (todayYmd && openYmd < todayYmd)) continue
    const label = openingDayLabel(item)
    if (!label) continue
    const ts = Date.parse(item.publishedAt || item.updatedAt || '') || 0
    if (!best || ts > best.ts) best = { label, ts }
  }
  return best?.label ?? null
}

/**
 * Slope signals for one resort. Scrape «open», managed season-open ids, free-text
 * openings whose opening day is on or before today (MSK), and warn closure news.
 * A scrape «closed» flag is not a closure and adds no signal. After an opening
 * day has passed the resort stays «Работает» until a newer closed /
 * «временно не работает» signal wins.
 */
export function collectSlopeSignals(
  resortId: string,
  hours: { scrapedAt?: string | null; slopesOpen?: boolean } | null | undefined,
  important: ImportantItem[],
  now: Date = new Date(),
): SlopeSignal[] {
  const signals: SlopeSignal[] = []
  if (hours?.slopesOpen === true) {
    signals.push({ open: true, ts: Date.parse(hours.scrapedAt || '') || 0 })
  }
  const todayYmd = mskYmdFromIso(now.toISOString())
  const scrapeAlreadyOpen = hours?.slopesOpen === true
  let closedTs = 0
  let openTs = 0
  for (const item of important) {
    if (item.resortId !== resortId) continue
    const ts = Date.parse(item.publishedAt || item.updatedAt || '') || 0
    if (SLOPES_OPEN_IMPORTANT_IDS.has(item.id)) {
      openTs = Math.max(openTs, ts)
      continue
    }
    const text = `${item.title} ${item.body ?? ''}`
    if (
      item.severity === 'warn' &&
      NEWS_SLOPES_CLOSED_RE.test(text) &&
      !NEWS_SLOPES_OPEN_RE.test(text)
    ) {
      closedTs = Math.max(closedTs, ts)
    }
    // Free-text openings only when scrape is not already open.
    // Opening day ≤ today MSK → stay open until a newer closed signal wins.
    if (!scrapeAlreadyOpen && todayYmd) {
      const openYmd = parseOpeningDayYmd(item)
      if (openYmd && openYmd <= todayYmd) {
        openTs = Math.max(openTs, ts)
      }
    }
  }
  if (closedTs) signals.push({ open: false, ts: closedTs })
  if (openTs) signals.push({ open: true, ts: openTs })
  return signals
}

/**
 * Slopes status from the signals: the newest one wins. No signal → no status
 * (never invent open or closed). Card-level fallback for scrape
 * slopesOpen===false lives in resolveActiveCardStatus, not here.
 */
export function resolveSlopesStatus(signals: SlopeSignal[]): SlopesLabel | null {
  let winner: SlopeSignal | null = null
  for (const signal of signals) {
    if (!winner || signal.ts > winner.ts) winner = signal
  }
  if (!winner) return null
  return winner.open ? 'Работает' : 'Склоны закрыты'
}

export type ActiveCardStatus = {
  label: 'Работает' | 'Склоны закрыты' | 'Закрыто до сезона'
  className: string
  untilSeason: boolean
} | null

function snezhnyHasHomeSlopeSchedule(
  hours: { periods?: { open?: string; close?: string }[] } | null | undefined,
): boolean {
  const list = hours?.periods
  if (!Array.isArray(list) || !list.length) return false
  return list.some((p) => Boolean(p?.open && p?.close))
}

/**
 * Active-card status badge. Prefer live until_season, then evergreen
 * off-season sticky, then slopes signals, then scrape slopesOpen false →
 * «Закрыто до сезона» (in-season temporary closures use warn news signals).
 * Unknown / no signal → null (do not invent).
 */
export function resolveActiveCardStatus(input: {
  resortId: string
  untilSeasonTag: { label: string } | null | undefined
  hours: {
    scrapedAt?: string | null
    slopesOpen?: boolean
    periods?: { open?: string; close?: string }[]
  } | null | undefined
  important: ImportantItem[]
  now?: Date
}): ActiveCardStatus {
  const { resortId, untilSeasonTag, hours, important, now = new Date() } = input
  if (untilSeasonTag) {
    const untilLabel =
      typeof untilSeasonTag.label === 'string' && untilSeasonTag.label.trim()
        ? untilSeasonTag.label.trim()
        : 'Закрыто до сезона'
    return {
      label: untilLabel as 'Закрыто до сезона',
      className: 'badge badge--warn',
      untilSeason: true,
    }
  }
  const hasEvergreenOffSeason = important.some(
    (item) =>
      item.resortId === resortId && isEvergreenOffSeasonImportantId(item.id),
  )
  if (hasEvergreenOffSeason) {
    return {
      label: 'Закрыто до сезона',
      className: 'badge badge--warn',
      untilSeason: true,
    }
  }
  const slopesBadge = resolveSlopesStatus(
    collectSlopeSignals(resortId, hours, important, now),
  )
  if (slopesBadge) {
    return {
      label: slopesBadge,
      className: `badge ${slopesBadge === 'Склоны закрыты' ? 'badge--warn' : 'badge--open'}`,
      untilSeason: false,
    }
  }
  if (resortId === 'snezhny' && snezhnyHasHomeSlopeSchedule(hours)) {
    return {
      label: 'Работает',
      className: 'badge badge--open',
      untilSeason: false,
    }
  }
  if (hours?.slopesOpen === false) {
    return {
      label: 'Закрыто до сезона',
      className: 'badge badge--warn',
      untilSeason: true,
    }
  }
  return null
}

export type CardBadgeSlot = {
  key: 'status' | 'partial'
  className: string
  label: string
}

/**
 * Ordered badges for one card: status → partial restriction.
 * Without a status nothing is shown. At most two badges; the tail is cut.
 * «Закрыто до сезона» and «Склоны закрыты» hide the partial restriction.
 */
export function cardBadgeSlots(input: {
  status: { label: string; className: string } | null
  partialLabel: string | null
  untilSeason: boolean
}): CardBadgeSlot[] {
  if (!input.status) return []
  const hidePartial =
    input.untilSeason || input.status.label === 'Склоны закрыты'
  const slots: (CardBadgeSlot | null)[] = [
    { key: 'status', className: input.status.className, label: input.status.label },
    input.partialLabel && !hidePartial
      ? { key: 'partial', className: 'badge badge--warn', label: input.partialLabel }
      : null,
  ]
  return slots.filter((slot): slot is CardBadgeSlot => slot !== null).slice(0, 2)
}

/**
 * Milliseconds until the nearest still-live badge for this resort expires.
 *
 * The card clock uses this to re-render at the expiry boundary instead of
 * waiting for navigation. Invalid or already-expired values are ignored.
 *
 * @returns delay in ms, or null when no badge can expire.
 */
export function nextCardTagExpiryDelayMs(
  doc: CardTagsDocument | null | undefined,
  resortId: string,
  now: Date = new Date(),
): number | null {
  const nowMs = now.getTime()
  if (!Number.isFinite(nowMs)) return null
  const list = doc?.resorts?.[resortId]
  if (!Array.isArray(list)) return null

  let next = Number.POSITIVE_INFINITY
  for (const tag of list) {
    const exp = Date.parse(typeof tag?.expiresAt === 'string' ? tag.expiresAt : '')
    if (!Number.isFinite(exp) || exp <= nowMs) continue
    if (exp < next) next = exp
  }
  return Number.isFinite(next) ? next - nowMs : null
}
