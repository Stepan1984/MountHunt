/**
 * Types for the static lifts/slopes catalog and future runtime flags.
 *
 * Source of truth for catalog data: `scripts/scrape/lib/facility-catalog.mjs`.
 * This module is types-only for now — not imported by pages/components.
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

/** Runtime open/closed flags for a catalog entity (scrape layer, future). */
export type FacilityStatus = 'open' | 'closed' | 'unknown'

/**
 * Optional per-resort runtime status. Keys are FacilityEntity.id values
 * from the static catalog. Not generated or wired yet.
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
