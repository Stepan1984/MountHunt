/**
 * Holiday rows and news overlay must not duplicate the same dated hours row.
 * Reads the current public snapshot read-only; renders real card/detail via offline Vite SSR.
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
import { cardNewsHoursOverlayText, holidayHoursText } from '../../../src/lib/hours.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const publicData = (name) =>
  JSON.parse(readFileSync(join(root, 'public/data', `${name}.json`), 'utf8'))
const allHours = publicData('hours')
const allResorts = publicData('resorts')
const puhtolova = allHours.find((h) => h.resortId === 'puhtolova-gora')
const puhtolovaResort = allResorts.find((r) => r.id === 'puhtolova-gora')
const NOW_MS = Date.parse('2026-12-30T10:00:00+03:00')

assert.ok(puhtolova, 'puhtolova-gora snapshot required')
assert.ok(puhtolovaResort, 'puhtolova-gora resort required')
assert.ok(
  puhtolova.holidayPeriods?.some(
    (p) => p.days === '31.12' && p.open === '10:00' && p.close === '17:00',
  ),
  'holiday row required in current snapshot',
)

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

function renderCard(hours) {
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(ResortCard, {
        resort: puhtolovaResort,
        hours: [hours],
        important: [],
        cardTags: null,
      }),
    ),
  )
}

function renderDetail(hours) {
  const data = {
    resorts: [puhtolovaResort],
    hours: [hours],
    prices: [],
    important: [],
    meta: null,
    unavailable: new Set(),
    cardTags: null,
  }
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/resort/puhtolova-gora'] },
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

describe('holiday/news overlay duplicate filter', () => {
  it('hides only the identical date+hours row from the current snapshot', () => {
    assert.match(holidayHoursText(puhtolova, NOW_MS) ?? '', /31\.12: 10:00–17:00/)
    assert.equal(cardNewsHoursOverlayText(puhtolova, NOW_MS), null)
  })

  it('keeps a same-date row when hours differ', () => {
    const differing = {
      ...puhtolova,
      newsPeriods: [{ days: '31.12', open: '10:00', close: '16:00' }],
      newsSummary: '31.12: 10:00–16:00',
    }
    assert.equal(cardNewsHoursOverlayText(differing, NOW_MS), '31.12: 10:00–16:00')
  })

  it('keeps another date with the same hours', () => {
    const otherDate = {
      ...puhtolova,
      newsPeriods: [{ days: '30.12', open: '10:00', close: '17:00' }],
      newsSummary: '30.12: 10:00–17:00',
    }
    assert.equal(cardNewsHoursOverlayText(otherDate, NOW_MS), '30.12: 10:00–17:00')
  })

  it('keeps remaining rows when one of several news rows duplicates a holiday row', () => {
    const mixed = {
      ...puhtolova,
      newsPeriods: [
        { days: '31.12', open: '10:00', close: '17:00' },
        { days: '31.12', open: '10:00', close: '16:00' },
        { days: '30.12', open: '10:00', close: '16:00' },
      ],
      newsSummary:
        '31.12: 10:00–17:00\n31.12: 10:00–16:00\n30.12: 10:00–16:00',
    }
    assert.equal(
      cardNewsHoursOverlayText(mixed, NOW_MS),
      '31.12: 10:00–16:00\n30.12: 10:00–16:00',
    )
  })

  it('filters identical lines from a summary-only snapshot', () => {
    const summaryOnly = {
      ...puhtolova,
      newsPeriods: undefined,
      newsSummary: '31.12: 10:00–17:00\n30.12: 10:00–16:00',
    }
    assert.equal(cardNewsHoursOverlayText(summaryOnly, NOW_MS), '30.12: 10:00–16:00')
    assert.equal(
      cardNewsHoursOverlayText(
        { ...puhtolova, newsPeriods: undefined, newsSummary: '31.12: 10:00–17:00' },
        NOW_MS,
      ),
      null,
    )
  })
})

describe('holiday/news duplicate filter in rendered card and detail', () => {
  it('card and detail show the holiday 31.12 row once for the current snapshot', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: NOW_MS })
    for (const [kind, html] of [
      ['card', renderCard(puhtolova)],
      ['detail', renderDetail(puhtolova)],
    ]) {
      assert.equal(
        (html.match(/31\.12: 10:00–17:00/g) ?? []).length,
        1,
        `${kind}: duplicate holiday/news line`,
      )
      assert.match(html, /Праздничный график/, kind)
    }
  })

  it('card and detail keep differing hours and other news rows', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: NOW_MS })
    const mixed = {
      ...puhtolova,
      newsPeriods: [
        { days: '31.12', open: '10:00', close: '17:00' },
        { days: '31.12', open: '10:00', close: '16:00' },
        { days: '30.12', open: '10:00', close: '16:00' },
      ],
      newsSummary:
        '31.12: 10:00–17:00\n31.12: 10:00–16:00\n30.12: 10:00–16:00',
    }
    for (const [kind, html] of [
      ['card', renderCard(mixed)],
      ['detail', renderDetail(mixed)],
    ]) {
      assert.equal(
        (html.match(/31\.12: 10:00–17:00/g) ?? []).length,
        1,
        `${kind}: duplicate 31.12 line must be hidden`,
      )
      assert.match(html, /31\.12: 10:00–16:00/, `${kind}: differing hours must remain`)
      assert.match(html, /30\.12: 10:00–16:00/, `${kind}: other date must remain`)
    }
  })
})
