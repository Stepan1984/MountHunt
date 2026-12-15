import { stripUrlsFromText } from './links'
import {
  collectSlopeSignals,
  resolveSlopesStatus,
  resortOpeningDayNote as resortOpeningDayNoteFromTags,
  type SlopesLabel,
} from './card-tags'
import { filterImportantFeedItems } from './important-feed'
import type {
  CardTagsDocument,
  HoursSnapshot,
  ImportantItem,
  Meta,
  PriceSnapshot,
  Resort,
  SiteData,
} from '../types'

const base = import.meta.env.BASE_URL

async function loadJson<T>(path: string): Promise<T> {
  const res = await fetch(`${base}${path.replace(/^\//, '')}`)
  if (!res.ok) {
    throw new Error(`Не удалось загрузить ${path}: ${res.status}`)
  }
  return res.json() as Promise<T>
}

export async function loadSiteData(): Promise<SiteData> {
  const [resorts, hours, prices, important, meta, cardTags] = await Promise.all([
    loadJson<Resort[]>('data/resorts.json'),
    loadJson<HoursSnapshot[]>('data/hours.json'),
    loadJson<PriceSnapshot[]>('data/prices.json'),
    loadJson<ImportantItem[]>('data/important.json'),
    loadJson<Meta>('data/meta.json'),
    // Optional: a missing file must not break the whole site.
    loadJson<CardTagsDocument>('data/card-tags.json').catch(() => null),
  ])
  return { resorts, hours, prices, important, meta, cardTags }
}

export function statusLabel(status: Resort['status']): string {
  switch (status) {
    case 'active':
      return 'Действует'
    case 'unclear':
      return 'Статус неясен'
    case 'closed':
      return 'Закрыт'
  }
}

export function scrapeStatusLabel(
  status: HoursSnapshot['status'] | PriceSnapshot['status'] | string | null | undefined,
): string {
  switch (status) {
    case 'ok':
      return 'актуально'
    case 'partial':
      return 'частично'
    case 'failed':
      return 'сбой обновления'
    case 'pending':
      return 'ожидает обновления'
    case 'unavailable':
      return 'на сайте не опубликованы'
    default:
      return 'нет данных'
  }
}

export function formatUpdatedAt(iso: string | null | undefined): string {
  if (!iso) return 'ещё не обновлялись'
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Europe/Moscow',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

/** News/publication date on Important cards — date-only when source had no time. */
export function formatImportantDate(iso: string | null | undefined): string {
  if (!iso) return ''
  try {
    const dateOnly = /T00:00:00(\.000)?Z$/.test(iso)
    return new Intl.DateTimeFormat('ru-RU', {
      dateStyle: 'medium',
      ...(dateOnly ? {} : { timeStyle: 'short' }),
      timeZone: 'Europe/Moscow',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

/** Prefer publication date for ordering; fall back to scrape stamp. */
export function importantDateIso(item: { publishedAt?: string | null; updatedAt: string }): string {
  return item.publishedAt || item.updatedAt
}

/**
 * Yandex Maps link for a resort: pin at coordinates when known,
 * otherwise search by address / name query.
 */
export function yandexMapsUrl(input: {
  lat?: number | null
  lon?: number | null
  /** Fallback search text when coords are missing (address and/or name). */
  query?: string | null
}): string | null {
  if (input.lat != null && input.lon != null) {
    return `https://yandex.ru/maps/?pt=${input.lon},${input.lat}&z=14&l=map`
  }
  const query = input.query?.trim()
  if (query) {
    return `https://yandex.ru/maps/?text=${encodeURIComponent(query)}`
  }
  return null
}

/** Human-readable address line used in UI and as maps search fallback. */
export function resortAddressQuery(resort: Pick<Resort, 'name' | 'area'>): string {
  const area = resort.area?.trim()
  if (!area) return resort.name
  // Include name so vague areas (e.g. «ЛО, Токсово») still find the slope.
  if (area.includes(resort.name)) return area
  return `${resort.name}, ${area}`
}

export function hoursFor(resortId: string, hours: HoursSnapshot[]): HoursSnapshot | undefined {
  return hours.find((h) => h.resortId === resortId)
}

type HoursPeriod = NonNullable<HoursSnapshot['periods']>[number]

/** Collapse «10:00–21:00» / «10:00-21:00» noise for equality checks. */
function normHoursBlob(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.:;,/|()[\]«»"'\s–—−-]+/g, '')
    .replace(/выходной|закрыто/g, '')
}

/**
 * Drop lead clauses whose open–close ranges are already shown in `periods`
 * (e.g. Крестовский «ежедневно: 10:00–13:00, …» above the same table rows).
 * Keeps season / «сейчас закрыто» / other non-table notes.
 */
export function stripPeriodScheduleFromLead(
  summary: string | null | undefined,
  periods: HoursPeriod[] | undefined,
): string | null {
  const lead = (summary || '').trim()
  if (!lead) return null
  if (!periods?.length) return lead

  const periodSlots = new Set<string>()
  for (const p of periods) {
    const open = normalizeCardTime(p.open)
    const close = normalizeCardTime(p.close)
    if (open && close) periodSlots.add(`${open}–${close}`)
  }
  if (!periodSlots.size) return lead

  const parts = lead
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const kept: string[] = []
  for (const part of parts) {
    const rangeMatches = [...part.matchAll(/(\d{1,2}:\d{2})\s*[–\-−—]\s*(\d{1,2}:\d{2})/g)]
    const ranges = rangeMatches.map(
      (m) => `${normalizeCardTime(m[1])}–${normalizeCardTime(m[2])}`,
    )
    if (ranges.length && ranges.every((r) => periodSlots.has(r))) {
      let residue = part
      for (const m of rangeMatches) {
        residue = residue.replace(m[0], '')
      }
      residue = residue
        // No \\b — JS word boundaries are ASCII-only and miss Cyrillic labels.
        .replace(/(?:ежедневно|по\s+сеансам)\s*:?\s*/gi, '')
        .replace(/[,;·]+/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[,;.\s:]+|[,;.\s:]+$/g, '')
        .trim()
      if (!residue) continue
      kept.push(residue.replace(/[.!?]+$/, '').trim())
      continue
    }
    kept.push(part.replace(/[.!?]+$/, '').trim())
  }
  if (!kept.length) return null
  return kept.join('. ').replace(/\s+/g, ' ').trim() || null
}

/**
 * Visitor-facing hours lead: omit summary when it only restates `periods`
 * (avoids «ежедневно 10:00–21:00» / card-style schedule twice in the same block).
 * Also strips session windows that duplicate the table while keeping season notes.
 */
export function hoursLeadText(
  summary: string | null | undefined,
  periods: HoursPeriod[] | undefined,
): string | null {
  // Facility schedules: lead keeps closed notes only; open clocks live in the table.
  const lead = isNamedFacilityHoursSchedule(periods)
    ? trimFacilityHoursLead(summary, periods)
    : summary?.trim() || null
  if (!lead) return null
  // Date-only «График на …» with no times → let the page show «Нет данных».
  if (isBlankHoursScheduleLabel(lead)) return null
  if (!periods?.length) return lead

  const fromPeriods = periods.map((p) => `${p.days}${p.open}${p.close}`).join('')
  if (normHoursBlob(lead) === normHoursBlob(fromPeriods)) return null

  // Colon/semicolon variants of the same schedule (Okhta-style summary).
  const looseLead = normHoursBlob(lead.replace(/:/g, ' '))
  const loosePeriods = normHoursBlob(fromPeriods.replace(/:/g, ' '))
  if (looseLead === loosePeriods) return null

  // Card-formatted summary already matches the table (e.g. Золотая Долина).
  const formatted = formatCardHoursFromPeriods(periods)
  if (formatted && normHoursBlob(lead) === normHoursBlob(formatted)) return null
  if (formatted && looseLead === normHoursBlob(formatted.replace(/:/g, ' '))) return null

  return stripPeriodScheduleFromLead(lead, periods)
}

const WEEKDAY_NAMES = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'] as const

const DAY_INDEX: Record<string, number> = {
  пн: 0,
  вт: 1,
  ср: 2,
  чт: 3,
  пт: 4,
  сб: 5,
  вс: 6,
  понедельник: 0,
  вторник: 1,
  среда: 2,
  четверг: 3,
  пятница: 4,
  суббота: 5,
  воскресенье: 6,
}

function normalizeCardTime(raw: string | null | undefined): string {
  const s = (raw || '').trim().replace(/\./g, ':')
  if (!s) return ''
  const m = s.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return s
  return `${Number(m[1])}:${m[2]}`
}

function formatDayIndices(indices: number[]): string {
  if (!indices.length) return ''
  const sorted = [...new Set(indices)].sort((a, b) => a - b)
  const ranges: string[] = []
  let start = sorted[0]
  let prev = sorted[0]
  for (let i = 1; i <= sorted.length; i++) {
    const d = sorted[i]
    if (d === prev + 1) {
      prev = d
      continue
    }
    ranges.push(
      start === prev
        ? WEEKDAY_NAMES[start]
        : `${WEEKDAY_NAMES[start]}–${WEEKDAY_NAMES[prev]}`,
    )
    start = prev = d
  }
  return ranges.join(', ')
}

type ParsedCardDays = {
  indices: number[] | null
  label: string
  note: string
  holidayExtra: string
}

/** Parse day labels into weekday indices (Mon=0) when possible. */
function parseCardDaysLabel(raw: string): ParsedCardDays {
  let days = raw
    .trim()
    .replace(/\s*\([^)]*полный[^)]*\)/gi, '')
    .replace(/\s*\([^)]*по\s+прайсу[^)]*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim()

  let note = ''
  const noteMatch = days.match(/^(.*?)\s*(\([^)]*\))\s*$/)
  if (noteMatch) {
    days = noteMatch[1].trim()
    note = noteMatch[2].trim()
  }

  const lower = days.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim()
  const holidayExtra = ''

  if (!lower) return { indices: null, label: '', note, holidayExtra }

  if (/^будни$|^будние(?:\s+дни)?$/.test(lower)) {
    return { indices: [0, 1, 2, 3, 4], label: 'пн–пт', note, holidayExtra }
  }
  if (/^выходные и праздники$/.test(lower)) {
    return {
      indices: [5, 6],
      label: 'сб–вс',
      note,
      holidayExtra: ' и праздники',
    }
  }
  if (/^выходные$|^выходные дни$/.test(lower)) {
    return { indices: [5, 6], label: 'сб–вс', note, holidayExtra }
  }
  if (/^ежедневно$/.test(lower)) {
    return { indices: null, label: 'ежедневно', note, holidayExtra }
  }

  const range = lower.match(/^([а-яё]+)\s*[–\-−—]\s*([а-яё]+)$/)
  if (range && DAY_INDEX[range[1]] != null && DAY_INDEX[range[2]] != null) {
    const a = DAY_INDEX[range[1]]
    const b = DAY_INDEX[range[2]]
    if (a <= b) {
      const indices: number[] = []
      for (let i = a; i <= b; i++) indices.push(i)
      return { indices, label: formatDayIndices(indices), note, holidayExtra }
    }
  }

  const parts = lower.split(/\s*,\s*/).map((p) => p.trim()).filter(Boolean)
  if (parts.length >= 1 && parts.every((p) => DAY_INDEX[p] != null)) {
    const indices = [...new Set(parts.map((p) => DAY_INDEX[p]))].sort((a, b) => a - b)
    return { indices, label: formatDayIndices(indices), note, holidayExtra }
  }

  return {
    indices: null,
    label: days.replace(/\s*[-−—]\s*/g, '–').replace(/\s+/g, ' ').trim(),
    note,
    holidayExtra,
  }
}

function cardHoursSlotValue(open: string, close: string): string {
  return open && close ? `${open}–${close}` : 'выходной'
}

/**
 * Drop trailing dots on weekday abbrs («пн., вт.» → «пн, вт»).
 * Keeps commas and en-dashes; only removes the abbreviation period.
 */
export function stripWeekdayAbbrDots(days: string): string {
  // No `\b` — JS word boundaries are ASCII-only and miss Cyrillic abbrs.
  return days
    .replace(/(пн|вт|ср|чт|пт|сб|вс)\./gi, '$1')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
}

export type HoursTablePeriod = {
  days: string
  open: string
  close: string
}

export type FacilityHoursCard = {
  name: string
  slots: HoursTablePeriod[]
}

const FACILITY_DAY_BAND_SEP = '·'

/** Igora detail: «Склон №4 · пн–пт» rows (one band per period). */
export function isFacilityDayBandHoursSchedule(
  periods: HoursPeriod[] | undefined,
): boolean {
  if (!periods?.length) return false
  return periods.every((p) => String(p.days || '').includes(FACILITY_DAY_BAND_SEP))
}

/** Title-case weekday abbrs in day bands («пн–пт» → «Пн–Пт»). */
export function displayDayBandLabel(days: string): string {
  const stripped = stripWeekdayAbbrDots(days)
  return stripped.replace(/(пн|вт|ср|чт|пт|сб|вс)/gi, (m) => {
    const lower = m.toLowerCase()
    return lower.charAt(0).toUpperCase() + lower.slice(1)
  })
}

export function facilityHoursPillLabel(
  days: string,
  open: string,
  close: string,
): string {
  return `${displayDayBandLabel(days)} ${hoursPeriodDisplayValue(open, close)}`
}

/**
 * Group Igora per-slope × day-band periods into one card row per slope.
 * Returns null for non–day-band facility schedules (e.g. Krasnoe lifts).
 */
export function formatFacilityHoursCards(
  periods: HoursPeriod[] | undefined,
): FacilityHoursCard[] | null {
  if (!isFacilityDayBandHoursSchedule(periods)) return null
  const order: string[] = []
  const map = new Map<string, HoursTablePeriod[]>()
  for (const p of periods!) {
    const raw = String(p.days || '').trim()
    const sep = raw.indexOf(FACILITY_DAY_BAND_SEP)
    if (sep < 0) return null
    const name = raw.slice(0, sep).trim()
    const days = stripWeekdayAbbrDots(raw.slice(sep + 1).trim())
    const open = normalizeCardTime(p.open)
    const close = normalizeCardTime(p.close)
    if (!name || !days) continue
    if (!map.has(name)) {
      order.push(name)
      map.set(name, [])
    }
    map.get(name)!.push({ days, open, close })
  }
  if (!order.length) return null
  return order.map((name) => ({ name, slots: map.get(name)! }))
}

/** Date or date-range label: «30.11–06.12», «25.11.2026». */
const DATE_OR_RANGE_LABEL =
  /^\d{1,2}\.\d{1,2}(?:\.\d{2,4})?(?:\s*[–\-−—]\s*\d{1,2}\.\d{1,2}(?:\.\d{2,4})?)?$/

/**
 * True when `days` is a named lift/slope label (not weekday, not ежедневно, not a date/range).
 * Card «общее время» and detail grouping only apply when ALL periods pass this.
 */
export function isNamedFacilityPeriod(days: string | null | undefined): boolean {
  const parsed = parseCardDaysLabel(days || '')
  if (parsed.indices) return false
  const label = parsed.label.trim()
  if (!label) return false
  if (/^ежедневно$/i.test(label)) return false
  if (DATE_OR_RANGE_LABEL.test(label)) return false
  return true
}

export function isNamedFacilityHoursSchedule(
  periods: HoursPeriod[] | undefined,
): boolean {
  if (!periods?.length) return false
  return periods.every((p) => isNamedFacilityPeriod(p.days))
}

/** Label without trailing date note («… №1 (03.12.2026)» → «… №1»). */
export function facilityDisplayName(days: string | null | undefined): string {
  return parseCardDaysLabel(days || '').label
}

function cardTimeToMinutes(t: string): number | null {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

/**
 * Aggregate working facility open/close → «11:00–17:45», or null when not a facility schedule.
 * «Общее время» = min open – max close across periods that have both clocks.
 */
export function aggregateFacilityHoursForCard(
  periods: HoursPeriod[] | undefined,
): string | null {
  if (!isNamedFacilityHoursSchedule(periods)) return null
  let minOpen: string | null = null
  let maxClose: string | null = null
  let minMins = Infinity
  let maxMins = -Infinity
  for (const p of periods!) {
    const open = normalizeCardTime(p.open)
    const close = normalizeCardTime(p.close)
    if (!open || !close) continue
    const o = cardTimeToMinutes(open)
    const c = cardTimeToMinutes(close)
    if (o == null || c == null) continue
    if (o < minMins) {
      minMins = o
      minOpen = open
    }
    if (c > maxMins) {
      maxMins = c
      maxClose = close
    }
  }
  if (!minOpen || !maxClose) return null
  return `${minOpen}–${maxClose}`
}

/**
 * Group lifts/slopes with identical open/close; join names with `, `; strip date notes.
 * Returns null when the schedule is not facility-only.
 */
export function groupPeriodsByIdenticalHours(
  periods: HoursPeriod[] | undefined,
): HoursTablePeriod[] | null {
  if (!isNamedFacilityHoursSchedule(periods)) return null
  if (periods!.some((p) => String(p.days || '').includes('·'))) {
    return periods!.map((p) => ({
      days: String(p.days || '').trim(),
      open: normalizeCardTime(p.open),
      close: normalizeCardTime(p.close),
    }))
  }
  const groups = new Map<string, { days: string[]; open: string; close: string }>()
  for (const p of periods!) {
    const open = normalizeCardTime(p.open)
    const close = normalizeCardTime(p.close)
    const name = facilityDisplayName(p.days)
    if (!name) continue
    const key = `${open}|${close}`
    const existing = groups.get(key)
    if (existing) {
      existing.days.push(name)
    } else {
      groups.set(key, { days: [name], open, close })
    }
  }
  if (!groups.size) return null
  return [...groups.values()].map((g) => ({
    days: g.days.join(', '),
    open: g.open,
    close: g.close,
  }))
}

/** First-column header for the detail hours table. */
export function hoursTableLabelColumn(
  periods: HoursPeriod[] | undefined,
): 'Дни' | 'Подъёмники / склоны' {
  return isNamedFacilityHoursSchedule(periods) ? 'Подъёмники / склоны' : 'Дни'
}

/**
 * Detail lead for facility schedules: drop open-clock lines (shown in the table),
 * keep closed / non-clock notes. Weekday summaries pass through unchanged.
 */
export function trimFacilityHoursLead(
  summary: string | null | undefined,
  periods: HoursPeriod[] | undefined,
): string | null {
  const lead = (summary || '').trim()
  if (!lead) return null
  if (!isNamedFacilityHoursSchedule(periods)) return lead
  const kept = lead
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((line) => {
      if (/\d{1,2}:\d{2}\s*[–\-−—]\s*\d{1,2}:\d{2}/.test(line) && !/закрыт/i.test(line)) {
        return false
      }
      return true
    })
  return kept.length ? kept.join('\n') : null
}

/**
 * Detail-table rows: strip abbr dots; merge/abbrev only when full weekday names remain.
 * Facility-only schedules are grouped by identical hours.
 */
export function formatHoursTablePeriods(
  periods: HoursPeriod[] | undefined,
): HoursTablePeriod[] | null {
  if (!periods?.length) return null
  const grouped = groupPeriodsByIdenticalHours(periods)
  if (grouped) return grouped
  const stripped = periods.map((p) => ({
    days: stripWeekdayAbbrDots(p.days || ''),
    open: p.open ?? '',
    close: p.close ?? '',
  }))
  const daily = groupHoursPeriods(stripped, { perDay: true })
  if (daily?.length) return daily
  return stripped
}

/**
 * Merge consecutive same-schedule weekdays, abbreviate labels (Понедельник→пн).
 * Opaque labels (даты, «ежедневно», …) stay as extras in source order.
 */
export function groupHoursPeriods(
  periods: HoursPeriod[] | undefined,
  options?: { perDay?: boolean },
): HoursTablePeriod[] | null {
  if (!periods?.length) return null
  const perDay = options?.perDay ?? false

  type DaySlot = {
    open: string
    close: string
    note: string
    holidayExtra: string
  }
  const daySlots: (DaySlot | null)[] = Array.from({ length: 7 }, () => null)
  const extras: { label: string; open: string; close: string }[] = []

  for (const p of periods) {
    const parsed = parseCardDaysLabel(p.days || '')
    if (!parsed.label && !parsed.indices) continue
    const open = normalizeCardTime(p.open)
    const close = normalizeCardTime(p.close)

    if (parsed.indices) {
      for (const idx of parsed.indices) {
        if (daySlots[idx]) continue
        daySlots[idx] = {
          open,
          close,
          note: parsed.note,
          holidayExtra: parsed.holidayExtra,
        }
      }
    } else {
      const label = parsed.note ? `${parsed.label} ${parsed.note}` : parsed.label
      extras.push({ label, open, close })
    }
  }

  if (perDay) {
    for (const ex of extras) {
      if (/^ежедневно$/i.test(ex.label)) {
        const slot = {
          open: ex.open,
          close: ex.close,
          note: '',
          holidayExtra: '',
        }
        for (let d = 0; d < 7; d++) {
          if (!daySlots[d]) daySlots[d] = slot
        }
      }
    }
  }

  const hasWeekdaySlots = daySlots.some((s) => s != null)
  const rows: HoursTablePeriod[] = []

  if (perDay && hasWeekdaySlots) {
    for (let i = 0; i < 7; i++) {
      const slot = daySlots[i]
      let days: string = WEEKDAY_NAMES[i]
      if (slot?.holidayExtra && (i === 5 || i === 6)) days += slot.holidayExtra
      const note = slot?.note || ''
      if (note) days = `${days} ${note}`
      if (slot) {
        rows.push({ days, open: slot.open, close: slot.close })
      } else {
        rows.push({ days, open: '', close: '' })
      }
    }
    for (const ex of extras) {
      if (/^ежедневно$/i.test(ex.label)) continue
      rows.push({ days: ex.label, open: ex.open, close: ex.close })
    }
    return rows
  }

  let i = 0
  while (i < 7) {
    const slot = daySlots[i]
    if (!slot) {
      i++
      continue
    }
    let j = i
    const slotVal = cardHoursSlotValue(slot.open, slot.close)
    while (
      j + 1 < 7 &&
      daySlots[j + 1] &&
      cardHoursSlotValue(daySlots[j + 1]!.open, daySlots[j + 1]!.close) === slotVal
    ) {
      j++
    }
    const indices: number[] = []
    for (let k = i; k <= j; k++) indices.push(k)
    const notes = new Set<string>()
    let holidayExtra = ''
    for (let k = i; k <= j; k++) {
      const s = daySlots[k]!
      if (s.note) notes.add(s.note)
      if (s.holidayExtra) holidayExtra = s.holidayExtra
    }
    const note = notes.size === 1 ? [...notes][0] : ''
    let days = formatDayIndices(indices) + holidayExtra
    if (note) days = `${days} ${note}`
    rows.push({ days, open: slot.open, close: slot.close })
    i = j + 1
  }

  for (const ex of extras) {
    rows.push({ days: ex.label, open: ex.open, close: ex.close })
  }

  return rows.length ? rows : null
}

/** Hours cell for the detail periods table (closed days → «выходной»). */
export function hoursPeriodDisplayValue(open: string, close: string): string {
  return cardHoursSlotValue(open, close)
}

/**
 * Canonical card schedule from structured periods:
 * «пн–пт: 11:00–22:00\nсб–вс: 9:00–22:30»
 * (line break between groups, no `;`, Mon-first, abbr + consecutive grouping).
 */
export function formatCardHoursFromPeriods(periods: HoursPeriod[] | undefined): string | null {
  const rows = groupHoursPeriods(periods)
  if (!rows?.length) return null
  return rows.map((r) => `${r.days}: ${cardHoursSlotValue(r.open, r.close)}`).join('\n')
}

/** Reformat weekday schedule segments; leave opaque labels, join with `\n` (no `;`). */
function reformatCardHoursSummaryText(text: string): string {
  const segments = text
    .split(/\s*;\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!segments.length) return ''

  const periods: HoursPeriod[] = []
  const opaque: string[] = []

  for (const seg of segments) {
    const m = seg.match(/^(.+?):\s*(.+)$/)
    if (!m) {
      opaque.push(seg)
      continue
    }
    const days = m[1].trim()
    let rest = m[2].trim()
    rest = rest.replace(
      /^(\d{1,2}:\d{2}\s*[–\-−—]\s*\d{1,2}:\d{2}).*$/,
      '$1',
    )
    const oc = rest.match(/^(\d{1,2}:\d{2})\s*[–\-−—]\s*(\d{1,2}:\d{2})$/)
    const parsed = parseCardDaysLabel(days)
    if (parsed.indices || /^ежедневно$/i.test(parsed.label)) {
      if (oc) {
        periods.push({ days, open: oc[1], close: oc[2] })
      } else if (/выходн|закрыт/i.test(rest)) {
        periods.push({ days, open: '', close: '' })
      } else {
        opaque.push(seg)
      }
    } else {
      opaque.push(oc ? `${days}: ${oc[1]}–${oc[2]}` : `${days}: ${rest}`)
    }
  }

  const formatted = formatCardHoursFromPeriods(periods)
  const parts: string[] = []
  if (formatted) parts.push(...formatted.split(/\n/))
  parts.push(...opaque)
  return parts
    .map((p) => p.trim().replace(/;+\s*$/g, '').trim())
    .filter(Boolean)
    .join('\n')
}

/** Cyrillic-safe letter run (JS `\w` is ASCII-only without the unicode flag). */
const CY = '[а-яёa-z]*'

/**
 * Drop slope open/closed status prose that duplicates card badges
 * («Работает» / «Склоны закрыты»). Keep real schedule fragments.
 */
export function stripSlopeStatusFromCardHours(text: string): string {
  let t = text.trim()
  if (!t) return ''

  // Whole leading status sentences / dated closed-until-season lines.
  t = t.replace(
    new RegExp(
      `^(?:на\\s+\\d{1,2}\\.\\d{1,2}(?:\\.\\d{2,4})?\\s*:\\s*)?(?:горнолыжн${CY}\\s+)?(?:склон(?:ы|ов|а)?|трасс${CY})(?:\\s*\\/\\s*подъ[её]мник${CY})?\\s+(?:открыт${CY}|закрыт${CY})(?:\\s+на\\s+летн${CY}\\s+период)?(?:\\s+до\\s+сезон${CY})?[.!?]?\\s*`,
      'gi',
    ),
    '',
  )
  t = t.replace(new RegExp(`^(?:снежн${CY}\\s+)?сезон\\s+закрыт\\.?\\s*`, 'gi'), '')
  t = t.replace(new RegExp(`^закрыт(?:ы|а|о)?\\s+до\\s+сезон${CY}[.!?]?\\s*`, 'gi'), '')

  // Trailing / mid status clauses after . or —
  t = t.replace(
    new RegExp(`\\s*[.]\\s*(?:снежн${CY}\\s+)?сезон\\s+закрыт(?:\\s*[—–-].*)?$`, 'gi'),
    '',
  )
  t = t.replace(
    new RegExp(
      `\\s*[.]\\s*(?:горнолыжн${CY}\\s+)?склон${CY}\\s+(?:открыт${CY}|закрыт${CY})(?:\\s+на\\s+летн${CY}\\s+период)?(?:\\s+до\\s+сезон${CY})?.*$`,
      'gi',
    ),
    '',
  )
  t = t.replace(
    new RegExp(`\\s*[—–-]\\s*(?:снежн${CY}\\s+)?сезон\\s+закрыт(?:\\s*[—–-].*)?$`, 'gi'),
    '',
  )

  // Scraper glue when status was prepended to a real schedule.
  t = t.replace(/^\s*ближайший\s+график\s*\([^)]*\)\s*:\s*/i, '')
  t = t.replace(new RegExp(`закрыт(?:ы|а|о)?\\s+до\\s+сезон${CY}`, 'gi'), '')

  return t
    // Keep `\n` so normalize can turn lift/day lines into `;` then back to `\n`.
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/^[,;.\s]+|[,;.\s]+$/g, '')
    .trim()
}

/**
 * True when text has real clock times (not calendar dates like 25.11.2026).
 * Colon times are unambiguous; dotted times only count inside a range.
 */
function hasRealCardHoursTimes(text: string): boolean {
  if (/\d{1,2}:\d{2}/.test(text)) return true
  // HH.MM–HH.MM only for plausible clock values; a date header «30.11–06.12:»
  // must not be mistaken for operating hours.
  if (
    /\b([01]?\d|2[0-3])\.[0-5]\d\s*[-−—–]\s*([01]?\d|2[0-3])\.[0-5]\d(?!\s*:)/.test(text)
  ) {
    return true
  }
  return false
}

/**
 * Date-only / empty schedule labels with no open–close times
 * (e.g. «График на 25.11.2026» left after status strip).
 */
export function isBlankHoursScheduleLabel(text: string): boolean {
  const t = text.trim()
  if (!t) return true
  if (hasRealCardHoursTimes(t)) return false
  // «График на 25.11.2026» / «На 25.11.2026»
  if (/^(?:график\s+)?на\s+\d{1,2}\.\d{1,2}(?:\.\d{2,4})?\.?$/i.test(t)) return true
  // «График на 25.11.2026: данные по склонам не найдены»
  if (/^график\s+на\s+\d{1,2}\.\d{1,2}(?:\.\d{2,4})?\s*:/i.test(t)) return true
  return false
}

/** True when the leftover string is only open/closed status, not a schedule. */
function isPureSlopeStatusHours(text: string): boolean {
  const t = text.trim()
  if (!t) return true
  if (hasRealCardHoursTimes(t)) return false
  return new RegExp(
    `сезон\\s+закрыт|склон${CY}\\s+(?:открыт|закрыт)|закрыт${CY}\\s+до\\s+сезон|горнолыжн${CY}\\s+склон`,
    'i',
  ).test(t)
}

/**
 * Normalize free-text hours into the same card style as periods formatting.
 */
export function normalizeCardHoursSummary(text: string): string {
  let t = stripSlopeStatusFromCardHours(text)
  if (!t || isPureSlopeStatusHours(t) || isBlankHoursScheduleLabel(t)) return ''

  t = t
    // Newlines and `;`/`|` are segment separators (card lines use `\n`, no `;`).
    .replace(/\n+/g, ';')
    .replace(/\s*[;|]\s*/g, '; ')
    // Convert HH.MM→HH:MM only inside real clock ranges. Date headers
    // («30.11–06.12: 11:00–17:45») are protected by the trailing `:`.
    .replace(
      /\b([01]?\d|2[0-3])\.([0-5]\d)\s*[-−—–]\s*([01]?\d|2[0-3])\.([0-5]\d)(?!\s*:)/g,
      '$1:$2–$3:$4',
    )
    .replace(/(\d{1,2}:\d{2})\s*[-−—]\s*(\d{1,2}:\d{2})/g, '$1–$2')
    // «будни 12:00–18:00» / «ежедневно 10:00–21:00» → colon before times
    .replace(
      /(^|;\s*)([^;:]+?)\s+(\d{1,2}:\d{2}\s*–\s*\d{1,2}:\d{2})/g,
      '$1$2: $3',
    )
    .replace(/\s+/g, ' ')
    .replace(/^[,;.\s]+|[,;.\s]+$/g, '')
    .replace(/…\s*$/g, '')
    .trim()

  if (!t || isBlankHoursScheduleLabel(t)) return ''
  return reformatCardHoursSummaryText(t)
}

/**
 * Active-card «Часы» line: unified schedule format, no slope status badge duplicates.
 * Prefer structured `periods`; fall back to cleaned summary.
 */
export function cardHoursText(hours: HoursSnapshot | undefined): string {
  if (!hours) return 'нет данных'

  const cardLinePeriods = hours.cardPeriods?.length ? hours.cardPeriods : hours.periods

  // Prefer aggregate «общее время» for named-facility schedules (Krasnoe-style).
  const aggregated = aggregateFacilityHoursForCard(cardLinePeriods)
  if (aggregated) return aggregated

  const fromPeriods = formatCardHoursFromPeriods(cardLinePeriods)
  if (fromPeriods) return fromPeriods

  const raw = (hours.summary || '').trim()
  if (!raw) return 'нет данных'
  const cleaned = normalizeCardHoursSummary(
    stripUrlsFromText(localizePublicText(raw)),
  )
  return cleaned || 'нет данных'
}

/** @see scripts/scrape/lib/news-hours.mjs */
function newsDayLabelToUtcMs(label: string, publishedAt: string | null | undefined): number | null {
  const dates = [...String(label || '').matchAll(/(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/g)]
  if (!dates.length) return null
  const last = dates[dates.length - 1]
  const dd = Number(last[1])
  const mm = Number(last[2])
  let yyyy = last[3] != null ? Number(last[3]) : NaN
  if (!Number.isFinite(yyyy)) {
    const pub = publishedAt ? Date.parse(publishedAt) : Date.now()
    if (!Number.isFinite(pub)) return null
    const msk = new Date(pub + 3 * 3600_000)
    yyyy = msk.getUTCFullYear()
    if (dates.length > 1 && mm < Number(dates[0][2])) yyyy += 1
  } else if (yyyy < 100) {
    yyyy += 2000
  }
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  const dt = new Date(Date.UTC(yyyy, mm - 1, dd))
  if (
    dt.getUTCFullYear() !== yyyy ||
    dt.getUTCMonth() !== mm - 1 ||
    dt.getUTCDate() !== dd
  ) {
    return null
  }
  return dt.getTime()
}

/** Skip schedules whose named day is before today (MSK). */
export function newsHoursDayIsPast(
  daysLabel: string,
  publishedAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  const dayMs = newsDayLabelToUtcMs(daysLabel, publishedAt)
  if (dayMs == null) return false
  const mskNow = new Date(nowMs + 3 * 3600_000)
  const todayMs = Date.UTC(mskNow.getUTCFullYear(), mskNow.getUTCMonth(), mskNow.getUTCDate())
  return dayMs < todayMs
}

function weekdayIndexFromUtcDayMs(dayMs: number): number {
  const dow = new Date(dayMs).getUTCDay()
  return dow === 0 ? 6 : dow - 1
}

function primaryScheduleRowsForNewsCompare(hours: HoursSnapshot): HoursPeriod[] | null {
  if (hours.cardPeriods?.length) return hours.cardPeriods
  if (hours.periods?.some((p) => String(p.days || '').includes(FACILITY_DAY_BAND_SEP))) {
    const seen = new Set<string>()
    const bands: HoursPeriod[] = []
    for (const p of hours.periods) {
      const raw = String(p.days || '')
      const sep = raw.indexOf(FACILITY_DAY_BAND_SEP)
      if (sep < 0) continue
      const dayPart = stripWeekdayAbbrDots(raw.slice(sep + 1).trim())
      const open = normalizeCardTime(p.open)
      const close = normalizeCardTime(p.close)
      const key = `${dayPart}|${open}|${close}`
      if (seen.has(key)) continue
      seen.add(key)
      bands.push({ days: dayPart, open, close })
    }
    return groupHoursPeriods(bands) ?? bands
  }
  return groupHoursPeriods(hours.periods)
}

function primaryRowCoversWeekday(row: HoursPeriod, wi: number): boolean {
  const parsed = parseCardDaysLabel(row.days || '')
  return Boolean(parsed.indices?.includes(wi))
}

/** Drop past named-day overlays. Keep in sync with scripts/scrape/lib/news-hours.mjs */
export function filterLiveNewsHours(
  hours: HoursSnapshot | undefined,
  nowMs: number = Date.now(),
): HoursSnapshot | undefined {
  if (!hours) return undefined
  const publishedAt = hours.scrapedAt || null
  if (hours.newsPeriods?.length) {
    const live = hours.newsPeriods.filter(
      (p) => !newsHoursDayIsPast(p.days, publishedAt, nowMs),
    )
    if (!live.length) {
      const { newsPeriods: _np, newsSummary: _ns, ...rest } = hours
      return rest as HoursSnapshot
    }
    if (live.length !== hours.newsPeriods.length) {
      return {
        ...hours,
        newsPeriods: live,
        newsSummary: live.map((p) => `${p.days}: ${p.open}–${p.close}`).join('\n'),
      }
    }
    return hours
  }
  if (hours.newsSummary?.trim()) {
    const head = hours.newsSummary.trim().split(/\n+/)[0]
    const m = head.match(/^(.+?):\s*\d{1,2}:\d{2}/)
    const days = m?.[1]?.trim()
    if (days && newsHoursDayIsPast(days, publishedAt, nowMs)) {
      const { newsPeriods: _np, newsSummary: _ns, ...rest } = hours
      return rest as HoursSnapshot
    }
  }
  return hours
}

/**
 * Additive news-hours line for resort cards (highlighted; no «из новости» label).
 */
export function cardNewsHoursText(
  hours: HoursSnapshot | undefined,
  nowMs: number = Date.now(),
): string | null {
  const live = filterLiveNewsHours(hours, nowMs)
  if (!live) return null
  const fromPeriods = formatCardHoursFromPeriods(live.newsPeriods)
  if (fromPeriods) return fromPeriods
  const raw = (live.newsSummary || '').trim()
  if (!raw) return null
  const cleaned = normalizeCardHoursSummary(
    stripUrlsFromText(localizePublicText(raw)),
  )
  return cleaned || null
}

function newsHoursPeriodRowKey(row: { days: string; open: string; close: string }): string {
  return `${row.days}\t${normalizeCardTime(row.open)}\t${normalizeCardTime(row.close)}`
}

function groupedNewsScheduleRows(
  newsPeriods: HoursSnapshot['newsPeriods'],
  newsSummary: string | null | undefined,
): { days: string; open: string; close: string }[] | null {
  const fromPeriods = groupHoursPeriods(newsPeriods)
  if (fromPeriods?.length) return fromPeriods
  const raw = (newsSummary || '').trim()
  if (!raw) return null
  const parsed: HoursPeriod[] = []
  for (const seg of raw.split(/\n+/).flatMap((line) => line.split(/\s*;\s*/))) {
    const trimmed = seg.trim()
    if (!trimmed) continue
    const m = trimmed.match(/^(.+?):\s*(.+)$/)
    if (!m) continue
    const days = m[1].trim()
    let rest = m[2].trim()
    rest = rest.replace(/^(\d{1,2}:\d{2}\s*[–\-−—]\s*\d{1,2}:\d{2}).*$/, '$1')
    const oc = rest.match(/^(\d{1,2}:\d{2})\s*[–\-−—]\s*(\d{1,2}:\d{2})$/)
    if (oc) parsed.push({ days, open: oc[1], close: oc[2] })
  }
  return groupHoursPeriods(parsed)
}

/**
 * True when additive news-hours repeat the site schedule already shown in `periods`.
 * Keep in sync with scripts/scrape/lib/card-hours-format.mjs.
 */
export function isNewsHoursRedundantWithPrimary(hours: HoursSnapshot | undefined): boolean {
  if (!hours) return false
  const primaryRows = primaryScheduleRowsForNewsCompare(hours)
  if (!primaryRows?.length) return false

  const newsRows = groupedNewsScheduleRows(hours.newsPeriods, hours.newsSummary)
  if (!newsRows?.length) return false

  const weeklyRange = newsRows[0]?.days?.trim() ?? ''
  if (
    hours.cardPeriods?.length &&
    newsRows.length === 1 &&
    /^\d{1,2}\.\d{1,2}\s*[–-]\s*\d{1,2}\.\d{1,2}$/.test(weeklyRange)
  ) {
    return true
  }

  const primaryKeys = new Set(primaryRows.map((row) => newsHoursPeriodRowKey(row)))
  if (newsRows.every((row) => primaryKeys.has(newsHoursPeriodRowKey(row)))) {
    return true
  }

  const publishedAt = hours.scrapedAt || null
  const matchDateToPrimaryBands =
    Boolean(hours.cardPeriods?.length) ||
    Boolean(hours.periods?.some((p) => String(p.days || '').includes(FACILITY_DAY_BAND_SEP)))
  const dateMatch =
    matchDateToPrimaryBands &&
    newsRows.every((newsRow) => {
    if (primaryKeys.has(newsHoursPeriodRowKey(newsRow))) return true
    const dayLabel = newsRow.days.trim()
    if (!DATE_OR_RANGE_LABEL.test(dayLabel)) return false
    const dayMs = newsDayLabelToUtcMs(dayLabel, publishedAt)
    if (dayMs == null) return false
    const wi = weekdayIndexFromUtcDayMs(dayMs)
    const newsSlot = cardHoursSlotValue(newsRow.open, newsRow.close)
    if (newsSlot === 'выходной') return false
    return primaryRows.some(
      (row) =>
        primaryRowCoversWeekday(row, wi) &&
        cardHoursSlotValue(row.open, row.close) === newsSlot,
    )
    })
  if (dateMatch) return true

  const openPrimaryValues = new Set(
    primaryRows
      .filter((row) => row.open && row.close)
      .map((row) => cardHoursSlotValue(row.open, row.close)),
  )
  if (openPrimaryValues.size !== 1) return false

  const newsValues = new Set(
    newsRows.map((row) => cardHoursSlotValue(row.open, row.close)),
  )
  if (newsValues.size !== 1) return false
  const newsSlot = [...newsValues][0]
  if (newsSlot === 'выходной') return false

  if (!newsRows.every((row) => DATE_OR_RANGE_LABEL.test(row.days.trim()))) {
    return false
  }

  return openPrimaryValues.has(newsSlot)
}

/** Hide «открытые dd.mm» on detail when scrape already shows open hours in `periods`. */
export function isOpeningDayNoteRedundant(hours: HoursSnapshot | undefined): boolean {
  if (!hours || hours.slopesOpen !== true) return false
  const rows = groupHoursPeriods(hours.periods)
  return Boolean(rows?.some((row) => row.open && row.close))
}

/** Highlighted news-hours line when it adds information beyond the main schedule. */
export function cardNewsHoursOverlayText(
  hours: HoursSnapshot | undefined,
  nowMs: number = Date.now(),
): string | null {
  const live = filterLiveNewsHours(hours, nowMs)
  const text = cardNewsHoursText(live, nowMs)
  if (!text) return null
  if (isNewsHoursRedundantWithPrimary(live)) return null
  return text
}

export function pricesFor(resortId: string, prices: PriceSnapshot[]): PriceSnapshot | undefined {
  return prices.find((p) => p.resortId === resortId)
}

const SCRAPER_NOTE_MARKERS =
  /playwright|\/ssr\b|\bssr\b|snapshot:|github actions|дождаться успешного|не live|status:\s*unavailable|status unavailable|csv виджета|публичн\w*\s+csv|html-сним|\btilda\b|nohref|sev-sklon|без js|виджет на главной|извлечены\s+ocr/i

/**
 * Drop visitor-facing «уточняйте…» / актуальность-disclaimer captions
 * (hours, notes, important, price footnotes). About/footer copy is hardcoded
 * and does not go through this helper.
 */
export function stripUtochnyayteDisclaimers(text: string): string {
  let t = text
  // Parenthetical asides: (уточняйте открытие на сайте)
  t = t.replace(/\s*\([^)]*уточня(?:йте|ть)[^)]*\)/gi, '')
  // Trailing / mid clauses after dash or semicolon that ask to уточняйте / уточнять…
  t = t.replace(/\s*[—–\-;:]\s*[^.—–;:\n]*уточня(?:йте|ть)[^.\n]*(?=[.]|$)/gi, '')
  // «… — уточнять открытие перед выездом»
  t = t.replace(/\s*[—–-]\s*уточня(?:йте|ть)\s+открытие\s+перед\s+выездом\.?/gi, '')
  // Whole sentences that are уточняйте / «актуальн…» / «перед выездом…» disclaimers.
  t = t
    .split(/(?<=[.!…])\s+/)
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false
      if (/уточня(?:йте|ть)/i.test(part) && /сайт|телеграм|telegram|оператор|курорт|режим|открыт/i.test(part)) {
        return false
      }
      if (/^актуальн\w*\s+(?:открытые\s+дни|график|режим|цены)\b/i.test(part)) return false
      if (/перед\s+выездом\s+(?:проверьте|сверьте|сверяйте)/i.test(part)) return false
      if (/это\s+не\s+оферта/i.test(part) && /выезд|сайт/i.test(part)) return false
      return true
    })
    .join(' ')
  return t
    .replace(/\s*…\s*$/g, '')
    .replace(/\.\s*\./g, '.')
    // Keep intentional `\n` (card/detail schedule & lift lines); collapse other runs.
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/^[,;.\s]+/, '')
    .trim()
}

/** Important / news card body without актуальность-disclaimer sentences. */
export function publicImportantBody(body: string | null | undefined): string | null {
  if (!body?.trim()) return null
  const cleaned = stripUtochnyayteDisclaimers(body)
  return cleaned || null
}

/**
 * Drop contact/address sentences that belong in «Контакты» / «Локация»,
 * not under «Цены» (defense if a scraper regresses).
 */
function stripContactClausesFromPriceNote(note: string): string {
  return note
    .split(/(?<=[.!])\s+/)
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false
      // Whole «Контакты: …» blobs (Severny historically stuffed phone/email/address here).
      if (/^контакты\s*:/i.test(part)) return false
      if (/\bконтакты\s+уточняйте\b/i.test(part)) return false
      // Phone / email / street fragments that are not price copy.
      if (/\+7[\d\s()/-]{8,}/.test(part) && /@|ул\.|улиц|посёл|посел|городск/i.test(part)) {
        return false
      }
      if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(part) && !/цен|тариф|ски|пасс|₽|руб/i.test(part)) {
        return false
      }
      return true
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Hide scrape-internal price footnotes from the public detail page. */
export function publicPriceNote(note: string | null | undefined): string | null {
  if (!note?.trim()) return null
  if (SCRAPER_NOTE_MARKERS.test(note)) return null
  // Soft-rewrite common tooling phrasing that still slipped into committed data.
  const cleaned = stripUtochnyayteDisclaimers(
    stripContactClausesFromPriceNote(
      note
        .replace(/\bsnow-park\b/gi, 'сноупарка')
        .replace(/\bski-?pass\b/gi, 'ски-пасс')
        .replace(/\s*извлечены\s+ocr\s+из\s+скана\s+pdf[^.;]*/gi, ' со скана прейскуранта')
        .replace(/\s+/g, ' ')
        .trim(),
    ),
  )
  return cleaned || null
}

/**
 * Normalize accidental /en/ paths in user-visible Russian copy.
 * Raw URLs are turned into hyperlinks by LinkedText / ExternalLink — not shown as slash text.
 */
export function localizePublicText(text: string): string {
  return stripUtochnyayteDisclaimers(
    text
      .replace(/https?:\/\/igora\.ru\/(?:en\/)?working-hours\/?/gi, 'https://igora.ru/work/')
      .replace(/\/(?:en\/)?working-hours/gi, '/work')
      // Drop scrape/tooling asides that must never reach visitors.
      .replace(/\s*\(виджет[^)]*\)/gi, '')
      .replace(/\s*\(CSV[^)]*\)/gi, '')
      .replace(/\s*;?\s*без\s+JS\s+недоступен/gi, '')
      .replace(/\bsnow-park\b/gi, 'сноупарка')
      // Keep intentional `\n` (Krasnoe lift lines, card schedules); collapse other runs.
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .trim(),
  )
}

export function operationalImportant(items: ImportantItem[]): ImportantItem[] {
  const deduped: ImportantItem[] = []
  const seenResortWarn = new Set<string>()

  // Same exclusions as `/news`: chrome + evergreen off-season status cards.
  const sorted = filterImportantFeedItems(items).sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'warn' ? -1 : 1
    // Prefer real publication dates over scrape stamps when ordering.
    const aPub = a.publishedAt ? new Date(a.publishedAt).getTime() : 0
    const bPub = b.publishedAt ? new Date(b.publishedAt).getTime() : 0
    if (aPub !== bPub) return bPub - aPub
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  })

  for (const item of sorted) {
    // Prefer a single warn per resort (drops older Lazurnye duplicate).
    if (item.severity === 'warn' && item.resortId) {
      if (seenResortWarn.has(item.resortId)) continue
      seenResortWarn.add(item.resortId)
    }
    deduped.push(item)
  }

  return deduped
}

/** Normalize title+body for feed collision checks (RU near-duplicates). */
function normalizeFeedText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/["«»„“”']/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeFeedUrl(url: string | undefined): string {
  if (!url) return ''
  try {
    const u = new URL(url)
    u.hash = ''
    u.search = ''
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '') || '/'}`
  } catch {
    return url.trim().toLowerCase()
  }
}

function feedSourceRank(item: ImportantItem): number {
  const url = item.sourceUrl || ''
  if (/t\.me\//i.test(url)) return 20
  if (/vk\.com\//i.test(url)) return 30
  if (url) return 10
  return 40
}

/** Parsed `publishedAt`, or null when absent/unparseable (undated news). */
function publishedTimestamp(item: ImportantItem): number | null {
  if (!item.publishedAt) return null
  const time = new Date(item.publishedAt).getTime()
  return Number.isFinite(time) ? time : null
}

/** Parsed scrape stamp for undated items; 0 when unparseable. */
function updatedTimestamp(item: ImportantItem): number {
  const time = new Date(item.updatedAt).getTime()
  return Number.isFinite(time) ? time : 0
}

/**
 * Feed order: every dated item before any undated one; dated by `publishedAt`
 * desc, undated by scrape stamp desc, `id` as stable tie-break.
 */
function compareFeedOrder(a: ImportantItem, b: ImportantItem): number {
  const aPub = publishedTimestamp(a)
  const bPub = publishedTimestamp(b)
  if (aPub !== null || bPub !== null) {
    if (aPub === null) return 1
    if (bPub === null) return -1
    if (aPub !== bPub) return bPub - aPub
    return a.id.localeCompare(b.id)
  }
  const aUpdated = updatedTimestamp(a)
  const bUpdated = updatedTimestamp(b)
  if (aUpdated !== bUpdated) return bUpdated - aUpdated
  return a.id.localeCompare(b.id)
}

function feedTextsCollide(a: ImportantItem, b: ImportantItem): boolean {
  const ua = normalizeFeedUrl(a.sourceUrl)
  const ub = normalizeFeedUrl(b.sourceUrl)
  if (ua && ub && ua === ub) return true
  if (a.resortId && b.resortId && a.resortId !== b.resortId) return false
  const ta = normalizeFeedText(`${a.title || ''} ${a.body || ''}`)
  const tb = normalizeFeedText(`${b.title || ''} ${b.body || ''}`)
  if (!ta || !tb || ta.length < 12 || tb.length < 12) return false
  if (ta === tb) return true
  const aTitle = normalizeFeedText(a.title || '')
  const bTitle = normalizeFeedText(b.title || '')
  if (aTitle.length >= 12 && bTitle.length >= 12) {
    if (ta.includes(bTitle) || tb.includes(aTitle)) return true
  }
  return false
}

/**
 * Full news feed for `/news`: non-chrome Important items, newest first
 * (dated items by publication, undated after them by scrape stamp). Drops
 * evergreen managed off-season status cards (badge-only) and URL/text
 * collisions across sources.
 */
export function allImportantNews(items: ImportantItem[]): ImportantItem[] {
  const sorted = filterImportantFeedItems(items).sort((a, b) => {
    const rank = feedSourceRank(a) - feedSourceRank(b)
    if (rank !== 0) return rank
    const aTime = new Date(importantDateIso(a)).getTime()
    const bTime = new Date(importantDateIso(b)).getTime()
    if (aTime !== bTime) return bTime - aTime
    return a.id.localeCompare(b.id)
  })

  const deduped: ImportantItem[] = []
  for (const item of sorted) {
    if (deduped.some((k) => feedTextsCollide(k, item))) continue
    deduped.push(item)
  }

  // Dedupe can drop items, so re-assert the strict dated → undated order.
  return deduped.sort(compareFeedOrder)
}

/**
 * Active-card slopes status from scrape «open» and live news signals (see
 * collectSlopeSignals). No signal → null: the status is simply not shown.
 */
export function slopesBadgeLabel(
  resortId: string,
  hours: HoursSnapshot | undefined,
  important: ImportantItem[],
  now: Date = new Date(),
): SlopesLabel | null {
  return resolveSlopesStatus(collectSlopeSignals(resortId, hours, important, now))
}

/**
 * Resort-page note «открытые dd.mm» while openYmd ≥ today (MSK);
 * hidden after the opening day. Sticky «Работает» is separate.
 */
export function resortOpeningDayNote(
  resortId: string,
  important: ImportantItem[],
  now: Date = new Date(),
): string | null {
  return resortOpeningDayNoteFromTags(resortId, important, now)
}
