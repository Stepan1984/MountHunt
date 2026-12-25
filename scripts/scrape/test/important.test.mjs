import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeEach, describe, it } from 'node:test'
import { freezeNewsClock } from './fixture-clock.mjs'
import { fileURLToPath } from 'node:url'
import {
  detectDropParkImportant,
  detectIgoraImportant,
  detectKrasnoeImportantFromFlags,
  detectKrasnoeTelegramImportant,
  detectLazurnyeImportant,
  detectLazurnyeImportantFromPages,
  detectOkhtaImportant,
  detectPuhtolovaImportant,
  detectPutilovoTelegramImportant,
  detectTuutariImportant,
  detectZoldolImportant,
  extractPublishedAtFromHtml,
  krasnoeTelegramPostRelevant,
  mergeImportantFailSoft,
  mergeImportantFromDailyScrape,
  okhtaPartialSlopesMatch,
  parseKrasnoeSiteNewsTexts,
  putilovoOffSeasonMatch,
  putilovoTelegramPostRelevant,
} from '../lib/important.mjs'
import { httpDateToIso, ruDateLabelToIso } from '../lib/parse.mjs'
import { parseTelegramChannelHtml } from '../lib/telegram.mjs'
import { parsePutilovoHoursFromText } from '../resorts/putilovo-park.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const krasnoeTgFixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/redlakeclub-tg.html',
)
const putilovoTgFixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/sportparkputilovo-tg.html',
)
const igoraSlopesFixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/igora-slopes.html',
)
const okhtaTrailsPartialFixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/okhta-trails-partial.html',
)
const tuutariLiftPartialFixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/tuutari-lift-partial.html',
)
const zoldolHomeOpeningFixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/zoldol-home-opening.html',
)
const zoldolHoursScheduleFixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/zoldol-hours-schedule.html',
)

describe('important detectors', () => {
  beforeEach(freezeNewsClock)

  it('detects Zoldol closed slopes from hours copy', () => {
    const html = '<html><body><p>Горнолыжные склоны закрыты на летний период</p></body></html>'
    const items = detectZoldolImportant(html, 'https://zoldol.ru/vremya-raboty')
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'zoldol-slopes-closed')
    assert.equal(items[0].severity, 'warn')
  })

  it('clears Zoldol when banner gone', () => {
    const html = '<html><body><p>Склоны открыты ежедневно</p></body></html>'
    assert.equal(detectZoldolImportant(html, 'https://zoldol.ru/vremya-raboty').length, 0)
  })

  it('detects Zoldol season opening from home banner with calendar publishedAt', () => {
    // Break: scraper only read vremya-raboty (closed banner); home «Открываем
    // горнолыжный сезон 02.12.2026» never became zoldol-season-open / card signal.
    const homeHtml = readFileSync(zoldolHomeOpeningFixture, 'utf8')
    const hoursHtml = readFileSync(zoldolHoursScheduleFixture, 'utf8')
    const items = detectZoldolImportant(
      { homeHtml, hoursHtml },
      'https://zoldol.ru/',
      {
        homeUrl: 'https://zoldol.ru/',
        hoursUrl: 'https://zoldol.ru/vremya-raboty',
      },
    )
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'zoldol-season-open')
    assert.equal(items[0].resortId, 'zolotaya-dolina')
    assert.equal(items[0].severity, 'info')
    assert.equal(items[0].sourceUrl, 'https://zoldol.ru/')
    assert.equal(items[0].publishedAt, '2026-12-02T00:00:00Z')
    assert.match(items[0].title, /золотая/i)
    assert.match(`${items[0].title} ${items[0].body || ''}`, /открываем\s+горнолыжный\s+сезон/i)
    assert.match(`${items[0].title} ${items[0].body || ''}`, /02\.12\.2026|2\s+декабря/i)
  })

  it('Zoldol home opening wins over leftover hours closed banner', () => {
    const homeHtml = readFileSync(zoldolHomeOpeningFixture, 'utf8')
    const hoursHtml =
      '<html><body><p>Горнолыжные склоны закрыты на летний период</p></body></html>'
    const items = detectZoldolImportant(
      { homeHtml, hoursHtml },
      'https://zoldol.ru/',
      { homeUrl: 'https://zoldol.ru/', hoursUrl: 'https://zoldol.ru/vremya-raboty' },
    )
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'zoldol-season-open')
  })

  it('detects Lazurnye season closed', () => {
    const html = '<html><body><h1>Сезон 2026 закрыт!</h1></body></html>'
    const items = detectLazurnyeImportant(html, 'https://lazoorsnow.ru/')
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'lazurnye-season-closed')
  })

  it('detects Lazurnye pre-season (скоро открытие) as season-closed sticky', () => {
    const html =
      '<html><body><h1>Горнолыжный склон Lazoorka</h1><p>Скоро открытие сезона 2026-2027</p></body></html>'
    const scrapedAt = '2026-12-16T10:00:00Z'
    const items = detectLazurnyeImportant(html, 'https://lazoorsnow.ru/', { scrapedAt })
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'lazurnye-season-closed')
    assert.equal(items[0].publishedAt, scrapedAt)
  })

  it('emits Lazurnye season-closed publishedAt from scrapedAt while banner hangs', () => {
    const html = '<html><body><h1>Сезон 2026 закрыт!</h1></body></html>'
    const scrapedAt = '2026-12-05T10:20:44Z'
    const items = detectLazurnyeImportant(html, 'https://lazoorsnow.ru/', { scrapedAt })
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'lazurnye-season-closed')
    assert.equal(items[0].publishedAt, scrapedAt)
  })

  it('refreshes Lazurnye season-closed publishedAt on each successful scrape while banner hangs', () => {
    const html = '<html><body><h1>Сезон 2026 закрыт!</h1></body></html>'
    const first = detectLazurnyeImportant(html, 'https://lazoorsnow.ru/', {
      scrapedAt: '2026-12-05T08:00:00Z',
    })[0]
    const second = detectLazurnyeImportant(html, 'https://lazoorsnow.ru/', {
      scrapedAt: '2026-12-05T12:30:00Z',
    })[0]
    assert.equal(first.publishedAt, '2026-12-05T08:00:00Z')
    assert.equal(second.publishedAt, '2026-12-05T12:30:00Z')
  })

  it('prefers Lazurnye HTML published time over scrapedAt for season-closed', () => {
    const html =
      '<html><body><meta property="article:published_time" content="2026-04-01T09:00:00+03:00"><h1>Сезон 2026 закрыт!</h1></body></html>'
    const items = detectLazurnyeImportant(html, 'https://lazoorsnow.ru/', {
      scrapedAt: '2026-12-05T10:20:44Z',
    })
    assert.equal(items[0].publishedAt, '2026-04-01T06:00:00Z')
  })

  it('detects Okhta presale', () => {
    const html = '<html><body><p>Открыта предпродажа сезонных ски-пассов</p></body></html>'
    const items = detectOkhtaImportant(html, 'https://winter.ohtapark.ru/')
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'okhta-presale')
    assert.equal(items[0].severity, 'info')
  })

  it('detects Okhta season opening and prefers it over nav presale', () => {
    const trails =
      '<html><body><p>Открыли предпродажу</p><p>Открытие 22 ноября!</p><p>С 22 ноября будет открыт первый склон</p></body></html>'
    const lenta =
      '<html><body><p>Горнолыжный сезон открыт! Сегодня стартует сезон 2026–2027</p><time datetime="2026-11-22T09:05:00+03:00">09:05</time></body></html>'
    const items = detectOkhtaImportant(
      { trailsHtml: trails, lentaHtml: lenta },
      'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
      {
        trailsUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
        lentaUrl: 'https://www.ohtapark.ru/lenta/',
        winterUrl: 'https://winter.ohtapark.ru/',
      },
    )
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'okhta-season-open')
    assert.equal(items[0].severity, 'info')
    assert.match(items[0].title, /сезон открыт/i)
    assert.equal(items[0].sourceUrl, 'https://www.ohtapark.ru/lenta/')
    assert.equal(items[0].publishedAt, '2026-11-22T06:05:00Z')
  })

  it('detects Okhta open from trails widget / «будут работать» over leftover presale', () => {
    const trails = `<html><body>
      <p class="service_widget_cost_caption">Горнолыжные трассы</p>
      <div class="service_widget_status service_widget_status--open"><p>Открыто</p></div>
      <p>С 28 ноября будут работать первый и второй склоны</p>
      <p>Открыли предпродажу</p>
    </body></html>`
    const items = detectOkhtaImportant(
      { trailsHtml: trails, lentaHtml: '' },
      'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
      { trailsUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/' },
    )
    // Plain prose without service_widget_push → season-open only (no partial card).
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'okhta-season-open')
    assert.equal(items[0].publishedAt, '2026-11-28T00:00:00Z')
  })

  it('does not take Okhta opening publishedAt from New Year booking «с 30 декабря»', () => {
    const trails = `<html><body>
      <p class="service_widget_cost_caption">Горнолыжные трассы</p>
      <div class="service_widget_status service_widget_status--open"><p>Открыто</p></div>
      <p>Уважаемые гости, Сегодня открыты 1 и 2 склоны</p>
    </body></html>`
    const lenta = `<html><body>
      <article class="tg_post">
        <div class="tg_text">Забронируйте проживание в «Охта Парке» на период с 30 декабря 2026 года по 9 января 2027 года</div>
        <div class="tg_foot"><time class="tg_time" datetime="2026-12-08T17:37:30+03:00">17:37</time></div>
      </article>
    </body></html>`
    const items = detectOkhtaImportant(
      { trailsHtml: trails, lentaHtml: lenta },
      'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
      {
        trailsUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
        lentaUrl: 'https://www.ohtapark.ru/lenta/',
      },
    )
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'okhta-season-open')
    // Explicit null (not Dec 30): merge clears a prior fake calendar date.
    assert.equal(items[0].publishedAt, null)
  })

  it('reads Okhta opening <time> from surrounding article, not only time parent', () => {
    const trails =
      '<html><body><p class="service_widget_cost_caption">Горнолыжные трассы</p><div class="service_widget_status service_widget_status--open"><p>Открыто</p></div></body></html>'
    const lenta = `<html><body>
      <article class="tg_post">
        <div class="tg_text">Горнолыжный сезон открыт! Сегодня стартует сезон 2026–2027</div>
        <div class="tg_foot"><time datetime="2026-11-22T09:05:00+03:00">09:05</time></div>
      </article>
    </body></html>`
    const items = detectOkhtaImportant(
      { trailsHtml: trails, lentaHtml: lenta },
      'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
      {
        trailsUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
        lentaUrl: 'https://www.ohtapark.ru/lenta/',
      },
    )
    assert.equal(items[0].id, 'okhta-season-open')
    assert.equal(items[0].publishedAt, '2026-11-22T06:05:00Z')
  })

  it('okhtaPartialSlopesMatch covers word, digit and count formulations', () => {
    assert.equal(
      okhtaPartialSlopesMatch('С 28 ноября будут работать первый и второй склоны'),
      true,
    )
    assert.equal(okhtaPartialSlopesMatch('Сегодня открыты 1 и 2 склоны'), true)
    assert.equal(okhtaPartialSlopesMatch('две трассы продолжают работу'), true)
    assert.equal(okhtaPartialSlopesMatch('Горнолыжный сезон открыт'), false)
  })

  it('emits Okhta partial restriction from trails guest push (fixture)', () => {
    const trails = readFileSync(okhtaTrailsPartialFixture, 'utf8')
    const trailsUrl = 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/'
    const scrapedAt = '2026-12-04T08:00:00Z'
    const items = detectOkhtaImportant(
      { trailsHtml: trails, lentaHtml: '' },
      trailsUrl,
      { trailsUrl, scrapedAt },
    )
    const ids = items.map((i) => i.id).sort()
    assert.deepEqual(ids, ['okhta-season-open', 'okhta-slopes-partial'])
    const partial = items.find((i) => i.id === 'okhta-slopes-partial')
    assert.equal(partial.resortId, 'okhta-park')
    assert.equal(partial.severity, 'warn')
    assert.equal(partial.sourceUrl, trailsUrl)
    assert.equal(partial.publishedAt, scrapedAt)
    assert.match(partial.title, /ограничен|частичн|склон/i)
    assert.match(partial.body, /С 28 ноября будут работать первый и второй склоны/)
    assert.match(partial.body, /Уважаемые гости/)
  })

  it('emits Okhta partial from guest push «открыты 1 и 2 склоны»', () => {
    const trails = `<html><body>
      <p class="service_widget_cost_caption">Горнолыжные трассы</p>
      <div class="service_widget_status service_widget_status--open"><p>Открыто</p></div>
      <div class="service_widget_push">
        <p class="service_widget_push_caption">Уважаемые гости</p>
        <p class="service_widget_push_description">Сегодня открыты 1 и 2 склоны</p>
      </div>
      <p>Горнолыжный сезон открыт</p>
    </body></html>`
    const trailsUrl = 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/'
    const scrapedAt = '2026-12-15T14:34:19Z'
    const items = detectOkhtaImportant(
      { trailsHtml: trails, lentaHtml: '' },
      trailsUrl,
      { trailsUrl, scrapedAt },
    )
    const partial = items.find((i) => i.id === 'okhta-slopes-partial')
    assert.ok(partial, 'managed okhta-slopes-partial must emit for digit slope notice')
    assert.equal(partial.publishedAt, scrapedAt)
    assert.match(partial.body, /открыты 1 и 2 склоны/i)
  })

  it('refreshes Okhta partial publishedAt on each successful scrape while notice hangs', () => {
    const trails = readFileSync(okhtaTrailsPartialFixture, 'utf8')
    const trailsUrl = 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/'
    const first = detectOkhtaImportant(
      { trailsHtml: trails, lentaHtml: '' },
      trailsUrl,
      { trailsUrl, scrapedAt: '2026-12-04T08:00:00Z' },
    ).find((i) => i.id === 'okhta-slopes-partial')
    const second = detectOkhtaImportant(
      { trailsHtml: trails, lentaHtml: '' },
      trailsUrl,
      { trailsUrl, scrapedAt: '2026-12-04T12:30:00Z' },
    ).find((i) => i.id === 'okhta-slopes-partial')
    assert.equal(first.publishedAt, '2026-12-04T08:00:00Z')
    assert.equal(second.publishedAt, '2026-12-04T12:30:00Z')
  })

  it('clears Okhta partial when guest push is gone', () => {
    const trails = `<html><body>
      <p class="service_widget_cost_caption">Горнолыжные трассы</p>
      <div class="service_widget_status service_widget_status--open"><p>Открыто</p></div>
      <p>Горнолыжный сезон открыт</p>
    </body></html>`
    const items = detectOkhtaImportant(
      { trailsHtml: trails, lentaHtml: '' },
      'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
      { trailsUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/' },
    )
    assert.equal(items.some((i) => i.id === 'okhta-slopes-partial'), false)
    assert.equal(items.some((i) => i.id === 'okhta-season-open'), true)
  })

  it('clears Okhta when neither opening nor presale remain', () => {
    const html = '<html><body><p>Горнолыжные трассы работают ежедневно</p></body></html>'
    assert.equal(detectOkhtaImportant(html, 'https://www.ohtapark.ru/').length, 0)
  })

  it('detects Igora slopes opening from /slopes/ hero with calendar publishedAt', () => {
    const html = readFileSync(igoraSlopesFixture, 'utf8')
    const items = detectIgoraImportant(html, 'https://igora.ru/slopes/')
    assert.ok(items.some((i) => i.id === 'igora-season-open'))
    const open = items.find((i) => i.id === 'igora-season-open')
    assert.equal(open.resortId, 'igora')
    assert.equal(open.severity, 'info')
    assert.equal(open.sourceUrl, 'https://igora.ru/slopes/')
    assert.equal(open.publishedAt, '2026-12-04T00:00:00Z')
    assert.match(open.title, /игора/i)
    assert.match(`${open.title} ${open.body || ''}`, /открываем\s+склон/i)
    assert.match(`${open.title} ${open.body || ''}`, /4\s+декабря/i)
  })

  it('emits Igora partial restriction from /slopes/ hero (fixture)', () => {
    const html = readFileSync(igoraSlopesFixture, 'utf8')
    const scrapedAt = '2026-12-06T08:00:00Z'
    const items = detectIgoraImportant(html, 'https://igora.ru/slopes/', { scrapedAt })
    const ids = items.map((i) => i.id).sort()
    assert.deepEqual(ids, ['igora-season-open', 'igora-slopes-partial'])
    const partial = items.find((i) => i.id === 'igora-slopes-partial')
    assert.equal(partial.resortId, 'igora')
    assert.equal(partial.severity, 'warn')
    assert.equal(partial.sourceUrl, 'https://igora.ru/slopes/')
    assert.equal(partial.publishedAt, scrapedAt)
    assert.match(partial.title, /ограничен|частичн|склон/i)
    assert.match(partial.body, /открываем\s+склоны\s*№\s*4\s+и\s+инструкторский/i)
  })

  it('refreshes Igora partial publishedAt on each successful scrape while notice hangs', () => {
    const html = readFileSync(igoraSlopesFixture, 'utf8')
    const first = detectIgoraImportant(html, 'https://igora.ru/slopes/', {
      scrapedAt: '2026-12-06T08:00:00Z',
    }).find((i) => i.id === 'igora-slopes-partial')
    const second = detectIgoraImportant(html, 'https://igora.ru/slopes/', {
      scrapedAt: '2026-12-06T12:30:00Z',
    }).find((i) => i.id === 'igora-slopes-partial')
    assert.equal(first.publishedAt, '2026-12-06T08:00:00Z')
    assert.equal(second.publishedAt, '2026-12-06T12:30:00Z')
  })

  it('clears Igora partial when hero is full open without numbered subset', () => {
    const html =
      '<html><body><div class="resort-cover__copy"><h1>Горнолыжный сезон 2026/27</h1><p>Горнолыжный сезон открыт</p></div></body></html>'
    const items = detectIgoraImportant(html, 'https://igora.ru/slopes/', {
      scrapedAt: '2026-12-06T08:00:00Z',
    })
    assert.equal(items.some((i) => i.id === 'igora-slopes-partial'), false)
    assert.equal(items.some((i) => i.id === 'igora-season-open'), true)
  })

  it('clears Igora season-open when /slopes/ has no opening copy', () => {
    const html = '<html><body><h1>Горнолыжный сезон 2026/27</h1><p>Карта трасс</p></body></html>'
    assert.equal(detectIgoraImportant(html, 'https://igora.ru/slopes/').length, 0)
  })

  it('Igora opening without a calendar date keeps item but omits publishedAt', () => {
    const html =
      '<html><body><h1>Горнолыжный сезон 2026/27</h1><p>Открываем склоны №4 и инструкторский</p></body></html>'
    const items = detectIgoraImportant(html, 'https://igora.ru/slopes/')
    assert.ok(items.some((i) => i.id === 'igora-season-open'))
    // Explicit null so merge clears a stale fake calendar date (Okhta pattern).
    assert.equal(items.find((i) => i.id === 'igora-season-open').publishedAt, null)
    assert.ok(items.some((i) => i.id === 'igora-slopes-partial'))
  })

  it('Igora present-tense hero «Открыты склоны №4 и инструкторский» → season-open + partial', () => {
    // Live /slopes/ after open day dropped «открываем» for «открыты».
    const html =
      '<html><body><div class="resort-cover__copy"><h1>Зимний сезон 2026/27</h1><p>Открыты склоны №4 и инструкторский.</p></div></body></html>'
    const scrapedAt = '2026-12-11T00:00:00Z'
    const items = detectIgoraImportant(html, 'https://igora.ru/slopes/', { scrapedAt })
    assert.deepEqual(
      items.map((i) => i.id).sort(),
      ['igora-season-open', 'igora-slopes-partial'],
    )
    const partial = items.find((i) => i.id === 'igora-slopes-partial')
    assert.equal(partial.publishedAt, scrapedAt)
    assert.match(partial.body, /открыт[аы]?\s+склон/i)
    assert.match(partial.body, /№\s*4/i)
    assert.match(partial.body, /инструкторск/i)
  })

  it('does not take Igora opening publishedAt from ski-pass promo «до 31 марта 2027»', () => {
    // Live /slopes/: hero is present-tense open; promo cashback ends 31 Mar 2027.
    // Catch-all page date + season «2026/27» wrongly became publishedAt 2027-03-31
    // and Important cards showed «31 марта 2027 г.» (MH-455).
    const html = `<html><body>
      <div class="resort-cover__copy">
        <h1>Зимний сезон 2026/27</h1>
        <p>Открыты склоны №2, №4 и инструкторский.</p>
      </div>
      <p>Специальное предложение до 31 марта 2027 года: оплачивайте ски-пасс картой Банка «РОССИЯ»</p>
    </body></html>`
    const scrapedAt = '2026-12-14T13:01:34Z'
    const items = detectIgoraImportant(html, 'https://igora.ru/slopes/', { scrapedAt })
    const open = items.find((i) => i.id === 'igora-season-open')
    assert.ok(open)
    // Explicit null (not Mar 31): merge clears a prior fake calendar date.
    assert.equal(open.publishedAt, null)
    assert.notEqual(open.publishedAt, '2027-03-31T00:00:00Z')
    const partial = items.find((i) => i.id === 'igora-slopes-partial')
    assert.equal(partial.publishedAt, scrapedAt)

    const prev = [
      {
        id: 'igora-season-open',
        resortId: 'igora',
        title: 'Игора: открытие склонов',
        body: 'Открыты склоны №4 и инструкторский.',
        severity: 'info',
        updatedAt: '2026-12-14T12:00:00Z',
        sourceUrl: 'https://igora.ru/slopes/',
        publishedAt: '2027-03-31T00:00:00Z',
      },
    ]
    // Merge open alone (open+partial share /slopes/ and dedupe to one card).
    const next = mergeImportantFailSoft(prev, [
      {
        resortId: 'igora',
        ok: true,
        items: items.filter((i) => i.id === 'igora-season-open'),
      },
    ])
    const merged = next.find((i) => i.id === 'igora-season-open')
    assert.ok(merged)
    assert.equal(merged.publishedAt, undefined)
    assert.equal(next.some((i) => i.publishedAt === '2027-03-31T00:00:00Z'), false)
  })

  it('sets Krasnoe publishedAt from schedule date column', () => {
    const items = detectKrasnoeImportantFromFlags(
      {
        closedUntilSeason: true,
        allClosed: true,
        slopesCount: 2,
        dateCol: '21.11.2026',
      },
      'https://krasnoeozero.ru/grafik/',
    )
    assert.equal(items.length, 1)
    assert.equal(items[0].publishedAt, '2026-11-21T00:00:00Z')
    assert.notEqual(items[0].publishedAt, items[0].updatedAt)
  })

  it('uses Last-Modified as publishedAt fallback for Zoldol', () => {
    const html = '<html><body><p>Горнолыжные склоны закрыты на летний период</p></body></html>'
    const items = detectZoldolImportant(html, 'https://zoldol.ru/vremya-raboty', {
      lastModified: 'Fri, 20 Nov 2026 10:23:54 GMT',
    })
    assert.equal(items[0].publishedAt, '2026-11-20T10:23:54Z')
  })

  it('prefers article:published_time over Last-Modified', () => {
    const html =
      '<html><head><meta property="article:published_time" content="2026-11-10T08:00:00Z"></head><body><p>Горнолыжные склоны закрыты на летний период</p></body></html>'
    const items = detectZoldolImportant(html, 'https://zoldol.ru/vremya-raboty', {
      lastModified: 'Fri, 20 Nov 2026 10:23:54 GMT',
    })
    assert.equal(items[0].publishedAt, '2026-11-10T08:00:00Z')
  })
})

describe('publication date helpers', () => {
  it('parses RU date labels and HTTP dates', () => {
    assert.equal(ruDateLabelToIso('21.11.2026'), '2026-11-21T00:00:00Z')
    assert.equal(httpDateToIso('Fri, 20 Nov 2026 10:23:54 GMT'), '2026-11-20T10:23:54Z')
  })

  it('extracts published_time from HTML', () => {
    const html =
      '<html><head><meta property="article:published_time" content="2026-03-01T12:00:00+03:00"></head><body></body></html>'
    assert.equal(extractPublishedAtFromHtml(html), '2026-03-01T09:00:00Z')
  })
})

describe('mergeImportantFailSoft', () => {
  const prev = [
    {
      id: 'zoldol-slopes-closed',
      resortId: 'zolotaya-dolina',
      title: 'old zoldol',
      severity: 'warn',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'okhta-presale',
      resortId: 'okhta-park',
      title: 'old okhta',
      severity: 'info',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'manual-keep',
      title: 'ручная заметка',
      severity: 'info',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ]

  it('clears managed id when check succeeds with empty items', () => {
    const next = mergeImportantFailSoft(prev, [
      { resortId: 'zolotaya-dolina', ok: true, items: [] },
      { resortId: 'okhta-park', ok: false, error: 'timeout' },
    ])
    const ids = next.map((i) => i.id).sort()
    assert.deepEqual(ids, ['manual-keep', 'okhta-presale'])
  })

  it('updates managed id on success', () => {
    const next = mergeImportantFailSoft(prev, [
      {
        resortId: 'okhta-park',
        ok: true,
        items: [
          {
            id: 'okhta-presale',
            resortId: 'okhta-park',
            title: 'new okhta',
            severity: 'info',
            updatedAt: '2026-11-21T12:00:00Z',
          },
        ],
      },
    ])
    assert.equal(next.find((i) => i.id === 'okhta-presale')?.title, 'new okhta')
    assert.ok(next.find((i) => i.id === 'zoldol-slopes-closed'), 'untouched resort kept')
  })

  it('preserves publishedAt when re-scrape omits it', () => {
    const withPub = [
      {
        id: 'okhta-presale',
        resortId: 'okhta-park',
        title: 'old okhta',
        severity: 'info',
        updatedAt: '2026-01-01T00:00:00Z',
        publishedAt: '2026-11-19T13:14:57Z',
      },
    ]
    const next = mergeImportantFailSoft(withPub, [
      {
        resortId: 'okhta-park',
        ok: true,
        items: [
          {
            id: 'okhta-presale',
            resortId: 'okhta-park',
            title: 'new okhta',
            severity: 'info',
            updatedAt: '2026-11-21T18:00:00Z',
          },
        ],
      },
    ])
    assert.equal(next.find((i) => i.id === 'okhta-presale')?.publishedAt, '2026-11-19T13:14:57Z')
    assert.equal(next.find((i) => i.id === 'okhta-presale')?.updatedAt, '2026-11-21T18:00:00Z')
  })

  it('clears publishedAt when re-scrape sets explicit null', () => {
    const prev = [
      {
        id: 'okhta-season-open',
        resortId: 'okhta-park',
        title: 'Охта-Парк: горнолыжный сезон открыт',
        severity: 'info',
        updatedAt: '2026-12-10T16:32:38Z',
        publishedAt: '2026-12-30T00:00:00Z',
      },
    ]
    const next = mergeImportantFailSoft(prev, [
      {
        resortId: 'okhta-park',
        ok: true,
        items: [
          {
            id: 'okhta-season-open',
            resortId: 'okhta-park',
            title: 'Охта-Парк: горнолыжный сезон открыт',
            severity: 'info',
            updatedAt: '2026-12-10T18:00:00Z',
            publishedAt: null,
          },
        ],
      },
    ])
    assert.equal(next.find((i) => i.id === 'okhta-season-open')?.publishedAt, undefined)
  })
})

describe('mergeImportantFromDailyScrape', () => {
  it('clears stale managed items when daily scrape succeeds without them', () => {
    const prev = [
      {
        id: 'lazurnye-season-closed',
        resortId: 'lazurnye-ozera',
        title: 'old',
        severity: 'warn',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]
    const next = mergeImportantFromDailyScrape(prev, [], [
      { id: 'lazurnye-ozera', error: null, prices: 'ok', hours: 'ok' },
    ])
    assert.equal(
      next.filter((i) => i.id === 'lazurnye-season-closed').length,
      0,
    )
    assert.ok(next.find((i) => i.id === 'mvp-data-note'))
  })

  it('keeps previous on hard fail', () => {
    const prev = [
      {
        id: 'lazurnye-season-closed',
        resortId: 'lazurnye-ozera',
        title: 'old',
        severity: 'warn',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]
    const next = mergeImportantFromDailyScrape(prev, [], [
      { id: 'lazurnye-ozera', error: 'boom', prices: 'failed', hours: null },
    ])
    assert.ok(next.find((i) => i.id === 'lazurnye-season-closed'))
  })

  it('keeps hourly channel cards unless clearImportantPrefixes is explicit true', () => {
    const prev = [
      {
        id: 'okhta-tg-10703',
        resortId: 'okhta-park',
        title: 'Охта TG',
        severity: 'info',
        updatedAt: '2026-12-09T11:00:00Z',
        publishedAt: '2026-12-09T06:15:13Z',
        sourceUrl: 'https://t.me/OhtaPark/10703',
      },
      {
        id: 'okhta-season-open',
        resortId: 'okhta-park',
        title: 'Охта-Парк: горнолыжный сезон открыт',
        severity: 'info',
        updatedAt: '2026-12-09T11:00:00Z',
        publishedAt: '2026-05-18T00:00:00Z',
      },
    ]
    // Daily waves often refresh site managed ids without re-fetching channel news.
    const next = mergeImportantFromDailyScrape(
      prev,
      [
        {
          id: 'okhta-season-open',
          resortId: 'okhta-park',
          title: 'Охта-Парк: горнолыжный сезон открыт',
          severity: 'info',
          updatedAt: '2026-12-09T22:00:00Z',
          publishedAt: '2026-05-18T00:00:00Z',
        },
      ],
      [{ id: 'okhta-park', error: null, prices: 'ok', hours: 'ok' }],
    )
    assert.ok(next.find((i) => i.id === 'okhta-tg-10703'), 'channel card must survive daily')
    assert.ok(next.find((i) => i.id === 'okhta-season-open'))
  })

  it('clears channel prefixes when daily scrape sets clearImportantPrefixes', () => {
    const prev = [
      {
        id: 'krasnoe-tg-1901',
        resortId: 'krasnoe-ozero',
        title: 'old tg',
        severity: 'warn',
        updatedAt: '2026-12-09T11:00:00Z',
        publishedAt: '2026-12-09T07:18:55Z',
        sourceUrl: 'https://t.me/redlakeclub/1901',
      },
    ]
    const next = mergeImportantFromDailyScrape(prev, [], [
      {
        id: 'krasnoe-ozero',
        error: null,
        prices: 'ok',
        hours: 'ok',
        clearImportantPrefixes: true,
      },
    ])
    assert.equal(next.filter((i) => i.id === 'krasnoe-tg-1901').length, 0)
  })

  it('MH-458: importantInconclusive keeps Severny/Yukki hourly off-season stickies', () => {
    // Daily site scrapers do not own channel off-season detectors; without
    // importantInconclusive they wipe stickies and cards lose until_season.
    const prev = [
      {
        id: 'severny-off-season',
        resortId: 'severny-sklon',
        title: 'Северный склон: сезон закрыт',
        severity: 'warn',
        updatedAt: '2026-12-14T13:01:49Z',
        publishedAt: '2026-12-14T13:01:49Z',
      },
      {
        id: 'yukki-off-season',
        resortId: 'yukki',
        title: 'Юкки: сезон закрыт',
        severity: 'warn',
        updatedAt: '2026-12-14T13:02:08Z',
        publishedAt: '2026-12-14T13:02:08Z',
      },
    ]
    const next = mergeImportantFromDailyScrape(prev, [], [
      {
        id: 'severny-sklon',
        error: null,
        prices: 'ok',
        hours: 'ok',
        importantInconclusive: true,
      },
      {
        id: 'yukki',
        error: null,
        prices: 'ok',
        hours: 'ok',
        importantInconclusive: true,
      },
    ])
    assert.ok(next.find((i) => i.id === 'severny-off-season'), 'severny sticky must survive')
    assert.ok(next.find((i) => i.id === 'yukki-off-season'), 'yukki sticky must survive')
  })
})

describe('important workflow wiring', () => {
  it('package + workflow expose scrape:important hourly', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    assert.equal(pkg.scripts['scrape:important'], 'node scripts/scrape-important.mjs')

    const wf = readFileSync(join(root, '.github/workflows/important-refresh.yml'), 'utf8')
    assert.match(wf, /cron:\s*'0 \* \* \* \*'/)
    assert.match(wf, /npm run scrape:important/)
    assert.match(wf, /important\.json/)
    assert.match(wf, /hours\.json/)
    assert.doesNotMatch(wf, /playwright|tesseract|IGORA_/i)
  })

  it('daily scrape does not default-clear channel prefixes', () => {
    const dailySrc = readFileSync(join(root, 'scripts/scrape.mjs'), 'utf8')
    assert.match(dailySrc, /clearImportantPrefixes:\s*result\.clearImportantPrefixes\s*===\s*true/)
    assert.doesNotMatch(
      dailySrc,
      /clearImportantPrefixes:\s*result\.clearImportantPrefixes\s*!==\s*false/,
    )
  })

  it('Tuutari important checker fail-softs news URL and still fetches channels', () => {
    const src = readFileSync(join(root, 'scripts/scrape-important.mjs'), 'utf8')
    const block = src.slice(src.indexOf("id: 'tuutari-park'"), src.indexOf("id: 'snezhny'"))
    assert.match(block, /catch\s*\{/)
    assert.match(block, /withChannelNews\(\s*'tuutari-park'/)
    // News fetch must not be a bare throwing await before channel news.
    assert.doesNotMatch(
      block,
      /const\s+\{\s*body,\s*lastModified\s*\}\s*=\s*await\s+fetchUrlResult\(TUUTARI_NEWS_URL\)/,
    )
    assert.match(block, /fetchUrlResult\(TUUTARI_NEWS_URL\)/)
    assert.match(block, /preserveManagedIds:\s*\['tuutari-lifts-partial'\]/)
  })
})

describe('catalog source detectors', () => {
  beforeEach(freezeNewsClock)

  it('detects Tuutari season prep from dated news', () => {
    const html =
      '<html><body><p>20.11.2026 Набор в детские группы</p><p>18.11.2026 Сезон 2026-2027 Ждем первых морозов и в бой !</p><p>15.11.2026 Горнолыжная школа</p></body></html>'
    const items = detectTuutariImportant(html, 'https://www.2-park.ru/about/news/')
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'tuutari-season-prep')
    assert.equal(items[0].publishedAt, '2026-11-18T00:00:00Z')
  })

  it('detects Tuutari season open over prep when fresh', () => {
    const html =
      '<html><body><p>20.11.2026 Открытие сезона — центральный склон</p><p>18.11.2026 Сезон 2026-2027 Ждем первых морозов</p></body></html>'
    const items = detectTuutariImportant(html, 'https://www.2-park.ru/about/news/')
    assert.equal(items[0].id, 'tuutari-season-open')
  })

  it('emits Tuutari partial lifts from prices page notice (fixture)', () => {
    const prices = readFileSync(tuutariLiftPartialFixture, 'utf8')
    const pricesUrl = 'https://www.2-park.ru/prices/lift/'
    const news =
      '<html><body><p>20.11.2026 Открытие сезона — центральный склон</p></body></html>'
    const scrapedAt = '2026-12-05T10:00:00Z'
    const items = detectTuutariImportant(
      { newsHtml: news, pricesHtml: prices },
      'https://www.2-park.ru/about/news/',
      { pricesUrl, scrapedAt },
    )
    const ids = items.map((i) => i.id).sort()
    assert.deepEqual(ids, ['tuutari-lifts-partial', 'tuutari-season-open'])
    const partial = items.find((i) => i.id === 'tuutari-lifts-partial')
    assert.equal(partial.resortId, 'tuutari-park')
    assert.equal(partial.severity, 'warn')
    assert.equal(partial.sourceUrl, pricesUrl)
    assert.equal(partial.publishedAt, scrapedAt)
    assert.match(partial.title, /ограничен|частичн|подъ[её]мник/i)
    assert.match(partial.body, /центральные склоны \(подъёмники №1 и №2\)/)
    assert.match(partial.body, /Подъёмники №3 и №4 будут включаться по мере наполняемости/)
  })

  it('refreshes Tuutari lifts-partial publishedAt on each successful scrape while notice hangs', () => {
    const prices = readFileSync(tuutariLiftPartialFixture, 'utf8')
    const pricesUrl = 'https://www.2-park.ru/prices/lift/'
    const first = detectTuutariImportant(
      { newsHtml: '', pricesHtml: prices },
      pricesUrl,
      { pricesUrl, scrapedAt: '2026-12-05T08:00:00Z' },
    ).find((i) => i.id === 'tuutari-lifts-partial')
    const second = detectTuutariImportant(
      { newsHtml: '', pricesHtml: prices },
      pricesUrl,
      { pricesUrl, scrapedAt: '2026-12-05T14:30:00Z' },
    ).find((i) => i.id === 'tuutari-lifts-partial')
    assert.equal(first.publishedAt, '2026-12-05T08:00:00Z')
    assert.equal(second.publishedAt, '2026-12-05T14:30:00Z')
  })

  it('clears Tuutari lifts-partial when weekday notice is gone', () => {
    const prices =
      '<html><body><h1>Цены на подъёмники</h1><p>Тариф действителен на все подъёмники</p></body></html>'
    const items = detectTuutariImportant(
      { newsHtml: '', pricesHtml: prices },
      'https://www.2-park.ru/prices/lift/',
      { pricesUrl: 'https://www.2-park.ru/prices/lift/', scrapedAt: '2026-12-05T10:00:00Z' },
    )
    assert.equal(items.some((i) => i.id === 'tuutari-lifts-partial'), false)
  })

  it('preserves Tuutari lifts-partial when prices fetch failed (merge)', () => {
    const prev = [
      {
        id: 'tuutari-lifts-partial',
        resortId: 'tuutari-park',
        title: 'Туутари-парк: частичная работа подъёмников',
        body: 'В будние дни открыты центральные склоны',
        severity: 'warn',
        updatedAt: '2026-12-05T08:00:00Z',
        publishedAt: '2026-12-05T08:00:00Z',
        sourceUrl: 'https://www.2-park.ru/prices/lift/',
      },
      {
        id: 'tuutari-season-open',
        resortId: 'tuutari-park',
        title: 'Туутари-парк: открытие сезона',
        severity: 'info',
        updatedAt: '2026-11-20T00:00:00Z',
        publishedAt: '2026-11-20T00:00:00Z',
      },
    ]
    const next = mergeImportantFailSoft(prev, [
      {
        resortId: 'tuutari-park',
        ok: true,
        preserveManagedIds: ['tuutari-lifts-partial'],
        items: [
          {
            id: 'tuutari-season-open',
            resortId: 'tuutari-park',
            title: 'Туутари-парк: открытие сезона',
            severity: 'info',
            updatedAt: '2026-12-05T10:00:00Z',
            publishedAt: '2026-11-20T00:00:00Z',
          },
        ],
      },
    ])
    assert.ok(next.find((i) => i.id === 'tuutari-lifts-partial'))
    assert.equal(next.find((i) => i.id === 'tuutari-lifts-partial')?.publishedAt, '2026-12-05T08:00:00Z')
    assert.ok(next.find((i) => i.id === 'tuutari-season-open'))
  })

  it('stale Puhtolova season open → sticky off-season, not season-open', () => {
    const html =
      '<html><body><p>17.12.2025 Открытие сезона 20 декабря!</p><p>08.03.2026 SUPER четверг</p></body></html>'
    const items = detectPuhtolovaImportant(html, 'https://puhgora.ru/o-kurorte/novosti-i-akcii', {
      scrapedAt: '2026-12-06T01:00:00Z',
    })
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'puhtolova-off-season')
    assert.equal(items[0].publishedAt, '2026-12-06T01:00:00Z')
  })

  it('authored Drop Park open wins over prior-season TG about', () => {
    const tg =
      '<html><body><div class="tgme_page_description">Сезон 2025/26 закончен, всех благодарим</div></body></html>'
    const { items, ok } = detectDropParkImportant(
      { pageHtml: '<html><body><p>Сезонный абонемент 2026/27</p></body></html>', tgHtml: tg },
      'https://t.me/s/dropsnowpark',
      { tgUrl: 'https://t.me/s/dropsnowpark', pageFetched: true, tgFetched: true },
    )
    assert.equal(ok, true)
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'drop-season-open')
    assert.match(items[0].body, /27\.11\.2026\s+стартует/)
  })

  it('emits Drop Park season-open when opening announced', () => {
    const page = '<html><body><p>Горнолыжный сезон открыт на сноупарке</p></body></html>'
    const tg = '<html><body><p>Сезон 2025/26 закончен</p></body></html>'
    const { items, ok } = detectDropParkImportant(
      { pageHtml: page, tgHtml: tg },
      'https://drop-park.ru/snow-park',
      { pageUrl: 'https://drop-park.ru/snow-park', pageFetched: true, tgFetched: true },
    )
    assert.equal(ok, true)
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'drop-season-open')
    assert.equal(items[0].sourceUrl, 'https://drop-park.ru/snow-park')
  })

  it('returns Drop Park off-season when 2026/27 season finished', () => {
    const tg =
      '<html><body><div class="tgme_page_description">Сезон 2026/27 закончен, всех благодарим</div></body></html>'
    const { items, ok } = detectDropParkImportant(
      { pageHtml: '<html><body><p>Сезонный абонемент</p></body></html>', tgHtml: tg },
      'https://t.me/s/dropsnowpark',
      { tgUrl: 'https://t.me/s/dropsnowpark', pageFetched: true, tgFetched: true },
    )
    assert.equal(ok, true)
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'drop-off-season')
  })

  it('authored Drop Park open persists without page/TG fetch', () => {
    const { items, ok } = detectDropParkImportant(
      { pageHtml: '', tgHtml: '' },
      'https://t.me/s/dropsnowpark',
      { pageFetched: false, tgFetched: false },
    )
    assert.equal(ok, true)
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'drop-season-open')
    const prev = [
      {
        id: 'drop-off-season',
        resortId: 'drop-park',
        title: 'old drop',
        severity: 'info',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]
    const next = mergeImportantFailSoft(prev, [
      { resortId: 'drop-park', ok: true, items },
    ])
    assert.ok(next.find((i) => i.id === 'drop-season-open'))
    assert.equal(next.find((i) => i.id === 'drop-off-season'), undefined)
  })

  it('authored Drop Park open persists when TG down', () => {
    const { items, ok } = detectDropParkImportant(
      { pageHtml: '<html><body><p>Сезонный абонемент 2026/27</p></body></html>', tgHtml: '' },
      'https://drop-park.ru/snow-park',
      { pageUrl: 'https://drop-park.ru/snow-park', pageFetched: true, tgFetched: false },
    )
    assert.equal(ok, true)
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'drop-season-open')
    const prev = [
      {
        id: 'drop-off-season',
        resortId: 'drop-park',
        title: 'old drop',
        severity: 'info',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]
    const next = mergeImportantFromDailyScrape(prev, items, [
      { id: 'drop-park', error: null, prices: 'ok', hours: 'partial' },
    ])
    assert.ok(next.find((i) => i.id === 'drop-season-open'))
    assert.equal(next.find((i) => i.id === 'drop-off-season'), undefined)
  })

  it('detects Lazurnye open from fresh news over home closed banner', () => {
    const home = '<html><body><h1>Сезон 2026 закрыт!</h1></body></html>'
    const news =
      '<html><body><p>20.11.2026 Lazoorka открывает сезон: 3 трассы и новый режим</p></body></html>'
    const items = detectLazurnyeImportantFromPages(
      { homeHtml: home, newsHtml: news },
      'https://lazoorsnow.ru/',
      { homeUrl: 'https://lazoorsnow.ru/', newsUrl: 'https://lazoorsnow.ru/news' },
    )
    assert.equal(items[0].id, 'lazurnye-season-open')
  })
})

describe('Krasnoe Telegram (@redlakeclub)', () => {
  beforeEach(freezeNewsClock)

  it('parses posts from t.me/s HTML fixture', () => {
    const html = readFileSync(krasnoeTgFixture, 'utf8')
    const posts = parseTelegramChannelHtml(html)
    assert.ok(posts.length >= 6)
    const schedule = posts.find((p) => p.postId === '1839')
    assert.ok(schedule)
    assert.match(schedule.text, /График работы курорта/i)
    assert.equal(schedule.url, 'https://t.me/redlakeclub/1839')
    assert.equal(schedule.publishedAt, '2026-11-16T10:10:37Z')
  })

  it('includes schedule and giveaway; skips booking/partner fluff', () => {
    assert.equal(
      krasnoeTelegramPostRelevant(
        'График работы курорта «Красное Озеро» с 16 по 22 ноября. Кресельный подъёмник №10: закрыт',
      ),
      true,
    )
    assert.equal(
      krasnoeTelegramPostRelevant('🎉 РОЗЫГРЫШ СКИ‑ПАССОВ на курорте «Красное Озеро»!'),
      true,
    )
    assert.equal(
      krasnoeTelegramPostRelevant(
        'УСПЕЙ ЗАБРОНИРОВАТЬ коттедж на Новый год на горнолыжном курорте «Красное Озеро»!',
      ),
      false,
    )
    assert.equal(
      krasnoeTelegramPostRelevant('Pet-friendly: ищем партнёров по товарам для питомцев'),
      false,
    )
  })

  it('includes colloquial season-open posts (redlakeclub/1849 style)', () => {
    const open1849 = `МЫ ОТКРЫВАЕМСЯ
Друзья, в эту субботу, 28.11 стартует зимний сезон!
Снежная магия уже в процессе: пушки трудятся, склоны становятся идеальными!
Запускаем
Основную трассу №4
Учебную трассу №10
Кресельный подъемник №1
Ленточный подъемник №6
Так же будет работать прокат горнолыжного оборудования и служба инструкторов!`
    assert.equal(krasnoeTelegramPostRelevant(open1849), true)
    assert.equal(krasnoeTelegramPostRelevant('МЫ ОТКРЫВАЕМСЯ — ждём всех на склонах'), true)
    assert.equal(krasnoeTelegramPostRelevant('Друзья, 28.11 стартует зимний сезон!'), true)
    assert.equal(
      krasnoeTelegramPostRelevant('ЗАПУСТИЛИ ПУШКИ. Сезон совсем скоро'),
      false,
      'snow guns / soon ≠ open announcement',
    )
    const items = detectKrasnoeTelegramImportant(
      `<div class="tgme_widget_message" data-post="redlakeclub/1849">
        <div class="tgme_widget_message_text">${open1849.replace(/\n/g, '<br/>')}</div>
        <a class="tgme_widget_message_date" href="https://t.me/redlakeclub/1849">
          <time datetime="2026-11-25T17:10:56+00:00"></time>
        </a>
      </div>`,
      'https://t.me/s/redlakeclub',
    )
    assert.ok(items.some((i) => i.id === 'krasnoe-tg-1849'), `got ${items.map((i) => i.id)}`)
    const card = items.find((i) => i.id === 'krasnoe-tg-1849')
    assert.equal(card.severity, 'info')
    assert.match(card.title, /открываемся/i)
  })

  it('detects matching posts from fixture HTML', () => {
    const html = readFileSync(krasnoeTgFixture, 'utf8')
    const items = detectKrasnoeTelegramImportant(html, 'https://t.me/s/redlakeclub')
    const ids = items.map((i) => i.id)
    assert.ok(ids.includes('krasnoe-tg-1839'), `expected schedule card, got ${ids.join(',')}`)
    assert.ok(ids.includes('krasnoe-tg-1841'), `expected giveaway card, got ${ids.join(',')}`)
    assert.ok(!ids.includes('krasnoe-tg-1840'), 'booking promo must be skipped')
    assert.ok(!ids.includes('krasnoe-tg-1838'), 'partner ad must be skipped')
    const schedule = items.find((i) => i.id === 'krasnoe-tg-1839')
    assert.match(schedule.title, /Красное озеро/i)
    assert.match(schedule.body || schedule.title, /график|подъёмник|подъемник/i)
    assert.equal(schedule.sourceUrl, 'https://t.me/redlakeclub/1839')
    assert.equal(schedule.publishedAt, '2026-11-16T10:10:37Z')
  })

  it('dedupes Telegram posts against site news titles', () => {
    const html = readFileSync(krasnoeTgFixture, 'utf8')
    const items = detectKrasnoeTelegramImportant(html, 'https://t.me/s/redlakeclub', {
      siteNewsTexts: [
        'График работы курорта Красное Озеро с 16 по 22 ноября',
        'Новый формат проживания - гостиница 3*',
      ],
    })
    assert.ok(!items.some((i) => i.id === 'krasnoe-tg-1839'), 'schedule duplicated on site')
    assert.ok(items.some((i) => i.id === 'krasnoe-tg-1841'), 'giveaway kept')
  })

  it('parses Tilda feed JSON titles for dedupe', () => {
    const texts = parseKrasnoeSiteNewsTexts(
      JSON.stringify({
        posts: [
          { title: 'График работы курорта с 16 по 22 марта', descr: 'Часы работы' },
          { title: 'Скидка -15%', descr: '' },
        ],
      }),
    )
    assert.ok(texts.includes('График работы курорта с 16 по 22 марта'))
    assert.ok(texts.includes('Часы работы'))
  })

  it('keeps previous krasnoe-tg cards when clearPrefixes is false', () => {
    const prev = [
      {
        id: 'krasnoe-slopes-closed',
        resortId: 'krasnoe-ozero',
        title: 'old closed',
        severity: 'warn',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'krasnoe-tg-1839',
        resortId: 'krasnoe-ozero',
        title: 'old tg schedule',
        severity: 'warn',
        updatedAt: '2026-01-01T00:00:00Z',
        publishedAt: '2026-11-16T10:10:37Z',
      },
    ]
    const next = mergeImportantFailSoft(prev, [
      {
        resortId: 'krasnoe-ozero',
        ok: true,
        clearPrefixes: false,
        items: [
          {
            id: 'krasnoe-slopes-closed',
            resortId: 'krasnoe-ozero',
            title: 'new closed',
            severity: 'warn',
            updatedAt: '2026-11-26T12:00:00Z',
          },
        ],
      },
    ])
    assert.equal(next.find((i) => i.id === 'krasnoe-slopes-closed')?.title, 'new closed')
    assert.ok(next.find((i) => i.id === 'krasnoe-tg-1839'), 'TG card kept while TG fetch soft-failed')
  })

  it('clears stale krasnoe-tg cards when TG scrape succeeds', () => {
    const prev = [
      {
        id: 'krasnoe-tg-1000',
        resortId: 'krasnoe-ozero',
        title: 'stale',
        severity: 'info',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]
    const next = mergeImportantFailSoft(prev, [
      {
        resortId: 'krasnoe-ozero',
        ok: true,
        clearPrefixes: true,
        items: [
          {
            id: 'krasnoe-tg-1841',
            resortId: 'krasnoe-ozero',
            title: 'розыгрыш',
            severity: 'info',
            updatedAt: '2026-11-26T12:00:00Z',
          },
        ],
      },
    ])
    assert.ok(!next.find((i) => i.id === 'krasnoe-tg-1000'))
    assert.ok(next.find((i) => i.id === 'krasnoe-tg-1841'))
  })
})

describe('Спортпарк Путилово (@SPORTPARKPUTILOVO)', () => {
  beforeEach(freezeNewsClock)

  it('parses session hours from TG-style copy', () => {
    const pack = parsePutilovoHoursFromText(
      'Всех желающих ждем завтра 11.03.2026 с 12:00-19:00 с быстрым канатом',
    )
    assert.ok(pack)
    assert.equal(pack.periods[0].open, '12:00')
    assert.equal(pack.periods[0].close, '19:00')
  })

  it('includes schedule / season / shred event; skips photo fluff', () => {
    assert.equal(
      putilovoTelegramPostRelevant(
        'Всех желающих ждем завтра 11.03.2026 с 12:00-19:00. Регистрация и оплата обязательны.',
      ),
      true,
    )
    assert.equal(
      putilovoTelegramPostRelevant(
        'Всем привет! К предстоящему зимнему сезону мы расширяем и увеличиваем наш склон под сноупарк!',
      ),
      true,
    )
    assert.equal(
      putilovoTelegramPostRelevant(
        'Приветствуем вас! Новый сноупарк в СПОРТПАРК Путилово! ШРЕДСИМПОЗИУМ vol.3 — контесты с призовым фондом',
      ),
      true,
    )
    assert.equal(
      putilovoTelegramPostRelevant('Респект всем кто топил снег и полировал фигуры сегодня!'),
      false,
    )
    assert.equal(
      putilovoTelegramPostRelevant('Если едешь сегодня кататься к нам в путилово ставь + в комментарии!'),
      false,
    )
  })

  it('detects off-season and filtered cards from TG fixture', () => {
    assert.equal(
      putilovoOffSeasonMatch(
        'Грустно сообщать об этом ,но увидимся в следующем сезоне — вы лучшие',
      ),
      true,
    )
    const html = readFileSync(putilovoTgFixture, 'utf8')
    const posts = parseTelegramChannelHtml(html)
    assert.ok(posts.length >= 5)
    const items = detectPutilovoTelegramImportant(html, 'https://t.me/s/SPORTPARKPUTILOVO', {
      // Fixture posts are from March/June 2026 — allow older cards in unit tests.
      maxAgeDays: 400,
    })
    assert.ok(
      items.some((i) => i.id === 'putilovo-off-season'),
      `expected off-season, got ${items.map((i) => i.id)}`,
    )
    assert.ok(
      items.some((i) => i.id.startsWith('putilovo-tg-')),
      `expected tg cards, got ${items.map((i) => i.id)}`,
    )
    assert.ok(!items.some((i) => /ставь \+/i.test(i.title)))
  })

  it('keeps previous putilovo-tg cards when TG scrape soft-fails', () => {
    const prev = [
      {
        id: 'putilovo-tg-16',
        resortId: 'putilovo-park',
        title: 'сеанс',
        severity: 'info',
        updatedAt: '2026-03-10T00:00:00Z',
      },
      {
        id: 'putilovo-off-season',
        resortId: 'putilovo-park',
        title: 'межсезонье',
        severity: 'info',
        updatedAt: '2026-03-14T00:00:00Z',
      },
    ]
    const next = mergeImportantFailSoft(prev, [
      { resortId: 'putilovo-park', ok: false, items: [], error: 'TG down' },
    ])
    assert.ok(next.find((i) => i.id === 'putilovo-tg-16'))
    assert.ok(next.find((i) => i.id === 'putilovo-off-season'))
  })
})
