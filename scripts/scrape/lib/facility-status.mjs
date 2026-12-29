/**
 * Runtime open/closed flags for FACILITY_CATALOG entities from news/site copy.
 *
 * Used by card-tags to emit restriction.partial + durable detail when a known
 * open subset (or mixed open/closed set) is attested. Empty catalogs skip.
 * Does not extend CARD_TAG_CATALOG.
 */

import { FACILITY_STATUS_VALUES, getResortFacilities } from './facility-catalog.mjs'

/**
 * @typedef {'open' | 'closed' | 'unknown'} FacilityStatus
 * @typedef {{
 *   resortId: string,
 *   lifts?: Record<string, FacilityStatus>,
 *   slopes?: Record<string, FacilityStatus>,
 *   updatedAt?: string | null,
 * }} ResortFacilityStatus
 * @typedef {{
 *   resortId: string,
 *   lifts: { id: string, label: string }[],
 *   slopes: { id: string, label: string }[],
 * }} ResortFacilityCatalog
 */

/**
 * Text → catalog id aliases (rollout: nonempty catalogs with live partials).
 * Patterns match already-normalized text (ё→е, lower case).
 * @type {Readonly<Record<string, { lifts?: Record<string, RegExp[]>, slopes?: Record<string, RegExp[]> }>>}
 */
const FACILITY_ALIASES = Object.freeze({
  igora: Object.freeze({
    lifts: Object.freeze({
      'chair-4': [/4-х?\s*кресельн/, /4-кресельн/],
      'chair-2': [/2-х?\s*кресельн/, /2-кресельн/],
      'tow-mop': [/бугель-?швабр/, /швабр/],
      'tow-platter': [/бугель-?тарелк/, /тарелк/],
      carpet: [/ленточн[а-я]*\s+подъемник/],
      tubing: [/тюбинг[а-я]*\s+подъемник/, /подъемник[а-я]*\s+тюбинг/],
    }),
    slopes: Object.freeze({
      'slope-1': [/инструкторск/],
      'slope-1a': [/детск[а-я]*\s+склон/],
      'slope-1b': [/учебн[а-я]*\s+склон/],
      'slope-2': [/склон[а-я]*\s*№?\s*2\b/, /второ[йгому]*\s+склон/, /трасс[а-я]*\s*2\b/],
      'slope-3': [/склон[а-я]*\s*№?\s*3\b/, /трасс[а-я]*\s*3\b/],
      'slope-4': [/склон[а-я]*\s*№\s*4\b/, /склон\s*№\s*4\b/, /трасс[а-я]*\s*4\b/],
      'slope-5': [/склон[а-я]*\s*№?\s*5\b/, /трасс[а-я]*\s*5\b/],
      'slope-6': [/склон[а-я]*\s*№?\s*6\b/, /трасс[а-я]*\s*6\b/],
      'slope-7': [/склон[а-я]*\s*№?\s*7\b/, /трасс[а-я]*\s*7\b/],
      'slope-8': [/тюбинг|трасс[а-я]*\s*для\s+тюбинг|склон[а-я]*\s*№?\s*8\b/],
    }),
  }),
  'tuutari-park': Object.freeze({
    lifts: Object.freeze({
      'tow-1': [/подъемник[а-я]*\s*№\s*1\b/, /бугельн[а-я]*\s+подъемник[а-я]*\s*№\s*1\b/],
      'tow-2': [/подъемник[а-я]*\s*№\s*2\b/, /бугельн[а-я]*\s+подъемник[а-я]*\s*№\s*2\b/],
      'tow-3': [/подъемник[а-я]*\s*№\s*3\b/, /бугельн[а-я]*\s+подъемник[а-я]*\s*№\s*3\b/],
      'tow-4': [/подъемник[а-я]*\s*№\s*4\b/, /бугельн[а-я]*\s+подъемник[а-я]*\s*№\s*4\b/],
      'tow-5': [/подъемник[а-я]*\s*№\s*5\b/, /бугельн[а-я]*\s+подъемник[а-я]*\s*№\s*5\b/],
      'tow-training': [/бугельн[а-я]*\s+учебн/, /учебн[а-я]*\s+бугель/],
      carpet: [/ленточн[а-я]*\s+подъемник/],
    }),
    slopes: Object.freeze({
      'trail-1': [/трасс[а-я]*\s*№\s*1\b/],
      'trail-2': [/трасс[а-я]*\s*№\s*2\b/],
      'trail-3': [/трасс[а-я]*\s*№\s*3\b/],
      'trail-4': [/трасс[а-я]*\s*№\s*4\b/],
      'trail-5': [/трасс[а-я]*\s*№\s*5\b/],
      'trail-6': [/трасс[а-я]*\s*№\s*6\b/],
      'trail-7': [/трасс[а-я]*\s*№\s*7\b/],
      xc: [/лыжн[а-я]*\s+трасс/],
      training: [/учебн[а-я]*\s+склон/, /[«"]учебн[а-я]*[»"]/],
      plushes: [/склон[а-я]*\s+для\s+плюшек/, /плюшк/],
    }),
  }),
  'okhta-park': Object.freeze({
    // Lifts on the map legend are typed only (no stable public numbers) —
    // match solely when news names a distinguishable zone; prefer slopes.
    lifts: Object.freeze({
      'lift-tubing': [/подъемник[а-я]*\s+ватруш|ватрушечн[а-я]*\s+подъемник/],
    }),
    slopes: Object.freeze({
      'trail-1': [/перв[а-я]*\s+склон/, /трасс[а-я]*\s*№?\s*1\b(?![аa.])/, /первы[йи]\s+и\s+второ/],
      'trail-1a': [/трасс[а-я]*\s*№?\s*1а\b/, /трасс[а-я]*\s*№?\s*1a\b/],
      'trail-2': [/втор[а-я]*\s+склон/, /трасс[а-я]*\s*№?\s*2\b(?![аa.])/, /первы[йи]\s+и\s+второ/],
      'trail-2a': [/трасс[а-я]*\s*№?\s*2а\b/, /трасс[а-я]*\s*№?\s*2a\b/],
      'trail-3': [/трасс[а-я]*\s*№?\s*3\b/, /треть[а-я]*\s+склон/],
      'trail-4': [/трасс[а-я]*\s*№?\s*4\b(?!\.\d|[аa])/],
      'trail-4-1': [/трасс[а-я]*\s*№?\s*4\.1\b/],
      'trail-4a': [/трасс[а-я]*\s*№?\s*4а\b/, /трасс[а-я]*\s*№?\s*4a\b/],
      'trail-5': [/трасс[а-я]*\s*№?\s*5\b/],
      'trail-6': [/трасс[а-я]*\s*№?\s*6\b(?![аa])/],
      'trail-6a': [/трасс[а-я]*\s*№?\s*6а\b/, /трасс[а-я]*\s*№?\s*6a\b/],
      'trail-7': [/трасс[а-я]*\s*№?\s*7\b/],
      'trail-8': [/трасс[а-я]*\s*№?\s*8\b/],
    }),
  }),
  'krasnoe-ozero': Object.freeze({
    lifts: Object.freeze({
      'chair-1': [/кресельн[а-я]*.{0,20}№\s*1\b/, /канатн[а-я]*\s+дорог[а-я]*\s*№?\s*1\b/],
      'tow-2': [/бугельн[а-я]*.{0,20}№\s*2\b/, /канатн[а-я]*\s+дорог[а-я]*\s*№?\s*2\b/],
      'tow-3': [/бугельн[а-я]*.{0,20}№\s*3\b/],
      'tow-4': [/бугельн[а-я]*.{0,20}№\s*4\b/],
      'baby-5': [/б[эе]би-?лифт[а-я]*\s*№?\s*5\b/],
      // TG daily often omits «подъёмник»: «Ленточный №6 (учебный склон)».
      'magic-carpet-6': [
        /ленточн[а-я]*\s+подъемник[а-я]*\s*№?\s*6\b/,
        /ленточн[а-я]*\s*№\s*6\b/,
      ],
      'tow-7': [/бугельн[а-я]*.{0,20}№\s*7\b/],
      'tow-8': [/бугельн[а-я]*.{0,20}№\s*8\b/],
      'baby-9': [/б[эе]би-?лифт[а-я]*\s*№?\s*9\b/, /лисенок/],
      'chair-10': [/парнокресельн/, /кресельн[а-я]*.{0,20}№\s*10\b/, /канатн[а-я]*\s+дорог[а-я]*\s*№?\s*10\b/],
    }),
    slopes: Object.freeze({
      'trail-1': [/трасс[а-я]*\s*№\s*1\b/, /кулуар\s*\(?№\s*1\b/, /кулуар.{0,20}начинающ|для\s+начинающ[а-я]*.{0,20}кулуар/],
      'trail-2': [/трасс[а-я]*\s*№\s*2\b/, /ски-?кросс|сноуборд-?кросс/],
      'trail-3': [/трасс[а-я]*\s*№\s*3\b/, /слоуп-?стайл\s+для\s+начинающ/],
      'trail-4': [/трасс[а-я]*\s*№\s*4\b/, /основн[а-я]*\s+склон/],
      'trail-5': [/трасс[а-я]*\s*№\s*5\b/, /слаломн[а-я]*\s+тренировочн/],
      'trail-6': [/слалом\s*№\s*6\b/, /трасс[а-я]*\s*№\s*6\b/],
      'trail-7': [/трасс[а-я]*\s*№\s*7\b/, /могул/],
      'trail-8': [/слалом\s*№\s*8\b/, /трасс[а-я]*\s*№\s*8\b/],
      'trail-9': [/трасс[а-я]*\s*№\s*9\b/, /биг-?эйр/],
      // TG daily: «🟢 Учебная (№10)» — not «учебная трасса» / bare «учебный склон».
      'trail-10': [/трасс[а-я]*\s*№\s*10\b/, /учебн[а-я]*\s+трасс/, /учебн[а-я]*\s*\(?№\s*10\b/],
      'trail-11': [/трасс[а-я]*\s*№\s*11\b/, /новы[йго]\s+кулуар/],
      'trail-12': [/трасс[а-я]*\s*№\s*12\b/, /лесна[яю]/],
      'trail-13': [/трасс[а-я]*\s*№\s*13\b/, /спортивн[а-я]*.{0,20}слалом/],
      'trail-14': [/трасс[а-я]*\s*№\s*14\b/, /карвинг/],
      'trail-15': [/трасс[а-я]*\s*№\s*15\b/, /слоуп-?стайл(?!\s+для\s+начинающ)/],
      'trail-16': [/трасс[а-я]*\s*№\s*16\b/, /кросс\s+для\s+начинающ/],
      'trail-17': [/трасс[а-я]*\s*№\s*17\b/, /мини-?могул/],
      'trail-20': [/трасс[а-я]*\s*№\s*20\b/, /бегов[а-я]*\s+лыж/],
      'trail-21': [/трасс[а-я]*\s*№\s*21\b/, /ватруш/],
    }),
  }),
  'puhtolova-gora': Object.freeze({
    lifts: Object.freeze({
      'tow-main': [/бугельн[а-я]*.{0,30}основн/, /подъемник[а-я]*.{0,20}основн/],
      'tow-west': [/бугельн[а-я]*.{0,30}западн/, /подъемник[а-я]*.{0,20}западн/],
      'tow-training': [/бугельн[а-я]*.{0,30}учебн/, /подъемник[а-я]*\s+учебн/],
    }),
    slopes: Object.freeze({
      'trail-1': [/трасс[а-я]*\s*№?\s*1\b/, /основн[а-я]*\s+склон/],
      'trail-2': [/трасс[а-я]*\s*№?\s*2\b/],
      'trail-3': [/трасс[а-я]*\s*№?\s*3\b/, /западн[а-я]*\s+склон/],
      'trail-4': [/трасс[а-я]*\s*№?\s*4\b/],
      training: [/учебн[а-я]*\s+склон/],
    }),
  }),
  'lazurnye-ozera': Object.freeze({
    lifts: Object.freeze({
      'tow-kids': [/учебн[а-я]*\s+подъемник/, /подъемник[а-я]*.{0,20}детск/],
      'tow-main': [/бугельн[а-я]*.{0,20}основн/, /бугельн[а-я]*\s+подъемник/],
    }),
    slopes: Object.freeze({
      kids: [/детск[а-я]*\s+склон/],
      main: [/основн[а-я]*\s+склон/],
      snowpark: [/сноупарк/],
    }),
  }),
  'zolotaya-dolina': Object.freeze({
    lifts: Object.freeze({
      'tow-2': [/подъемник[а-я]*\s*№\s*2\b/, /бугельн[а-я]*.{0,30}№\s*2\b/],
      'tow-5': [/бугельн[а-я]*.{0,40}склон[а-я]*\s*№?\s*5\b/, /склон[а-я]*\s*№?\s*5\b.{0,40}бугельн/],
      'tow-training': [/бесплатн[а-я]*\s+подъемник/, /подъемник[а-я]*.{0,30}учебн/, /ленточн[а-я]*\s+подъемник/],
    }),
    slopes: Object.freeze({
      'slope-1': [/склон[а-я]*\s*№?\s*1\b/, /1\s+и\s+2\s+склон/],
      'slope-2': [/склон[а-я]*\s*№?\s*2\b/, /1\s+и\s+2\s+склон/],
      'slope-3': [/склон[а-я]*\s*№?\s*3\b/, /сноупарк/, /сноуборд\s*парк/],
      'slope-4': [/склон[а-я]*\s*№?\s*4\b/, /четверт[а-я]*\s+склон/, /4м?\s+склон/],
      'slope-5': [/склон[а-я]*\s*№?\s*5\b/],
      training: [/учебн[а-я]*\s+(?:склон|трасс)/],
    }),
  }),
  yukki: Object.freeze({
    lifts: Object.freeze({
      'mkd-1': [/мкд-?\s*1\b/],
      'mkd-2': [/мкд-?\s*2\b/],
      'bbkd-skado': [/ббкд|скадо/],
      'bkd-leitner': [/бкд\s*лайтнер|лайтнер|leitner/],
    }),
    slopes: Object.freeze({
      'trail-1': [/трасс[а-я]*\s*№?\s*1\b/, /начальн[а-я]*\s+трасс/],
      'trail-2': [/трасс[а-я]*\s*№?\s*2\b/, /тюбинг/],
      'trail-3': [/трасс[а-я]*\s*№?\s*3\b/, /сноупарк/],
      'trail-4': [
        /трасс[а-я]*\s*№?\s*4\b/,
        /ски-?\s*и\s*борд-?кросс|борд-?кросс|скикросс|ски-?кросс/,
      ],
      'trail-5': [/трасс[а-я]*\s*№?\s*5\b/],
      'trail-6': [/трасс[а-я]*\s*№?\s*6\b/],
      'trail-7': [/трасс[а-я]*\s*№?\s*7\b/],
    }),
  }),
  snezhny: Object.freeze({
    lifts: Object.freeze({
      'tow-training': [/бесплатн[а-я]*\s+подъемник/, /подъемник[а-я]*.{0,30}учебн/],
      'tow-main': [/двойн[а-я]*\s+подъемник/, /подъемник[а-я]*.{0,30}основн/],
    }),
    slopes: Object.freeze({
      training: [/учебн[а-я]*\s+склон/, /[«"]учебн[а-я]*[»"]/],
      main: [/основн[а-я]*\s+склон/, /[«"]основн[а-я]*[»"]/],
      'funpark-crocodile': [/фан-?парк|[«"]крокодил[»"]|крокодил/],
      sport: [/спортивн[а-я]*\s+склон/, /[«"]спортивн[а-я]*[»"]/],
      edelweiss: [/эдельвейс/],
      trajectory: [/траектори/],
      molniya: [/молни[яю]/],
    }),
  }),
})

const OPEN_CUE_RE =
  /открываем|открыт[аы]?|открывается|запускаем|работа(?:ет|ют)|будут\s+работать|для\s+вас\s+открыт/
const CLOSED_CUE_RE =
  /закрыт|не\s+работа|требуется\s+чуть\s+больше|нужно\s+чуть\s+больше|по\s+мере\s+наполняемост|будут\s+включаться/
/** Listing without an explicit open verb (Igora weekly schedule). */
const LISTING_OPEN_RE =
  /инструкторск[а-я]*\s+склон[а-я]*.{0,40}склон\s*№\s*\d|склон\s*№\s*\d.{0,40}инструкторск|склон[а-я]*\s+и\s+подъемник/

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
 * @param {string} resortId
 * @returns {boolean}
 */
export function hasFacilityCatalog(resortId) {
  const cat = getResortFacilities(resortId)
  return cat.lifts.length + cat.slopes.length > 0
}

/**
 * @param {string} kind
 * @param {string} id
 * @param {string} text
 * @param {Record<string, RegExp[]> | undefined} aliases
 * @returns {boolean}
 */
function mentionsEntity(kind, id, text, aliases) {
  const patterns = aliases?.[id]
  if (patterns) {
    for (const re of patterns) {
      if (re.test(text)) return true
    }
  }
  return false
}

/**
 * Local window around a match for open/closed cues.
 * @param {string} text
 * @param {RegExp} re
 * @returns {{ open: boolean, closed: boolean, matched: boolean }}
 */
function cueAround(text, re) {
  const m = text.match(re)
  if (!m || m.index == null) return { open: false, closed: false, matched: false }
  const start = Math.max(0, m.index - 48)
  const end = Math.min(text.length, m.index + m[0].length + 64)
  const window = text.slice(start, end)
  return {
    matched: true,
    open: OPEN_CUE_RE.test(window) || LISTING_OPEN_RE.test(text),
    closed: CLOSED_CUE_RE.test(window),
  }
}

/**
 * Prefer closed when both cues fire in the same window («для открытия X требуется»).
 * @param {{ open: boolean, closed: boolean, matched: boolean }} cue
 * @param {string} text
 * @param {RegExp} entityRe
 * @returns {FacilityStatus | null}
 */
function statusFromCue(cue, text, entityRe) {
  if (!cue.matched) return null
  // «Для открытия центрального склона требуется…» → closed, not open.
  if (
    /для\s+открытия.{0,40}/.test(text) &&
    entityRe.test(text.match(/для\s+открытия.{0,60}/)?.[0] || '')
  ) {
    return 'closed'
  }
  if (cue.closed && !cue.open) return 'closed'
  if (cue.closed && cue.open) {
    // Demand-based «будут включаться» near lift № — not open yet.
    // Require the entity match itself to look like a numbered lift (not training slope).
    if (/по\s+мере\s+наполняемост|будут\s+включаться/.test(text)) {
      const m = text.match(entityRe)
      if (m && m.index != null && /подъемник|№\s*\d/.test(m[0])) {
        const around = text.slice(Math.max(0, m.index - 20), m.index + m[0].length + 40)
        if (/по\s+мере\s+наполняемост|будут\s+включаться/.test(around)) return 'closed'
      }
    }
    // Local «склон №4 закрыт» wins over a distant «открыт» in the same window.
    // Only the immediate tail after the entity — do not reach a later facility's closed cue.
    const m = text.match(entityRe)
    if (m && m.index != null) {
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 24)
      if (/^[\s.,:;!?—-]*(?:пока\s+)?(?:закрыт|не\s+работа)/.test(after)) return 'closed'
    }
  }
  if (cue.open) return 'open'
  if (cue.closed) return 'closed'
  // Bare listing (Igora weekly): mentioned entities count as open.
  if (LISTING_OPEN_RE.test(text)) return 'open'
  return 'unknown'
}

/**
 * Igora numbered-slope list segments, parsed token by token (no mega-regex):
 * «склоны № 2, 4, 5» (bare comma continuations after the first №),
 * «склоны№2, №4» (glued №), «склон № 2 и склон № 4» (separate segments).
 * A continuation stops at a hyphenated lift («4-кресельный»), a date range
 * («1-3 января») or a day-of-month («31 декабря») — those numbers are not
 * slopes. Segments right after a closed cue are skipped.
 * @param {string} text
 * @returns {string[]} catalog slope ids, in listed order
 */
export function igoraListedSlopeIds(text) {
  const t = String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return []
  const valid = new Set(getResortFacilities('igora').slopes.map((s) => s.id))
  /** @type {string[]} */
  const ids = []
  const push = (/** @type {string} */ n) => {
    const id = `slope-${n}`
    if (valid.has(id) && !ids.includes(id)) ids.push(id)
  }
  const startRe = /склон[а-я]*\s*№\s*/g
  let m
  while ((m = startRe.exec(t)) !== null) {
    const prefix = t.slice(Math.max(0, m.index - 64), m.index)
    const closedAt = Math.max(prefix.lastIndexOf('закрыт'), prefix.lastIndexOf('не работ'))
    if (closedAt >= 0 && !/открыв|открыт/.test(prefix.slice(closedAt))) continue

    let cursor = m.index + m[0].length
    const first = /^\d+/.exec(t.slice(cursor))
    if (!first || !valid.has(`slope-${first[0]}`)) continue
    push(first[0])
    cursor += first[0].length

    // Continuations: «, 4» / «, №4» / «и 4» / «и №4» — each candidate number
    // must not itself be a lift («4-кресельный») or a date («1-3», «31 декабря»).
    for (;;) {
      const sep = /^\s*,\s*(?:№\s*)?/.exec(t.slice(cursor)) ||
        /^\s+и\s+(?:№\s*)?/.exec(t.slice(cursor))
      if (!sep) break
      const at = cursor + sep[0].length
      const num = /^\d+/.exec(t.slice(at))
      if (!num) break
      const after = t.slice(at + num[0].length)
      if (/^-[а-я]/.test(after) || /^-\d/.test(after)) break
      if (/^\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?![а-я])/.test(after)) break
      if (!valid.has(`slope-${num[0]}`)) break
      push(num[0])
      cursor = at + num[0].length
    }
    startRe.lastIndex = Math.max(startRe.lastIndex, cursor)
  }
  return ids
}

// «Сегодня открыты 1, 2, 3 и 5 склоны» in the trails service widget.
export function okhtaOpenTrailIds(text) {
  const match = String(text || '').match(/(?:^|[.!?]\s*|частичная работа склонов\s+)сегодня\s+открыт[ыа]?\s+((?:№\s*)?\d+(?:\s*(?:,|и)\s*(?:№\s*)?\d+)*)\s+склон(?:ы|а)?(?:[.!]|$)/i)
  if (!match) return []
  const ids = match[1].match(/\d+/g).map(n => 'trail-' + n)
  const { slopes } = getResortFacilities('okhta-park')
  return ids.every(id => slopes.some(row => row.id === id)) ? ids : []
}

/**
 * @param {string} resortId
 * @param {string} text
 * @param {{ updatedAt?: string | null }} [opts]
 * @returns {ResortFacilityStatus | null}
 */
export function inferResortFacilityStatus(resortId, text, opts = {}) {
  if (!resortId || !hasFacilityCatalog(resortId)) return null
  const catalog = getResortFacilities(resortId)
  const aliases = FACILITY_ALIASES[resortId]
  if (!aliases) return null

  const t = normalizeText(text)
  if (!t) return null

  /** @type {Record<string, FacilityStatus>} */
  const lifts = {}
  /** @type {Record<string, FacilityStatus>} */
  const slopes = {}

  for (const entity of catalog.lifts) {
    const patterns = aliases.lifts?.[entity.id]
    if (!patterns?.length) continue
    let best = null
    for (const re of patterns) {
      if (!re.test(t)) continue
      const cue = cueAround(t, re)
      const st = statusFromCue(cue, t, re)
      if (st && st !== 'unknown') {
        best = st
        break
      }
      if (st === 'unknown' && !best) best = 'unknown'
      if (cue.matched && !best) {
        // Mentioned in an open-list context without a local verb.
        if (OPEN_CUE_RE.test(t) || LISTING_OPEN_RE.test(t)) best = 'open'
        else best = 'unknown'
      }
    }
    if (best) lifts[entity.id] = best
  }

  for (const entity of catalog.slopes) {
    const patterns = aliases.slopes?.[entity.id]
    if (!patterns?.length) continue
    let best = null
    for (const re of patterns) {
      if (!re.test(t)) continue
      const cue = cueAround(t, re)
      const st = statusFromCue(cue, t, re)
      if (st && st !== 'unknown') {
        best = st
        break
      }
      if (st === 'unknown' && !best) best = 'unknown'
      if (cue.matched && !best) {
        if (OPEN_CUE_RE.test(t) || LISTING_OPEN_RE.test(t)) best = 'open'
        else best = 'unknown'
      }
    }
    if (best) slopes[entity.id] = best
  }

  // Igora «открываем склоны №4 и инструкторский» / weekly listing /
  // «открыты склоны №2, №4 и инструкторский» (comma list — №N after the first
  // has no local «склон» token for per-entity aliases).
  // Do not overwrite a local closed cue (e.g. инструкторский open + №4 закрыт).
  if (
    resortId === 'igora' &&
    /открываем|открыт[аы]?|инструкторск[а-я]*\s+склон|склоны\s+и\s+подъемники/.test(t)
  ) {
    // Numbered list segments incl. bare continuations («склоны № 2, 4, 5»,
    // «склоны№2, №4») — per-entity aliases need a local склон/№ per number.
    // (The former verb-anchored openList regex added nothing beyond this.)
    for (const id of igoraListedSlopeIds(t)) {
      if (slopes[id] !== 'closed') slopes[id] = 'open'
    }
    if (mentionsEntity('slopes', 'slope-4', t, aliases.slopes) && slopes['slope-4'] !== 'closed') {
      slopes['slope-4'] = 'open'
    }
    if (mentionsEntity('slopes', 'slope-1', t, aliases.slopes) && slopes['slope-1'] !== 'closed') {
      slopes['slope-1'] = 'open'
    }
    if (
      mentionsEntity('lifts', 'chair-4', t, aliases.lifts) &&
      /4-/.test(t) &&
      lifts['chair-4'] !== 'closed'
    ) {
      lifts['chair-4'] = 'open'
    }
  }

  if (resortId === 'okhta-park') {
    for (const id of okhtaOpenTrailIds(t)) slopes[id] = 'open'
  }

  // Okhta news: «будут работать первый и второй склоны» → trail-1/trail-2 open.
  // Skip when the pair is closed / not working.
  if (resortId === 'okhta-park' && /первы[йи]\s+и\s+второ/.test(t)) {
    const pairClosed =
      /первы[йи]\s+и\s+второ[а-я]*\s+склон[а-я]*.{0,30}(?:закрыт|не\s+работа)/.test(t) ||
      /(?:закрыт|не\s+работа).{0,40}первы[йи]\s+и\s+второ/.test(t)
    if (!pairClosed) {
      if (slopes['trail-1'] !== 'closed') slopes['trail-1'] = 'open'
      if (slopes['trail-2'] !== 'closed') slopes['trail-2'] = 'open'
    }
  }

  // Tuutari: lifts №1/№2 inside «открыты центральные (подъёмники №1 и №2)» → open;
  // №3/№4 near «по мере наполняемости» → closed. Legend has no «центральный» entity.
  if (resortId === 'zolotaya-dolina') {
    const openList = t.match(/открыты\s+склон[а-я]*\s*[:—-]?\s*([^.]+)/)
    if (openList) {
      const list = openList[1]
      for (const m of list.matchAll(/\b(\d+)\b/g)) {
        const id = `slope-${m[1]}`
        if (catalog.slopes.some((s) => s.id === id) && slopes[id] !== 'closed') {
          slopes[id] = 'open'
        }
      }
      if (/учебн/i.test(list) && slopes.training !== 'closed') {
        slopes.training = 'open'
      }
    }
    // The widget lists lift IDs, independent of the list of open slopes.
    const liftWidget = t.match(/работают подъемники:\s*(\d+(?:\s*,\s*\d+)*)\s*(?:\.|$)/)
    if (liftWidget) {
      for (const number of liftWidget[1].split(/\s*,\s*/)) {
        const id = 'tow-' + number
        if (catalog.lifts.some(lift => lift.id === id)) lifts[id] = 'open'
      }
    }
  }

  if (resortId === 'tuutari-park') {
    if (
      /открыт[аы]?(?!ия).{0,80}подъемник[а-я]*\s*№\s*1/.test(t) ||
      /подъемник[а-я]*\s*№\s*1\s*и\s*№\s*2/.test(t) ||
      /открыт[аы]?(?!ия)\s+центральн/.test(t)
    ) {
      if (lifts['tow-1'] !== 'closed') lifts['tow-1'] = 'open'
      if (lifts['tow-2'] !== 'closed') lifts['tow-2'] = 'open'
    }
    if (
      /подъемник[а-я]*\s*№\s*3.{0,40}№\s*4/.test(t) &&
      /по\s+мере\s+наполняемост|будут\s+включаться/.test(t)
    ) {
      lifts['tow-3'] = 'closed'
      lifts['tow-4'] = 'closed'
    }
    // «открыты … „Учебный“ склон» / «открыт учебный склон» — not «для открытия учебного».
    // May overwrite a false closed from a distant «будут включаться» window.
    if (
      /открыт[аы]?(?!ия).{0,100}учебн/.test(t) &&
      !/для\s+открытия.{0,40}учебн/.test(t)
    ) {
      slopes.training = 'open'
    }
    // Legend: central zone trails №1–2 are served by подъёмники №1–2 (no «центральный» entity).
    const centralSlopesOpen =
      /открыт[аы]?(?!ия).{0,48}центральн[а-я]*\s+склон/.test(t) &&
      !/для\s+открытия.{0,48}центральн/.test(t)
    if (centralSlopesOpen || (lifts['tow-1'] === 'open' && lifts['tow-2'] === 'open')) {
      if (slopes['trail-1'] !== 'closed') slopes['trail-1'] = 'open'
      if (slopes['trail-2'] !== 'closed') slopes['trail-2'] = 'open'
    }
    if (centralSlopesOpen && lifts['tow-training'] !== 'closed') {
      lifts['tow-training'] = 'open'
    }
  }

  // Krasnoe daily TG: «Трассы: 🟢 Учебная (№10) …» / «Подъёмники: … №2 … №6»
  // — listing without open verbs. Site grafik: «№6: 11:00–19:45» / «№1: Закрыто»
  // (local colon status; do not let a later line's «Закрыто» paint earlier lifts).
  if (resortId === 'krasnoe-ozero') {
    const dailyListing =
      /трассы\s*:/.test(t) || (/подъемники\s*:/.test(t) && /№\s*\d/.test(t))
    if (dailyListing) {
      for (const id of Object.keys(slopes)) {
        if (slopes[id] !== 'closed') slopes[id] = 'open'
      }
      for (const id of Object.keys(lifts)) {
        if (lifts[id] !== 'closed') lifts[id] = 'open'
      }
    }
    /** @param {RegExp[]} patterns */
    const applyGrafikColonStatus = (patterns, bucket, id) => {
      if (!patterns?.length) return
      for (const re of patterns) {
        const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`
        const globalRe = new RegExp(re.source, flags)
        let m
        while ((m = globalRe.exec(t)) !== null) {
          const after = t.slice(m.index + m[0].length, m.index + m[0].length + 28)
          if (/^[\s:.\-–—]*закрыт/.test(after)) {
            bucket[id] = 'closed'
            return
          }
          // Local «№N: 11:00» wins over a later line's «Закрыто» in the cue window.
          if (/^[\s:.\-–—]*\d{1,2}:\d{2}/.test(after)) {
            bucket[id] = 'open'
            return
          }
        }
      }
    }
    for (const entity of catalog.lifts) {
      applyGrafikColonStatus(aliases.lifts?.[entity.id], lifts, entity.id)
    }
    for (const entity of catalog.slopes) {
      applyGrafikColonStatus(aliases.slopes?.[entity.id], slopes, entity.id)
    }
  }

  if (!Object.keys(lifts).length && !Object.keys(slopes).length) return null

  /** @type {ResortFacilityStatus} */
  const status = { resortId }
  if (Object.keys(lifts).length) status.lifts = lifts
  if (Object.keys(slopes).length) status.slopes = slopes
  if (opts.updatedAt != null) status.updatedAt = opts.updatedAt
  return status
}

/**
 * Newest item wins per catalog entity (offline merge over important.json).
 * @param {string} resortId
 * @param {object[]} items
 * @returns {{
 *   status: ResortFacilityStatus,
 *   sourceItemIds: string[],
 *   sourceUrl?: string,
 *   newestTs: number,
 *   replaceLifts?: boolean,
 *   replaceSlopes?: boolean,
 * } | null}
 */
export function mergeFacilityStatusFromImportantItems(resortId, items) {
  if (!hasFacilityCatalog(resortId) || !Array.isArray(items)) return null
  const relevant = items.filter(
    (item) => item && item.resortId === resortId && item.publishedAt,
  )
  if (!relevant.length) return null

  /** @type {Record<string, { st: FacilityStatus, ts: number, itemId?: string, sourceUrl?: string }>} */
  let liftState = {}
  let replaceLifts = false
  let slopeState = {}
  let replaceSlopes = false

  const sorted = [...relevant].sort(
    (a, b) =>
      (Date.parse(a.publishedAt || a.updatedAt || '') || 0) -
      (Date.parse(b.publishedAt || b.updatedAt || '') || 0),
  )

  for (const item of sorted) {
    const snap = inferResortFacilityStatus(
      resortId,
      `${item.title || ''} ${item.body || ''}`,
      { updatedAt: item.publishedAt || item.updatedAt || null },
    )
    if (!snap) continue
    if (item.id === 'okhta-slopes-partial' && okhtaOpenTrailIds(item.body).length) {
      slopeState = {}
      replaceSlopes = true
    }
    // Igora publishes the full weekly slope inventory under this heading.
    // Replace previously reported facilities, then apply any newer updates.
    // Schedule evidence is weekday shorthand («Пн–Пт») OR explicit dated
    // ranges («28-30 декабря», «1-3 января») — a dated week is still the
    // full inventory, so stale slopes/lifts must not survive it (unlike a
    // single-slope news mention, which never reaches this branch).
    // Replacement is tied to the parsed weekly slope list itself: an
    // arbitrary date/number elsewhere in the body must not clear the
    // inventory when no «склон №…» segment was actually listed.
    const igoraWeeklySchedule =
      /пн\s*[-–—]\s*пт/i.test(item.body || '') ||
      /\d{1,2}(?:\s*[-–—]\s*\d{1,2})?\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i.test(
        item.body || '',
      )
    if (resortId === 'igora' && /режим работы курорта/i.test(item.title) &&
        /склоны и подъ[её]мники/i.test(item.body) &&
        igoraListedSlopeIds(item.body || '').length > 0 &&
        igoraWeeklySchedule && Object.values(snap.slopes ?? {}).includes('open')) {
      slopeState = {}
      replaceSlopes = true
      if (Object.values(snap.lifts ?? {}).includes('open')) {
        liftState = {}
        replaceLifts = true
      }
    }
    // A numeric list from the official widget supersedes older lift reports
    // and previousFacilities. A single lift mentioned in news does not.
    if (item.id === 'zoldol-slopes-partial' && Object.values(snap.lifts ?? {}).includes('open')) {
      liftState = {}
      replaceLifts = true
    }
    // Krasnoe TG daily is a complete same-day inventory only when both
    // «Трассы:» and «Подъёмники:» sections are present. A short news item
    // («Трассы: открыт основной склон») updates one entity without wiping the
    // rest; a full inventory still supersedes earlier days / previousFacilities.
    if (resortId === 'krasnoe-ozero') {
      const raw = `${item.title || ''} ${item.body || ''}`.toLowerCase().replace(/ё/g, 'е')
      const fullDaily = /трассы\s*:/.test(raw) && /подъемники\s*:/.test(raw)
      if (fullDaily && Object.values(snap.slopes ?? {}).includes('open')) {
        slopeState = {}
        replaceSlopes = true
      }
      if (fullDaily && Object.values(snap.lifts ?? {}).includes('open')) {
        liftState = {}
        replaceLifts = true
      }
    }
    const ts = Date.parse(item.publishedAt || item.updatedAt || '') || 0
    for (const [id, st] of Object.entries(snap.lifts || {})) {
      if (!st || st === 'unknown') continue
      liftState[id] = { st, ts, itemId: item.id, sourceUrl: item.sourceUrl }
    }
    for (const [id, st] of Object.entries(snap.slopes || {})) {
      if (!st || st === 'unknown') continue
      slopeState[id] = { st, ts, itemId: item.id, sourceUrl: item.sourceUrl }
    }
  }

  const lifts = {}
  const slopes = {}
  /** @type {string[]} */
  const sourceItemIds = []
  let newestTs = 0
  let sourceUrl
  for (const state of [liftState, slopeState]) {
    for (const row of Object.values(state)) {
      if (row.itemId) sourceItemIds.push(row.itemId)
      if (row.ts >= newestTs) {
        newestTs = row.ts
        sourceUrl = row.sourceUrl
      }
    }
  }
  for (const [id, row] of Object.entries(liftState)) lifts[id] = row.st
  for (const [id, row] of Object.entries(slopeState)) slopes[id] = row.st

  if (!Object.keys(lifts).length && !Object.keys(slopes).length) return null

  /** @type {ResortFacilityStatus} */
  const status = { resortId }
  if (Object.keys(lifts).length) status.lifts = lifts
  if (Object.keys(slopes).length) status.slopes = slopes
  return {
    status,
    sourceItemIds: [...new Set(sourceItemIds)],
    ...(replaceLifts ? { replaceLifts } : {}),
    ...(replaceSlopes ? { replaceSlopes } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
    newestTs,
  }
}

/**
 * Overlay fresh important-derived flags onto the previous facility block (hourly).
 * @param {string} resortId
 * @param {ResortFacilityStatus | null | undefined} fromImportant
 * @param {{ slopes?: Record<string, string>, lifts?: Record<string, string> } | null | undefined} prevBlock
 * @returns {ResortFacilityStatus | null}
 */
export function mergeFacilityStatusWithPrevious(resortId, fromImportant, prevBlock) {
  const catalog = getResortFacilities(resortId)
  /** @type {Record<string, FacilityStatus>} */
  const lifts = {}
  /** @type {Record<string, FacilityStatus>} */
  const slopes = {}
  let any = false

  for (const e of catalog.lifts || []) {
    const from = fromImportant?.lifts?.[e.id]
    const prev = prevBlock?.lifts?.[e.id]
    const st =
      from && from !== 'unknown'
        ? from
        : prev && prev !== 'unknown'
          ? /** @type {FacilityStatus} */ (prev)
          : null
    if (st) {
      lifts[e.id] = st
      any = true
    }
  }
  for (const e of catalog.slopes || []) {
    const from = fromImportant?.slopes?.[e.id]
    const prev = prevBlock?.slopes?.[e.id]
    const st =
      from && from !== 'unknown'
        ? from
        : prev && prev !== 'unknown'
          ? /** @type {FacilityStatus} */ (prev)
          : null
    if (st) {
      slopes[e.id] = st
      any = true
    }
  }
  if (!any) return null
  return {
    resortId,
    ...(Object.keys(lifts).length ? { lifts } : {}),
    ...(Object.keys(slopes).length ? { slopes } : {}),
  }
}

/**
 * Partial when at least one open and (at least one closed, or not every catalog
 * entity is open). All-open / all-closed / empty → false.
 *
 * When the whole (small) catalog is open, callers may still emit partial via
 * PARTIAL_RE («явный partial-текст»); flags alone stay non-partial.
 * @param {ResortFacilityStatus | null | undefined} status
 * @param {ResortFacilityCatalog} catalog
 * @returns {boolean}
 */
export function isPartialFacilityStatus(status, catalog) {
  if (!status || !catalog) return false
  const entities = [...(catalog.lifts || []), ...(catalog.slopes || [])]
  if (!entities.length) return false

  /** @type {FacilityStatus[]} */
  const known = []
  for (const e of catalog.lifts || []) {
    const st = status.lifts?.[e.id]
    if (st && FACILITY_STATUS_VALUES.includes(st) && st !== 'unknown') known.push(st)
  }
  for (const e of catalog.slopes || []) {
    const st = status.slopes?.[e.id]
    if (st && FACILITY_STATUS_VALUES.includes(st) && st !== 'unknown') known.push(st)
  }
  if (!known.length) return false

  const opens = known.filter((s) => s === 'open').length
  const closeds = known.filter((s) => s === 'closed').length
  if (opens === 0) return false
  if (closeds >= 1) return true

  // Not every catalog entity is open (subset with ≥1 open).
  let openCount = 0
  for (const e of catalog.lifts || []) {
    if (status.lifts?.[e.id] === 'open') openCount += 1
  }
  for (const e of catalog.slopes || []) {
    if (status.slopes?.[e.id] === 'open') openCount += 1
  }
  return openCount > 0 && openCount < entities.length
}

/**
 * @param {string[]} labels
 * @returns {string}
 */
function joinRu(labels) {
  if (labels.length <= 1) return labels[0] || ''
  if (labels.length === 2) return `${labels[0]} и ${labels[1]}`
  return `${labels.slice(0, -1).join(', ')} и ${labels[labels.length - 1]}`
}

/**
 * Present-tense essence from open/closed flags (no past calendar date).
 * @param {ResortFacilityStatus | null | undefined} status
 * @param {ResortFacilityCatalog} catalog
 * @returns {string | null}
 */
export function facilityStatusDetail(status, catalog) {
  if (!status || !catalog) return null
  if (!isPartialFacilityStatus(status, catalog)) return null

  const openSlopeLabels = []
  const closedSlopeLabels = []
  for (const e of catalog.slopes || []) {
    const st = status.slopes?.[e.id]
    if (st === 'open') openSlopeLabels.push(e.label)
    else if (st === 'closed') closedSlopeLabels.push(e.label)
  }
  const openLiftLabels = []
  const closedLiftLabels = []
  for (const e of catalog.lifts || []) {
    const st = status.lifts?.[e.id]
    if (st === 'open') openLiftLabels.push(e.label)
    else if (st === 'closed') closedLiftLabels.push(e.label)
  }

  /** @param {string} l */
  const shortLift = (l) => {
    const n = l.match(/№\s*(\d+)/)
    if (n) return `подъёмник №${n[1]}`
    // Catalog may omit «№» («Ленточный подъёмник 6»).
    if (/ленточн/i.test(l)) {
      const carpetN = l.match(/(\d+)/)
      return carpetN ? `ленточный подъёмник №${carpetN[1]}` : 'ленточный подъёмник'
    }
    if (/учебн/i.test(l)) return 'учебный подъёмник'
    return l.toLowerCase()
  }

  if (openSlopeLabels.length) {
    const only = openSlopeLabels.map((l) => {
      // Prefer short Igora-style «склон №4» / bare «инструкторский».
      if (/инструкторск/i.test(l)) return 'инструкторский'
      if (/^горнолыжн[а-я]*\s+трасс[а-я]*\s*(\d+)/i.test(l)) {
        return `склон №${l.match(/(\d+)/)[1]}`
      }
      if (/^склон\s*№/i.test(l)) return l.toLowerCase()
      if (/^трасс[а-я]*\s*\d/i.test(l)) return l.toLowerCase()
      if (/учебн/i.test(l)) return l.toLowerCase()
      if (/детск/i.test(l)) return l.toLowerCase()
      if (/центральн/i.test(l)) return l.toLowerCase()
      if (/тюбинг/i.test(l)) return l.toLowerCase()
      return l.toLowerCase()
    })
    // Igora prefs order: numbered slope then instructor when both open.
    only.sort((a, b) => {
      const na = a.match(/№\s*(\d+)/)
      const nb = b.match(/№\s*(\d+)/)
      if (na && /инструкторск/.test(b)) return -1
      if (nb && /инструкторск/.test(a)) return 1
      if (na && nb) return Number(na[1]) - Number(nb[1])
      return a.localeCompare(b, 'ru')
    })
    // Slope-open + demand-closed lifts (Tuutari №3/№4): slope-only text would
    // hide the lift regime. Pure open lifts alongside slopes (Igora chair) stay
    // slope-focused — the closed list is the signal that lifts matter here.
    // Krasnoe daily lists both trails and lifts as the open subset.
    if (closedLiftLabels.length) {
      const openBits = openLiftLabels.length
        ? joinRu([...only, ...openLiftLabels.map(shortLift)])
        : joinRu(only)
      return `работают только ${openBits}; закрыты ${joinRu(closedLiftLabels.map(shortLift))}`
    }
    if (
      openLiftLabels.length &&
      (status.resortId === 'krasnoe-ozero' || status.resortId === 'zolotaya-dolina')
    ) {
      return `работают только ${joinRu([...only, ...openLiftLabels.map(shortLift)])}`
    }
    return `работают только ${joinRu(only)}`
  }

  if (closedLiftLabels.length && openLiftLabels.length) {
    return `закрыты ${joinRu(closedLiftLabels.map(shortLift))}`
  }
  if (closedSlopeLabels.length && !openSlopeLabels.length) {
    return `закрыты ${joinRu(closedSlopeLabels.map((l) => l.toLowerCase()))}`
  }
  if (openLiftLabels.length) {
    return `работают только ${joinRu(openLiftLabels.map(shortLift))}`
  }
  return null
}
