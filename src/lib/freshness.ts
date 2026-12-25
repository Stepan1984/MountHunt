import type { HoursSnapshot, PriceSnapshot } from '../types'

const limits = { hours: [24, 72], prices: [7 * 24, 30 * 24], slopes: [24, 36] }
type Snapshot = Pick<HoursSnapshot | PriceSnapshot, 'scrapedAt'>

export function freshness(kind: keyof typeof limits, snapshot: Snapshot | undefined, now: Date) {
  const age = (now.getTime() - Date.parse(snapshot?.scrapedAt ?? '')) / 3600000
  if (!Number.isFinite(age)) return 'нет информации'
  const [soft, hard] = limits[kind]
  if (age >= hard) return 'возможно устарело'
  if (age >= soft) return 'требует уточнения'
  return 'актуально'
}

// Ignore all scrape-derived signals, including schedule-based fallbacks, after 36 h.
// News and card-tag expiry follow their own rules.
export function slopeHours(hours: HoursSnapshot | undefined, now: Date) {
  const state = freshness('slopes', hours, now)
  return state === 'актуально' || state === 'требует уточнения' ? hours : undefined
}

export function nextFreshnessDelayMs(
  now: Date, hoursAt?: string | null, pricesAt?: string | null,
) {
  const delays = [
    ...[...limits.hours, ...limits.slopes].map((h) => Date.parse(hoursAt ?? '') + h * 3600000),
    ...limits.prices.map((h) => Date.parse(pricesAt ?? '') + h * 3600000),
  ]
    .map((time) => time - now.getTime())
    .filter((delay) => delay > 0)
  return delays.length ? Math.min(...delays) : null
}
