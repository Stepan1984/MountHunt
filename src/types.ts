export type ResortStatus = 'active' | 'unclear' | 'closed'

/**
 * In-resort amenity (щётки, подушка и т.п.) — section on the resort page,
 * never a separate catalog resort.
 */
export type ResortFeature = {
  id: string
  title: string
  /** Short visitor blurb (plain Russian). */
  summary: string
  /** e.g. «Круглый год», «Лето / межсезонье». */
  season?: string
  hoursSummary?: string
  periods?: { days: string; open: string; close: string }[]
  /** Feature-specific tariffs (flat rows). */
  prices?: { title: string; price: number | null; unit?: string; note?: string }[]
  sourceUrl?: string
  /** Russian link label; falls back to linkLabelForUrl(sourceUrl). */
  sourceLabel?: string
  phone?: string
  note?: string
}

export type Resort = {
  id: string
  name: string
  /** Full address / locality for the Location section (single place). */
  area: string
  city_or_district: string
  lat: number | null
  lon: number | null
  coords_precision?: string
  website: string | null
  webcam_url: string | null
  /** Direct player URLs (iframe/HLS/MJPEG). Page links stay in webcam_url. */
  webcam_embeds?: string[]
  community_links?: string[]
  /** Visitor contacts — own «Контакты» block; never mix into prices notes. */
  phone?: string | null
  email?: string | null
  prices_format: string
  prices_url?: string
  /**
   * Outbound booking / payment page. When set, the prices section shows a
   * hyperlink instead of a scraped tariff table (no MountHunt checkout).
   */
  booking_url?: string | null
  status: ResortStatus
  notes: string
  sources: string[]
  /**
   * Extra on-site spots (brushes, jump cushion, …) shown as sections
   * on this resort’s page — not separate map/list entries.
   */
  features?: ResortFeature[]
}

export type HoursSnapshot = {
  resortId: string
  scrapedAt: string | null
  lastAttemptAt?: string | null
  sourceUrl: string | null
  summary: string
  periods?: { days: string; open: string; close: string }[]
  /**
   * Igora: merged alpine slope schedule for resort cards (intersection of hours).
   * Detail page uses per-slope `periods`.
   */
  cardPeriods?: { days: string; open: string; close: string }[]
  /**
   * Dated holiday exceptions (Охта, Пухтолова), shown before the regular
   * schedule on cards/details. `endDate` is YYYY-MM-DD inclusive MSK.
   */
  holidayPeriods?: { days: string; open: string; close: string; endDate: string }[]
  /** Short note clarifying schedule actuality/source, shown next to the schedule. */
  scheduleContext?: string
  status: 'ok' | 'partial' | 'failed' | 'pending'
  /**
   * Alpine slopes open/closed from scrape detectors.
   * true → status «Работает»; false/omit → do not invent open
   * (щётки / подушка are not alpine — stay in summary / brushesOpen).
   */
  slopesOpen?: boolean
  /**
   * Brush / Jib Palace open/closed from scrape detectors.
   * Only meaningful for resorts with brush features; UI shows tags
   * «Щётки открыты» / «Щётки закрыты». Omit when unknown.
   */
  brushesOpen?: boolean
  /**
   * Additive schedule from a fresh resort news post (TG/VK / «Важное»).
   * Shown highlighted on the card and above the main hours table on the detail page.
   * Never replaces `periods` / `summary` from the site scrape.
   */
  newsPeriods?: { days: string; open: string; close: string }[]
  /** Short line for the news overlay, e.g. «28.11: 12:00–21:45». */
  newsSummary?: string
  /** Source URL of the news post that produced the overlay. */
  newsSourceUrl?: string | null
  /**
   * @deprecated Legacy wipe marker («из новости»). No longer written or shown;
   * kept optional for reading old snapshots during migration.
   */
  hoursNote?: string
}

export type PriceItem = {
  title: string
  price: number | null
  unit?: string
  note?: string
  rawText?: string
}

/** One cell in a structured skipass table. */
export type SkipassPriceCell = {
  price: number | null
  note?: string
  rawText?: string
}

/**
 * One row in a skipass group: name + optional duration/rides + prices
 * aligned with the parent group's columns.
 */
export type SkipassRow = {
  name: string
  /** Hours / rides / season window, e.g. «2 часа», «10 проходов». */
  duration?: string
  prices: SkipassPriceCell[]
  note?: string
}

/** Top-level header band spanning leaf columns (e.g. Igora instructor days). */
export type SkipassColumnGroup = {
  label: string
  span: number
}

/**
 * Site-derived skipass block (hourly / per-ride / season).
 * Prefer real section titles from the resort site — do not invent categories.
 */
export type SkipassGroup = {
  category: string
  /** Column headers after name/duration, e.g. «Будни», «Выходные», «Базовый». */
  columns: string[]
  /**
   * Optional two-level header: groups above `columns` (colSpan = span).
   * Spans must sum to `columns.length` (e.g. Будние дни ×3 + Выходные ×3).
   */
  columnGroups?: SkipassColumnGroup[]
  rows: SkipassRow[]
  note?: string
}

export type PriceSnapshot = {
  resortId: string
  scrapedAt: string | null
  lastAttemptAt?: string | null
  sourceUrl: string | null
  currency: 'RUB'
  /** Flat list for cards / fail-soft UI when groups are absent. */
  items: PriceItem[]
  /** Structured tables when the site splits skipasses by category. */
  groups?: SkipassGroup[]
  status: 'ok' | 'partial' | 'failed' | 'pending' | 'unavailable'
  note?: string
}

export type ImportantItem = {
  id: string
  resortId?: string
  title: string
  body?: string
  severity: 'info' | 'warn'
  /**
   * News / schedule / page publication date from the source (shown on cards).
   * Prefer over scrape time — never display scrape stamps on Important cards.
   */
  publishedAt?: string | null
  /** Scrape/write stamp (internal / sort fallback). Not shown on Important cards. */
  updatedAt: string
  sourceUrl?: string
}

export type Meta = {
  versions?: Record<string, string>
  updatedAt: string
  source: string
  note?: string
  /** Last successful «Важное» scrape (hourly job). */
  importantScrapedAt?: string
  importantNote?: string
  /** Last successful card-tags rebuild (hourly job). */
  cardTagsUpdatedAt?: string
}

/** Fixed-taxonomy news badge from public/data/card-tags.json. */
export type CardTagKind = 'warning' | 'closure' | 'status'

export type CardTag = {
  id: string
  kind: CardTagKind
  /** Fixed Ru label from the server catalog — never free-form model text. */
  label: string
  /**
   * Short essence for the resort «Ограничения» block (which slopes/lifts).
   * Written by scrape card-tags from the source news; never invented.
   */
  detail?: string
  /**
   * Optional runtime open/closed flags for FACILITY_CATALOG ids (scrape only).
   * Client uses `detail` for the resort page — do not render a full catalog UI.
   */
  facilities?: {
    lifts?: Record<string, 'open' | 'closed' | 'unknown'>
    slopes?: Record<string, 'open' | 'closed' | 'unknown'>
  }
  severity: 'info' | 'warn'
  sourceItemIds?: string[]
  sourceUrl?: string
  /** Event calendar day (YYYY-MM-DD, MSK) when parsed from the news text. */
  eventDate?: string
  /** ISO expiry (end of source/event day MSK, or sticky sentinel 9999-12-31). Missing/invalid → hidden. */
  expiresAt: string
  updatedAt?: string
}

export type CardTagsDocument = {
  updatedAt: string
  mode: 'rules'
  resorts: Record<string, CardTag[]>
  /** Per-resort facility flags mirrored from the winning partial tag (scrape). */
  facilities?: Record<
    string,
    {
      resortId: string
      lifts?: Record<string, 'open' | 'closed' | 'unknown'>
      slopes?: Record<string, 'open' | 'closed' | 'unknown'>
      updatedAt?: string | null
    }
  >
}

export type DataKey = 'resorts' | 'hours' | 'prices' | 'important' | 'cardTags'

export type SiteData = {
  resorts: Resort[]
  hours: HoursSnapshot[]
  prices: PriceSnapshot[]
  important: ImportantItem[]
  meta: Meta | null
  unavailable: ReadonlySet<DataKey | 'meta'>
  /** Optional — missing file → no news badges (fail-soft). */
  cardTags?: CardTagsDocument | null
}
