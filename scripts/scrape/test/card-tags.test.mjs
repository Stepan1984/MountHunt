/**
 * Card badges from «Важное»: closed taxonomy, rules only, MSK end-of-day expiry.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import {
  buildCardTagsDocument,
  buildResortTags,
  CARD_TAG_CATALOG,
  CARD_TAGS_MAX_PER_RESORT,
  classifyItem,
  endOfMskDay,
  mergeStickyPartialsFromPreviousDocument,
  parseEventYmd,
  partialRestrictionDetail,
  STICKY_PARTIAL_EXPIRES_YMD,
} from '../lib/card-tags.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const news = JSON.parse(readFileSync(join(root, 'fixtures/card-tags-news.json'), 'utf8'))
const igoraTg5179 = JSON.parse(
  readFileSync(join(root, 'fixtures/igora-tg-5179.json'), 'utf8'),
)
const krasnoeTg1976 = JSON.parse(
  readFileSync(join(root, 'fixtures/krasnoe-tg-1976.json'), 'utf8'),
)

const resorts = [
  { id: 'krasnoe-ozero', status: 'active' },
  { id: 'zolotaya-dolina', status: 'active' },
  { id: 'okhta-park', status: 'active' },
  { id: 'snezhny', status: 'active' },
  { id: 'puhtolova-gora', status: 'active' },
  { id: 'igora', status: 'active' },
  { id: 'lazurnye-ozera', status: 'active' },
  { id: 'yukki', status: 'active' },
  { id: 'orekhovo', status: 'unclear' },
]

/** @param {string} id */
function item(id) {
  const found = news.find((n) => n.id === id)
  assert.ok(found, `fixture ${id}`)
  return found
}

describe('card-tags rules', () => {
  it('classifies closure and restrictions from news text', () => {
    assert.deepEqual(classifyItem(item('krasnoe-closed'), 'krasnoe-ozero'), [
      'closure.until_season',
    ])
    assert.deepEqual(classifyItem(item('krasnoe-weather'), 'krasnoe-ozero'), [
      'restriction.partial',
    ])
    assert.deepEqual(classifyItem(item('okhta-lift'), 'okhta-park'), ['restriction.partial'])
    assert.deepEqual(classifyItem(item('festival-range'), 'puhtolova-gora'), [
      'restriction.partial',
    ])
    assert.deepEqual(classifyItem(item('competition-ski'), 'snezhny'), ['restriction.partial'])
    assert.deepEqual(classifyItem(item('zolotaya-holiday'), 'zolotaya-dolina'), [
      'restriction.partial',
    ])
  })

  it('classifies «закрыт … щеточный сезон» / до весны as until_season', () => {
    const ids = classifyItem(item('jib-brush-season-closed'), 'jib-palace')
    assert.ok(ids.includes('closure.until_season'), `got ${ids}`)
    // Title alone hits the expanded UNTIL_SEASON_RE arm (no brushes.* needed).
    assert.deepEqual(
      classifyItem(
        {
          id: 'jib-brush-season-closed-title',
          resortId: 'jib-palace',
          title: 'Официально закрыт наш летний щеточный сезон',
          body: '',
          severity: 'warn',
        },
        'jib-palace',
      ),
      ['closure.until_season'],
    )
  })

  it('ignores giveaways, non-ski contests and season announcements', () => {
    assert.deepEqual(classifyItem(item('contest-guard'), 'krasnoe-ozero'), [])
    assert.deepEqual(classifyItem(item('yukki-dictation'), 'yukki'), [])
    assert.deepEqual(classifyItem(item('igora-season'), 'igora'), [])
  })

  it('uses only the agreed catalog and never emits retired ids', () => {
    assert.deepEqual(Object.keys(CARD_TAG_CATALOG).sort(), [
      'closure.until_season',
      'restriction.partial',
    ])
    const retired = [
      'brushes.closed',
      'brushes.open',
      'warning.postponed',
      'warning.partial',
      'warning.lift',
      'warning.weather',
      'closure.slopes',
      'event.competition',
      'event.festival',
      'event.holiday',
    ]
    const emitted = news.flatMap((n) => classifyItem(n, n.resortId))
    for (const id of retired) assert.ok(!emitted.includes(id), id)
  })

  it('never emits season tags (season badge is rendered separately)', () => {
    const doc = buildCardTagsDocument({
      important: news,
      resorts,
      now: new Date('2026-12-02T10:00:00+03:00'),
    })
    const ids = Object.values(doc.resorts).flatMap((tags) => tags.map((t) => t.id))
    assert.ok(ids.length > 0)
    assert.ok(ids.every((id) => !id.startsWith('season.')))
  })
})

describe('card-tags expiry', () => {
  it('parses a single date, a range and a dotted date (MSK year)', () => {
    assert.equal(parseEventYmd('12 декабря — зимний праздник', '2026-11-26T07:53:02Z'), '2026-12-12')
    assert.equal(parseEventYmd('с 3 по 14 августа', '2026-12-01T10:00:00Z'), '2026-08-14')
    assert.equal(parseEventYmd('с 30 ноября по 6 декабря', '2026-11-29T10:00:00Z'), '2026-12-06')
    assert.equal(parseEventYmd('27.11.2026 стартует сезон', '2026-11-01T10:00:00Z'), '2026-11-27')
  })

  it('rolls a January date to the next year when published in December', () => {
    assert.equal(parseEventYmd('5 января — праздник', '2026-12-20T10:00:00Z'), '2027-01-05')
  })

  it('does not mistake clock times for dates', () => {
    assert.equal(parseEventYmd('10.00 - 19.45', '2026-12-01T10:00:00Z'), null)
    assert.equal(parseEventYmd('12.12-19.45', '2026-12-01T10:00:00Z'), null)
    assert.equal(parseEventYmd('работаем с 12.12 до 19.45', '2026-12-01T10:00:00Z'), null)
  })

  it('prefers a named event date over a clock range', () => {
    assert.equal(
      parseEventYmd('Фестиваль 4 декабря. Работаем 12.12-19.45', '2026-12-01T10:00:00Z'),
      '2026-12-04',
    )
    assert.equal(
      parseEventYmd('4 декабря фестиваль, с 12.12 до 19.45', '2026-12-01T10:00:00Z'),
      '2026-12-04',
    )
  })

  it('takes the end of a dotted date range', () => {
    assert.equal(parseEventYmd('1.12-3.12', '2026-11-20T10:00:00Z'), '2026-12-03')
    assert.equal(parseEventYmd('01.12–03.12', '2026-11-20T10:00:00Z'), '2026-12-03')
    assert.equal(parseEventYmd('28.11-30.11', '2026-11-20T10:00:00Z'), '2026-11-30')
    assert.equal(parseEventYmd('28.11-1.12', '2026-11-20T10:00:00Z'), '2026-12-01')
    assert.equal(parseEventYmd('5.12.2026-7.12.2026', '2026-11-20T10:00:00Z'), '2026-12-07')
    assert.equal(parseEventYmd('30.12–06.01', '2026-12-20T10:00:00Z'), '2027-01-06')
    assert.equal(parseEventYmd('с 30.12 до 6.01', '2026-12-20T10:00:00Z'), '2027-01-06')
    assert.equal(parseEventYmd('с 30 декабря до 2 января', '2026-12-20T10:00:00Z'), '2027-01-02')
  })

  it('expires a dated restriction at the end of the event day in Moscow time', () => {
    assert.equal(endOfMskDay('2026-12-12'), '2026-12-12T20:59:59.999Z')
    const live = buildResortTags('zolotaya-dolina', news, new Date('2026-12-12T23:59:00+03:00'))
    assert.ok(live.some((t) => t.id === 'restriction.partial'))
    const gone = buildResortTags('zolotaya-dolina', news, new Date('2026-12-13T00:00:00+03:00'))
    assert.deepEqual(gone, [])
  })

  it('expires an undated weather restriction at the end of its publication day in Moscow time', () => {
    // Pure weather (no slope open/closed regime) → publication-day expiry, not sticky.
    const weather = {
      id: 'weather-undated',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: UPD',
      body: 'Снегопад и метель. Погодные условия вносят коррективы.',
      severity: 'warn',
      updatedAt: '2026-11-27T18:44:28Z',
      publishedAt: '2026-11-27T18:44:28Z',
    }
    const live = buildResortTags('krasnoe-ozero', [weather], new Date('2026-11-27T22:00:00+03:00'))
    assert.ok(live.length > 0)
    const gone = buildResortTags('krasnoe-ozero', [weather], new Date('2026-11-28T00:00:00+03:00'))
    assert.deepEqual(gone, [])
  })

  it('parses ordinal day forms before a month name', () => {
    const ref = '2026-12-01T10:00:00Z'
    assert.equal(parseEventYmd('4-е декабря — фестиваль', ref), '2026-12-04')
    assert.equal(parseEventYmd('4-ое декабря — фестиваль', ref), '2026-12-04')
    assert.equal(parseEventYmd('4 ое декабря — фестиваль', ref), '2026-12-04')
    assert.equal(parseEventYmd('4ое декабря — фестиваль', ref), '2026-12-04')
    assert.equal(parseEventYmd('4-го декабря — фестиваль', ref), '2026-12-04')
    assert.equal(parseEventYmd('4е декабря — фестиваль', ref), '2026-12-04')
  })

  it('resolves завтра / послезавтра / weekdays from publishedAt in Moscow time', () => {
    // 2026-12-01T10:00:00Z = вторник 01.12 MSK
    const tue = '2026-12-01T10:00:00Z'
    assert.equal(parseEventYmd('завтра фестиваль на склоне', tue), '2026-12-02')
    assert.equal(parseEventYmd('послезавтра соревнования на склоне', tue), '2026-12-03')
    assert.equal(parseEventYmd('в пятницу соревнования на склоне', tue), '2026-12-04')
    assert.equal(parseEventYmd('в субботу праздник на склоне', tue), '2026-12-05')
    assert.equal(parseEventYmd('в вс кубок на склоне', tue), '2026-12-06')
    assert.equal(parseEventYmd('в понедельник соревнования', tue), '2026-12-07')
    assert.equal(parseEventYmd('во вторник фестиваль', tue), '2026-12-01')
  })

  it('uses a relative event day for restriction expiry', () => {
    const item = {
      id: 'tomorrow-weather',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: UPD',
      body: 'Завтра открывается учебный склон. Погодные условия вносят коррективы.',
      severity: 'warn',
      updatedAt: '2026-11-27T18:44:28Z',
      publishedAt: '2026-11-27T18:44:28Z',
    }
    const live = buildResortTags('krasnoe-ozero', [item], new Date('2026-11-28T12:00:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.eventDate, '2026-11-28')
    assert.equal(tag.expiresAt, '2026-11-28T20:59:59.999Z')
    const gone = buildResortTags('krasnoe-ozero', [item], new Date('2026-11-29T00:00:00+03:00'))
    assert.deepEqual(gone, [])
  })

  it('classifies Okhta open-ended «будут работать первый и второй склоны» as partial', () => {
    const notice = {
      id: 'okhta-slopes-partial',
      resortId: 'okhta-park',
      title: 'Охта-Парк: частичная работа склонов',
      body: 'Уважаемые гости. С 28 ноября будут работать первый и второй склоны',
      severity: 'warn',
      updatedAt: '2026-12-04T08:00:00Z',
      publishedAt: '2026-12-04T08:00:00Z',
      sourceUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
    }
    assert.deepEqual(classifyItem(notice, 'okhta-park'), ['restriction.partial'])
  })

  it('classifies Okhta «открыты 1 и 2 склоны» as partial', () => {
    const notice = {
      id: 'okhta-slopes-partial',
      resortId: 'okhta-park',
      title: 'Охта-Парк',
      body: 'Уважаемые гости. Сегодня открыты 1 и 2 склоны',
      severity: 'warn',
      publishedAt: '2026-12-15T14:34:19Z',
    }
    assert.deepEqual(classifyItem(notice, 'okhta-park'), ['restriction.partial'])
  })

  it('classifies Okhta «две трассы продолжают работу» as partial', () => {
    const notice = {
      id: 'okhta-vk-31619',
      resortId: 'okhta-park',
      title: 'Охта-Парк',
      body: 'две трассы продолжают работу',
      severity: 'info',
      publishedAt: '2026-12-08T12:00:00Z',
    }
    assert.deepEqual(classifyItem(notice, 'okhta-park'), ['restriction.partial'])
  })

  it('Okhta VK partial detail names the subset, not the generic «склоны открыты» headline', () => {
    const notice = {
      id: 'okhta-vk-31619',
      resortId: 'okhta-park',
      title:
        'Охта-Парк: Склоны открыты, катание продолжается! На улице плюсовая температура, но это не значит…',
      body:
        'Склоны открыты, катание продолжается! На улице плюсовая температура, но это не значит, что горнолыжный сезон в «Охта Парке» поставлен на паузу. Снега достаточно, и две трассы продолжают работу.',
      severity: 'info',
      publishedAt: '2026-12-08T00:00:00Z',
      sourceUrl: 'https://vk.com/wall-80896849_31619',
    }
    const live = buildResortTags('okhta-park', [notice], new Date('2026-12-16T00:20:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.match(tag.detail, /две\s+трасс/i)
    assert.doesNotMatch(tag.detail, /^склоны\s+открыты,\s*катание\s+продолжается/i)
  })

  it('Yukki: учебный склон opening drops stale managed off-season from tag merge', () => {
    const offSeason = {
      id: 'yukki-off-season',
      resortId: 'yukki',
      title: 'Юкки: сезон закрыт',
      body: 'Сезон закрыт / закрыто до сезона. Горнолыжные склоны Юкки вне сезона; ждём новость об открытии.',
      severity: 'warn',
      publishedAt: '2026-12-15T21:05:00Z',
      sourceUrl: 'https://vk.com/skyukki',
    }
    const training = {
      id: 'yukki-vk-3007',
      resortId: 'yukki',
      title:
        'Открытие учебного склона! Сегодня в 15:00 мы открываем учебный склон в СК «Юкки»!',
      body: 'Открытие учебного склона! Сегодня в 15:00 мы открываем учебный склон в СК «Юкки»!',
      severity: 'info',
      publishedAt: '2026-12-14T00:00:00Z',
      sourceUrl: 'https://vk.com/wall-210315202_3007',
    }
    const now = new Date('2026-12-16T00:20:00+03:00')
    const tags = buildResortTags('yukki', [offSeason, training], now)
    assert.deepEqual(
      tags.map((t) => t.id),
      ['restriction.partial'],
    )
    assert.equal(tags[0].sourceItemIds[0], 'yukki-vk-3007')
  })

  it('open-ended Okhta partial is sticky (no «с 28 ноября» eventDate; survives past publishedAt day)', () => {
    const notice = {
      id: 'okhta-slopes-partial',
      resortId: 'okhta-park',
      title: 'Охта-Парк: частичная работа склонов',
      body: 'Уважаемые гости. С 28 ноября будут работать первый и второй склоны',
      severity: 'warn',
      updatedAt: '2026-12-04T08:00:00Z',
      publishedAt: '2026-12-04T08:00:00Z',
      sourceUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
    }
    const live = buildResortTags('okhta-park', [notice], new Date('2026-12-04T12:00:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.eventDate, undefined)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.deepEqual(tag.sourceItemIds, ['okhta-slopes-partial'])
    // Regime still applies days later — keep until superseded / item drops from important.
    const later = buildResortTags('okhta-park', [notice], new Date('2026-12-20T12:00:00+03:00'))
    assert.ok(later.find((t) => t.id === 'restriction.partial'))
  })

  it('sticky slope partial is cleared by a later full opening post', () => {
    const partial = {
      id: 'okhta-slopes-partial',
      resortId: 'okhta-park',
      title: 'Охта-Парк: частичная работа склонов',
      body: 'С 28 ноября будут работать первый и второй склоны',
      severity: 'warn',
      publishedAt: '2026-12-04T08:00:00Z',
    }
    const open = {
      id: 'okhta-full-open',
      resortId: 'okhta-park',
      title: 'Охта-Парк: все склоны открыты',
      body: 'Сегодня склоны открыты. Сезон открыт — ждем гостей на всех трассах.',
      severity: 'info',
      publishedAt: '2026-12-10T08:00:00Z',
    }
    // now must be ≥ opening publishedAt (future openings do not clear live warnings).
    const tags = buildResortTags('okhta-park', [partial, open], new Date('2026-12-10T15:00:00+03:00'))
    assert.equal(
      tags.find((t) => t.id === 'restriction.partial'),
      undefined,
      'later opening must supersede sticky undated partial',
    )
  })

  it('classifies Tuutari open-ended «по мере наполняемости» lifts as partial', () => {
    const notice = {
      id: 'tuutari-lifts-partial',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: частичная работа подъёмников',
      body:
        'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон. Подъёмники №3 и №4 будут включаться по мере наполняемости подъёмников №1 и №2.',
      severity: 'warn',
      updatedAt: '2026-12-05T10:00:00Z',
      publishedAt: '2026-12-05T10:00:00Z',
      sourceUrl: 'https://www.2-park.ru/prices/lift/',
    }
    assert.deepEqual(classifyItem(notice, 'tuutari-park'), ['restriction.partial'])
  })

  it('open-ended Tuutari lifts partial is sticky past publishedAt day', () => {
    const notice = {
      id: 'tuutari-lifts-partial',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: частичная работа подъёмников',
      body:
        'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон. Подъёмники №3 и №4 будут включаться по мере наполняемости подъёмников №1 и №2.',
      severity: 'warn',
      updatedAt: '2026-12-05T10:00:00Z',
      publishedAt: '2026-12-05T10:00:00Z',
      sourceUrl: 'https://www.2-park.ru/prices/lift/',
    }
    const live = buildResortTags('tuutari-park', [notice], new Date('2026-12-05T15:00:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.eventDate, undefined)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.deepEqual(tag.sourceItemIds, ['tuutari-lifts-partial'])
    const later = buildResortTags('tuutari-park', [notice], new Date('2026-12-18T00:00:00+03:00'))
    assert.ok(later.find((t) => t.id === 'restriction.partial'))
  })

  it('classifies Tuutari TG «открыт учебный склон» / central wait as sticky partial', () => {
    const tg = {
      id: 'tuutari-tg-882',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: ЗИМА В ТУУТАРИ НАБИРАЕТ ОБОРОТЫ!',
      body:
        'Сейчас в Парке открыт учебный склон и работает инструкторская служба. Для открытия центрального склона требуется чуть больше времени, но мы делаем всё возможное.',
      severity: 'info',
      publishedAt: '2026-12-10T09:35:25Z',
      sourceUrl: 'https://t.me/tuutaripark/882',
    }
    assert.deepEqual(classifyItem(tg, 'tuutari-park'), ['restriction.partial'])
    const live = buildResortTags('tuutari-park', [tg], new Date('2026-12-10T20:00:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.deepEqual(tag.sourceItemIds, ['tuutari-tg-882'])
    assert.match(tag.detail || '', /учебн/i)
  })

  it('Tuutari TG training-only partial wins over refreshed website lifts-partial', () => {
    const lifts = {
      id: 'tuutari-lifts-partial',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: частичная работа подъёмников',
      body:
        'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон. Подъёмники №3 и №4 будут включаться по мере наполняемости подъёмников №1 и №2.',
      severity: 'warn',
      // scrapedAt refresh can look newer than the real TG post.
      publishedAt: '2026-12-10T16:00:00Z',
      sourceUrl: 'https://www.2-park.ru/prices/lift/',
    }
    const tg = {
      id: 'tuutari-tg-882',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: ЗИМА В ТУУТАРИ НАБИРАЕТ ОБОРОТЫ!',
      body:
        'Сейчас в Парке открыт учебный склон и работает инструкторская служба. Для открытия центрального склона требуется чуть больше времени.',
      severity: 'info',
      publishedAt: '2026-12-10T09:35:25Z',
      sourceUrl: 'https://t.me/tuutaripark/882',
    }
    const tags = buildResortTags('tuutari-park', [lifts, tg], new Date('2026-12-10T20:00:00+03:00'))
    const tag = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.deepEqual(tag.sourceItemIds, ['tuutari-tg-882'])
    assert.match(tag.detail || '', /учебн/i)
    assert.doesNotMatch(tag.detail || '', /центральные склоны \(подъёмники №1 и №2\)/i)
  })

  it('Igora live hero «№2, №4 и инструкторский» keeps both numbers in detail', () => {
    const notice = {
      id: 'igora-slopes-partial',
      resortId: 'igora',
      title: 'Игора: частичная работа склонов',
      body: 'Открыты склоны №2, №4 и инструкторский.',
      severity: 'warn',
      publishedAt: '2026-12-15T02:59:18Z',
      sourceUrl: 'https://igora.ru/slopes/',
    }
    const tags = buildResortTags('igora', [notice], new Date('2026-12-15T10:00:00+03:00'))
    const tag = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.match(tag.detail || '', /№\s*2/)
    assert.match(tag.detail || '', /№\s*4/)
    assert.match(tag.detail || '', /инструкторск/i)
    assert.equal(tag.facilities?.slopes?.['slope-2'], 'open')
    assert.equal(tag.facilities?.slopes?.['slope-4'], 'open')
    assert.equal(tag.facilities?.slopes?.['slope-1'], 'open')
  })

  it('Tuutari central-season opening supersedes earlier training-only TG sticky', () => {
    const trainingOnly = {
      id: 'tuutari-tg-882',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: ЗИМА В ТУУТАРИ НАБИРАЕТ ОБОРОТЫ!',
      body:
        'Сейчас в Парке открыт учебный склон и работает инструкторская служба. Для открытия центрального склона требуется чуть больше времени.',
      severity: 'info',
      publishedAt: '2026-12-10T09:35:25Z',
      sourceUrl: 'https://t.me/tuutaripark/882',
    }
    const seasonOpen = {
      id: 'tuutari-tg-883',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: ДОЖДАЛИСЬ! ОТКРЫВАЕМ ГОРНОЛЫЖНЫЙ СЕЗОН!',
      body:
        'Завтра, 12 декабря, в 10:00 состоится долгожданное открытие центрального склона Туутари Парка! С завтрашнего дня работают: Центральный склон — левая сторона. Учебный склон.',
      severity: 'info',
      publishedAt: '2026-12-11T16:41:08Z',
      sourceUrl: 'https://t.me/tuutaripark/883',
    }
    const lifts = {
      id: 'tuutari-lifts-partial',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: частичная работа подъёмников',
      body:
        'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон. Подъёмники №3 и №4 будут включаться по мере наполняемости подъёмников №1 и №2.',
      severity: 'warn',
      publishedAt: '2026-12-15T02:57:13Z',
      sourceUrl: 'https://www.2-park.ru/prices/lift/',
    }
    const tags = buildResortTags(
      'tuutari-park',
      [trainingOnly, seasonOpen, lifts],
      new Date('2026-12-15T10:00:00+03:00'),
    )
    const tag = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.deepEqual(tag.sourceItemIds, ['tuutari-lifts-partial'])
    assert.match(tag.detail || '', /подъ[её]мник|центральн/i)
    assert.doesNotMatch(tag.detail || '', /^работают только учебный склон$/i)
  })

  it('Tuutari emoji poll («сезон открыт» in options) does not clear lifts-partial', () => {
    const lifts = {
      id: 'tuutari-lifts-partial',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: частичная работа подъёмников',
      body:
        'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон. ' +
        'Подъёмники №3 и №4 будут включаться по мере наполняемости подъёмников №1 и №2.',
      severity: 'warn',
      publishedAt: '2026-12-15T14:49:00Z',
      sourceUrl: 'https://www.2-park.ru/prices/lift/',
    }
    const poll = {
      id: 'tuutari-tg-887',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: А ВЫ УЖЕ ОТКРЫЛИ СВОЙ СЕЗОН?',
      body:
        'Интересно, сколько среди наших подписчиков тех, кто уже успел покататься? ❄️ — сезон открыт! ' +
        'Пишите в комментариях свой смайлик',
      severity: 'info',
      publishedAt: '2026-12-15T18:29:24Z',
      sourceUrl: 'https://t.me/tuutaripark/887',
    }
    const tags = buildResortTags(
      'tuutari-park',
      [lifts, poll],
      new Date('2026-12-16T12:00:00+03:00'),
    )
    const tag = tags.find((t) => t.id === 'restriction.partial')
    assert.ok(tag, 'poll must not supersede evergreen lifts partial')
    assert.deepEqual(tag.sourceItemIds, ['tuutari-lifts-partial'])
  })

  it('training-slope open alone does not supersede sticky partial as full opening', () => {
    const partial = {
      id: 'tuutari-lifts-partial',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: частичная работа подъёмников',
      body:
        'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон.',
      severity: 'warn',
      publishedAt: '2026-12-05T10:00:00Z',
    }
    const trainingOpen = {
      id: 'tuutari-tg-879',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: СЕЗОН НАЧИНАЕТСЯ С ПЕРВОГО СПУСКА!',
      body: 'В Туутари Парке открыт учебный склон — подготовиться к полноценному горнолыжному сезону.',
      severity: 'info',
      publishedAt: '2026-12-05T15:25:24Z',
    }
    const tags = buildResortTags(
      'tuutari-park',
      [partial, trainingOpen],
      new Date('2026-12-10T15:00:00+03:00'),
    )
    assert.ok(
      tags.find((t) => t.id === 'restriction.partial'),
      'учебный склон open must stay a partial regime, not clear the badge',
    )
  })

  it('classifies Igora «открываем склоны №4 и инструкторский» as partial', () => {
    const notice = {
      id: 'igora-slopes-partial',
      resortId: 'igora',
      title: 'Игора: открытие склонов',
      body: '4 декабря в 18:00 открываем склоны №4 и инструкторский.',
      severity: 'warn',
      updatedAt: '2026-12-06T08:00:00Z',
      publishedAt: '2026-12-06T08:00:00Z',
      sourceUrl: 'https://igora.ru/slopes/',
    }
    assert.deepEqual(classifyItem(notice, 'igora'), ['restriction.partial'])
  })

  it('partialRestrictionDetail keeps the slope/lift sentence from the source (no invention)', () => {
    const beforeOpen = new Date('2026-12-03T12:00:00+03:00')
    assert.equal(
      partialRestrictionDetail(
        'Игора: открытие склонов',
        'Сегодня первый день зимы. 4 декабря в 18:00 открываем склоны №4 и инструкторский. Кажется, планы ясны.',
        beforeOpen,
        '2026-12-01T15:57:51Z',
      ),
      '4 декабря в 18:00 открываем склоны №4 и инструкторский.',
    )
    assert.equal(
      partialRestrictionDetail(
        'Туутари-парк: частичная работа подъёмников',
        'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон. Подъёмники №3 и №4 будут включаться по мере наполняемости.',
        beforeOpen,
      ),
      'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон.',
    )
    assert.equal(
      partialRestrictionDetail(
        'Охта-Парк: ограничения',
        'Кресельный подъёмник №1 закрыт на обслуживание.',
        beforeOpen,
      ),
      'Кресельный подъёмник №1 закрыт на обслуживание.',
    )
    // No slope/lift/restriction hint → null (do not invent or echo the generic badge).
    assert.equal(partialRestrictionDetail('Частичное ограничение', 'Приветствуем вас всех.', beforeOpen), null)
    assert.equal(partialRestrictionDetail('', '', beforeOpen), null)
  })

  it('partialRestrictionDetail drops a past opening date and states the live regime (Igora)', () => {
    // «4 декабря» already passed (MSK) → no date, present-tense «работают только…».
    assert.equal(
      partialRestrictionDetail(
        'Игора: Ура! Открываем сезон 2026/2027!',
        'Сегодня первый день зимы. 4го декабря в 18:00 открываем склоны №4 и инструкторский. Кажется, планы ясны.',
        new Date('2026-12-08T12:00:00+03:00'),
        '2026-12-01T15:57:51Z',
      ),
      'работают только склон №4 и инструкторский',
    )
    // Same source, but «сейчас» still before the opening day → keep the dated announce.
    assert.equal(
      partialRestrictionDetail(
        'Игора: открытие склонов',
        '4 декабря в 18:00 открываем склоны №4 и инструкторский.',
        new Date('2026-12-03T12:00:00+03:00'),
        '2026-12-01T15:57:51Z',
      ),
      '4 декабря в 18:00 открываем склоны №4 и инструкторский.',
    )
  })

  it('emits restriction.partial.detail from the source sentence for the resort page', () => {
    const notice = {
      id: 'igora-slopes-partial',
      resortId: 'igora',
      title: 'Игора: открытие склонов',
      body: '4 декабря в 18:00 открываем склоны №4 и инструкторский.',
      severity: 'warn',
      updatedAt: '2026-12-06T08:00:00Z',
      publishedAt: '2026-12-06T08:00:00Z',
      sourceUrl: 'https://igora.ru/slopes/',
    }
    // Opening day (4 Dec) is already past on 6 Dec → present-tense detail without the date.
    const live = buildResortTags('igora', [notice], new Date('2026-12-06T12:00:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.detail, 'работают только склон №4 и инструкторский')
    assert.equal(tag.label, 'Частичное ограничение')
  })

  it('open-ended Igora numbered-slope open is sticky (not end of «4 декабря» / publishedAt)', () => {
    const notice = {
      id: 'igora-slopes-partial',
      resortId: 'igora',
      title: 'Игора: открытие склонов',
      body: '4 декабря в 18:00 открываем склоны №4 и инструкторский.',
      severity: 'warn',
      updatedAt: '2026-12-06T08:00:00Z',
      publishedAt: '2026-12-06T08:00:00Z',
      sourceUrl: 'https://igora.ru/slopes/',
    }
    const live = buildResortTags('igora', [notice], new Date('2026-12-06T12:00:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.eventDate, undefined)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.deepEqual(tag.sourceItemIds, ['igora-slopes-partial'])
    // MH-439: badge must not vanish overnight while the regime still applies.
    const nextWeek = buildResortTags('igora', [notice], new Date('2026-12-14T12:00:00+03:00'))
    assert.ok(nextWeek.find((t) => t.id === 'restriction.partial'))
  })

  it('Igora TG opening partial stays sticky after publishedAt day (MH-439)', () => {
    const notice = {
      id: 'igora-tg-5107',
      resortId: 'igora',
      title: 'Игора: Ура! Открываем сезон 2026/2027!',
      body:
        'Сегодня первый день зимы, а уже в эту пятницу ее можно будет встретить на лыжах и сноуборде. 4го декабря в 18:00 открываем склоны №4 и инструкторский.',
      severity: 'info',
      updatedAt: '2026-12-01T16:00:00Z',
      publishedAt: '2026-12-01T15:57:51Z',
    }
    const onPubDay = buildResortTags('igora', [notice], new Date('2026-12-01T20:00:00+03:00'))
    assert.ok(onPubDay.find((t) => t.id === 'restriction.partial'))
    const daysLater = buildResortTags('igora', [notice], new Date('2026-12-08T12:00:00+03:00'))
    const tag = daysLater.find((t) => t.id === 'restriction.partial')
    assert.ok(tag, 'slope open/closed partial must remain until superseded')
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
  })

  it('undated lift closure is sticky until newer news', () => {
    const lift = item('okhta-lift')
    const later = buildResortTags('okhta-park', [lift], new Date('2026-12-10T12:00:00+03:00'))
    const tag = later.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
  })

  it('does not emit sticky slope/lift partial without publishedAt (AGENTS undated skip)', () => {
    // Sticky sentinel must not bypass: news without publishedAt only allow
    // restriction.partial with an explicit event date.
    const slope = {
      id: 'okhta-slopes-partial-no-pub',
      resortId: 'okhta-park',
      title: 'Охта-Парк: частичная работа склонов',
      body: 'С 28 ноября будут работать первый и второй склоны',
      severity: 'warn',
      updatedAt: '2026-12-04T08:00:00Z',
    }
    const lift = {
      id: 'okhta-lift-no-pub',
      resortId: 'okhta-park',
      title: 'Охта-Парк: ограничения',
      body: 'Кресельный подъёмник №1 закрыт на техническое обслуживание.',
      severity: 'warn',
      updatedAt: '2026-12-02T09:00:00Z',
    }
    assert.deepEqual(
      buildResortTags('okhta-park', [slope], new Date('2026-12-04T12:00:00+03:00')),
      [],
    )
    assert.deepEqual(
      buildResortTags('okhta-park', [lift], new Date('2026-12-02T12:00:00+03:00')),
      [],
    )
  })

  it('past-dated weather / one-day partial expires at end of event day (MH-440)', () => {
    const weather = item('krasnoe-weather')
    // published 27 Nov → «завтра» = 28 Nov; gone on 29 Nov.
    const live = buildResortTags(
      'krasnoe-ozero',
      [weather],
      new Date('2026-11-28T12:00:00+03:00'),
    )
    assert.ok(live.find((t) => t.id === 'restriction.partial'))
    const gone = buildResortTags(
      'krasnoe-ozero',
      [weather],
      new Date('2026-11-29T00:00:00+03:00'),
    )
    assert.deepEqual(gone, [])
  })

  it('Igora TG opening with only №4 + инструкторский also classifies as partial', () => {
    const notice = {
      id: 'igora-tg-5107',
      resortId: 'igora',
      title: 'Игора: Ура! Открываем сезон 2026/2027!',
      body:
        'Сегодня первый день зимы, а уже в эту пятницу ее можно будет встретить на лыжах и сноуборде. 4го декабря в 18:00 открываем склоны №4 и инструкторский.',
      severity: 'info',
      updatedAt: '2026-12-01T16:00:00Z',
      publishedAt: '2026-12-01T15:57:51Z',
    }
    assert.deepEqual(classifyItem(notice, 'igora'), ['restriction.partial'])
  })

  it('Igora present-tense «Открыты склоны №4 и инструкторский» is sticky partial with live detail', () => {
    const notice = {
      id: 'igora-slopes-partial',
      resortId: 'igora',
      title: 'Игора: частичная работа склонов',
      body: 'Открыты склоны №4 и инструкторский.',
      severity: 'warn',
      publishedAt: '2026-12-11T00:00:00Z',
      sourceUrl: 'https://igora.ru/slopes/',
    }
    assert.deepEqual(classifyItem(notice, 'igora'), ['restriction.partial'])
    const live = buildResortTags('igora', [notice], new Date('2026-12-11T12:00:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.equal(tag.detail, 'работают только склон №4 и инструкторский')
  })

  it('Igora weekly schedule naming instructor + склон №4 is sticky partial', () => {
    const weekly = {
      id: 'igora-tg-5124',
      resortId: 'igora',
      title: 'Режим работы курорта «Игора» с 7 по 13 декабря',
      body:
        'СКЛОНЫ И ПОДЪЁМНИКИ Инструкторский склон, склон № 4 и 4-кресельный подъёмник Пн–Пт: 11:00–22:00 Сб: 10:00–23:00 Вс: 10:00–21:00',
      severity: 'info',
      publishedAt: '2026-12-07T17:04:19Z',
      sourceUrl: 'https://t.me/igora_kurort/5124',
    }
    assert.deepEqual(classifyItem(weekly, 'igora'), ['restriction.partial'])
    const live = buildResortTags('igora', [weekly], new Date('2026-12-11T00:30:00+03:00'))
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    // Prefs: essence without the weekly hours table / past opening date.
    assert.equal(tag.detail, 'работают только склон №4 и инструкторский')
  })

  it('facility flags mint sticky partial for «Открываем трассу №…» (not blocked by OPENING_RE)', () => {
    // PARTIAL_RE covers «открываем склон №…» but not «открываем трассу №…».
    // Flags must mint restriction.partial; OPENING_RE must not swallow the subset.
    const notice = {
      id: 'krasnoe-trail4-open',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: открытие трассы',
      body: 'Открываем трассу №4 — основной склон.',
      severity: 'info',
      publishedAt: '2026-12-10T10:00:00Z',
      sourceUrl: 'https://krasnoeozero.ru/',
    }
    assert.deepEqual(classifyItem(notice, 'krasnoe-ozero'), ['restriction.partial'])
    const live = buildResortTags(
      'krasnoe-ozero',
      [notice],
      new Date('2026-12-10T15:00:00+03:00'),
    )
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.equal(tag.facilities?.slopes?.['trail-4'], 'open')
    assert.match(tag.detail || '', /трасс|основн|№\s*4/i)
    const later = buildResortTags(
      'krasnoe-ozero',
      [notice],
      new Date('2026-12-20T12:00:00+03:00'),
    )
    assert.ok(later.find((t) => t.id === 'restriction.partial'), 'flag partial stays sticky')
  })

  it('open-ended Krasnoe TG daily listing is sticky (not end of «15 декабря» / publishedAt)', () => {
    // OPEN_ENDED_SLOPE_REGIME_RE: «Трассы:» / «Подъёмники:» — regime day in the title
    // must not become eventDate / end-of-pub-day expiry (AGENTS TTL).
    const notice = {
      id: 'krasnoe-tg-1927',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: График работы горнолыжного курорта «Красное Озеро» на 15 декабря',
      body:
        'Время работы: с 11:00 до 19:45 Трассы: 🟢 Учебная (№10) 🔵 Основной склон (№4) ' +
        'Подъёмники: 6⃣ Бугельный подъемник №2 8⃣ Ленточный №6 (учебный склон) ' +
        '✅ Основной прокат горнолыжного оборудования ✅ Служба инструкторов ✅ Кафе',
      severity: 'warn',
      publishedAt: '2026-12-15T07:30:01Z',
      sourceUrl: 'https://t.me/redlakeclub/1927',
    }
    assert.deepEqual(classifyItem(notice, 'krasnoe-ozero'), ['restriction.partial'])
    const live = buildResortTags(
      'krasnoe-ozero',
      [notice],
      new Date('2026-12-15T18:00:00+03:00'),
    )
    const tag = live.find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.eventDate, undefined)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.equal(tag.facilities?.slopes?.['trail-10'], 'open')
    assert.equal(tag.facilities?.slopes?.['trail-4'], 'open')
    assert.equal(tag.facilities?.lifts?.['tow-2'], 'open')
    assert.equal(tag.facilities?.lifts?.['magic-carpet-6'], 'open')
    assert.match(tag.detail || '', /ленточн[а-я]*\s+подъ[её]мник\s*№\s*6/i)
    const nextWeek = buildResortTags(
      'krasnoe-ozero',
      [notice],
      new Date('2026-12-22T12:00:00+03:00'),
    )
    assert.ok(
      nextWeek.find((t) => t.id === 'restriction.partial'),
      'daily listing partial must remain until superseded',
    )
  })

  it('facility-flag subset open still sticky when PARTIAL_RE would not match alone', () => {
    const notice = {
      id: 'okhta-trail1-open',
      resortId: 'okhta-park',
      title: 'Охта-Парк: трасса 1',
      body: 'Открываем трассу №1.',
      severity: 'warn',
      publishedAt: '2026-12-08T09:00:00Z',
    }
    assert.deepEqual(classifyItem(notice, 'okhta-park'), ['restriction.partial'])
    const tag = buildResortTags(
      'okhta-park',
      [notice],
      new Date('2026-12-08T15:00:00+03:00'),
    ).find((t) => t.id === 'restriction.partial')
    assert.ok(tag)
    assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
    assert.equal(tag.facilities?.slopes?.['trail-1'], 'open')
  })

  it('skips undated warnings (scrape stamp is not a publication date)', () => {
    assert.deepEqual(
      buildResortTags(
        'lazurnye-ozera',
        [item('undated-warning')],
        new Date('2026-12-01T12:00:00+03:00'),
      ),
      [],
    )
  })

  it('Lazurnye season-closed without publishedAt does not emit until_season', () => {
    const closed = {
      id: 'lazurnye-season-closed',
      resortId: 'lazurnye-ozera',
      title: 'Лазурные озёра: сезон закрыт',
      body: 'На сайте курорта есть сообщение о закрытии сезона.',
      severity: 'warn',
      updatedAt: '2026-12-05T10:20:44Z',
      sourceUrl: 'https://lazoorsnow.ru/',
    }
    assert.deepEqual(classifyItem(closed, 'lazurnye-ozera'), ['closure.until_season'])
    assert.deepEqual(
      buildResortTags('lazurnye-ozera', [closed], new Date('2026-12-05T15:00:00+03:00')),
      [],
    )
  })

  it('Krestovsky off-season with scraped publishedAt emits until_season', () => {
    const closed = {
      id: 'krestovsky-off-season',
      resortId: 'krestovsky',
      title: 'Джиб Спот Крестовский: сезон закрыт',
      body: 'Сезон закрыт. Сезон по сайту: 9 февраля — 25 марта. Сейчас спот закрыт.',
      severity: 'warn',
      publishedAt: '2026-12-05T12:00:00Z',
      sourceUrl: 'https://t.me/spotkrestovskiy/48',
    }
    assert.deepEqual(classifyItem(closed, 'krestovsky'), ['closure.until_season'])
    const tags = buildResortTags('krestovsky', [closed], new Date('2026-12-05T15:00:00+03:00'))
    assert.deepEqual(
      tags.map((t) => t.id),
      ['closure.until_season'],
    )
    assert.equal(tags[0].expiresAt, '2026-12-05T20:59:59.999Z')
  })

  it('Severny TG season-closed phrasing emits until_season', () => {
    const closed = {
      id: 'severny-tg-2000',
      resortId: 'severny-sklon',
      title: 'Северный склон: Горнолыжный сезон на «Северном склоне» пока закрыт',
      body: 'Как только дата открытия будет подтверждена, мы сразу сообщим вам об этом. Следите за нашими новостями — будем держать в курсе.',
      severity: 'warn',
      publishedAt: '2026-11-26T10:29:35Z',
      sourceUrl: 'https://t.me/Sev_sklon/2000',
    }
    assert.deepEqual(classifyItem(closed, 'severny-sklon'), ['closure.until_season'])
    const tags = buildResortTags('severny-sklon', [closed], new Date('2026-11-26T15:00:00+03:00'))
    assert.deepEqual(
      tags.map((t) => t.id),
      ['closure.until_season'],
    )
    assert.equal(tags[0].expiresAt, '2026-11-26T20:59:59.999Z')
  })

  it('Lazurnye season-closed with publishedAt emits until_season and drops April partial', () => {
    const closed = {
      id: 'lazurnye-season-closed',
      resortId: 'lazurnye-ozera',
      title: 'Лазурные озёра: сезон закрыт',
      body: 'На сайте курорта есть сообщение о закрытии сезона.',
      severity: 'warn',
      updatedAt: '2026-12-05T10:20:44Z',
      publishedAt: '2026-12-05T10:20:44Z',
      sourceUrl: 'https://lazoorsnow.ru/',
    }
    const aprilPartial = {
      id: 'lazurnye-vk-2551',
      resortId: 'lazurnye-ozera',
      title: 'Лазурные озёра: По погодным условиям с 1 апреля склон закрыт',
      body: 'По погодным условиям с 1 апреля склон закрыт',
      severity: 'warn',
      updatedAt: '2026-12-05T10:20:52Z',
      sourceUrl: 'https://vk.com/wall-50634456_2551',
    }
    const now = new Date('2026-12-05T15:00:00+03:00')
    assert.deepEqual(classifyItem(closed, 'lazurnye-ozera'), ['closure.until_season'])
    assert.deepEqual(classifyItem(aprilPartial, 'lazurnye-ozera'), ['restriction.partial'])
    const alonePartial = buildResortTags('lazurnye-ozera', [aprilPartial], now)
    assert.deepEqual(
      alonePartial.map((t) => t.id),
      ['restriction.partial'],
    )
    assert.equal(alonePartial[0].eventDate, '2027-04-01')
    const tags = buildResortTags('lazurnye-ozera', [closed, aprilPartial], now)
    assert.deepEqual(
      tags.map((t) => t.id),
      ['closure.until_season'],
    )
    assert.deepEqual(tags[0].sourceItemIds, ['lazurnye-season-closed'])
    assert.equal(tags[0].expiresAt, '2026-12-05T20:59:59.999Z')
  })
})

describe('card-tags merge', () => {
  it('does not supersede closure or undated restriction when opening has no publishedAt', () => {
    const now = new Date('2026-12-02T15:00:00Z')
    const closed = {
      id: 'closed',
      resortId: 'okhta-park',
      title: 'Склоны закрыты до сезона',
      body: 'Трассы закрыты до сезона.',
      severity: 'warn',
      updatedAt: '2026-12-02T06:00:00Z',
      publishedAt: '2026-12-02T06:00:00Z',
    }
    const weather = {
      id: 'weather',
      resortId: 'okhta-park',
      title: 'Ограничения',
      body: 'Погодные условия вносят коррективы.',
      severity: 'warn',
      updatedAt: '2026-12-02T06:00:00Z',
      publishedAt: '2026-12-02T06:00:00Z',
    }
    // Later scrape stamp must not act as an opening date.
    const openNoPub = {
      id: 'open',
      resortId: 'okhta-park',
      title: 'Склоны открыты',
      body: 'Работаем.',
      severity: 'info',
      updatedAt: '2026-12-02T12:00:00Z',
    }

    assert.deepEqual(
      buildResortTags('okhta-park', [closed, openNoPub], now).map((t) => t.id),
      ['closure.until_season'],
    )
    assert.deepEqual(
      buildResortTags('okhta-park', [weather, openNoPub], now).map((t) => t.id),
      ['restriction.partial'],
    )

    const openDated = { ...openNoPub, publishedAt: '2026-12-02T12:00:00Z' }
    assert.deepEqual(buildResortTags('okhta-park', [closed, openDated], now), [])
    assert.deepEqual(buildResortTags('okhta-park', [weather, openDated], now), [])
  })

  it('drops an earlier restriction once a newer opening post is live', () => {
    const base = {
      resortId: 'okhta-park',
      updatedAt: '2026-12-02T06:00:00Z',
      publishedAt: '2026-12-02T06:00:00Z',
    }
    const closed = { ...base, id: 'closed', title: 'Склоны закрыты', body: 'Погодные условия.' }
    const open = {
      ...base,
      id: 'open',
      title: 'Второй склон открыт',
      body: 'Работаем.',
      publishedAt: '2026-12-02T07:00:00Z',
    }

    const before = buildResortTags('okhta-park', [closed], new Date('2026-12-02T09:00:00Z'))
    assert.ok(before.some((t) => t.id === 'restriction.partial'))

    const after = buildResortTags('okhta-park', [closed, open], new Date('2026-12-02T09:00:00Z'))
    assert.deepEqual(after, [])

    const early = buildResortTags('okhta-park', [closed, open], new Date('2026-12-02T06:30:00Z'))
    assert.ok(early.some((t) => t.id === 'restriction.partial'))
  })

  it('keeps a dated event notice after a later opening post', () => {
    const festival = {
      id: 'fest',
      resortId: 'okhta-park',
      title: 'Охта-Парк: фестиваль',
      body: 'Фестиваль пройдёт 20 декабря.',
      severity: 'info',
      updatedAt: '2026-12-01T10:00:00Z',
      publishedAt: '2026-12-01T10:00:00Z',
    }
    const open = {
      id: 'open-post',
      resortId: 'okhta-park',
      title: 'Склоны открыты',
      body: 'Работаем.',
      severity: 'info',
      updatedAt: '2026-12-02T09:00:00Z',
      publishedAt: '2026-12-02T09:00:00Z',
    }
    const tags = buildResortTags('okhta-park', [festival, open], new Date('2026-12-02T10:00:00Z'))
    assert.deepEqual(
      tags.map((t) => t.id),
      ['restriction.partial'],
    )
  })

  it('keeps only «Закрыто до сезона» when that state is present', () => {
    const tags = buildResortTags(
      'krasnoe-ozero',
      [item('krasnoe-closed'), item('krasnoe-weather')],
      new Date('2026-11-27T12:00:00+03:00'),
    )
    assert.deepEqual(
      tags.map((t) => t.id),
      ['closure.until_season'],
    )
  })

  it('ignores brush-only news next to «Закрыто до сезона»', () => {
    const brush = {
      ...brushItem('b-closed', 'Щётки закрыты', '2026-11-27T08:00:00Z'),
      resortId: 'krasnoe-ozero',
    }
    const tags = buildResortTags(
      'krasnoe-ozero',
      [item('krasnoe-closed'), item('krasnoe-weather'), brush],
      new Date('2026-11-27T12:00:00+03:00'),
    )
    assert.deepEqual(
      tags.map((t) => t.id),
      ['closure.until_season'],
    )
  })

  it('keeps at most one restriction and never emits brushes tags', () => {
    const multi = {
      id: 'multi',
      resortId: 'okhta-park',
      title: 'Склоны закрыты',
      body: 'Погодные условия: учебный склон закрыт, кресельный подъёмник №2 закрыт.',
      severity: 'warn',
      updatedAt: '2026-12-02T06:00:00Z',
      publishedAt: '2026-12-02T06:00:00Z',
    }
    const plain = buildResortTags('okhta-park', [multi], new Date('2026-12-02T09:00:00Z'))
    assert.deepEqual(
      plain.map((t) => t.id),
      ['restriction.partial'],
    )

    const brush = brushItem('b-closed', 'Щётки закрыты', '2026-12-02T06:00:00Z')
    const dropMulti = { ...multi, id: 'multi-drop', resortId: 'drop-park' }
    const both = buildResortTags('drop-park', [dropMulti, brush], new Date('2026-12-02T09:00:00Z'))
    assert.ok(both.length <= CARD_TAGS_MAX_PER_RESORT)
    assert.equal(CARD_TAGS_MAX_PER_RESORT, 3)
    assert.deepEqual(
      both.map((t) => t.id),
      ['restriction.partial'],
    )
  })
})

/**
 * @param {string} id
 * @param {string} title
 * @param {string} publishedAt
 */
function brushItem(id, title, publishedAt) {
  return {
    id,
    resortId: 'drop-park',
    title,
    body: '',
    severity: 'info',
    updatedAt: publishedAt,
    publishedAt,
  }
}

describe('card-tags brushes removed', () => {
  it('never classifies brush open/closed news into card tags', () => {
    assert.deepEqual(
      classifyItem(brushItem('b1', 'Щётки открыты', '2026-12-02T08:00:00Z'), 'drop-park'),
      [],
    )
    assert.deepEqual(
      classifyItem(brushItem('b2', 'Джиб-палас не работает', '2026-12-02T08:00:00Z'), 'drop-park'),
      [],
    )
    assert.deepEqual(
      classifyItem(brushItem('b3', 'Щётки закрыты на ремонт', '2026-12-02T08:00:00Z'), 'drop-park'),
      [],
    )
    assert.deepEqual(
      classifyItem(
        {
          id: 'ps1',
          resortId: 'progression-spot',
          title: 'Подушка открыта',
          body: 'Progression Spot ждёт на Красном озере',
          severity: 'info',
          updatedAt: '2026-12-02T08:00:00Z',
          publishedAt: '2026-12-02T08:00:00Z',
        },
        'progression-spot',
      ),
      [],
    )
    assert.deepEqual(
      classifyItem(
        {
          id: 'ps2',
          resortId: 'progression-spot',
          title: 'Подушка сегодня не работает',
          body: '',
          severity: 'warn',
          updatedAt: '2026-12-02T08:00:00Z',
          publishedAt: '2026-12-02T08:00:00Z',
        },
        'progression-spot',
      ),
      [],
    )
  })

  it('never builds brushes.* tags even for brush resorts', () => {
    const now = new Date('2026-12-02T12:00:00Z')
    const items = [
      brushItem('b-open', 'Щётки открыты', '2026-12-02T08:00:00Z'),
      brushItem('b-closed', 'Щётки закрыты', '2026-12-02T09:00:00Z'),
    ]
    assert.deepEqual(buildResortTags('drop-park', items, now), [])
    assert.deepEqual(buildResortTags('jib-palace', items.map((i) => ({ ...i, resortId: 'jib-palace' })), now), [])
  })
})

describe('card-tags safety', () => {
  it('does not turn a past-event report into a future badge', () => {
    const report = {
      id: 'past-competition',
      resortId: 'snezhny',
      title: 'Итоги сезона',
      body: '20 мая прошёл чемпионат по слалому на склоне.',
      severity: 'info',
      updatedAt: '2026-12-01T10:00:00Z',
      publishedAt: '2026-12-01T10:00:00Z',
    }
    assert.deepEqual(
      buildResortTags('snezhny', [report], new Date('2026-12-02T10:00:00Z')),
      [],
    )
  })

  it('only tags resorts explicitly marked active', () => {
    const important = [
      {
        id: 'unclear-closed',
        resortId: 'orekhovo',
        title: 'Склоны закрыты до сезона',
        severity: 'warn',
        updatedAt: '2026-12-02T06:00:00Z',
        publishedAt: '2026-12-02T06:00:00Z',
      },
    ]
    const now = new Date('2026-12-02T10:00:00Z')
    assert.deepEqual(buildCardTagsDocument({ important, now }).resorts, {})
    assert.deepEqual(
      buildCardTagsDocument({
        important,
        resorts: [{ id: 'orekhovo', status: 'unclear' }],
        now,
      }).resorts,
      {},
    )
  })

  it('brush-only important items produce no card-tags for active resorts', () => {
    const important = [brushItem('b-closed', 'Щётки закрыты', '2026-12-02T08:00:00Z')]
    const now = new Date('2026-12-02T12:00:00Z')
    const doc = buildCardTagsDocument({
      important,
      resorts: [
        {
          id: 'drop-park',
          status: 'active',
          features: [{ id: 'brushes', title: 'Щётки и джиб-палас', summary: '' }],
        },
        { id: 'jib-palace', status: 'active', name: 'Джиб Палас', notes: 'щётки' },
      ],
      now,
    })
    assert.equal(doc.resorts['drop-park'], undefined)
    assert.equal(doc.resorts['jib-palace'], undefined)
  })

  it('is idempotent when the visible tags do not change', () => {
    const now = new Date('2026-12-02T10:00:00+03:00')
    const later = new Date('2026-12-02T11:00:00+03:00')
    const first = buildCardTagsDocument({ important: news, resorts, now })
    const second = buildCardTagsDocument({ important: news, resorts, now: later })
    assert.deepEqual(second.resorts, first.resorts)
    assert.equal(second.mode, first.mode)
  })
})

describe('card-tags document', () => {
  const now = new Date('2026-12-02T10:00:00+03:00')

  it('builds rules-mode tags for active resorts with live signals', () => {
    const doc = buildCardTagsDocument({ important: news, resorts, now })
    assert.equal(doc.mode, 'rules')
    assert.equal(doc.updatedAt, now.toISOString())
    assert.ok(doc.resorts['zolotaya-dolina'].some((t) => t.id === 'restriction.partial'))
    assert.ok(doc.resorts['okhta-park'].some((t) => t.id === 'restriction.partial'))
    assert.ok(doc.resorts['snezhny'].some((t) => t.id === 'restriction.partial'))
    assert.equal(doc.resorts['krasnoe-ozero'], undefined)
    assert.equal(doc.resorts['orekhovo'], undefined)
  })

  it('mergeStickyPartials keeps Krasnoe partial when rebuild omits it but TG source remains', () => {
    const notice = {
      id: 'krasnoe-tg-1927',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: График работы горнолыжного курорта «Красное Озеро» на 15 декабря',
      body:
        'Время работы: с 11:00 до 19:45 Трассы: 🟢 Учебная (№10) 🔵 Основной склон (№4) ' +
        'Подъёмники: 6⃣ Бугельный подъемник №2 8⃣ Ленточный №6 (учебный склон)',
      severity: 'warn',
      publishedAt: '2026-12-15T07:30:01Z',
      sourceUrl: 'https://t.me/redlakeclub/1927',
    }
    const important = [notice]
    const now = new Date('2026-12-16T10:00:00+03:00')
    const stickyTag = {
      id: 'restriction.partial',
      kind: 'warning',
      label: 'Частичное ограничение',
      severity: 'warn',
      sourceItemIds: ['krasnoe-tg-1927'],
      sourceUrl: 'https://t.me/redlakeclub/1927',
      detail: 'работают только трасса №4 и учебная',
      facilities: {
        slopes: { 'trail-4': 'open', 'trail-10': 'open' },
        lifts: { 'tow-2': 'open', 'magic-carpet-6': 'open' },
      },
      expiresAt: endOfMskDay(STICKY_PARTIAL_EXPIRES_YMD),
    }
    const prevDoc = {
      updatedAt: now.toISOString(),
      mode: 'rules',
      resorts: { 'krasnoe-ozero': [stickyTag] },
      facilities: {
        'krasnoe-ozero': {
          resortId: 'krasnoe-ozero',
          slopes: { 'trail-4': 'open', 'trail-10': 'open' },
          lifts: { 'tow-2': 'open', 'magic-carpet-6': 'open' },
          updatedAt: now.toISOString(),
        },
      },
    }
    const withClassifier = buildCardTagsDocument({ important, resorts, now })
    assert.ok(withClassifier.resorts['krasnoe-ozero'], 'classifier emits partial today')

    const emptyRebuild = buildCardTagsDocument({ important: [], resorts, now })
    assert.equal(emptyRebuild.resorts['krasnoe-ozero'], undefined)

    const noSource = mergeStickyPartialsFromPreviousDocument(
      emptyRebuild,
      prevDoc,
      [],
      now,
    )
    assert.equal(noSource.resorts['krasnoe-ozero'], undefined)

    const healed = mergeStickyPartialsFromPreviousDocument(
      emptyRebuild,
      prevDoc,
      important,
      now,
    )
    const healedPartial = healed.resorts['krasnoe-ozero']?.find(
      (t) => t.id === 'restriction.partial',
    )
    assert.ok(healedPartial, 'sticky partial restored when source post still listed')
    assert.ok(
      buildCardTagsDocument({ important, resorts, now, previousFacilities: prevDoc.facilities })
        .resorts['krasnoe-ozero'],
      'facility-driven rebuild from important + previousFacilities',
    )
  })

  it('writes source ids, urls and nullable event dates', () => {
    const doc = buildCardTagsDocument({ important: news, resorts, now })
    const holiday = doc.resorts['zolotaya-dolina'].find((t) => t.id === 'restriction.partial')
    assert.deepEqual(holiday.sourceItemIds, ['zolotaya-holiday'])
    assert.equal(holiday.eventDate, '2026-12-12')
    assert.equal(holiday.expiresAt, '2026-12-12T20:59:59.999Z')

    const lift = doc.resorts['okhta-park'].find((t) => t.id === 'restriction.partial')
    assert.equal(lift.eventDate, undefined)
    assert.equal(lift.expiresAt, endOfMskDay('9999-12-31'))
  })
})

it('Золотая Долина: список подъёмников из виджета заменяет предыдущие флаги', () => {
  const resortId = 'zolotaya-dolina'
  const now = new Date('2026-12-25T10:00:00Z')
  const build = (list, previousFacilities) => buildCardTagsDocument({
    resorts, now, previousFacilities,
    important: [{
      resortId, id: 'zoldol-slopes-partial', title: 'Золотая Долина: частичная работа склонов',
      body: `Открыты склоны: 1, 2, учебный. Работают подъёмники: ${list}. Сноуборд парк: закрыт.`,
      publishedAt: now.toISOString(),
    }],
  })
  const doc = build('1, 2', { [resortId]: { lifts: { 'tow-2': 'open', 'tow-training': 'open' } } })
  assert.deepEqual(doc.facilities[resortId].lifts, { 'tow-1': 'open', 'tow-2': 'open' })
  const [tag] = doc.resorts[resortId]
  assert.match(tag.detail, /подъёмник №1 и подъёмник №2/)
  assert.doesNotMatch(tag.detail, /учебный подъёмник/)
  assert.equal(tag.facilities.slopes.training, 'open')
  assert.deepEqual(build('2', doc.facilities).facilities[resortId].lifts, { 'tow-2': 'open' })
})

it('Igora weekly inventory supersedes old slopes and a craft workshop is not a restriction', () => {
  const resortId = 'igora'
  const weekly = {
    id: 'igora-tg-5159', resortId, publishedAt: '2026-12-21T08:46:51Z',
    sourceUrl: 'https://t.me/igora_kurort/5159',
    title: 'Режим работы курорта «Игора» с 21 по 27 декабря',
    body: 'СКЛОНЫ И ПОДЪЁМНИКИ Инструкторский склон, склон № 2 и склон № 4 Пн-Пт: 11:00-22:00 Склон № 5 Пн-Пт: 11:00-22:00 4-кресельный подъемник Пн: 15:00-22:00 Бугель-швабра Пн-Чт: 11:00-21:00',
  }
  const workshop = {
    id: 'igora-tg-5167', resortId, publishedAt: '2026-12-22T14:01:58Z',
    title: 'Творческие каникулы на курорте «Игора»',
    body: 'Новогодние сувениры своими руками. С 3 по 9 января мастер-класс для детей.',
  }
  const old = { id: 'old', resortId, title: 'Открыты склоны №3 и №4', publishedAt: '2026-12-20T08:00:00Z' }
  const previousFacilities = { igora: { slopes: { 'slope-3': 'open' }, lifts: { 'tow-platter': 'open' } } }
  const now = new Date('2026-12-25T10:00:00Z')
  const [tag] = buildResortTags(resortId, [workshop, weekly, old], now, { previousFacilities })
  assert.equal(tag.detail, 'работают только склон №2, склон №4, склон №5 и инструкторский')
  assert.equal(tag.facilities.lifts['tow-platter'], undefined)
  assert.deepEqual(classifyItem(workshop, resortId), [])
  assert.deepEqual(tag.sourceItemIds, [weekly.id])
  assert.equal(tag.sourceUrl, weekly.sourceUrl)
  assert.equal(tag.eventDate, undefined)
  const update = { ...old, id: 'extra', publishedAt: '2026-12-23T10:00:00Z' }
  assert.equal(buildResortTags(resortId, [update, weekly], now)[0].facilities.slopes['slope-3'], 'open')
})

it('Igora weekly 5179 replaces stale previous slopes/lifts in card tag', () => {
  const resortId = 'igora'
  const now = new Date('2026-12-28T18:45:10Z')
  const tags = buildResortTags(resortId, [igoraTg5179], now, {
    previousFacilities: {
      [resortId]: {
        slopes: { 'slope-3': 'open' },
        lifts: { 'tow-platter': 'open' },
      },
    },
  })
  const tag = tags.find((t) => t.id === 'restriction.partial')
  assert.ok(tag)
  assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
  assert.equal(tag.detail, 'работают только склон №2, склон №4, склон №5 и инструкторский')
  assert.deepEqual(tag.facilities?.slopes, {
    'slope-1': 'open',
    'slope-2': 'open',
    'slope-4': 'open',
    'slope-5': 'open',
  })
  assert.deepEqual(tag.facilities?.lifts, { 'chair-4': 'open', 'tow-mop': 'open' })
})

it('Krasnoe: short «Трассы: открыт основной склон» after full daily keeps the rest and full daily still replaces stale', () => {
  const resortId = 'krasnoe-ozero'
  const short = {
    id: 'krasnoe-tg-1977',
    resortId,
    title: 'Красное озеро: открыт основной склон',
    body: 'Трассы: открыт основной склон',
    severity: 'warn',
    publishedAt: '2026-12-28T09:30:00Z',
    sourceUrl: 'https://t.me/redlakeclub/1977',
  }
  const now = new Date('2026-12-28T18:00:00+03:00')
  const tags = buildResortTags(resortId, [krasnoeTg1976, short], now, {
    previousFacilities: {
      [resortId]: {
        slopes: { 'trail-11': 'open' },
        lifts: { 'tow-2': 'open', 'chair-10': 'open' },
      },
    },
  })
  const tag = tags.find((t) => t.id === 'restriction.partial')
  assert.ok(tag)
  assert.equal(tag.expiresAt, endOfMskDay('9999-12-31'))
  assert.deepEqual(tag.facilities?.slopes, {
    'trail-1': 'open',
    'trail-4': 'open',
    'trail-10': 'open',
  })
  assert.deepEqual(tag.facilities?.lifts, { 'chair-1': 'open', 'magic-carpet-6': 'open' })
  assert.doesNotMatch(
    tag.detail || '',
    /трасса\s*№\s*11|подъ[её]мник\s*№\s*2\b|подъ[её]мник\s*№\s*10\b/,
  )
})

it('Okhta guest notice replaces stale trails and wins over unrelated lodging posts, without using FAQ', async () => {
  const { detectOkhtaImportant } = await import('../lib/important.mjs')
  const resortId = 'okhta-park'
  const sourceUrl = 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/'
  const now = new Date('2026-12-25T14:00:00Z')
  const faq = '<div class="faq">Сегодня открыты 4, 6 и 7 склоны</div>'
  const guest = `<div class="service_widget_push">
    <p class="service_widget_push_caption">Уважаемые гости,</p>
    <p class="service_widget_push_description">Сегодня открыты 1, 2, 3 и 5 склоны</p>
  </div>`
  const read = html => detectOkhtaImportant(html, sourceUrl, { scrapedAt: now.toISOString() })
  assert.ok(!read(faq).some(i => i.id === 'okhta-slopes-partial'))
  const notice = read(faq + guest).find(i => i.id === 'okhta-slopes-partial')
  assert.ok(notice)
  assert.doesNotMatch(notice.body, /,\./)
  const promo = {
    id: 'okhta-tg-10984', resortId, publishedAt: '2026-12-25T11:04:17Z',
    title: 'На Новый год в коттеджах', severity: 'info',
    body: 'Куда отправиться сначала — на каток, горнолыжный склон или в тёплый бассейн. На площади 74 м² с комфортом разместятся до 6 человек.',
  }
  for (const items of [[promo, notice], [notice, promo]]) {
    const [tag] = buildResortTags(resortId, items, now, {
      previousFacilities: { [resortId]: { slopes: { 'trail-2': 'open', 'trail-7': 'open' } } },
    })
    assert.deepEqual(tag.sourceItemIds, ['okhta-slopes-partial'])
    assert.equal(tag.sourceUrl, sourceUrl)
    assert.deepEqual(tag.facilities?.slopes, {
      'trail-1': 'open', 'trail-2': 'open', 'trail-3': 'open', 'trail-5': 'open',
    })
    assert.match(tag.detail, /1.*2.*3.*5/)
  }
})
