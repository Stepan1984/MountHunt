/**
 * Offline detail/card rendering for real Krestovsky sessions and progression scheduleContext.
 * Uses Vite SSR transform (no build, no network) to render actual React components.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createServer } from 'vite'
import {
  formatHoursTablePeriods,
  hoursPeriodDisplayValue,
  mergeSeasonSummaryWithContext,
} from '../../../src/lib/hours.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/hours-krestovsky-progression.json', import.meta.url), 'utf8'),
)
const krestovsky = fixture.krestovsky
const progression = fixture.progression

function resort(id, name) {
  return {
    id,
    name,
    area: 'Ленинградская область',
    city_or_district: 'Ленинградская область',
    lat: null,
    lon: null,
    coords_precision: 'x',
    website: null,
    webcam_url: null,
    status: 'active',
    notes: '',
    sources: [],
    prices_format: 'x',
  }
}

function siteData(hours) {
  return {
    resorts: [resort(hours.resortId, hours.resortId === 'krestovsky' ? 'Джиб Спот Крестовский' : 'Progression Spot')],
    hours: [hours],
    prices: [],
    important: [],
    meta: null,
    unavailable: new Set(),
    cardTags: null,
  }
}

let server
let ResortPage
let ResortCard

before(async () => {
  server = await createServer({
    root,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true, include: [] },
    ssr: { noExternal: ['leaflet'] },
    plugins: [
      {
        name: 'stub-leaflet',
        enforce: 'pre',
        resolveId(id) {
          if (id === 'leaflet') return '\0leaflet-stub'
        },
        load(id) {
          if (id === '\0leaflet-stub') {
            return 'export default { divIcon(){ return {} }, icon(){ return {} }, map(){ return {} } }'
          }
        },
      },
    ],
  })
  ResortPage = (await server.ssrLoadModule('/src/pages/ResortPage.tsx')).ResortPage
  ResortCard = (await server.ssrLoadModule('/src/components/ResortCard.tsx')).ResortCard
})

after(async () => {
  await server?.close()
})

function renderDetail(hours) {
  const data = siteData(hours)
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: [`/resort/${hours.resortId}`] },
      React.createElement(
        Routes,
        null,
        React.createElement(Route, {
          path: '/resort/:id',
          element: React.createElement(ResortPage, { data }),
        }),
      ),
    ),
  )
}

function renderCard(hours) {
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(ResortCard, {
        resort: siteData(hours).resorts[0],
        hours: [hours],
        important: [],
        cardTags: null,
      }),
    ),
  )
}

describe('Крестовский detail keeps all three daily sessions', () => {
  it('formatHoursTablePeriods returns every window for every day', () => {
    const rows = formatHoursTablePeriods(krestovsky.periods)
    assert.ok(rows)
    assert.deepEqual(
      rows.map((r) => `${r.days}: ${hoursPeriodDisplayValue(r.open, r.close)}`),
      ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].flatMap((day) => [
        `${day}: 10:00–13:00`,
        `${day}: 14:00–17:00`,
        `${day}: 18:00–21:00`,
      ]),
    )
  })

  it('SSR detail table shows all sessions and no merged break range', () => {
    const html = renderDetail(krestovsky)
    assert.equal((html.match(/10:00–13:00/g) ?? []).length, 7)
    assert.equal((html.match(/14:00–17:00/g) ?? []).length, 7)
    assert.equal((html.match(/18:00–21:00/g) ?? []).length, 7)
    assert.doesNotMatch(html, /10:00–21:00/)
  })
})

describe('Крестовский season line is merged without repetition', () => {
  it('combines summary window with context year and keeps closure in one line', () => {
    assert.deepEqual(
      mergeSeasonSummaryWithContext(
        'Сезон: 9 февраля — 25 марта · сейчас закрыто',
        'Сезон: 9 февраля — 25 марта 2026',
      ),
      {
        summary: 'Сезон: 9 февраля — 25 марта 2026 · сейчас закрыто',
        context: null,
      },
    )
    assert.equal(
      mergeSeasonSummaryWithContext(
        'Сезон: 9 февраля — 25 марта · сейчас закрыто',
        'Летний график завершившегося сезона',
      ),
      null,
    )
  })

  it('SSR detail prints one season line with year and closure', () => {
    const html = renderDetail(krestovsky)
    assert.match(html, /Сезон: 9 февраля — 25 марта 2026 · сейчас закрыто/)
    assert.equal((html.match(/Сезон: 9 февраля — 25 марта/g) ?? []).length, 1)
    assert.doesNotMatch(html, /detail-hours-note/)
  })
})

describe('Progression card shows only concrete scheduleContext note', () => {
  it('hides generic age line on card, keeps concrete note', () => {
    const html = renderCard(progression)
    assert.match(html, /Актуальность графика не подтверждена/)
    assert.doesNotMatch(html, /Актуальность расписания:/)
  })

  it('detail keeps scheduleContext and timestamp freshness', () => {
    const html = renderDetail(progression)
    assert.match(html, /Актуальность графика не подтверждена/)
    assert.match(html, /Актуальность: возможно устарело\./)
    assert.match(html, /Последнее успешное обновление:/)
  })
})
