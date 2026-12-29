import { cleanText } from './parse.mjs'

/** @param {number} n */
function pad2(n) {
  return String(n).padStart(2, '0')
}

/**
 * Parse a holiday date label like «31 декабря», «1 января», «2 - 9 января».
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
 * Parse extracted holiday rows and drop rows whose endDate has passed in MSK.
 * @param {{ label: string, open: string, close: string }[]} rows
 * @param {{ startYear: number, endYear: number }} anchor
 * @param {number} [nowMs]
 * @returns {{ days: string, open: string, close: string, endDate: string }[]}
 */
export function buildHolidayPeriods(rows, anchor, nowMs = Date.now()) {
  const todayMsk = new Date(nowMs + 3 * 3600_000).toISOString().slice(0, 10)
  const periods = []
  for (const row of rows) {
    const date = parseHolidayDateLabel(row.label, anchor)
    if (!date || date.endDate < todayMsk) continue
    const open = cleanText(row.open)
    const close = cleanText(row.close)
    if (!open || !close) continue
    periods.push({ days: date.days, open, close, endDate: date.endDate })
  }
  return periods
}
