import type { HoursSnapshot, ImportantItem } from '../types'
import { freshness, slopeHours } from './freshness.ts'
import {
  collectSlopeSignals,
  resolveActiveCardStatus as resolveStatus,
  resolveSlopesStatus,
  resortOpeningDayNote as resortOpeningDayNoteFromTags,
  type SlopesLabel,
} from './card-tags.ts'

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
  return resolveSlopesStatus(collectSlopeSignals(resortId, slopeHours(hours, now), important, now))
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

// A separate live news signal may still justify the same label after a scrape ages.
export function resolveActiveCardStatus(input: {
  resortId: string
  untilSeasonTag: { label: string } | undefined
  hours: HoursSnapshot | undefined
  important: ImportantItem[]
  now: Date
}) {
  const hours = slopeHours(input.hours, input.now)
  const status = resolveStatus({ ...input, hours })
  if (!status) return null
  const needsCheck = freshness('slopes', hours, input.now) === 'требует уточнения' &&
    resolveStatus({ ...input, hours: undefined })?.label !== status.label
  return { ...status, needsCheck }
}
