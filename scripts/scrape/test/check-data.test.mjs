import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergeSnapshot } from '../lib/parse.mjs'
import { validateData, monitor } from '../lib/check-data.mjs'

const first = '2026-01-01T10:00:00Z'
const second = '2026-01-02T10:00:00Z'
const snapshot = { resortId: 'x', status: 'ok', scrapedAt: first }
const blank = () => ({ resortId: 'x', status: 'pending', items: [] })
const fixture = () => ({
  resorts: [{ id: 'x', name: 'X', lat: 60, lon: 30, status: 'active' }],
  prices: [{ ...snapshot, currency: 'RUB', items: ['A', 'B'].map(title => ({ title, price: 123, unit: 'час' })) }],
  hours: [{ ...snapshot, summary: '', periods: [{ days: 'пн', open: '9:00', close: '21:00' }] }],
  important: [],
  cardTags: { mode: 'rules', updatedAt: first, resorts: {} },
  meta: { updatedAt: first, resortsScraped: [{ id: 'x', hours: 'ok', prices: 'ok' }] },
})

test('fallback preserves last success, including no prior success', () => {
  const fail = { status: 'failed', scrapedAt: second }
  for (const prev of [undefined, blank(), fixture().prices[0]]) {
    const row = mergeSnapshot(prev, fail, 'x', blank)
    assert.equal(row.lastAttemptAt, second)
    assert.equal(row.scrapedAt, prev?.scrapedAt ?? null)
    assert.deepEqual(row.items, prev?.items ?? [])
    const ok = mergeSnapshot(row, snapshot, 'x', blank)
    assert.equal(ok.lastAttemptAt, first)
    assert.equal(ok.status, 'ok')
  }
})

test('valid data and closed day are accepted', () => {
  const data = fixture()
  data.hours[0].periods.push({ days: 'вт', open: '', close: 'техдень' })
  validateData(data)
})

for (const [name, change] of Object.entries({
  duplicate: d => d.resorts.push(d.resorts[0]),
  link: d => d.hours[0].resortId = 'absent',
  coordinate: d => d.resorts[0].lat = 91,
  status: d => d.hours[0].status = 'new',
  time: d => d.hours[0].periods[0].close = '12:60',
  date: d => d.prices[0].scrapedAt = '2026-02-30T00:00:00Z',
  price: d => d.prices[0].items[0].price = -1,
  unit: d => d.prices[0].items[0].unit = 'кг',
  empty: d => d.prices[0].items = [],
  tags: d => d.cardTags.resorts.x = [{ id: 'invalid' }],
})) {
  test('reject invalid ' + name, () => {
    const data = fixture()
    change(data)
    assert.throws(() => validateData(data))
  })
}

test('repeated failure, recovery, tariff loss and independent hourly state', () => {
  const prev = fixture()
  const data = fixture()
  data.prices[0].items.pop()
  data.meta.updatedAt = second
  data.meta.resortsScraped[0].hours = 'failed'
  prev.meta.monitoring = { daily: { x: { consecutiveFailures: 1, lastSuccessAt: first } }, hourly: {} }
  const { monitoring, warnings, summary } = monitor(data, prev, 'daily')
  assert.equal(monitoring.daily.x.consecutiveFailures, 2)
  assert.equal(monitoring.daily.x.lastSuccessAt, first)
  assert.deepEqual(monitoring.hourly, {})
  assert.match(summary, /B/)
  assert.ok(warnings.length >= 2)
  data.meta.monitoring = monitoring
  const recovery = monitor(prev, data, 'daily')
  assert.equal(recovery.monitoring.daily.x.consecutiveFailures, 0)
  data.meta.importantResults = [{ id: 'x', ok: false, error: 'network' }]
  data.meta.importantLastAttemptAt = second
  const hourly = monitor(data, data, 'hourly')
  assert.equal(hourly.monitoring.hourly.x.consecutiveFailures, 1)
  assert.equal(hourly.monitoring.daily.x.consecutiveFailures, 2)
})

test('hourly overlay cannot refresh or lose primary scrape timestamps', async () => {
  const { applyNewsHoursToSnapshot } = await import('../lib/news-hours.mjs')
  const news = { summary: 'пн 9:00–21:00', periods: fixture().hours[0].periods }
  for (const scrapedAt of [null, first]) {
    const prev = { ...snapshot, status: 'failed', scrapedAt, lastAttemptAt: second }
    const next = applyNewsHoursToSnapshot(prev, news, 'x')
    assert.equal(next.scrapedAt, scrapedAt)
    assert.equal(next.lastAttemptAt, second)
  }
})

test('validate monitoring dates, links and counters', () => {
  const data = fixture()
  data.meta.monitoring = { daily: { x: { lastSuccessAt: first, lastAttemptAt: second, consecutiveFailures: 1 } } }
  validateData(data)
  data.meta.monitoring.daily.x.consecutiveFailures = -1
  assert.throws(() => validateData(data))
  data.meta.monitoring.daily.x.consecutiveFailures = 1
  data.meta.monitoring.daily.x.lastSuccessAt = 'invalid'
  assert.throws(() => validateData(data))
  delete data.meta.monitoring
  data.meta.importantResults = [{ id: 'unknown', ok: true }]
  assert.throws(() => validateData(data))
})

test('first monitored failure keeps the known previous success', () => {
  const data = fixture()
  data.meta.resortsScraped[0].hours = 'failed'
  data.meta.updatedAt = second
  const report = monitor(data, fixture(), 'daily')
  assert.equal(report.monitoring.daily.x.lastSuccessAt, first)
  assert.equal(report.warnings.length, 0)
})
