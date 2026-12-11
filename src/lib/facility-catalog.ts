/**
 * Types for the static lifts/slopes catalog and runtime facility flags.
 *
 * Source of truth for catalog data: `scripts/scrape/lib/facility-catalog.mjs`.
 * Runtime flags are produced by scrape (`facility-status` → card-tags).
 * Pages/components must not import this module to render a full catalog UI —
 * resort essence comes from `CardTag.detail`.
 */

/** Named lift or slope with a stable id (not a bitmap index). */
export type FacilityEntity = {
  id: string
  /** Russian display label as used by the resort («Склон №4», …). */
  label: string
}

/** Static catalog row: what exists at a resort. */
export type ResortFacilityCatalog = {
  resortId: string
  lifts: FacilityEntity[]
  slopes: FacilityEntity[]
}

/** Runtime open/closed flags for a catalog entity (scrape → card-tags). */
export type FacilityStatus = 'open' | 'closed' | 'unknown'

/**
 * Per-resort runtime status. Keys are FacilityEntity.id values
 * from the static catalog. Written into card-tags.json by scrape.
 */
export type ResortFacilityStatus = {
  resortId: string
  lifts?: Record<string, FacilityStatus>
  slopes?: Record<string, FacilityStatus>
  updatedAt?: string | null
}

export const FACILITY_STATUS_VALUES: readonly FacilityStatus[] = [
  'open',
  'closed',
  'unknown',
]
