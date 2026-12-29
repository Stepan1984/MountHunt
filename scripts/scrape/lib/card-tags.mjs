/**
 * News-derived badges for resort cards (rules only, no LLM).
 *
 * Input:  public/data/important.json (+ resorts.json for status)
 * Output: public/data/card-tags.json (site only displays; scrape only writes)
 *
 * Design:
 * - Closed taxonomy: an id exists only if it is in CARD_TAG_CATALOG.
 * - No season tags: season start/open is not a card badge.
 * - No brushes tags: щётки open/closed are not card badges.
 * - Expiry:
 *     restriction.partial with a finite event day (festival, weather «завтра», …)
 *       → end of that event day (MSK)
 *     restriction.partial about which slopes/lifts are open or closed
 *       (open-ended regime / undated partial / undated lift closure)
 *       → sticky until newer news supersedes or the item leaves important.json
 *       (still requires publishedAt; scrape stamp alone is not enough)
 *     other restriction.partial without event day → end of publication day (MSK)
 *     closure → end of the publication day (MSK)
 *   An item without publishedAt contributes only dated restrictions; an undated
 *   item is skipped (the scrape stamp is not a publication date) — including
 *   sticky slope/lift regimes.
 * - A dated opening post supersedes earlier closure / undated restriction
 *   signals.
 */

import { PUHT_HOURS_URL } from './puhtolova-working.mjs'
import { getResortFacilities } from './facility-catalog.mjs'
import {
  facilityStatusDetail,
  hasFacilityCatalog,
  igoraListedSlopeIds,
  inferResortFacilityStatus,
  isPartialFacilityStatus,
  mergeFacilityStatusFromImportantItems,
  mergeFacilityStatusWithPrevious,
} from './facility-status.mjs'

/** Sentinel expiresAt for sticky slope/lift partials (client still needs a parseable ISO). */
export const STICKY_PARTIAL_EXPIRES_YMD = '9999-12-31'

/**
 * Fixed badge copy. `id` is stable; `label` is the only Ru UI copy.
 * `eventDated`: prefer event-day expiry when a finite day is parsed; open-ended
 * slope/lift regimes are sticky instead (see `isStickySlopeRestriction`).
 */
export const CARD_TAG_CATALOG = Object.freeze({
  'closure.until_season': {
    id: 'closure.until_season',
    kind: 'closure',
    label: 'Закрыто до сезона',
    severity: 'warn',
    priority: 10,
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
 * Card news tags per resort. Closure is exclusive; restriction is one merged
 * id. The server cap stays at 3 as a failsafe (catalog currently yields ≤2).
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
/** TG polls / emoji surveys («пишите смайлик») — not a resort opening. */
const POLL_RE =
  /пишите\s+в\s+комментар|свой\s+смайлик|сколько\s+среди\s+наших\s+подписчиков|интересно,\s+сколько|уже\s+успел\s+покататься/
/** Post-event reports («прошёл чемпионат», «итоги», «поздравляем победителей»). */
const PAST_RE = /прош[её]л|прошли|прошла|итоги|поздравляем\s+победител/
/** Non-visitor posts: hiring, vacancies, internal news. */
const NO_TAG_RE = /приглашаем\s+в\s+команду|ваканси|резюме|собеседован/

const UNTIL_SEASON_RE =
  /закрыт[а-я]*.{0,40}до\s+сезон|до\s+сезон[а-я]*.{0,20}закрыт|сезон\s+закрыт|сезон.{0,80}(?:пока\s+)?закрыт|склон[а-я]*.{0,30}закрыт[а-я]*\s+до\s+сезон|закрыт[а-я]*.{0,80}щ[её]точн[а-я]*\s+сезон|щ[её]точн[а-я]*\s+сезон[а-я]*.{0,40}закрыт|летн[а-я]*\s+щ[её]точн[а-я]*.{0,40}до\s+весн/
const LIFT_CLOSED_RE =
  /подъемник[а-я]*(?:\s*№?\s*\d+)?\s*(?:закрыт|не\s+работа)|(?:кресел|ленточн|бугельн)[а-я]*\s+подъемник[а-я]*\s*(?:закрыт|не\s+работа)/
const WEATHER_RE =
  /погодн[а-я]*\s+услов|погод[а-я]*.{0,30}корректив|снегопад|метель|сильн[а-я]*\s+ветер|ветер.{0,20}ограничен|(?:нужно|требуется)\s+чуть\s+больше\s+времени/
const PARTIAL_RE =
  /открывается\s+учебн[а-я]*\s+склон|открыт[аы]?\s+учебн[а-я]*\s+склон|открываем\s+учебн[а-я]*\s+склон|запускаем\s+учебн[а-я]*\s+склон|частичн[а-я]*\s+(?:открыт|работ)|основн[а-я]*\s+склон[а-я]*.{0,40}(?:нужно|готов|корректив)|центральн[а-я]*\s+склон[а-я]*.{0,40}(?:требуется|нужно)|не\s+все\s+(?:склон|трасс)|будут\s+работать\s+первый(?:\s+и\s+второй)?\s+склон|работа(?:ет|ют)\s+первый(?:\s+и\s+второй)?\s+склон|первый\s+и\s+второй\s+склон|открыт[аы]?\s+1\s+и\s+2\s+склон|(?:две|2)\s+трасс[аы]\s+продолжа|открыты\s+центральн[а-я]*\s+склон|по\s+мере\s+наполняемост|будут\s+включаться|открываем\s+склон[а-я]*\s*№|открываем\s+склон[а-я]*.{0,60}инструкторск|открыт[аы]?\s+склон[а-я]*\s*№|открыт[аы]?\s+склон[а-я]*.{0,60}инструкторск|инструкторск[а-я]*\s+склон[а-я]*.{0,60}склон\s*№\s*\d|склон\s*№\s*\d.{0,60}инструкторск/
/** Open-ended regime start («с N … будут работать», «по мере наполняемости», numbered Igora open) — not an event end day. */
const OPEN_ENDED_SLOPE_REGIME_RE =
  /с\s+\d{1,2}\s+[а-я]+(?:\s+\d{4})?\s+(?:будут\s+работать|работа(?:ет|ют))|по\s+мере\s+наполняемост|будут\s+включаться|открываем\s+склон[а-я]*\s*№|открываем\s+склон[а-я]*.{0,60}инструкторск|открыт[аы]?\s+склон[а-я]*\s*№|открыт[аы]?\s+склон[а-я]*.{0,60}инструкторск|инструкторск[а-я]*\s+склон[а-я]*.{0,60}склон\s*№\s*\d|склон\s*№\s*\d.{0,60}инструкторск|трассы\s*:|подъемники\s*:/
const COMPETITION_RE = /соревнован|чемпионат|кубок|гонк[аиу]|слалом|биатлон|сноуборд-?кросс/
const SKI_CONTEXT_RE = /лыж|сноуборд|склон|трасс|горнолыж|подъемник|слалом|фрирайд/
const FESTIVAL_RE = /фестиваль/
const HOLIDAY_RE = /праздник|новый\s+год|новогодн|день\s+матери|банкет|маслениц/
const OPENING_RE =
  /склон[а-я]*\s+открыт|трасс[а-я]*\s+открыт|сезон\s+(?:\S+\s+){0,2}открыт|открываемс|стартует\s+(?:\S+\s+){0,3}сезон|открытие\s+сезон|открытие\s+центральн|открываем\s+(?:склон|трасс|сезон)|открываем\s+(?:\S+\s+){0,3}сезон|запускаем\s+(?:склон|трасс|сезон)/
/** Training / kids slope alone is a partial regime, not a full-resort opening. */
const TRAINING_ONLY_OPEN_RE =
  /(?:открыт[аы]?\s+)?(?:учебн|детск)[а-я]*\s+склон|открываем\s+(?:учебн|детск)|запускаем\s+(?:учебн|детск)/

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

/** Sentence that names which slopes/lifts/restrictions apply (resort-page detail). */
const PARTIAL_DETAIL_HINT_RE =
  /огранич|подъ[её]мник|закрыт|открыт|склон|трасс|учебн|инструкторск|соревнован|чемпионат|фестивал|праздник|погод|\b№\s*\d/i
/** Prefer subset / lift regime wording over generic «склоны открыты» marketing lines. */
const PARTIAL_DETAIL_PREFER_RE =
  /(?:две|2)\s+трасс|только\s+(?:склон|трасс|работа)|по\s+мере\s+наполняемост|будут\s+включаться|не\s+все\s+(?:склон|трасс)|первый(?:\s+и\s+второй)?\s+склон|№\s*\d|закрыт[аы]?\s+подъ[её]мник/i

/** Cap for durable `detail` on restriction.partial (characters). */
const PARTIAL_DETAIL_MAX = 140

/**
 * When a dated «открываем …» announce is already past (MSK calendar day),
 * rephrase to the live regime without the date (MH-442 user feedback).
 * @param {string} text cleaned sentence
 * @param {Date} now
 * @param {string | null | undefined} refIso year anchor for parseEventYmd
 * @returns {string}
 */
/**
 * Canonical live regime for Igora-style numbered + instructor opens.
 * Also covers weekly TG schedules that list «инструкторский склон, склон №4».
 * @param {string} text
 * @returns {string | null}
 */
/** @param {string[]} labels */
function joinRuLabels(labels) {
  if (labels.length <= 1) return labels[0] || ''
  if (labels.length === 2) return `${labels[0]} и ${labels[1]}`
  return `${labels.slice(0, -1).join(', ')} и ${labels[labels.length - 1]}`
}

function igoraOnlySlopesDetail(text) {
  // Shared bare-list parsing («склоны № 2, 4, 5», «склоны №2, №4»,
  // separate «склон № N» mentions; «и 4-кресельный» is a lift, not a slope).
  const listed = igoraListedSlopeIds(text)
  const numbered = listed
    .filter((id) => id !== 'slope-1')
    .map((id) => `склон №${id.slice('slope-'.length)}`)
  const hasInstructor = /инструкторск/i.test(text) || listed.includes('slope-1')
  const hasOpenVerb = /(?:открываем|открыт[аы]?)/i.test(text)
  // A closed list («…закрыты») without any open verb is not a live regime.
  if (/закрыт|не\s*работа/.test(text) && !hasOpenVerb) return null
  // «Открыты/открываем склоны №…» or weekly listing with the instructor slope.
  if (numbered.length && (hasOpenVerb || hasInstructor)) {
    const parts = hasInstructor ? [...numbered, 'инструкторский'] : numbered
    return `работают только ${joinRuLabels(parts)}`
  }
  return null
}

function rewritePastOpeningDetail(text, now, refIso) {
  // Present-tense site hero / weekly schedule listing (no dated «открываем»).
  if (!/открываем\s+склон/i.test(text)) {
    const live = igoraOnlySlopesDetail(text)
    if (live) return live
  }

  const eventYmd = parseEventYmd(text, refIso)
  const todayYmd = mskYmdFromIso(now.toISOString())
  if (!eventYmd || !todayYmd || eventYmd >= todayYmd) return text

  // Past dated «открываем склоны №4 и инструкторский» → live regime.
  const pastOpen = igoraOnlySlopesDetail(text)
  if (pastOpen) return pastOpen

  // Generic past dated open: strip leading date/time, keep the rest if useful.
  const stripped = text
    .replace(
      new RegExp(
        `^\\d{1,2}${ORDINAL_DAY_SUFFIX}\\s+${RU_MONTH_RE}(?:\\s+\\d{4})?(?:\\s+в\\s+\\d{1,2}[:.]\\d{2})?\\s*`,
        'i',
      ),
      '',
    )
    .replace(/^\d{1,2}\.\d{1,2}(?:\.\d{2,4})?(?:\s+в\s+\d{1,2}[:.]\d{2})?\s*/i, '')
    .trim()
  return stripped || text
}

/**
 * Short essence of a partial restriction from the source title/body.
 * Deterministic, no invention: first sentence with a slope/lift/restriction hint.
 * A past opening date (MSK) is dropped and rephrased to the live regime.
 * @param {string} title
 * @param {string | null | undefined} body
 * @param {Date} [now]
 * @param {string | null | undefined} [refIso] publication stamp for year inference
 * @returns {string | null}
 */
export function partialRestrictionDetail(title, body, now = new Date(), refIso) {
  const sentences = `${body ?? ''}`
    .replace(/<[^>]*>?/g, ' ')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const titleText = String(title || '').trim()
  const hinted = sentences.filter((s) => PARTIAL_DETAIL_HINT_RE.test(s))
  const picked =
    hinted.find((s) => PARTIAL_DETAIL_PREFER_RE.test(s)) ||
    hinted[0] ||
    (PARTIAL_DETAIL_HINT_RE.test(titleText) ? titleText : '')
  const raw = picked
  let text = raw
    .replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return null
  // Never store the generic card badge as «detail».
  if (/^частичное\s+ограничение\.?$/i.test(text)) return null
  const clock = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date()
  text = rewritePastOpeningDetail(text, clock, refIso)
  if (text.length <= PARTIAL_DETAIL_MAX) return text
  const cut = text.slice(0, PARTIAL_DETAIL_MAX)
  const at = cut.lastIndexOf(' ')
  const head = (at > 0 ? cut.slice(0, at) : cut).replace(/[\s,;:–—-]+$/, '')
  return `${head}…`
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
    const workshop = /мастер[- ]класс/.test(t) && !SKI_CONTEXT_RE.test(t)
    if (FESTIVAL_RE.test(t) || (HOLIDAY_RE.test(t) && !workshop)) restricted = true
    else if (COMPETITION_RE.test(t) && SKI_CONTEXT_RE.test(t)) restricted = true
  }
  // Catalog flags: open subset / mixed open+closed → partial.
  // Skip when until_season. Do not let OPENING_RE swallow subset «открываем трассу №…»
  // (PARTIAL_RE often misses «трассу»); still skip plain full-resort openings
  // («склоны открыты», «второй склон открыт») so they clear warnings without minting.
  const subsetFacilityOpen =
    /№\s*\d/.test(t) ||
    /открываем\s+трасс/.test(t) ||
    /открыт[аы]?\s+трасс[а-я]*\s*№/.test(t) ||
    /открываем\s+склон[а-я]*\s*№/.test(t) ||
    /открыт[аы]?\s+склон[а-я]*\s*№/.test(t) ||
    /только\s+(?:склон|трасс|работа)/.test(t)
  const trainingOnlyOpen =
    TRAINING_ONLY_OPEN_RE.test(t) && !/сезон\s+открыт|открытие\s+сезон|открываемс/i.test(t)
  const fullOpening = OPENING_RE.test(t) && !trainingOnlyOpen && !subsetFacilityOpen
  if (!closedUntilSeason && !restricted && !fullOpening) {
    const fac = inferResortFacilityStatus(resortId, `${item.title || ''} ${item.body || ''}`, {
      updatedAt: item.publishedAt || item.updatedAt || null,
    })
    if (fac && isPartialFacilityStatus(fac, getResortFacilities(resortId))) {
      restricted = true
    }
  }
  if (restricted) ids.push('restriction.partial')

  return [...new Set(ids)].filter(isKnownCardTagId)
}

/**
 * Slope/lift operating regime stays until superseded (MH-439 / MH-440).
 * Finite event-day notices (weather «завтра», festival, competition) stay calendar-dated.
 * @param {string} text already normalized
 * @param {string | null} eventYmd after open-ended clearing
 */
export function isStickySlopeRestriction(text, eventYmd) {
  if (OPEN_ENDED_SLOPE_REGIME_RE.test(text)) return true
  if (eventYmd) return false
  return PARTIAL_RE.test(text) || LIFT_CLOSED_RE.test(text)
}

/**
 * Infer facility flags for one important item (nonempty catalogs only).
 * @param {string} resortId
 * @param {{ title?: string, body?: string, publishedAt?: string, updatedAt?: string } | null | undefined} item
 * @returns {import('./facility-status.mjs').ResortFacilityStatus | null}
 */
function facilityStatusForItem(resortId, item) {
  if (!item) return null
  return inferResortFacilityStatus(resortId, `${item.title || ''} ${item.body || ''}`, {
    updatedAt: item.publishedAt || item.updatedAt || null,
  })
}

/**
 * Prefer catalog-flag detail when it describes a live regime; keep a future-dated
 * announce sentence from the source (prefs: future date may stay).
 * @param {string | null} textDetail
 * @param {string | null} facDetail
 * @param {string | null} eventYmd
 * @param {Date} now
 * @returns {string | null}
 */
function pickPartialDetail(textDetail, facDetail, eventYmd, now) {
  if (!facDetail) return textDetail
  if (!textDetail) return facDetail
  const todayYmd = mskYmdFromIso(now.toISOString())
  if (eventYmd && todayYmd && eventYmd > todayYmd) return textDetail
  return facDetail
}

/**
 * Build live tags for one resort.
 * @param {string} resortId
 * @param {object[]} items important.json items
 * @param {Date} [now]
 * @returns {object[]}
 */
/**
 * Yukki channel open signal (keep in sync with yukkiSeasonOpenMatch in important.mjs).
 * @param {string} text
 */
function yukkiChannelOpenClearsOffSeason(text) {
  const t = normalizeText(text)
  if (!t || /сезон\s+закрыт|закрыто\s+до\s+сезон/i.test(t)) return false
  if (
    /оснежен|снежн\w+\s+пушк|готовим\s+склон/i.test(t) &&
    !/сезон\s+открыт|открываем\s+сезон|склон[ыа]?\s+открыт|открываем\s+(?:\S+\s+){0,2}склон|открытие\s+(?:\S+\s+){0,2}склон/i.test(
      t,
    )
  ) {
    return false
  }
  return (
    /сезон\s+открыт/i.test(t) ||
    /открываем\s+(?:горнолыжн\S*\s+)?сезон/i.test(t) ||
    /открытие\s+(?:горнолыжн\S*\s+|зимн\S*\s+)?сезон/i.test(t) ||
    /стартует\s+(?:\S+\s+){0,2}сезон/i.test(t) ||
    /открываем\s+(?:\S+\s+){0,2}склон/i.test(t) ||
    /открытие\s+(?:\S+\s+){0,2}склон/i.test(t) ||
    /склон[ыа]?\s+открыт/i.test(t)
  )
}

/**
 * Drop managed off-season stickies when fresher channel news already signals open
 * (hourly/daily merge can briefly keep both before the next VK detect).
 * @param {string} resortId
 * @param {object[]} items
 */
function filterRelevantImportantItems(resortId, items) {
  const relevant = items.filter((item) => item && item.resortId === resortId)
  if (resortId === 'yukki') {
    const hasOpen = relevant.some((item) =>
      yukkiChannelOpenClearsOffSeason(`${item.title || ''} ${item.body || ''}`),
    )
    if (hasOpen) return relevant.filter((item) => item.id !== 'yukki-off-season')
  }
  return relevant
}

/**
 * @param {string} resortId
 * @param {object[]} items
 * @param {Date} [now]
 * @param {{ previousFacilities?: Record<string, { slopes?: Record<string, string>, lifts?: Record<string, string> }> }} [opts]
 */
export function buildResortTags(resortId, items, now = new Date(), opts = {}) {
  if (!resortId || !Array.isArray(items)) return []
  const nowMs = now.getTime()
  const relevant = filterRelevantImportantItems(resortId, items)
  // Both the live table and VK report areas, not numbered trails.
  // Keep independent dated events even when the lift status changes.
  const areaReport = resortId === 'puhtolova-gora' && (
    relevant.find(item => item.sourceUrl === PUHT_HOURS_URL) ||
    relevant.find(item => item.id?.startsWith('puhtolova-vk-') &&
      /работа(?:ет|ют):? основной склон.{0,100}остальные склоны откроются/i.test(itemText(item)))
  )

  // A dated opening post clears earlier «closed / warning» signals.
  let openedAt = 0
  for (const item of relevant) {
    if (!item.publishedAt) continue
    const t = itemText(item)
    if (!OPENING_RE.test(t)) continue
    // «открыт учебный склон» is partial ops, not «все склоны открыты».
    if (
      TRAINING_ONLY_OPEN_RE.test(t) &&
      !/сезон\s+(?:\S+\s+){0,2}открыт|открытие\s+сезон|открытие\s+центральн|открываем\s+(?:\S+\s+){0,3}сезон|открываемс/i.test(
        t,
      )
    ) {
      continue
    }
    if (POLL_RE.test(t)) continue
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
    // Open-ended «с N … будут работать» is a regime start, not an event end day.
    let eventYmd = parseEventYmd(text, item.publishedAt || item.updatedAt)
    if (eventYmd && OPEN_ENDED_SLOPE_REGIME_RE.test(text)) eventYmd = null
    const sourceTs = Date.parse(item.publishedAt || item.updatedAt || '') || 0

    for (const id of ids) {
      const meta = CARD_TAG_CATALOG[id]
      const dated = Boolean(meta.eventDated && eventYmd)
      if (areaReport && !dated && item !== areaReport && sourceTs <= Date.parse(areaReport.publishedAt)) continue
      const facStatus =
        id === 'restriction.partial' && item !== areaReport ? facilityStatusForItem(resortId, item) : null
      const facPartial =
        Boolean(facStatus) &&
        isPartialFacilityStatus(facStatus, getResortFacilities(resortId))
      const sticky =
        id === 'restriction.partial' &&
        (isStickySlopeRestriction(text, eventYmd) || ((facPartial || item === areaReport) && !dated))
      // Sticky still needs publishedAt (AGENTS: undated warnings are skipped;
      // only dated restriction.partial may emit without a publication day).
      if (sticky && !publishedYmd) continue
      const baseYmd = sticky
        ? STICKY_PARTIAL_EXPIRES_YMD
        : dated
          ? eventYmd
          : publishedYmd
      if (!baseYmd) continue

      const expiresAt = endOfMskDay(baseYmd)
      if (!expiresAt || Date.parse(expiresAt) <= nowMs) continue

      // A dated event notice keeps its own date; warnings and closures are
      // superseded by a later opening post. Sticky slope partials are undated
      // for supersede purposes (cleared by a later opening).
      const supersedable =
        meta.kind === 'closure' || (meta.kind === 'warning' && !dated)
      if (supersedable && openedAt > sourceTs) continue

      const facDetail = facPartial
        ? facilityStatusDetail(facStatus, getResortFacilities(resortId))
        : null
      const textDetail =
        id === 'restriction.partial'
          ? partialRestrictionDetail(
              item.title || '',
              item.body,
              now,
              item.publishedAt || item.updatedAt,
            )
          : null
      let detail = null
      if (id === 'restriction.partial') {
        detail = pickPartialDetail(textDetail, facDetail, eventYmd, now)
        if (item === areaReport) {
          detail = item.sourceUrl === PUHT_HOURS_URL ? item.body : 'Работает основной склон. Остальные склоны пока не открыты.'
        }
      }

      /** @type {Record<string, unknown>} */
      const facilitiesPayload = {}
      if (facStatus?.slopes && Object.keys(facStatus.slopes).length) {
        facilitiesPayload.slopes = facStatus.slopes
      }
      if (facStatus?.lifts && Object.keys(facStatus.lifts).length) {
        facilitiesPayload.lifts = facStatus.lifts
      }

      candidates.push({
        sourceTs,
        facStatus,
        tag: {
          id,
          kind: meta.kind,
          label: meta.label,
          severity: meta.severity,
          sourceItemIds: item.id ? [item.id] : [],
          ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
          ...(dated && !sticky ? { eventDate: eventYmd } : {}),
          ...(detail ? { detail } : {}),
          ...(Object.keys(facilitiesPayload).length
            ? { facilities: facilitiesPayload }
            : {}),
          expiresAt,
        },
      })
    }
  }

  /** @type {Map<string, { tag: object, sourceTs: number }>} */
  const newest = new Map()
  for (const candidate of candidates) {
    const prev = newest.get(candidate.tag.id)
    if (!prev) {
      newest.set(candidate.tag.id, candidate)
      continue
    }
    // Evergreen site hangers refresh publishedAt on every scrape; dated TG/VK
    // ops posts are the primary signal when both map to restriction.partial.
    if (candidate.tag.id === 'restriction.partial') {
      const prevId = prev.tag.sourceItemIds?.[0] || ''
      const nextId = candidate.tag.sourceItemIds?.[0] || ''
      // A current guest notice explicitly lists the open Okhta trails.
      // Do not attribute that list to a holiday promotion in a social feed.
      if (nextId === 'okhta-slopes-partial' && candidate.facStatus?.slopes && candidate.sourceTs >= prev.sourceTs) {
        newest.set(candidate.tag.id, candidate)
        continue
      }
      if (prevId === 'okhta-slopes-partial' && prev.facStatus?.slopes && prev.sourceTs >= candidate.sourceTs) continue
      const prevChannel = /-(?:tg|vk)-\d/.test(prevId)
      const nextChannel = /-(?:tg|vk)-\d/.test(nextId)
      const prevEvergreen = /(?:lifts|slopes)-partial$/.test(prevId)
      const nextEvergreen = /(?:lifts|slopes)-partial$/.test(nextId)
      if (nextChannel && prevEvergreen) {
        newest.set(candidate.tag.id, candidate)
        continue
      }
      if (nextEvergreen && prevChannel) continue
    }
    if (candidate.sourceTs >= prev.sourceTs) newest.set(candidate.tag.id, candidate)
  }

  let tags = [...newest.values()].map((c) => c.tag)
  // «Закрыто до сезона» is the dominant state — it drops the partial warning.
  if (tags.some((tag) => tag.id === 'closure.until_season')) {
    tags = tags.filter((tag) => tag.id === 'closure.until_season')
  } else if (!areaReport && hasFacilityCatalog(resortId)) {
    const hadNewsPartial = tags.some((t) => t.id === 'restriction.partial')
    const prevBlock = opts.previousFacilities?.[resortId]
    const publishedRelevant = relevant.filter((item) => mskYmdFromIso(item.publishedAt))
    const pack = mergeFacilityStatusFromImportantItems(resortId, publishedRelevant)
    const openingSupersedesFac =
      openedAt > 0 && pack?.newestTs != null && openedAt > pack.newestTs
    if (!openingSupersedesFac) {
      const status = mergeFacilityStatusWithPrevious(
        resortId,
        pack?.status ?? null,
        {
          slopes: pack?.replaceSlopes ? undefined : prevBlock?.slopes,
          lifts: pack?.replaceLifts ? undefined : prevBlock?.lifts,
        },
      )
      const catalog = getResortFacilities(resortId)
      if (status && isPartialFacilityStatus(status, catalog)) {
        const hasClosedEntity =
          Object.values(status.slopes || {}).some((s) => s === 'closed') ||
          Object.values(status.lifts || {}).some((s) => s === 'closed')
        const canEmitNew =
          Boolean(pack?.sourceItemIds?.length) || Boolean(prevBlock)
        const openingOnlySubset =
          openedAt > 0 && !hadNewsPartial && !hasClosedEntity && !prevBlock
        if (!openingOnlySubset) {
          const detail = facilityStatusDetail(status, catalog)
          const meta = CARD_TAG_CATALOG['restriction.partial']
          /** @type {{ slopes?: Record<string, string>, lifts?: Record<string, string> }} */
          const facilitiesPayload = {}
          if (status.slopes && Object.keys(status.slopes).length) {
            facilitiesPayload.slopes = { ...status.slopes }
          }
          if (status.lifts && Object.keys(status.lifts).length) {
            facilitiesPayload.lifts = { ...status.lifts }
          }
          const stickyPatch = {
            expiresAt: endOfMskDay(STICKY_PARTIAL_EXPIRES_YMD),
            ...(detail ? { detail } : {}),
            ...(Object.keys(facilitiesPayload).length ? { facilities: facilitiesPayload } : {}),
          }
          const existingPartial = tags.find((t) => t.id === 'restriction.partial')
          if (existingPartial) {
            Object.assign(existingPartial, stickyPatch)
          } else if (canEmitNew) {
            tags.push({
              id: 'restriction.partial',
              kind: meta.kind,
              label: meta.label,
              severity: meta.severity,
              sourceItemIds: pack?.sourceItemIds?.length ? pack.sourceItemIds : [],
              ...(pack?.sourceUrl ? { sourceUrl: pack.sourceUrl } : {}),
              ...stickyPatch,
            })
          }
        }
      }
    }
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
 *   previousFacilities?: Record<string, { slopes?: Record<string, string>, lifts?: Record<string, string> }>,
 * }} [input]
 */
/**
 * @param {object | null | undefined} tag
 */
function isStickyPartialTag(tag) {
  return (
    tag?.id === 'restriction.partial' &&
    tag.expiresAt === endOfMskDay(STICKY_PARTIAL_EXPIRES_YMD)
  )
}

/**
 * Fail-soft: keep sticky slope/lift partials when a rebuild would drop them but
 * their source «Важное» items are still present (hourly gap / classifier TTL).
 * @param {ReturnType<typeof buildCardTagsDocument>} doc
 * @param {ReturnType<typeof buildCardTagsDocument> | null | undefined} prevDoc
 * @param {object[]} important
 * @param {Date} [now]
 */
export function mergeStickyPartialsFromPreviousDocument(doc, prevDoc, important, now = new Date()) {
  if (!prevDoc?.resorts || !doc?.resorts) return doc
  const items = Array.isArray(important) ? important : []
  const resorts = { ...doc.resorts }
  /** @type {Record<string, object>} */
  const facilities = doc.facilities ? { ...doc.facilities } : {}
  let changed = false

  for (const [resortId, prevTags] of Object.entries(prevDoc.resorts)) {
    const prevPartial = prevTags.find(isStickyPartialTag)
    if (!prevPartial) continue
    if (resorts[resortId]?.some((t) => t.id === 'restriction.partial')) continue

    const fresh = buildResortTags(resortId, items, now)
    if (fresh.some((t) => t.id === 'closure.until_season')) continue
    if (fresh.some((t) => t.id === 'restriction.partial')) {
      resorts[resortId] = fresh
      const partial = fresh.find((t) => t.id === 'restriction.partial' && t.facilities)
      if (partial?.facilities) {
        facilities[resortId] = {
          resortId,
          ...partial.facilities,
          updatedAt: now.toISOString(),
        }
      }
      changed = true
      continue
    }

    if (resortId === 'puhtolova-gora' && items.some(item => item.sourceUrl === PUHT_HOURS_URL)) continue
    const sourceIds = prevPartial.sourceItemIds || []
    const sourceStillListed = sourceIds.some((id) => items.some((item) => item.id === id))
    if (!sourceStillListed) continue

    resorts[resortId] = [
      ...(resorts[resortId] || []).filter((t) => t.id !== 'restriction.partial'),
      prevPartial,
    ].slice(0, CARD_TAGS_MAX_PER_RESORT)
    if (prevDoc.facilities?.[resortId]) {
      facilities[resortId] = {
        ...prevDoc.facilities[resortId],
        updatedAt: now.toISOString(),
      }
    }
    changed = true
  }

  if (!changed) return doc
  return {
    ...doc,
    resorts,
    ...(Object.keys(facilities).length ? { facilities } : {}),
  }
}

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
  /** @type {Record<string, object>} */
  const facilities = {}
  for (const resort of activeResorts) {
    const tags = buildResortTags(resort.id, items, now, {
      previousFacilities: input.previousFacilities,
    })
    if (tags.length) resorts[resort.id] = tags
    const partial = tags.find((t) => t.id === 'restriction.partial' && t.facilities)
    if (partial?.facilities) {
      facilities[resort.id] = {
        resortId: resort.id,
        ...partial.facilities,
        updatedAt: now.toISOString(),
      }
    }
  }

  return {
    updatedAt: now.toISOString(),
    mode: 'rules',
    resorts,
    ...(Object.keys(facilities).length ? { facilities } : {}),
  }
}
