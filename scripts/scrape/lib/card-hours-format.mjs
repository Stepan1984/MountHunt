/**
 * Canonical resort-card hours formatting.
 * Keep in sync with src/lib/data.ts (formatCardHoursFromPeriods / normalizeCardHoursSummary).
 *
 * Rules:
 * - one day-group per line (join with `\n`, no `;`)
 * - weekdays as пн вт ср чт пт сб вс
 * - Monday-first order when days are parseable
 * - group consecutive same-hours days (пн–пт, сб–вс) or comma for gaps
 */

import { filterLiveNewsHours, newsDayLabelToUtcMs } from './news-hours.mjs'

export { filterLiveNewsHours } from './news-hours.mjs'

export const WEEKDAY_NAMES = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']

const DAY_INDEX = {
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

/** @param {string | null | undefined} raw */
export function normalizeCardTime(raw) {
  const s = (raw || '').trim().replace(/\./g, ':')
  if (!s) return ''
  const m = s.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return s
  return `${Number(m[1])}:${m[2]}`
}

/**
 * @param {string} raw
 * @returns {{ indices: number[] | null, label: string, note: string, holidayExtra: string }}
 */
export function parseCardDaysLabel(raw) {
  let days = (raw || '')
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
  let holidayExtra = ''

  if (!lower) return { indices: null, label: '', note, holidayExtra }

  if (/^будни$|^будние(?:\s+дни)?$/.test(lower)) {
    return { indices: [0, 1, 2, 3, 4], label: 'пн–пт', note, holidayExtra }
  }
  if (/^выходные и праздники$/.test(lower)) {
    return { indices: [5, 6], label: 'сб–вс', note, holidayExtra: ' и праздники' }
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
      const indices = []
      for (let i = a; i <= b; i++) indices.push(i)
      return { indices, label: formatDayIndices(indices), note, holidayExtra }
    }
  }

  const parts = lower.split(/\s*,\s*/).map((p) => p.trim()).filter(Boolean)
  if (parts.length >= 1 && parts.every((p) => DAY_INDEX[p] != null)) {
    const indices = [...new Set(parts.map((p) => DAY_INDEX[p]))].sort((a, b) => a - b)
    return { indices, label: formatDayIndices(indices), note, holidayExtra }
  }

  const cleaned = days
    .replace(/\s*[-−—]\s*/g, '–')
    .replace(/\s+/g, ' ')
    .trim()
  return { indices: null, label: cleaned, note, holidayExtra }
}

/** @param {number[]} indices */
export function formatDayIndices(indices) {
  if (!indices.length) return ''
  const sorted = [...new Set(indices)].sort((a, b) => a - b)
  /** @type {string[]} */
  const ranges = []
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

/**
 * Drop trailing dots on weekday abbrs («пн., вт.» → «пн, вт»).
 * Keep in sync with src/lib/data.ts `stripWeekdayAbbrDots`.
 * @param {string} days
 */
export function stripWeekdayAbbrDots(days) {
  // No `\b` — JS word boundaries are ASCII-only and miss Cyrillic abbrs.
  return String(days || '')
    .replace(/(пн|вт|ср|чт|пт|сб|вс)\./gi, '$1')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * @param {{ open: string, close: string }} slot
 */
function hoursValue(slot) {
  return slot.open && slot.close ? `${slot.open}–${slot.close}` : 'выходной'
}

/**
 * Merge consecutive same-schedule weekdays and abbreviate day labels.
 * Keep in sync with src/lib/data.ts `groupHoursPeriods`.
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {{ days: string, open: string, close: string }[] | null}
 */
export function groupHoursPeriods(periods, options = undefined) {
  if (!periods?.length) return null
  const perDay = options?.perDay ?? false

  /** @type {{ open: string, close: string, note: string, holidayExtra: string }[][]} */
  const daySlots = Array.from({ length: 7 }, () => [])
  /** @type {{ label: string, open: string, close: string }[]} */
  const extras = []

  for (const p of periods) {
    const parsed = parseCardDaysLabel(p.days || '')
    if (!parsed.label && !parsed.indices) continue
    const open = normalizeCardTime(p.open)
    const close = normalizeCardTime(p.close)
    if (open && close) {
      const openMins = cardTimeToMinutes(open)
      const closeMins = cardTimeToMinutes(close)
      if (openMins != null && closeMins != null && openMins === closeMins) continue
    }

    if (parsed.indices) {
      const slot = {
        open,
        close,
        note: parsed.note,
        holidayExtra: parsed.holidayExtra,
      }
      for (const i of parsed.indices) {
        const exists = daySlots[i].some(
          (s) =>
            s.open === slot.open &&
            s.close === slot.close &&
            s.note === slot.note &&
            s.holidayExtra === slot.holidayExtra,
        )
        if (!exists) daySlots[i].push(slot)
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
          if (!daySlots[d].length) daySlots[d].push(slot)
        }
      }
    }
  }

  const hasWeekdaySlots = daySlots.some((s) => s.length > 0)

  /** @type {{ days: string, open: string, close: string }[]} */
  const rows = []

  if (perDay && hasWeekdaySlots) {
    for (let i = 0; i < 7; i++) {
      const slots = daySlots[i]
      if (!slots.length) {
        rows.push({ days: WEEKDAY_NAMES[i], open: '', close: '' })
        continue
      }
      for (const slot of slots) {
        let days = WEEKDAY_NAMES[i]
        if (slot.holidayExtra && (i === 5 || i === 6)) days += slot.holidayExtra
        if (slot.note) days = `${days} ${slot.note}`
        rows.push({ days, open: slot.open, close: slot.close })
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
    const slots = daySlots[i]
    if (!slots.length) {
      i++
      continue
    }
    const slotKey = slots.map(hoursValue).join('|')
    let j = i
    while (
      j + 1 < 7 &&
      daySlots[j + 1].length > 0 &&
      daySlots[j + 1].map(hoursValue).join('|') === slotKey
    ) {
      j++
    }
    const indices = []
    for (let k = i; k <= j; k++) indices.push(k)
    const notes = new Set()
    let holidayExtra = ''
    for (let k = i; k <= j; k++) {
      for (const s of daySlots[k]) {
        if (s.note) notes.add(s.note)
        if (s.holidayExtra) holidayExtra = s.holidayExtra
      }
    }
    const note = notes.size === 1 ? [...notes][0] : ''
    let days = formatDayIndices(indices) + holidayExtra
    if (note) days = `${days} ${note}`
    for (const slot of slots) {
      rows.push({ days, open: slot.open, close: slot.close })
    }
    i = j + 1
  }

  for (const ex of extras) {
    rows.push({ days: ex.label, open: ex.open, close: ex.close })
  }

  return rows.length ? rows : null
}

/**
 * Canonical multi-line card schedule from structured periods.
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {string | null}
 */
export function formatCardHoursFromPeriods(periods) {
  const rows = groupHoursPeriods(periods)
  if (!rows?.length) return null
  /** @type {{ days: string, values: string[] }[]} */
  const lines = []
  for (const r of rows) {
    const value = hoursValue(r)
    const last = lines[lines.length - 1]
    if (last && last.days === r.days) {
      last.values.push(value)
    } else {
      lines.push({ days: r.days, values: [value] })
    }
  }
  return lines.map((l) => `${l.days}: ${l.values.join(', ')}`).join('\n')
}

/** Date or date-range label: «30.11–06.12», «25.11.2026». */
const DATE_OR_RANGE_LABEL =
  /^\d{1,2}\.\d{1,2}(?:\.\d{2,4})?(?:\s*[–\-−—]\s*\d{1,2}\.\d{1,2}(?:\.\d{2,4})?)?$/

/**
 * True when `days` is a named lift/slope label (not weekday, not ежедневно, not a date/range).
 * Card «общее время» and detail grouping only apply when ALL periods pass this.
 * @param {string | null | undefined} days
 */
export function isNamedFacilityPeriod(days) {
  const parsed = parseCardDaysLabel(days || '')
  if (parsed.indices) return false
  const label = parsed.label.trim()
  if (!label) return false
  if (/^ежедневно$/i.test(label)) return false
  if (DATE_OR_RANGE_LABEL.test(label)) return false
  return true
}

/**
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 */
export function isNamedFacilityHoursSchedule(periods) {
  if (!periods?.length) return false
  return periods.every((p) => isNamedFacilityPeriod(p.days))
}

/**
 * Label without trailing date note («Кресельный … №1 (03.12.2026)» → «Кресельный … №1»).
 * @param {string | null | undefined} days
 */
export function facilityDisplayName(days) {
  return parseCardDaysLabel(days || '').label
}

/** @param {string} t */
function cardTimeToMinutes(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

/** @param {number} mins */
function minutesToCardTime(mins) {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return `${h}:${String(m).padStart(2, '0')}`
}

/**
 * Igora card schedule: per-day union of slopes, open–close intersection
 * among slopes that operate that day.
 * @param {{ name?: string, periods?: { days?: string, open?: string, close?: string }[] }[]} slopes
 * @returns {{ days: string, open: string, close: string }[] | null}
 */
export function mergeIgoraSlopeHoursForCard(slopes) {
  if (!Array.isArray(slopes) || !slopes.length) return null

  /** @type {{ openMins: number, closeMins: number }[][]} */
  const dayWindows = Array.from({ length: 7 }, () => [])

  for (const slope of slopes) {
    /** @type {({ openMins: number, closeMins: number } | null)[]} */
    const slopeDays = Array.from({ length: 7 }, () => null)
    for (const p of slope.periods || []) {
      const parsed = parseCardDaysLabel(p.days || '')
      if (!parsed.indices) continue
      const openMins = cardTimeToMinutes(normalizeCardTime(p.open))
      const closeMins = cardTimeToMinutes(normalizeCardTime(p.close))
      if (openMins == null || closeMins == null || openMins >= closeMins) continue
      for (const i of parsed.indices) {
        if (!slopeDays[i]) slopeDays[i] = { openMins, closeMins }
      }
    }
    for (let i = 0; i < 7; i++) {
      const slot = slopeDays[i]
      if (slot) dayWindows[i].push(slot)
    }
  }

  /** @type {{ days: string, open: string, close: string }[]} */
  const raw = []
  for (let i = 0; i < 7; i++) {
    /** @type {{ openMins: number, closeMins: number }[]} */
    const windows = dayWindows[i]
    if (!windows.length) continue
    const maxOpen = Math.max(...windows.map((w) => w.openMins))
    const minClose = Math.min(...windows.map((w) => w.closeMins))
    /** @type {{ openMins: number, closeMins: number }[]} */
    let slots = maxOpen < minClose ? [{ openMins: maxOpen, closeMins: minClose }] : []
    if (!slots.length) {
      // No positive intersection: merge touching/overlapping windows; real
      // gaps stay as separate periods instead of one filled span.
      const sorted = [...windows].sort(
        (a, b) => a.openMins - b.openMins || a.closeMins - b.closeMins,
      )
      for (const w of sorted) {
        const last = slots[slots.length - 1]
        if (last && w.openMins <= last.closeMins) {
          last.closeMins = Math.max(last.closeMins, w.closeMins)
        } else {
          slots.push({ openMins: w.openMins, closeMins: w.closeMins })
        }
      }
    }
    for (const slot of slots) {
      raw.push({
        days: WEEKDAY_NAMES[i],
        open: minutesToCardTime(slot.openMins),
        close: minutesToCardTime(slot.closeMins),
      })
    }
  }
  if (!raw.length) return null
  return groupHoursPeriods(raw)
}

/**
 * Aggregate working facility open/close → «11:00–17:45», or null when not a facility schedule.
 * «Общее время» = min open – max close across periods that have both clocks.
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {string | null}
 */
export function aggregateFacilityHoursForCard(periods) {
  if (!isNamedFacilityHoursSchedule(periods)) return null
  /** @type {string | null} */
  let minOpen = null
  /** @type {string | null} */
  let maxClose = null
  let minMins = Infinity
  let maxMins = -Infinity
  for (const p of periods) {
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
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {{ days: string, open: string, close: string }[] | null}
 */
export function groupPeriodsByIdenticalHours(periods) {
  if (!isNamedFacilityHoursSchedule(periods)) return null
  // Igora-style «Склон №4 · пн–пт»: keep one table row per slope × day band.
  if (periods.some((p) => String(p.days || '').includes('·'))) {
    return periods.map((p) => ({
      days: String(p.days || '').trim(),
      open: normalizeCardTime(p.open),
      close: normalizeCardTime(p.close),
    }))
  }
  /** @type {Map<string, { days: string[], open: string, close: string }>} */
  const groups = new Map()
  for (const p of periods) {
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

/**
 * First-column header for the detail hours table.
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {'Дни' | 'Подъёмники / склоны'}
 */
export function hoursTableLabelColumn(periods) {
  return isNamedFacilityHoursSchedule(periods) ? 'Подъёмники / склоны' : 'Дни'
}

/**
 * Detail lead for facility schedules: drop open-clock lines (shown in the table),
 * keep closed / non-clock notes. Weekday summaries pass through unchanged.
 * @param {string | null | undefined} summary
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {string | null}
 */
export function trimFacilityHoursLead(summary, periods) {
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

function normHoursBlob(text) {
  return text
    .toLowerCase()
    .replace(/[.:;,/|()[\]«»"'\s–—−-]+/g, '')
    .replace(/выходной|закрыто/g, '')
}

/**
 * Drop lead clauses whose open–close ranges are already shown in `periods`
 * (e.g. Крестовский «ежедневно: 10:00–13:00, …» above the same table rows).
 * Keeps season / «сейчас закрыто» / other non-table notes.
 * @param {string | null | undefined} summary
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {string | null}
 */
export function stripPeriodScheduleFromLead(summary, periods) {
  const lead = (summary || '').trim()
  if (!lead) return null
  if (!periods?.length) return lead

  /** @type {Set<string>} */
  const periodSlots = new Set()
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
  const kept = []
  for (const part of parts) {
    const ranges = [...part.matchAll(/(\d{1,2}:\d{2})\s*[–\-−—]\s*(\d{1,2}:\d{2})/g)].map(
      (m) => `${normalizeCardTime(m[1])}–${normalizeCardTime(m[2])}`,
    )
    if (ranges.length && ranges.every((r) => periodSlots.has(r))) {
      let residue = part
      for (const m of part.matchAll(/(\d{1,2}:\d{2})\s*[–\-−—]\s*(\d{1,2}:\d{2})/g)) {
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
 * Visitor-facing hours lead above the detail table.
 * Omits summary that only restates `periods`; strips duplicated session windows.
 * @param {string | null | undefined} summary
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {string | null}
 */
export function hoursLeadText(summary, periods) {
  const lead = isNamedFacilityHoursSchedule(periods)
    ? trimFacilityHoursLead(summary, periods)
    : summary?.trim() || null
  if (!lead) return null
  if (!periods?.length) return lead

  const fromPeriods = periods.map((p) => `${p.days}${p.open}${p.close}`).join('')
  if (normHoursBlob(lead) === normHoursBlob(fromPeriods)) return null

  const looseLead = normHoursBlob(lead.replace(/:/g, ' '))
  const loosePeriods = normHoursBlob(fromPeriods.replace(/:/g, ' '))
  if (looseLead === loosePeriods) return null

  const formatted = formatCardHoursFromPeriods(periods)
  if (formatted && normHoursBlob(lead) === normHoursBlob(formatted)) return null
  if (formatted && looseLead === normHoursBlob(formatted.replace(/:/g, ' '))) return null

  return stripPeriodScheduleFromLead(lead, periods)
}

/**
 * Detail-table rows (scrape-side mirror of src/lib/data.ts).
 * Facility-only schedules are grouped by identical hours.
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {{ days: string, open: string, close: string }[] | null}
 */
export function formatHoursTablePeriods(periods) {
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

const FACILITY_DAY_BAND_SEP = '·'

/**
 * Igora detail: «Склон №4 · пн–пт» rows (one band per period).
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 */
export function isFacilityDayBandHoursSchedule(periods) {
  if (!periods?.length) return false
  return periods.every((p) => String(p.days || '').includes(FACILITY_DAY_BAND_SEP))
}

/**
 * @param {string} days
 */
export function displayDayBandLabel(days) {
  const stripped = stripWeekdayAbbrDots(days)
  return stripped.replace(/(пн|вт|ср|чт|пт|сб|вс)/gi, (m) => {
    const lower = m.toLowerCase()
    return lower.charAt(0).toUpperCase() + lower.slice(1)
  })
}

/**
 * @param {string} days
 * @param {string} open
 * @param {string} close
 */
export function facilityHoursPillLabel(days, open, close) {
  const openN = normalizeCardTime(open)
  const closeN = normalizeCardTime(close)
  const slot =
    openN && closeN ? `${openN}–${closeN}` : 'выходной'
  return `${displayDayBandLabel(days)} ${slot}`
}

/**
 * Group Igora per-slope × day-band periods into one card row per slope.
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} periods
 * @returns {{ name: string, slots: { days: string, open: string, close: string }[] }[] | null}
 */
export function formatFacilityHoursCards(periods) {
  if (!isFacilityDayBandHoursSchedule(periods)) return null
  /** @type {string[]} */
  const order = []
  /** @type {Map<string, { days: string, open: string, close: string }[]>} */
  const map = new Map()
  for (const p of periods) {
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
    map.get(name).push({ days, open, close })
  }
  if (!order.length) return null
  return order.map((name) => ({ name, slots: map.get(name) }))
}

/**
 * Join schedule segments with `\n` (and trim). No trailing/separating `;`.
 * @param {string[]} parts
 */
export function joinCardHoursParts(parts) {
  return parts
    .map((p) => p.trim().replace(/;+\s*$/g, '').trim())
    .filter(Boolean)
    .join('\n')
}

/**
 * Reformat a free-text summary into card style (abbr, Mon-first, grouping, line breaks).
 * Non-weekday segments (lift names etc.) keep order and only get `\n` joins.
 * @param {string} text
 */
export function reformatCardHoursSummaryText(text) {
  const segments = text
    .split(/\s*;\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!segments.length) return ''

  /** @type {{ days: string, open: string, close: string }[]} */
  const periods = []
  /** @type {string[]} */
  const opaque = []

  for (const seg of segments) {
    const m = seg.match(/^(.+?):\s*(.+)$/)
    if (!m) {
      opaque.push(seg)
      continue
    }
    let days = m[1].trim()
    let rest = m[2].trim()
    // Drop trailing prose after a time range («…21:00. Щётки…»).
    rest = rest.replace(
      /^(\d{1,2}:\d{2}\s*[–\-−—]\s*\d{1,2}:\d{2}).*$/,
      '$1',
    )
    const oc = rest.match(
      /^(\d{1,2}:\d{2})\s*[–\-−—]\s*(\d{1,2}:\d{2})$/,
    )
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
  const parts = []
  if (formatted) parts.push(...formatted.split(/\n/))
  parts.push(...opaque)
  return joinCardHoursParts(parts)
}

/**
 * @param {{ days: string, open: string, close: string }} row
 */
function periodRowKey(row) {
  return `${row.days}\t${normalizeCardTime(row.open)}\t${normalizeCardTime(row.close)}`
}

/** @param {number} dayMs UTC midnight ms */
function weekdayIndexFromUtcDayMs(dayMs) {
  const dow = new Date(dayMs).getUTCDay()
  return dow === 0 ? 6 : dow - 1
}

/**
 * @param {{ cardPeriods?: { days?: string, open?: string, close?: string }[], periods?: { days?: string, open?: string | null, close?: string | null }[] }} hours
 */
function primaryScheduleRowsForNewsCompare(hours) {
  if (hours.cardPeriods?.length) return hours.cardPeriods
  if (hours.periods?.some((p) => String(p.days || '').includes(FACILITY_DAY_BAND_SEP))) {
    const seen = new Set()
    /** @type {{ days: string, open: string, close: string }[]} */
    const bands = []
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
    return groupHoursPeriods(bands) || bands
  }
  return groupHoursPeriods(hours.periods)
}

/** @param {{ days: string, open: string, close: string }} row @param {number} wi */
function primaryRowCoversWeekday(row, wi) {
  const parsed = parseCardDaysLabel(row.days || '')
  return Boolean(parsed.indices?.includes(wi))
}

/**
 * @param {{ days?: string, open?: string | null, close?: string | null }[] | undefined} newsPeriods
 * @param {string | null | undefined} newsSummary
 */
function groupedNewsScheduleRows(newsPeriods, newsSummary) {
  const fromPeriods = groupHoursPeriods(newsPeriods)
  if (fromPeriods?.length) return fromPeriods
  const raw = (newsSummary || '').trim()
  if (!raw) return null
  /** @type {{ days: string, open: string, close: string }[]} */
  const parsed = []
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
 * Keep in sync with src/lib/data.ts `isNewsHoursRedundantWithPrimary`.
 * @param {{ periods?: { days?: string, open?: string | null, close?: string | null }[], newsPeriods?: { days?: string, open?: string | null, close?: string | null }[], newsSummary?: string | null } | null | undefined} hours
 */
export function isNewsHoursRedundantWithPrimary(hours) {
  if (!hours) return false
  const primaryRows = primaryScheduleRowsForNewsCompare(hours)
  if (!primaryRows?.length) return false

  const newsRows = groupedNewsScheduleRows(hours.newsPeriods, hours.newsSummary)
  if (!newsRows?.length) return false

  const weeklyRange = String(newsRows[0]?.days || '').trim()
  if (
    hours.cardPeriods?.length &&
    newsRows.length === 1 &&
    /^\d{1,2}\.\d{1,2}\s*[–-]\s*\d{1,2}\.\d{1,2}$/.test(weeklyRange)
  ) {
    return true
  }

  const primaryKeys = new Set(primaryRows.map((row) => periodRowKey(row)))
  if (newsRows.every((row) => primaryKeys.has(periodRowKey(row)))) {
    return true
  }

  const publishedAt = hours.scrapedAt || null
  const matchDateToPrimaryBands =
    Boolean(hours.cardPeriods?.length) ||
    Boolean(hours.periods?.some((p) => String(p.days || '').includes(FACILITY_DAY_BAND_SEP)))
  const dateMatch =
    matchDateToPrimaryBands &&
    newsRows.every((newsRow) => {
    if (primaryKeys.has(periodRowKey(newsRow))) return true
    const dayLabel = String(newsRow.days || '').trim()
    if (!DATE_OR_RANGE_LABEL.test(dayLabel)) return false
    const dayMs = newsDayLabelToUtcMs(dayLabel, publishedAt)
    if (dayMs == null) return false
    const wi = weekdayIndexFromUtcDayMs(dayMs)
    const newsSlot = hoursValue(newsRow)
    if (newsSlot === 'выходной') return false
    return primaryRows.some(
      (row) => primaryRowCoversWeekday(row, wi) && hoursValue(row) === newsSlot,
    )
  })
  if (dateMatch) return true

  const openPrimaryValues = new Set(
    primaryRows.filter((row) => row.open && row.close).map((row) => hoursValue(row)),
  )
  if (openPrimaryValues.size !== 1) return false
  const newsValues = new Set(newsRows.map((row) => hoursValue(row)))
  if (newsValues.size !== 1) return false
  const [newsSlot] = [...newsValues]
  if (newsSlot === 'выходной') return false
  if (!newsRows.every((row) => DATE_OR_RANGE_LABEL.test(String(row.days || '').trim()))) {
    return false
  }
  return openPrimaryValues.has(newsSlot)
}

/**
 * @param {object | null | undefined} hours
 */
function cardNewsHoursText(hours) {
  if (!hours) return null
  const fromPeriods = formatCardHoursFromPeriods(hours.newsPeriods)
  if (fromPeriods) return fromPeriods
  const raw = (hours.newsSummary || '').trim()
  if (!raw) return null
  const cleaned = reformatCardHoursSummaryText(raw)
  return cleaned || null
}

/**
 * @param {object | null | undefined} hours
 * @param {number} [nowMs]
 */
export function cardNewsHoursOverlayText(hours, nowMs = Date.now()) {
  const live = filterLiveNewsHours(hours, nowMs)
  const text = cardNewsHoursText(live)
  if (!text) return null
  if (isNewsHoursRedundantWithPrimary(live)) return null
  return text
}
