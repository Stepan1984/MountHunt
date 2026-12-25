import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

import { buildResortTags, classifyItem } from '../lib/card-tags.mjs'
import { getResortFacilities } from '../lib/facility-catalog.mjs'
import {
  facilityStatusDetail,
  inferResortFacilityStatus,
  isPartialFacilityStatus,
} from '../lib/facility-status.mjs'
import { detectZoldolImportant } from '../lib/important.mjs'
import {
  extractZoldolWorkingIframeUrl,
  formatZoldolWorkingPartialBody,
  parseZoldolWorkingWidget,
  zoldolWorkingPartialMatch,
  ZOLDOL_WORKING_URL,
} from '../lib/zoldol-working.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const workingFixture = join(__dirname, 'fixtures/zoldol-working-widget.html')
const homeIframeFixture = join(__dirname, 'fixtures/zoldol-home-working-iframe.html')

describe('zoldol working widget', () => {
  it('extracts iframe src from home rec256195204', () => {
    const html = readFileSync(homeIframeFixture, 'utf8')
    assert.equal(extractZoldolWorkingIframeUrl(html), ZOLDOL_WORKING_URL)
  })

  it('parseZoldolWorkingWidget reads open slopes, lifts and snowboard park', () => {
    const html = readFileSync(workingFixture, 'utf8')
    const parsed = parseZoldolWorkingWidget(html)
    assert.equal(parsed.openSlopes, '2, Учебный')
    assert.equal(parsed.workingLifts, '2')
    assert.equal(parsed.snowboardPark.toLowerCase(), 'закрыт')
  })

  it('zoldolWorkingPartialMatch is true for live winter subset widget', () => {
    const html = readFileSync(workingFixture, 'utf8')
    assert.equal(zoldolWorkingPartialMatch(parseZoldolWorkingWidget(html)), true)
  })

  it('formatZoldolWorkingPartialBody mentions slopes, lifts and snowboard park', () => {
    const html = readFileSync(workingFixture, 'utf8')
    const body = formatZoldolWorkingPartialBody(parseZoldolWorkingWidget(html))
    assert.match(body, /открыты склоны/i)
    assert.match(body, /учебн/i)
    assert.match(body, /подъ[её]мник/i)
    assert.match(body, /сноуборд\s+парк.*закрыт/i)
  })

  it('detectZoldolImportant emits sticky zoldol-slopes-partial from working widget', () => {
    const workingHtml = readFileSync(workingFixture, 'utf8')
    const scrapedAt = '2026-12-15T19:00:00.000Z'
    const items = detectZoldolImportant(
      { homeHtml: '<html><body></body></html>', hoursHtml: '', workingHtml },
      ZOLDOL_HOME_URL,
      {
        homeUrl: ZOLDOL_HOME_URL,
        hoursUrl: 'https://zoldol.ru/vremya-raboty',
        workingUrl: ZOLDOL_WORKING_URL,
        scrapedAt,
      },
    )
    const partial = items.find((i) => i.id === 'zoldol-slopes-partial')
    assert.ok(partial, 'expected zoldol-slopes-partial managed item')
    assert.equal(partial.resortId, 'zolotaya-dolina')
    assert.equal(partial.publishedAt, scrapedAt)
    assert.equal(partial.sourceUrl, ZOLDOL_WORKING_URL)
    assert.match(partial.body, /открыты склоны/i)
  })

  it('widget body maps to facility flags and restriction.partial with detail', () => {
    const html = readFileSync(workingFixture, 'utf8')
    const body = formatZoldolWorkingPartialBody(parseZoldolWorkingWidget(html))
    const status = inferResortFacilityStatus('zolotaya-dolina', body, {
      updatedAt: '2026-12-15T19:00:00.000Z',
    })
    const catalog = getResortFacilities('zolotaya-dolina')
    assert.ok(status)
    assert.equal(status.slopes['slope-2'], 'open')
    assert.equal(status.slopes.training, 'open')
    assert.equal(status.slopes['slope-3'], 'closed')
    assert.equal(status.lifts['tow-2'], 'open')
    assert.equal(status.lifts['tow-training'], undefined)
    assert.equal(isPartialFacilityStatus(status, catalog), true)
    const detail = facilityStatusDetail(status, catalog)
    assert.ok(detail)
    assert.match(detail, /подъ[её]мник\s*№\s*2/i)
    const item = {
      id: 'zoldol-slopes-partial',
      resortId: 'zolotaya-dolina',
      title: 'Золотая Долина: частичная работа склонов',
      body,
      publishedAt: '2026-12-15T19:00:00.000Z',
    }
    assert.deepEqual(classifyItem(item, 'zolotaya-dolina'), ['restriction.partial'])
    const tags = buildResortTags('zolotaya-dolina', [item], new Date('2026-12-15T22:00:00+03:00'))
    const tag = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.ok(tag.detail)
  })
})

const ZOLDOL_HOME_URL = 'https://zoldol.ru/'