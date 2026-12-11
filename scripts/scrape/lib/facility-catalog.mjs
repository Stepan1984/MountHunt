/**
 * Static catalog of named lifts and slopes per resort.
 *
 * Why named entities (not a bitmap): resorts announce facilities by label
 * («склон №4», «инструкторский», «учебный») — stable `id` + `label` stays
 * readable and survives adding/removing trails without bit-index churn.
 *
 * Static catalog (what exists) is separate from runtime status
 * (open/closed/unknown). This module does not scrape or wire UI.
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

/** Closed vocabulary for future scrape flags (no wiring yet). */
export const FACILITY_STATUS_VALUES = Object.freeze(['open', 'closed', 'unknown'])

/** @typedef {'open' | 'closed' | 'unknown'} FacilityStatus */

/**
 * Optional runtime layer shape for future scrapers.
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
  'okhta-park': entry(
    [],
    [
      entity('slope-1', 'Первый склон'),
      entity('slope-2', 'Второй склон'),
    ],
  ),
  igora: entry(
    [entity('chair-4', '4-кресельный подъёмник')],
    [
      entity('slope-4', 'Склон №4'),
      entity('instructor', 'Инструкторский'),
    ],
  ),
  'tuutari-park': entry(
    [
      entity('lift-1', 'Подъёмник №1'),
      entity('lift-2', 'Подъёмник №2'),
      entity('lift-3', 'Подъёмник №3'),
      entity('lift-4', 'Подъёмник №4'),
    ],
    [
      entity('training', 'Учебный склон'),
      entity('central', 'Центральный склон'),
    ],
  ),
  'krasnoe-ozero': entry(
    [
      entity('magic-carpet-6', 'Ленточный подъёмник №6'),
      entity('chair-1', 'Кресельный подъёмник №1'),
      entity('tow-2', 'Бугельный подъёмник №2'),
      entity('chair-10', 'Кресельный подъёмник №10'),
      entity('hotel-roof', 'Подъёмник с крыши гостиницы'),
    ],
    [
      entity('trail-4', 'Трасса №4'),
      entity('trail-10-training', 'Трасса №10 (учебная)'),
      entity('trail-2-cross', 'Трасса 2 — кросс'),
    ],
  ),
  'progression-spot': empty(),
  'zolotaya-dolina': empty(),
  snezhny: empty(),
  'severny-sklon': empty(),
  'puhtolova-gora': entry(
    [
      entity('main', 'Подъёмники основные склоны'),
      entity('training', 'Подъёмник учебный склон'),
      entity('tubing', 'Подъёмник для ватрушек'),
    ],
    [
      entity('main', 'Основные склоны'),
      entity('training', 'Учебный склон'),
    ],
  ),
  yukki: empty(),
  'lazurnye-ozera': entry([], [entity('training', 'Учебный склон')]),
  'drop-park': entry(
    [],
    [
      entity('kids', 'Детский склон'),
      entity('freeride', 'Фрирайд'),
      entity('jump-line', 'Трамплинная линия'),
    ],
  ),
  'jib-palace': entry(
    [],
    [
      entity('pro', 'Линия PRO'),
      entity('training', 'Учебная линия'),
    ],
  ),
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
