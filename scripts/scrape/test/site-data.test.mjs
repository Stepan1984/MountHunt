import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSiteData } from '../../../src/lib/data.ts'
import { freshness, slopeHours, nextFreshnessDelayMs } from '../../../src/lib/freshness.ts'
import { resolveActiveCardStatus } from '../../../src/lib/slopes.ts'

const scrapedAt = '2026-12-01T00:00:00Z'
const after = (hours) => new Date(Date.parse(scrapedAt) + hours * 3600000)
const snapshot = { scrapedAt, lastAttemptAt: after(80).toISOString(), slopesOpen: true }

test('freshness uses last success, not last attempt, and distinguishes each threshold', () => {
  for (const [kind, soft, hard] of [['hours', 24, 72], ['prices', 168, 720], ['slopes', 24, 36]]) {
    assert.equal(freshness(kind, snapshot, after(soft - 1)), 'актуально')
    assert.equal(freshness(kind, snapshot, after(soft)), 'требует уточнения')
    assert.equal(freshness(kind, snapshot, after(hard)), 'возможно устарело')
    assert.equal(freshness(kind, { scrapedAt: null }, after(1)), 'нет информации')
    assert.equal(freshness(kind, { scrapedAt: 'bad' }, after(1)), 'нет информации')
  }
  assert.equal(slopeHours(snapshot, after(35)), snapshot)
  assert.equal(slopeHours(snapshot, after(36)), undefined)
  assert.equal(slopeHours({ slopesOpen: false, scrapedAt: null }, after(2)), undefined)
})

function fixture() {
  const versions = { resorts: '1', hours: '1', prices: '1', important: '1', cardTags: '1' }
  const files = {
    resorts: [{ id: 'a', name: 'Курорт', status: 'active', area: 'Тест', sources: [] }],
    hours: [], prices: [], important: [],
    'card-tags': { updatedAt: scrapedAt, mode: 'rules', resorts: {} },
    meta: { source: 'test', updatedAt: scrapedAt, versions },
  }
  const requests = []
  const read = async (url) => {
    const name = url.split('/').pop().split('.')[0]
    requests.push(name)
    return name in files ? Response.json(files[name]) : new Response('', { status: 404 })
  }
  return { files, requests, read }
}

test('bad optional documents are isolated, invalid catalog is fatal', async () => {
  const { files, read } = fixture()
  delete files.meta
  delete files.hours
  files.prices = [{ resortId: 'a', items: [null] }]
  files.important = [null]
  files['card-tags'].resorts.a = {}
  const data = await loadSiteData(undefined, read)
  assert.equal(data.resorts.length, 1)
  assert.equal(data.meta, null)
  assert.equal(data.cardTags, null)
  assert.deepEqual([...data.unavailable].sort(), ['cardTags', 'hours', 'important', 'meta', 'prices'])
  files.resorts = [{}]
  await assert.rejects(loadSiteData(undefined, read))
})

test('refresh downloads changed files only, keeps last good snapshot and retries failures', async () => {
  const { files, requests, read } = fixture()
  const initial = await loadSiteData(undefined, read)
  requests.length = 0
  const unchanged = await loadSiteData(initial, read)
  assert.deepEqual(requests, ['meta'])
  requests.length = 0
  files.meta.versions.important = '2'
  delete files.important
  const failed = await loadSiteData(unchanged, read)
  assert.deepEqual(requests, ['meta', 'important'])
  assert.equal(failed.important, initial.important)
  assert.ok(failed.unavailable.has('important'))
  requests.length = 0
  files.important = [{ id: 'i', title: 'Новость', severity: 'info', updatedAt: scrapedAt }]
  const next = await loadSiteData(failed, read)
  assert.deepEqual(requests, ['meta', 'important'])
  assert.equal(next.important[0].title, 'Новость')
  assert.equal(next.unavailable.size, 0)
  assert.equal(next.resorts, initial.resorts)
})

test('aged scrape statuses expire independently of news and live tags', () => {
  const params = { resortId: 'a', hours: snapshot, important: [], now: after(25) }
  assert.ok(resolveActiveCardStatus(params).needsCheck)
  params.now = after(36)
  assert.equal(resolveActiveCardStatus(params), null)
  params.hours = { ...snapshot, slopesOpen: false }
  assert.equal(resolveActiveCardStatus(params), null)
  params.untilSeasonTag = { label: 'Закрыто до сезона' }
  assert.ok(resolveActiveCardStatus(params).untilSeason)
  assert.equal(resolveActiveCardStatus(params).needsCheck, false)
  assert.equal(nextFreshnessDelayMs(after(35), scrapedAt), 3600000)
  assert.equal(nextFreshnessDelayMs(after(73), scrapedAt), null)
  assert.equal(nextFreshnessDelayMs(after(167), scrapedAt, scrapedAt), 3600000)
})

test('legacy metadata refreshes news overlays and preserves unchanged prices', async () => {
  const { files, requests, read } = fixture()
  delete files.meta.versions
  const initial = await loadSiteData(undefined, read)
  requests.length = 0
  files.meta.importantScrapedAt = after(2).toISOString()
  const next = await loadSiteData(initial, read)
  assert.deepEqual(requests.sort(), ['hours', 'important', 'meta'])
  assert.equal(next.prices, initial.prices)
})

test('a transient manifest failure does not invalidate known file versions', async () => {
  const { files, requests, read } = fixture()
  const initial = await loadSiteData(undefined, read)
  requests.length = 0
  const meta = files.meta
  delete files.meta
  const offline = await loadSiteData(initial, read)
  assert.equal(offline.resorts, initial.resorts)
  files.meta = meta
  await loadSiteData(offline, read)
  assert.deepEqual(requests, ['meta', 'meta'])
})
