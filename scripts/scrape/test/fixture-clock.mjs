/** Anchor freshness checks to the period covered by the news fixtures. */
export function freezeNewsClock(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T10:00:00Z') })
}
