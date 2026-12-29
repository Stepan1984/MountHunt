import type { DataKey } from '../types'

type Row = Record<string, unknown>
const object = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)
const string = (v: unknown): v is string => typeof v === 'string'
const optionalString = (v: unknown) => v == null || string(v)
const strings = (v: unknown) => Array.isArray(v) && v.every(string)
const rows = (v: unknown, valid: (row: Row) => boolean) =>
  Array.isArray(v) && v.every((item) => object(item) && valid(item))
const periods = (v: unknown) =>
  v == null || rows(v, (p) => string(p.days) && string(p.open) && string(p.close))
const holidayPeriods = (v: unknown) =>
  v == null || rows(v, (p) =>
    string(p.days) && string(p.open) && string(p.close) && /^\d{4}-\d{2}-\d{2}$/.test(String(p.endDate ?? '')))
const price = (p: Row) =>
  (p.price === null || Number.isFinite(p.price)) && optionalString(p.note) && optionalString(p.rawText)
const item = (p: Row) => price(p) && string(p.title) && optionalString(p.unit)
const snapshot = (r: Row) =>
  string(r.resortId) && optionalString(r.scrapedAt) && optionalString(r.lastAttemptAt) &&
  optionalString(r.sourceUrl) && string(r.status)

function validResort(r: Row): boolean {
  return string(r.id) && Boolean(r.id.trim()) && string(r.name) && Boolean(r.name.trim()) &&
    ['active', 'closed', 'unclear'].includes(String(r.status)) &&
    ['area', 'city_or_district', 'website', 'webcam_url', 'prices_url', 'booking_url',
      'phone', 'email', 'notes'].every((field) => optionalString(r[field])) &&
    [r.lat, r.lon].every((v) => v == null || Number.isFinite(v)) &&
    [r.webcam_embeds, r.community_links, r.sources].every((v) => v == null || strings(v)) &&
    (r.features == null || rows(r.features, (f) =>
      string(f.id) && string(f.title) && string(f.summary) && periods(f.periods) &&
      ['season', 'hoursSummary', 'sourceUrl', 'sourceLabel', 'phone', 'note'].every((k) => optionalString(f[k])) &&
      (f.prices == null || rows(f.prices, item))))
}

// Validate the shapes consumed by the UI before replacing a working snapshot.
export function validDocument(key: DataKey | 'meta', value: unknown): boolean {
  switch (key) {
    case 'meta':
      return object(value) && string(value.updatedAt) && Number.isFinite(Date.parse(value.updatedAt)) &&
        (value.versions == null || (object(value.versions) && Object.values(value.versions).every(string)))
    case 'resorts':
      return Array.isArray(value) && value.length > 0 && rows(value, validResort)
    case 'hours':
      return rows(value, (r) => snapshot(r) && string(r.summary) &&
        periods(r.periods) && periods(r.cardPeriods) && periods(r.newsPeriods) &&
        holidayPeriods(r.holidayPeriods) && optionalString(r.scheduleContext) &&
        optionalString(r.newsSummary) && (r.slopesOpen == null || typeof r.slopesOpen === 'boolean'))
    case 'prices':
      return rows(value, (r) => snapshot(r) && optionalString(r.note) && rows(r.items, item) &&
        (r.groups == null || rows(r.groups, (g) =>
          string(g.category) && strings(g.columns) && optionalString(g.note) &&
          (g.columnGroups == null || rows(g.columnGroups, (c) => string(c.label) && Number.isInteger(c.span))) &&
          rows(g.rows, (row) => string(row.name) && optionalString(row.duration) &&
            optionalString(row.note) && rows(row.prices, price)))))
    case 'important':
      return rows(value, (r) => string(r.id) && string(r.title) && string(r.updatedAt) &&
        optionalString(r.body) && optionalString(r.sourceUrl) && optionalString(r.resortId) &&
        optionalString(r.publishedAt) && (r.severity === 'info' || r.severity === 'warn'))
    case 'cardTags':
      return object(value) && object(value.resorts) && Object.values(value.resorts).every((list) =>
        rows(list, (r) => string(r.id) && string(r.label) && string(r.expiresAt) &&
          optionalString(r.detail) && optionalString(r.sourceUrl) &&
          (r.sourceItemIds == null || strings(r.sourceItemIds))))
  }
}
