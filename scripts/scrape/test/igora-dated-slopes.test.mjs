/**
 * Igora dated alpine slope working hours on /work/ (Dec 2026):
 * the /slopes/ hero opening banner is gone, but /work/ lists concrete dates
 * for Склон №2, №4, №5 and Инструкторский склон.
 *
 * Offline fixtures only — mirrors the live /work/ card markup without storing
 * a site snapshot in the repo.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  cardBadgeSlots,
  collectSlopeSignals,
  resolveActiveCardStatus,
  resolveSlopesStatus,
} from '../../../src/lib/card-tags.ts'
import { detectIgoraImportant } from '../lib/important.mjs'
import { applyNewsHoursToSnapshot, finalizeNewsHoursOverlay } from '../lib/news-hours.mjs'
import { hoursSnapshot } from '../lib/parse.mjs'
import { detectIgoraSlopeStatus } from '../lib/slope-status.mjs'
import { parseIgoraHours } from '../resorts/igora.mjs'

const NOW = new Date('2026-12-29T12:00:00Z')
const SCRAPED_AT = '2026-12-29T05:30:00Z'

const SLOPES_HTML = `<html><body>
  <h1>Зимний сезон 2026/27</h1>
  <p>Ски-пассы. Абонемент можно приобрести в здании проката.</p>
</body></html>`

const slopeCard = (title) => `<div class="ui-worktime-card">
  <h3 class="ui-worktime-card__title">${title}</h3>
  <ul class="ui-worktime-card__info">
    <li>28, 29, 30 декабря – 11:00–22:00</li>
    <li>31 декабря – 10:00–20:00</li>
    <li>1-9 января – 10:00–23:00</li>
    <li>10 января – 10:00–21:00</li>
  </ul>
</div>`

const WORK_HTML = `<html><body>
  ${['Склон №2', 'Склон №4', 'Склон №5', 'Инструкторский склон'].map(slopeCard).join('\n')}
  <div class="ui-worktime-card">
    <h3 class="ui-worktime-card__title">Канатная дорога – 4-х кресельный подъёмник</h3>
    <ul class="ui-worktime-card__info"><li>28 декабря – 15:00–22:00</li></ul>
  </div>
  <div class="ui-worktime-card">
    <h3 class="ui-worktime-card__title">Инструкторский отдел</h3>
    <ul class="ui-worktime-card__info">
      <li>Пн–Пт 11:00–22:00</li>
      <li>Сб 10:00–23:00</li>
      <li>Вс 10:00–21:00</li>
    </ul>
  </div>
</body></html>`

const WORK_OFFICE_HTML = `<html><body>
  <div class="ui-worktime-card">
    <h3 class="ui-worktime-card__title">Инструкторский отдел</h3>
    <ul class="ui-worktime-card__info">
      <li>Пн–Пт 11:00–22:00</li>
      <li>Сб 10:00–23:00</li>
      <li>Вс 10:00–21:00</li>
    </ul>
  </div>
</body></html>`

const IMPORTANT_5179 = {
  id: 'igora-tg-5179',
  resortId: 'igora',
  title: 'Режим работы курорта «Игора» с 28 декабря по 3 января',
  body:
    '🔴 СКЛОНЫ И ПОДЪЁМНИКИ Инструкторский склон, склоны № 2, 4, 5 ' +
    '28-30 декабря: 11:00-22:00 31 декабря: 10:00-20:00 1-3 января: 10:00-23:00. ' +
    '4-кресельный подъемник 28 декабря: 15:00-22:00 29-30 декабря: 11:00-22:00',
  severity: 'warn',
  publishedAt: '2026-12-28T13:04:50Z',
  updatedAt: '2026-12-28T18:44:29Z',
  sourceUrl: 'https://t.me/igora_kurort/5179',
}

const NEWS_PACK = {
  summary: '28.12: 15:00–22:00\n29.12: 11:00–21:00',
  periods: [
    { days: '28.12', open: '15:00', close: '22:00' },
    { days: '29.12', open: '11:00', close: '21:00' },
  ],
  sourceUrl: IMPORTANT_5179.sourceUrl,
}

describe('Igora dated alpine slopes recognition', () => {
  it('daily: /slopes/ has no hero, /work/ dated slope schedule → slopesOpen true', () => {
    const important = detectIgoraImportant(SLOPES_HTML, 'https://igora.ru/slopes/', {
      scrapedAt: SCRAPED_AT,
    })
    assert.equal(important.length, 0)
    const hours = parseIgoraHours(WORK_HTML)
    assert.equal(hours.status, 'ok')
    const slopeStatus = detectIgoraSlopeStatus(
      { slopesHtml: SLOPES_HTML, hoursHtml: WORK_HTML },
      important,
    )
    assert.equal(slopeStatus.slopesOpen, true)
    const daily = hoursSnapshot({
      resortId: 'igora',
      scrapedAt: SCRAPED_AT,
      sourceUrl: 'https://igora.ru/work/',
      summary: hours.summary,
      periods: hours.periods,
      status: hours.status,
      slopesOpen: slopeStatus.slopesOpen,
    })
    assert.equal(daily.slopesOpen, true)
  })

  it('hourly: news overlay keeps daily slopesOpen true', () => {
    const daily = hoursSnapshot({
      resortId: 'igora',
      scrapedAt: SCRAPED_AT,
      summary: 'пн–пт: 11:00–22:00',
      periods: [{ days: 'Пн–Пт', open: '11:00', close: '22:00' }],
      status: 'ok',
      slopesOpen: true,
    })
    const hourly = applyNewsHoursToSnapshot(daily, NEWS_PACK, 'igora')
    assert.equal(hourly.slopesOpen, true)
    assert.equal(finalizeNewsHoursOverlay(hourly, NOW).slopesOpen, true)
  })

  it('client: Работает + partial restriction badge (not Закрыто до сезона)', () => {
    const hours = hoursSnapshot({
      resortId: 'igora',
      scrapedAt: SCRAPED_AT,
      summary: 'пн–пт: 11:00–22:00',
      periods: [{ days: 'Пн–Пт', open: '11:00', close: '22:00' }],
      status: 'ok',
      slopesOpen: true,
    })
    const signals = collectSlopeSignals('igora', hours, [IMPORTANT_5179], NOW)
    assert.equal(resolveSlopesStatus(signals), 'Работает')
    const active = resolveActiveCardStatus({
      resortId: 'igora',
      untilSeasonTag: null,
      hours,
      important: [IMPORTANT_5179],
      now: NOW,
    })
    assert.equal(active?.label, 'Работает')
    assert.equal(active?.untilSeason, false)
    const slots = cardBadgeSlots({
      status: active,
      partialLabel: 'Частичное ограничение',
      untilSeason: active?.untilSeason ?? false,
    })
    assert.deepEqual(
      slots.map((s) => s.key),
      ['status', 'partial'],
    )
  })

  it('explicit season-closed copy still wins over dated schedule', () => {
    const closedWork = WORK_HTML.replace(
      '<body>',
      '<body><p>Горнолыжные склоны закрыты до сезона</p>',
    )
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: closedWork }).slopesOpen,
      false,
    )
  })

  it('weekday-only office card is not an alpine slope open signal', () => {
    assert.equal(
      detectIgoraSlopeStatus({ slopesHtml: SLOPES_HTML, hoursHtml: WORK_OFFICE_HTML }).slopesOpen,
      false,
    )
  })
})
