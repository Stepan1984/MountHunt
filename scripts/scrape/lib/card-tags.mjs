/**
 * News-derived badges for resort cards (rules only, no LLM).
 *
 * Input:  public/data/important.json (+ resorts.json for status)
 * Output: public/data/card-tags.json (site only displays; scrape only writes)
 *
 * Design:
 * - Closed taxonomy: an id exists only if it is in CARD_TAG_CATALOG.
 * - No season tags: season start/open is not a card badge.
 * - Expiry follows the source date, not a rolling TTL:
 *     restriction.partial → end of the event day (MSK) from the text, else publication day
 *     closure / brushes   → end of the publication day (MSK)
 *   An item without publishedAt contributes only dated restrictions; an undated
 *   item is skipped (the scrape stamp is not a publication date).
 * - A dated opening post supersedes earlier closure / undated restriction
 *   signals. Brush state is independent of opening posts.
 * - Brush tags exist only for resorts with brush features (one newest state).
 */

/**
 * Fixed badge copy. `id` is stable; `label` is the only Ru UI copy.
 * `eventDated`: the tag expires at the event date from the text, else at publication day.
 */
export const CARD_TAG_CATALOG = Object.freeze({
  'closure.until_season': {
    id: 'closure.until_season',
    kind: 'closure',
    label: 'Закрыто до сезона',
    severity: 'warn',
    priority: 10,
  },
  'brushes.open': {
    id: 'brushes.open',
    kind: 'status',
    label: 'Щётки открыты',
    severity: 'info',
    priority: 20,
  },
  'brushes.closed': {
    id: 'brushes.closed',
    kind: 'status',
    label: 'Щётки закрыты',
    severity: 'warn',
    priority: 21,
  },
  'restriction.partial': {
    id: 'restriction.partial',
    kind: 'warning',
    label: 'Частичное ограничение',
    severity: 'warn',
    priority: 30,
    eventDated: true,
  },
})

/**
 * Card news tags per resort. Closure is exclusive, brushes are one newest
 * state and restriction is one merged id, the server cap is 3 tags per resort.
 */
export const CARD_TAGS_MAX_PER_RESORT = 3

const MSK_TZ = 'Europe/Moscow'
const DAY_MS = 24 * 60 * 60 * 1000

const RU_MONTHS = Object.freeze({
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
})

const RU_MONTH_RE =
  '(январ[ья]|феврал[ья]|март[а]?|апрел[ья]|ма[йя]|июн[ья]|июл[ья]|август[а]?|сентябр[ья]|октябр[ья]|ноябр[ья]|декабр[ья])'

/** Ordinal day suffix before a month: «4-е», «4 ое», «4ое», «4-го». Keep in sync with news-hours.mjs. */
const ORDINAL_DAY_SUFFIX = '(?:[- ]?(?:го|ого|ое|е))?'

/** Russian weekdays → Monday=0 … Sunday=6 (MSK calendar math). */
const RU_WEEKDAY_INDEX = Object.freeze({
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
})

/** Contest / giveaway posts mention dates but do not announce an event. */
const CONTEST_RE = /угада|напиши\s+в\s+коммент|розыгрыш|итоги\s+розыгрыша/
/** Post-event reports («прошёл чемпионат», «итоги», «поздравляем победителей»). */
const PAST_RE = /прош[её]л|прошли|прошла|итоги|поздравляем\s+победител/
/** Non-visitor posts: hiring, vacancies, internal news. */
const NO_TAG_RE = /приглашаем\s+в\s+команду|ваканси|резюме|собеседован/

const UNTIL_SEASON_RE =
  /закрыт[а-я]*.{0,40}до\s+сезон|до\s+сезон[а-я]*.{0,20}закрыт|сезон\s+закрыт|склон[а-я]*.{0,30}закрыт[а-я]*\s+до\s+сезон/
const BRUSH_RE = /щетк|джиб[\s-]*палас|jib\s*palace|подушк|airbag/
const BRUSH_CLOSED_RE =
  /(?:джиб[\s-]*палас|jib\s*palace|щетк\w*|подушк\w*|airbag)[^.!?\n]{0,40}(?:не\s+работа|закрыт)|не\s+работа[^.!?\n]{0,40}(?:джиб[\s-]*палас|jib\s*palace|щетк|подушк|airbag)/
const BRUSH_OPEN_RE =
  /(?:открыл\w*|открыт\w*)[^.!?\n]{0,40}(?:джиб|щетк|подушк|airbag)|(?:джиб|щетк|подушк|airbag)\w*[^.!?\n]{0,40}(?:работа|открыт|открыл)/
const LIFT_CLOSED_RE =
  /подъемник[а-я]*(?:\s*№?\s*\d+)?\s*(?:закрыт|не\s+работа)|(?:кресел|ленточн|бугельн)[а-я]*\s+подъемник[а-я]*\s*(?:закрыт|не\s+работа)/
const WEATHER_RE =
  /погодн[а-я]*\s+услов|погод[а-я]*.{0,30}корректив|снегопад|метель|сильн[а-я]*\s+ветер|ветер.{0,20}ограничен|нужно\s+чуть\s+больше\s+времени/
const PARTIAL_RE =
  /открывается\s+учебн[а-я]*\s+склон|частичн[а-я]*\s+(?:открыт|работ)|основн[а-я]*\s+склон[а-я]*.{0,40}(?:нужно|готов|корректив)|не\s+все\s+(?:склон|трасс)|будут\s+работать\s+первый(?:\s+и\s+второй)?\s+склон|работа(?:ет|ют)\s+первый(?:\s+и\s+второй)?\s+склон|первый\s+и\s+второй\s+склон|открыты\s+центральн[а-я]*\s+склон|по\s+мере\s+наполняемост|будут\s+включаться/
/** Open-ended regime start («с N … будут работать», «по мере наполняемости») — not an event end day. */
const OPEN_ENDED_SLOPE_REGIME_RE =
  /с\s+\d{1,2}\s+[а-я]+(?:\s+\d{4})?\s+(?:будут\s+работать|работа(?:ет|ют))|по\s+мере\s+наполняемост|будут\s+включаться/
const COMPETITION_RE = /соревнован|чемпионат|кубок|гонк[аиу]|слалом|биатлон|сноуборд-?кросс/
const SKI_CONTEXT_RE = /лыж|сноуборд|склон|трасс|горнолыж|подъемник|слалом|фрирайд/
const FESTIVAL_RE = /фестиваль/
const HOLIDAY_RE = /праздник|новый\s+год|новогодн|день\s+матери|банкет|маслениц/
const OPENING_RE =
  /склон[а-я]*\s+открыт|трасс[а-я]*\s+открыт|сезон\s+открыт|открываемс|стартует\s+(?:\S+\s+){0,3}сезон|открытие\s+сезон|открываем\s+(?:склон|трасс|сезон)|запускаем\s+(?:склон|трасс|сезон)/

/**
 * @param {string} text
 * @returns {string}
 */
function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * @param {{ title?: string, body?: string } | null | undefined} item
 * @returns {string}
 */
export function itemText(item) {
  return normalizeText(`${item?.title || ''} ${item?.body || ''}`)
}

/**
 * @param {string} tagId
 * @returns {boolean}
 */
export function isKnownCardTagId(tagId) {
  return Object.prototype.hasOwnProperty.call(CARD_TAG_CATALOG, tagId)
}

/**
 * @param {number} year
 * @param {number} month 1..12
 * @param {number} day
 * @returns {string | null} YYYY-MM-DD
 */
function ymd(year, month, day) {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * Calendar day (YYYY-MM-DD) in Europe/Moscow for an ISO stamp.
 * @param {string | null | undefined} iso
 * @returns {string | null}
 */
export function mskYmdFromIso(iso) {
  const t = Date.parse(iso || '')
  if (!Number.isFinite(t)) return null
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: MSK_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(t))
}

/**
 * Last millisecond of a Moscow calendar day, as UTC ISO.
 * @param {string | null | undefined} ymdStr YYYY-MM-DD
 * @returns {string | null}
 */
export function endOfMskDay(ymdStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymdStr || ''))) return null
  const dt = new Date(`${ymdStr}T23:59:59.999+03:00`)
  return Number.isFinite(dt.getTime()) ? dt.toISOString() : null
}

/**
 * @param {number} day
 * @param {number} month
 * @param {string | null | undefined} refYmd
 * @param {string | null | undefined} explicitYear
 * @returns {string | null}
 */
function resolveYmd(day, month, refYmd, explicitYear) {
  if (!refYmd && !explicitYear) return null
  let year = explicitYear ? Number(explicitYear) : Number(String(refYmd).slice(0, 4))
  if (year < 100) year += 2000
  let out = ymd(year, month, day)
  if (!out) return null
  // «5 января» published in December → next year, not the past January.
  if (!explicitYear && refYmd && Date.parse(refYmd) - Date.parse(out) > 183 * DAY_MS) {
    out = ymd(year + 1, month, day)
  }
  return out
}

/**
 * True when a dotted token starts a clock range like «12.12 - 19.45» or
 * «12.12 до 19.45» (two valid HH.MM values), not a calendar date.
 * @param {string} text
 * @param {RegExpMatchArray} match
 */
function isClockRangeAt(text, match) {
  if (match[3]) return false // explicit year → a date, not a clock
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

/**
 * Add whole calendar days to a Moscow YMD.
 * @param {string} ymdStr
 * @param {number} days
 * @returns {string | null}
 */
function addMskDays(ymdStr, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymdStr) || !Number.isFinite(days)) return null
  const dt = new Date(`${ymdStr}T12:00:00+03:00`)
  if (!Number.isFinite(dt.getTime())) return null
  dt.setTime(dt.getTime() + days * DAY_MS)
  return mskYmdFromIso(dt.toISOString())
}

/**
 * Next occurrence of a weekday (Mon=0…Sun=6), including today.
 * @param {string} refYmd
 * @param {number} targetIdx
 * @returns {string | null}
 */
function mskYmdOnOrAfterWeekday(refYmd, targetIdx) {
  const dt = new Date(`${refYmd}T12:00:00+03:00`)
  if (!Number.isFinite(dt.getTime())) return null
  const jsDay = dt.getUTCDay() // Sun=0
  const current = jsDay === 0 ? 6 : jsDay - 1
  const delta = (targetIdx - current + 7) % 7
  return addMskDays(refYmd, delta)
}

/**
 * Relative day words → calendar YMD from publication day (MSK).
 * Mirrors news-hours «завтра» math; weekdays need «в/во/на».
 * @param {string} text already normalized
 * @param {string} refYmd
 * @returns {string | null}
 */
function parseRelativeEventYmd(text, refYmd) {
  if (!refYmd) return null
  if (/(?:^|[^а-яё])послезавтра(?:[^а-яё]|$)/.test(text)) {
    return addMskDays(refYmd, 2)
  }
  // «завтра» but not «завтрашн…»
  if (/(?:^|[^а-яё])завтра(?!ш)(?:[^а-яё]|$)/.test(text)) {
    return addMskDays(refYmd, 1)
  }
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
 * First explicit calendar date in the text (range end wins).
 * @param {string} text
 * @param {string | null | undefined} refIso publication date used to infer the year
 * @returns {string | null} YYYY-MM-DD
 */
export function parseEventYmd(text, refIso) {
  const t = normalizeText(text)
  if (!t) return null
  const refYmd = mskYmdFromIso(refIso) || mskYmdFromIso(new Date().toISOString())

  const twoMonths = t.match(
    new RegExp(
      `(\\d{1,2})\\s+${RU_MONTH_RE}\\s*(?:–|—|-|по|до)\\s*(\\d{1,2})\\s+${RU_MONTH_RE}(?:\\s+(\\d{4}))?`,
      'i',
    ),
  )
  if (twoMonths) {
    return resolveYmd(Number(twoMonths[3]), RU_MONTHS[twoMonths[4]], refYmd, twoMonths[5])
  }

  const dayRange = t.match(
    new RegExp(`(\\d{1,2})\\s*(?:–|—|-|по|до)\\s*(\\d{1,2})\\s+${RU_MONTH_RE}(?:\\s+(\\d{4}))?`, 'i'),
  )
  if (dayRange) {
    return resolveYmd(Number(dayRange[2]), RU_MONTHS[dayRange[3]], refYmd, dayRange[4])
  }

  // Dotted ranges «1.12–3.12», «28.11-30.11», «30.12–06.01»: range end wins.
  // A clock range like «12.12-19.45» fails the month check and falls through.
  const dottedRange = t.match(
    /(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?\s*(?:–|—|-|по|до)\s*(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/,
  )
  if (dottedRange) {
    const out = resolveYmd(
      Number(dottedRange[4]),
      Number(dottedRange[5]),
      refYmd,
      dottedRange[6],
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
    return resolveYmd(Number(named[1]), RU_MONTHS[named[2]], refYmd, named[3])
  }

  return parseRelativeEventYmd(t, refYmd)
}

/**
 * Rule classifier for one news item → catalog ids (0..n).
 * @param {{ resortId?: string, title?: string, body?: string } | null | undefined} item
 * @param {string} resortId
 * @returns {string[]}
 */
export function classifyItem(item, resortId) {
  if (!item || item.resortId !== resortId) return []
  const t = itemText(item)
  if (!t || NO_TAG_RE.test(t)) return []

  /** @type {string[]} */
  const ids = []

  const closedUntilSeason = UNTIL_SEASON_RE.test(t)
  if (closedUntilSeason) ids.push('closure.until_season')

  let restricted = WEATHER_RE.test(t) || PARTIAL_RE.test(t)
  if (!closedUntilSeason && LIFT_CLOSED_RE.test(t)) restricted = true
  if (!CONTEST_RE.test(t) && !PAST_RE.test(t)) {
    if (FESTIVAL_RE.test(t) || HOLIDAY_RE.test(t)) restricted = true
    else if (COMPETITION_RE.test(t) && SKI_CONTEXT_RE.test(t)) restricted = true
  }
  if (restricted) ids.push('restriction.partial')

  if (BRUSH_RE.test(t)) {
    if (BRUSH_CLOSED_RE.test(t)) ids.push('brushes.closed')
    else if (BRUSH_OPEN_RE.test(t)) ids.push('brushes.open')
  }

  return [...new Set(ids)].filter(isKnownCardTagId)
}

/**
 * Resort has щётки / Jib Palace features (same rule as the client helper).
 * @param {{ features?: { id?: string, title?: string, summary?: string }[] } | null | undefined} resort
 * @returns {boolean}
 */
// «джиб спот» (snow jib) ≠ щётки / Jib Palace — require палас / щётки / cushion.
const BRUSH_FEATURE_RE =
  /щ[её]тк|джиб[\s-]*палас|jib\s*palace|brushes|подушк|cushion/i

export function resortHasBrushes(resort) {
  if (
    (resort?.features ?? []).some((f) =>
      BRUSH_FEATURE_RE.test(`${f?.id ?? ''} ${f?.title ?? ''} ${f?.summary ?? ''}`),
    )
  ) {
    return true
  }
  return BRUSH_FEATURE_RE.test(`${resort?.id ?? ''} ${resort?.name ?? ''} ${resort?.notes ?? ''}`)
}

/**
 * Build live tags for one resort.
 * @param {string} resortId
 * @param {object[]} items important.json items
 * @param {Date} [now]
 * @param {{ brushes?: boolean }} [options] brushes: resort has щётки features
 * @returns {object[]}
 */
export function buildResortTags(resortId, items, now = new Date(), options = {}) {
  if (!resortId || !Array.isArray(items)) return []
  const nowMs = now.getTime()
  const relevant = items.filter((item) => item && item.resortId === resortId)

  // A dated opening post clears earlier «closed / warning» signals.
  let openedAt = 0
  for (const item of relevant) {
    if (!item.publishedAt) continue
    const t = itemText(item)
    if (!OPENING_RE.test(t)) continue
    if (CONTEST_RE.test(t) && !/стартует|открываемс|открытие\s+сезон/i.test(t)) continue
    openedAt = Math.max(openedAt, Date.parse(item.publishedAt) || 0)
  }
  // Do not let a future opening clear a warning that is still live today.
  if (openedAt > nowMs) openedAt = 0

  /** @type {{ tag: object, sourceTs: number }[]} */
  const candidates = []

  for (const item of relevant) {
    const ids = classifyItem(item, resortId)
    if (!ids.length) continue

    const text = itemText(item)
    const publishedYmd = mskYmdFromIso(item.publishedAt)
    // Open-ended «с N … будут работать» keeps publishedAt expiry (not eventDated).
    let eventYmd = parseEventYmd(text, item.publishedAt || item.updatedAt)
    if (eventYmd && OPEN_ENDED_SLOPE_REGIME_RE.test(text)) eventYmd = null
    const sourceTs = Date.parse(item.publishedAt || item.updatedAt || '') || 0

    for (const id of ids) {
      const meta = CARD_TAG_CATALOG[id]
      if (meta.kind === 'status' && !options.brushes) continue
      const dated = Boolean(meta.eventDated && eventYmd)
      const baseYmd = dated ? eventYmd : publishedYmd
      if (!baseYmd) continue

      const expiresAt = endOfMskDay(baseYmd)
      if (!expiresAt || Date.parse(expiresAt) <= nowMs) continue

      // A dated event notice keeps its own date; warnings and closures are
      // superseded by a later opening post. Brush state is independent.
      const supersedable = meta.kind === 'closure' || (meta.kind === 'warning' && !dated)
      if (supersedable && openedAt > sourceTs) continue

      candidates.push({
        sourceTs,
        tag: {
          id,
          kind: meta.kind,
          label: meta.label,
          severity: meta.severity,
          sourceItemIds: item.id ? [item.id] : [],
          ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
          ...(dated ? { eventDate: eventYmd } : {}),
          expiresAt,
        },
      })
    }
  }

  /** @type {Map<string, { tag: object, sourceTs: number }>} */
  const newest = new Map()
  for (const candidate of candidates) {
    const prev = newest.get(candidate.tag.id)
    if (!prev || candidate.sourceTs >= prev.sourceTs) newest.set(candidate.tag.id, candidate)
  }

  // One brush state per resort: the most recent of open / closed wins.
  const brushWinner = [...newest.values()]
    .filter((c) => c.tag.kind === 'status')
    .sort((a, b) => b.sourceTs - a.sourceTs)[0]

  let tags = [...newest.values()]
    .filter((c) => c.tag.kind !== 'status' || c === brushWinner)
    .map((c) => c.tag)
  // «Закрыто до сезона» is the dominant state — it drops the partial warning, but brush state stays.
  if (tags.some((tag) => tag.id === 'closure.until_season')) {
    tags = tags.filter((tag) => tag.id === 'closure.until_season' || tag.kind === 'status')
  }

  tags.sort(
    (a, b) =>
      CARD_TAG_CATALOG[a.id].priority - CARD_TAG_CATALOG[b.id].priority ||
      a.id.localeCompare(b.id),
  )
  return tags.slice(0, CARD_TAGS_MAX_PER_RESORT)
}

/**
 * Build the whole public/data/card-tags.json document.
 * @param {{
 *   important?: object[],
 *   resorts?: { id?: string, status?: string, features?: object[] }[],
 *   now?: Date,
 * }} [input]
 */
export function buildCardTagsDocument(input = {}) {
  const items = Array.isArray(input.important) ? input.important : []
  const now = input.now || new Date()

  // Only resorts explicitly marked active get badges. A missing/unreadable
  // resorts.json must not promote unclear/closed resorts (fail-soft = fewer badges).
  const activeResorts = (Array.isArray(input.resorts) ? input.resorts : []).filter(
    (r) => r?.id && r.status === 'active',
  )

  /** @type {Record<string, object[]>} */
  const resorts = {}
  for (const resort of activeResorts) {
    const tags = buildResortTags(resort.id, items, now, { brushes: resortHasBrushes(resort) })
    if (tags.length) resorts[resort.id] = tags
  }

  return {
    updatedAt: now.toISOString(),
    mode: 'rules',
    resorts,
  }
}
