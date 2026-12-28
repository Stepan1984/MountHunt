import { readFileSync } from 'node:fs'
import { resolveActiveCardStatus } from '../../../src/lib/card-tags.ts'
import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import { freezeNewsClock } from './fixture-clock.mjs'
import { buildResortTags } from '../lib/card-tags.mjs'
import { detectPuhtolovaImportant, mergeImportantFailSoft, mergeImportantFromDailyScrape } from '../lib/important.mjs'
import { PUHT_HOURS_URL, PUHT_NEWS_URL, reconcilePuhtolova, scrapePuhtolovaGora } from '../resorts/puhtolova-gora.mjs'

const resortId = 'puhtolova-gora'
const now = '2026-12-03T10:00:00Z'
const hours = [{ resortId, slopesOpen: false, scrapedAt: '2026-12-03T08:00:00Z' }]
const old = { id: 'puhtolova-off-season', resortId, title: 'Пухтолова гора: сезон закрыт',
  body: 'Сезон закрыт / закрыто до сезона. Горнолыжные склоны откроются с началом нового сезона.', publishedAt: now }
const vk = { id: 'puhtolova-vk-4831', resortId, publishedAt: '2026-12-02T00:00:00Z',
  title: 'Да! Горнолыжный сезон на Пухтоловой Горе уже открыт!',
  body: 'Сегодня работают: основной склон, каток, прокат ватрушек. Остальные склоны откроются по мере накопления снега.' }
const main = `<tr><td rowspan="2">Основной склон</td><td>Подъёмник №1</td><td><span>Работает</span></td></tr>
<tr><td>Подъёмник №2</td><td>Работает</td></tr>`
const mixed = main + '<tr><td>Подъёмники западного склона</td><td>Не работает</td></tr>'
const detect = (rows, news = '') => detectPuhtolovaImportant(news, PUHT_NEWS_URL, {
  hoursHtml: '<table>' + rows + '</table>', hoursUrl: PUHT_HOURS_URL, scrapedAt: now,
})

describe('Puhtolova working status', () => {
  beforeEach(freezeNewsClock)

  test('Puhtolova: both main lifts working outweigh an old closure, mixed table warns', () => {
    const items = detect(mixed, '<p>01.12.2026 Сезон закрыт</p>')
    assert.equal(items[0].sourceUrl, PUHT_HOURS_URL)
    assert.equal(items[0].id, 'puhtolova-season-open')
    assert.match(items[0].body, /основн/i)
    assert.match(items[0].body, /западн/i)
    const { important, hours: next } = reconcilePuhtolova(items, hours)
    assert.equal(next[0].slopesOpen, true)
    assert.equal(next[0].scrapedAt, hours[0].scrapedAt)
    const tags = buildResortTags(resortId, important)
    assert.deepEqual(tags.map(t => t.id), ['restriction.partial'])
    assert.match(tags[0].detail, /основн/i)
  })

  test('Puhtolova: schedules, non-alpine facilities and ambiguous news do not set a status', () => {
    const items = detect('<tr><td>Ватрушки</td><td>Работает</td></tr><tr><td>Ср</td><td>10:00–21:00</td></tr>', '<p>01.12.2026 Скидки</p>')
    assert.deepEqual(items, [])
    const next = reconcilePuhtolova([old], hours)
    assert.deepEqual(next.important, [])
    assert.equal(next.hours[0].slopesOpen, undefined)
  })

  test('Puhtolova: dated opening / closure must be explicit, latest wins', () => {
    const open = '<p>01.12.2026 Открытие сезона: центральный склон открыт!</p>'
    assert.equal(detect('', open)[0].id, 'puhtolova-season-open')
    const [closure] = detect('', open + '<p>02.12.2026 Горнолыжный сезон закрыт</p>')
    assert.equal(closure.id, 'puhtolova-off-season')
    assert.equal(closure.publishedAt, '2026-12-02T00:00:00Z')
  })

  test('Puhtolova: a temporary shutdown is not the end of the season', () => {
    const items = detect('<tr><td>Все горнолыжные склоны</td><td>Не работают</td></tr>')
    assert.equal(items[0].id, 'puhtolova-slopes-closed')
    assert.deepEqual(buildResortTags(resortId, items), [])
  })

  test('Puhtolova: retained VK evidence clears legacy synthetic off-season', () => {
    const next = reconcilePuhtolova([old, vk], hours)
    assert.equal(next.hours[0].slopesOpen, true)
    assert.deepEqual(next.important.map(i => i.id), [vk.id])
    assert.deepEqual(reconcilePuhtolova(next.important, next.hours), next)
    assert.equal(reconcilePuhtolova([{ ...vk, publishedAt: '2025-01-01T00:00:00Z' }], hours).hours[0].slopesOpen, undefined)
  })

  test('Puhtolova: daily and hourly replace old status, preserve VK unless actually refreshed', () => {
    const items = detect(main)
    const previous = [old, vk, { id: 'puhtolova-slopes-closed', resortId }]
    const daily = mergeImportantFromDailyScrape(previous, items, [{ id: resortId }])
    const hourly = mergeImportantFailSoft(previous, [{ resortId, items, ok: true, clearPrefixes: false }])
    for (const result of [daily, hourly]) {
      const ids = result.filter(i => i.resortId === resortId).map(i => i.id).sort()
      assert.deepEqual(ids, ['puhtolova-season-open', vk.id])
    }
    assert.deepEqual(mergeImportantFailSoft(previous, [{ resortId, items, ok: true, clearPrefixes: true }]), items)
  })

  test('Puhtolova: current table replaces old VK/facility restrictions without guessing trail numbers', async () => {
    const { buildCardTagsDocument, mergeStickyPartialsFromPreviousDocument } = await import('../lib/card-tags.mjs')
    const resorts = [{ id: resortId, status: 'active' }]
    const previous = buildCardTagsDocument({ important: [...detect(mixed), vk], resorts })
    const tag = previous.resorts[resortId][0]
    assert.doesNotMatch(tag.detail, /трасса 1/i)
    assert.match(tag.detail, /западн/i)
    const important = [...detect(mixed.replace('Не работает', 'Работает')), vk]
    const doc = buildCardTagsDocument({ important, resorts, previousFacilities: previous.facilities })
    const updated = mergeStickyPartialsFromPreviousDocument(doc, previous, important)
    assert.deepEqual(updated.resorts[resortId] ?? [], [])
  })

  test('Puhtolova: VK area notice cannot imply a specific numbered trail', () => {
    const [tag] = buildResortTags(resortId, [vk])
    assert.equal(tag.id, 'restriction.partial')
    assert.match(tag.detail, /основной склон/i)
    assert.doesNotMatch(tag.detail, /трасса 1/i)
    assert.equal(tag.facilities, undefined)
  })

  // Winter section of https://puhgora.ru/o-kurorte/chasy-raboty, 2026–27.
  const official = readFileSync(new URL('fixtures/puhtolova-working.html', import.meta.url), 'utf8')

  for (const mode of ['daily', 'hourly']) {
    test('Puhtolova official table → ' + mode + ' → status and partial details', async t => {
      const previous = [old, vk]
      let merged
      if (mode === 'daily') {
        t.mock.method(globalThis, 'setTimeout', fn => fn())
        t.mock.method(globalThis, 'fetch', async url => new Response(url === PUHT_HOURS_URL ? official : '<body/>'))
        const result = await scrapePuhtolovaGora()
        assert.equal(result.error, undefined)
        assert.equal(result.hours.slopesOpen, true)
        assert.equal(result.hours.periods.length, 5)
        merged = mergeImportantFromDailyScrape(previous, result.important, [{ id: resortId }])
      } else {
        const items = detectPuhtolovaImportant('', PUHT_NEWS_URL, { hoursHtml: official })
        merged = mergeImportantFailSoft(previous, [{ resortId, ok: true, items, clearPrefixes: false }])
      }
      const next = reconcilePuhtolova(merged, hours)
      const status = resolveActiveCardStatus({ resortId, important: next.important, hours: next.hours[0] })
      assert.equal(status.label, 'Работает')
      const [tag] = buildResortTags(resortId, next.important)
      assert.equal(tag.id, 'restriction.partial')
      assert.match(tag.detail, /основной склон.*оба подъёмника работают/i)
      assert.match(tag.detail, /западный склон — не работает/i)
      assert.match(tag.detail, /учебный склон — не работает/i)
      assert.match(tag.detail, /снежный парк — не работает/i)
      assert.doesNotMatch(tag.detail, /каток|ватруш|снегоход/i)
    })
  }

  test('Puhtolova official table: temporary stop beats retained VK and is not off-season', () => {
    const hoursHtml = official.replaceAll('>Работает<', '>Не работает<')
    const items = detectPuhtolovaImportant('', PUHT_NEWS_URL, { hoursHtml })
    const next = reconcilePuhtolova([...items, vk], hours)
    assert.equal(next.hours[0].slopesOpen, false)
    const status = resolveActiveCardStatus({ resortId, important: next.important, hours: next.hours[0] })
    assert.equal(status.label, 'Склоны закрыты')
    assert.deepEqual(buildResortTags(resortId, next.important), [])
  })

  test('Puhtolova: one main lift stops, snow park is independent of west lift', () => {
    const hoursHtml = official.replace('>Работает<', '>Не работает<')
      .replace(/(Snow park[^]*?)>Не работает</, '$1>Работает<')
    const [notice] = detectPuhtolovaImportant('', PUHT_NEWS_URL, { hoursHtml })
    assert.match(notice.body, /основной склон — работает один из двух подъёмников/i)
    assert.match(notice.body, /западный склон — не работает/i)
    assert.match(notice.body, /снежный парк — работает/i)
  })

  test('Puhtolova: snow park alone does not establish alpine status', () => {
    assert.deepEqual(detect('<tr><td>Западный склон<br/>Snow park</td><td>Работает</td></tr>'), [])
  })
})
