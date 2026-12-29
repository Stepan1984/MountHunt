import { useEffect, useState } from 'react'
import { nextFreshnessDelayMs } from './freshness'
import type { CardTagsDocument, HoursSnapshot } from '../types'
import { nextCardTagExpiryDelayMs } from './card-tags'
import { nextHolidayExpiryDelayMs } from './hours'

/** Re-check at least this often: catches clock drift and browser timer clamping. */
const MAX_TIMER_MS = 6 * 60 * 60 * 1000
/** Grace so the wall clock is safely past `expiresAt` when the timer fires. */
const EXPIRY_GRACE_MS = 500

/**
 * A `now` that advances when the nearest card-tag expiry passes.
 *
 * Badges are filtered at render time, so without this a tab opened before
 * midnight would keep an expired badge until the next navigation.
 */
export function useCardTagClock(
  doc: CardTagsDocument | null | undefined,
  resortId: string,
  hoursAt?: string | null,
  pricesAt?: string | null,
  hours?: Pick<HoursSnapshot, 'holidayPeriods'> | null,
): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const bump = () => setNow(new Date())
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') bump()
    }
    window.addEventListener('focus', bump)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('focus', bump)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  const holidayPeriods = hours?.holidayPeriods

  // Refreshes and navigation can replace the snapshot between timer ticks.
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(new Date()), 0)
    return () => window.clearTimeout(timer)
  }, [doc, resortId, hoursAt, pricesAt, holidayPeriods])

  useEffect(() => {
    if (!resortId) return
    const delay = Math.min(
      nextCardTagExpiryDelayMs(doc, resortId, now) ?? Infinity,
      nextFreshnessDelayMs(now, hoursAt, pricesAt) ?? Infinity,
      nextHolidayExpiryDelayMs(hours, now) ?? Infinity,
    )
    if (!Number.isFinite(delay)) return
    const timer = window.setTimeout(
      () => setNow(new Date()),
      Math.min(delay + EXPIRY_GRACE_MS, MAX_TIMER_MS),
    )
    return () => window.clearTimeout(timer)
  }, [doc, resortId, now, hoursAt, pricesAt, hours, holidayPeriods])

  return now
}
