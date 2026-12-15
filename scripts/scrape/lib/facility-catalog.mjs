/**
 * Static catalog of named lifts and slopes per resort.
 *
 * Why named entities (not a bitmap): resorts announce facilities by label
 * («склон №4», «инструкторский», «учебный») — stable `id` + `label` stays
 * readable and survives adding/removing trails without bit-index churn.
 *
 * Static catalog (what exists) is separate from runtime status
 * (open/closed/unknown in facility-status.mjs → card-tags). No UI catalog.
 *
 * Source of truth: FACILITY_CATALOG below (repo code, not hourly scrape JSON).
 */

/** @typedef {{ id: string, label: string }} FacilityEntity */

/**
 * @typedef {{
 *   resortId: string,
 *   lifts: FacilityEntity[],
 *   slopes: FacilityEntity[],
 * }} ResortFacilityCatalog
 */

/** Closed vocabulary for scrape facility flags. */
export const FACILITY_STATUS_VALUES = Object.freeze(['open', 'closed', 'unknown'])

/** @typedef {'open' | 'closed' | 'unknown'} FacilityStatus */

/**
 * Optional runtime layer shape (filled by facility-status / card-tags).
 * Keys are facility entity ids from the static catalog.
 *
 * @typedef {{
 *   resortId: string,
 *   lifts?: Record<string, FacilityStatus>,
 *   slopes?: Record<string, FacilityStatus>,
 *   updatedAt?: string | null,
 * }} ResortFacilityStatus
 */

const ID_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

/**
 * @param {string} id
 * @param {string} label
 * @returns {FacilityEntity}
 */
function entity(id, label) {
  return Object.freeze({ id, label })
}

/**
 * @param {FacilityEntity[]} lifts
 * @param {FacilityEntity[]} slopes
 */
function entry(lifts = [], slopes = []) {
  return Object.freeze({
    lifts: Object.freeze(lifts.map((e) => entity(e.id, e.label))),
    slopes: Object.freeze(slopes.map((e) => entity(e.id, e.label))),
  })
}

const empty = () => entry([], [])

/**
 * Attested names only (fixtures, hours CSV, news copy, resort notes).
 * Unknown resorts keep empty arrays — do not invent trails.
 *
 * @type {Readonly<Record<string, { lifts: FacilityEntity[], slopes: FacilityEntity[] }>>}
 */
export const FACILITY_CATALOG = Object.freeze({
  // Source map: media/okhta-trail-map.jpg (ohtapark.ru «Карта горнолыжных трасс»).
  // Slopes = full «Протяжённость трасс» table. Lifts = typed, under-counted
  // (legend has types only; disambiguators only for clearly separate zones).
  'okhta-park': entry(
    [
      entity('lift-chair-23', 'Кресельный подъёмник (склоны 2–3)'),
      entity('lift-chair-4', 'Кресельный подъёмник (склоны 4–5)'),
      entity('lift-tow-3', 'Бугельный подъёмник (склон 3)'),
      entity('lift-tow-8', 'Бугельный подъёмник (склон 8)'),
      entity('lift-carpet-kids', 'Ленточный подъёмник (склоны 1/1а)'),
      entity('lift-carpet-school', 'Ленточный подъёмник (спортшкола)'),
      entity('lift-tubing', 'Подъёмник ватрушек'),
    ],
    [
      entity('trail-1', 'Трасса 1'),
      entity('trail-1a', 'Трасса 1а'),
      entity('trail-2', 'Трасса 2'),
      entity('trail-2a', 'Трасса 2а'),
      entity('trail-3', 'Трасса 3'),
      entity('trail-4', 'Трасса 4'),
      entity('trail-4-1', 'Трасса 4.1'),
      entity('trail-4a', 'Трасса 4а'),
      entity('trail-5', 'Трасса 5'),
      entity('trail-6', 'Трасса 6 (спортшкола)'),
      entity('trail-6a', 'Трасса 6а (спортшкола)'),
      entity('trail-7', 'Трасса 7 (ватрушки)'),
      entity('trail-8', 'Трасса 8'),
    ],
  ),
  igora: entry(
    [
      entity('chair-4', '4-х кресельный подъёмник'),
      entity('chair-2', '2-х кресельный подъёмник'),
      entity('tow-mop', 'Бугель-швабра'),
      entity('tow-platter', 'Бугель-тарелка'),
      entity('carpet', 'Ленточный подъёмник'),
      entity('tubing', 'Тюбинговый подъёмник'),
    ],
    [
      entity('slope-1', 'Инструкторский склон'),
      entity('slope-1a', 'Детский склон'),
      entity('slope-1b', 'Учебный склон'),
      entity('slope-2', 'Горнолыжная трасса 2'),
      entity('slope-3', 'Горнолыжная трасса 3'),
      entity('slope-4', 'Горнолыжная трасса 4'),
      entity('slope-5', 'Горнолыжная трасса 5'),
      entity('slope-6', 'Горнолыжная трасса 6'),
      entity('slope-7', 'Горнолыжная трасса 7'),
      entity('slope-8', 'Трасса для тюбинга'),
    ],
  ),
  // Legend: media/tuutari-legend/{trails,lifts}.jpg — amenities (туалет/касса/…) omitted.
  'tuutari-park': entry(
    [
      entity('tow-1', 'Бугельный подъёмник №1'),
      entity('tow-2', 'Бугельный подъёмник №2'),
      entity('tow-3', 'Бугельный подъёмник №3'),
      entity('tow-4', 'Бугельный подъёмник №4'),
      entity('tow-5', 'Бугельный подъёмник №5'),
      entity('tow-training', 'Бугельный учебный'),
      entity('carpet', 'Ленточный подъёмник'),
    ],
    [
      entity('trail-1', 'Трасса №1'),
      entity('trail-2', 'Трасса №2'),
      entity('trail-3', 'Трасса №3'),
      entity('trail-4', 'Трасса №4'),
      entity('trail-5', 'Трасса №5'),
      entity('trail-6', 'Трасса №6'),
      entity('trail-7', 'Трасса №7'),
      entity('xc', 'Лыжная трасса'),
      entity('training', 'Учебный склон'),
      entity('plushes', 'Склон для плюшек'),
    ],
  ),
  // Source: intermap.krasnoeozero.ru — see internal/krasnoe-intermap-facilities.md.
  // Numbered map keys krug1–10 / trassa1–17,20,21. Amenities skipped. No baby-11 / hotel-roof.
  'krasnoe-ozero': entry(
    [
      entity('chair-1', 'Кресельная канатная дорога №1'),
      entity('tow-2', 'Бугельная канатная дорога №2'),
      entity('tow-3', 'Бугельный подъёмник №3'),
      entity('tow-4', 'Бугельный подъёмник №4'),
      entity('baby-5', 'Бэби-лифт №5'),
      entity('magic-carpet-6', 'Ленточный подъёмник 6'),
      entity('tow-7', 'Бугельная канатная дорога №7'),
      entity('tow-8', 'Бугельная канатная дорога №8'),
      entity('baby-9', 'Бэби-лифт №9 (Лисёнок)'),
      entity('chair-10', 'Парнокресельная канатная дорога №10'),
    ],
    [
      entity('trail-1', 'Трасса №1 — Кулуар (для начинающих)'),
      entity('trail-2', 'Трасса №2 — ски/сноуборд-кросс'),
      entity('trail-3', 'Трасса №3 — слоуп-стайл для начинающих'),
      entity('trail-4', 'Трасса №4 — основной склон'),
      entity('trail-5', 'Трасса №5 — слаломная тренировочная'),
      entity('trail-6', 'Слалом №6'),
      entity('trail-7', 'Трасса №7 — могул'),
      entity('trail-8', 'Слалом №8'),
      entity('trail-9', 'Трасса №9 — биг-эйр'),
      entity('trail-10', 'Трасса №10 — учебная'),
      entity('trail-11', 'Трасса №11 — Новый кулуар'),
      entity('trail-12', 'Трасса №12 — Лесная'),
      entity('trail-13', 'Трасса №13 — спортивная / слалом'),
      entity('trail-14', 'Трасса №14 — карвинг'),
      entity('trail-15', 'Трасса №15 — слоуп-стайл'),
      entity('trail-16', 'Трасса №16 — кросс для начинающих'),
      entity('trail-17', 'Трасса №17 — мини-могул'),
      entity('trail-20', 'Трасса №20 — беговые лыжи'),
      entity('trail-21', 'Трасса №21 — ватрушки'),
    ],
  ),
  'progression-spot': empty(),
  // Source: zoldol.ru/zdmap → dash.zoldol.ru Mapplic map092025 (level «Золотая долина»).
  // Slopes: labeled sklon1–5 + uchebny. Lifts: tow-5 + tow-training on map; tow-2 from
  // dash working widget («работают подъёмники: 2» with slopes 2 + учебный).
  // Site identity is Золотая долина (not snezhny). Amenities / summer parks skipped.
  'zolotaya-dolina': entry(
    [
      entity('tow-2', 'Бугельный подъёмник №2'),
      entity('tow-5', 'Бугельный подъёмник (склон 5)'),
      entity('tow-training', 'Бесплатный подъёмник учебного склона'),
    ],
    [
      entity('slope-1', 'Склон 1'),
      entity('slope-2', 'Склон 2'),
      entity('slope-3', 'Склон 3'),
      entity('slope-4', 'Склон 4'),
      entity('slope-5', 'Склон 5'),
      entity('training', 'Учебный склон'),
    ],
  ),
  // Source: https://snegny.ru/склоны/ — named slope headings only.
  // Lifts: typed under-count (бесплатный / двойной); no numbered lift names.
  snezhny: entry(
    [
      entity('tow-training', 'Бесплатный подъёмник учебного склона'),
      entity('tow-main', 'Двойной подъёмник основного склона'),
    ],
    [
      entity('training', '«Учебный» склон'),
      entity('main', '«Основной» склон'),
      entity('funpark-crocodile', 'Фан-парк «Крокодил»'),
      entity('sport', '«Спортивный» склон'),
      entity('edelweiss', '«Эдельвейс»'),
      entity('trajectory', '«Траектория»'),
      entity('molniya', '«Молния»'),
    ],
  ),
  'severny-sklon': empty(),
  // Trails attested with lengths; lifts under-counted (no individual № on source).
  'puhtolova-gora': entry(
    [
      entity('tow-main', 'Бугельные подъёмники (основной склон)'),
      entity('tow-west', 'Бугельные подъёмники (западный склон)'),
      entity('tow-training', 'Бугельный подъёмник учебного склона'),
    ],
    [
      entity('trail-1', 'Трасса 1 (основной склон)'),
      entity('trail-2', 'Трасса 2 (основной склон)'),
      entity('trail-3', 'Трасса 3 (западный склон)'),
      entity('trail-4', 'Трасса 4 (западный склон)'),
      entity('training', 'Учебный склон'),
    ],
  ),
  // Source: VK skyukki trail scheme (internal/yukki-trail-scheme.md).
  // Slopes trail-1…7 (2 тюбинг, 3 сноупарк, 4 ски/борд-кросс). Lifts from legend.
  // Buildings 1–5 skipped.
  yukki: entry(
    [
      entity('mkd-1', 'МКД-1'),
      entity('mkd-2', 'МКД-2'),
      entity('bbkd-skado', 'ББКД Скадо'),
      entity('bkd-leitner', 'БКД Лайтнер'),
    ],
    [
      entity('trail-1', 'Трасса 1 (начальный)'),
      entity('trail-2', 'Трасса 2 (тюбинг)'),
      entity('trail-3', 'Трасса 3 (сноупарк)'),
      entity('trail-4', 'Трасса 4 (ски- и борд-кросс)'),
      entity('trail-5', 'Трасса 5'),
      entity('trail-6', 'Трасса 6'),
      entity('trail-7', 'Трасса 7'),
    ],
  ),
  'lazurnye-ozera': entry(
    [
      entity('tow-kids', 'Учебный подъёмник (детский)'),
      entity('tow-main', 'Бугельный подъёмник (основной)'),
    ],
    [
      entity('kids', 'Детский склон'),
      entity('main', 'Основной склон'),
      entity('snowpark', 'Сноупарк'),
    ],
  ),
  // Brush/jib spots — no alpine lifts/slopes catalog (intentionally empty).
  'drop-park': empty(),
  'jib-palace': empty(),
  'putilovo-park': empty(),
  orekhovo: empty(),
  andreevsky: empty(),
  impuls: empty(),
  poligon: empty(),
  semeika: empty(),
  'u-tramplina': empty(),
  'voronya-gora': empty(),
  'pulkovo-slope': empty(),
  mozhaiskaya: empty(),
  krestovsky: empty(),
  'orlinaya-gora': empty(),
})

/**
 * @returns {string[]}
 */
export function listCatalogResortIds() {
  return Object.keys(FACILITY_CATALOG)
}

/**
 * @param {string} resortId
 * @returns {ResortFacilityCatalog}
 */
export function getResortFacilities(resortId) {
  const row = FACILITY_CATALOG[resortId]
  if (!row) {
    return { resortId, lifts: [], slopes: [] }
  }
  return {
    resortId,
    lifts: [...row.lifts],
    slopes: [...row.slopes],
  }
}

/**
 * @param {FacilityEntity[]} list
 * @param {string} where
 */
function assertUniqueEntities(list, where) {
  const seen = new Set()
  for (const e of list) {
    if (!e || typeof e.id !== 'string' || typeof e.label !== 'string') {
      throw new Error(`${where}: entity must have string id and label`)
    }
    if (!e.id || !e.label.trim()) {
      throw new Error(`${where}: empty id or label`)
    }
    if (!ID_RE.test(e.id)) {
      throw new Error(`${where}: bad id format «${e.id}»`)
    }
    if (seen.has(e.id)) {
      throw new Error(`${where}: duplicate id «${e.id}»`)
    }
    seen.add(e.id)
  }
}

/**
 * Validate catalog integrity. Throws on schema errors.
 * @param {Readonly<Record<string, { lifts: FacilityEntity[], slopes: FacilityEntity[] }>>} [catalog]
 */
export function validateFacilityCatalog(catalog = FACILITY_CATALOG) {
  for (const [resortId, row] of Object.entries(catalog)) {
    if (!row || !Array.isArray(row.lifts) || !Array.isArray(row.slopes)) {
      throw new Error(`${resortId}: lifts/slopes arrays required`)
    }
    assertUniqueEntities(row.lifts, `${resortId}.lifts`)
    assertUniqueEntities(row.slopes, `${resortId}.slopes`)
  }
}
