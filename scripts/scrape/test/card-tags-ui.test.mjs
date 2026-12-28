/**
 * Client card-tag clock: the nearest badge expiry drives a re-render timer,
 * so expired badges disappear without navigation.
 *
 * Imports the real client helper (Node strips the type-only import).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  cardBadgeSlots,
  cardTagBadgeClass,
  collectSlopeSignals,
  liveCardTags,
  nextCardTagExpiryDelayMs,
  openingDayLabel,
  parseOpeningDayYmd,
  resolveActiveCardStatus,
  resolveSlopesStatus,
  resortOpeningDayNote,
} from '../../../src/lib/card-tags.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const snezhnyOpening = JSON.parse(
  readFileSync(join(root, 'scripts/scrape/test/fixtures/snezhny-tg-2467-opening.json'), 'utf8'),
)

const NOW = new Date('2026-12-02T12:00:00Z')

function docWith(tags) {
  return { updatedAt: '2026-12-02T06:00:00Z', mode: 'rules', resorts: { test: tags } }
}

function tag(id, expiresAt, extra = {}) {
  return {
    id,
    kind: 'warning',
    label: 'Тест',
    severity: 'warn',
    expiresAt,
    ...extra,
  }
}

describe('card-tag expiry clock', () => {
  it('returns the delay to the nearest still-live badge', () => {
    const doc = docWith([
      tag('a', '2026-12-02T11:00:00Z'), // already expired
      tag('b', '2026-12-02T12:05:00Z'),
      tag('c', '2026-12-02T13:00:00Z'),
    ])
    assert.equal(nextCardTagExpiryDelayMs(doc, 'test', NOW), 5 * 60_000)
  })

  it('ignores malformed expiries and resorts without badges', () => {
    assert.equal(
      nextCardTagExpiryDelayMs(docWith([tag('a', 'not-a-date')]), 'test', NOW),
      null,
    )
    assert.equal(nextCardTagExpiryDelayMs(docWith([]), 'test', NOW), null)
    assert.equal(nextCardTagExpiryDelayMs(docWith([]), 'missing', NOW), null)
    assert.equal(nextCardTagExpiryDelayMs(null, 'test', NOW), null)
  })

  it('returns null when every badge has already expired', () => {
    const doc = docWith([
      tag('a', '2026-12-01T20:59:59.999Z'),
      tag('b', '2026-12-02T11:59:59.999Z'),
    ])
    assert.equal(nextCardTagExpiryDelayMs(doc, 'test', NOW), null)
  })

  it('rejects an invalid clock', () => {
    const doc = docWith([tag('a', '2026-12-02T13:00:00Z')])
    assert.equal(nextCardTagExpiryDelayMs(doc, 'test', new Date('nope')), null)
  })
})

describe('live card tags', () => {
  it('hides expired, malformed and duplicate badges', () => {
    const doc = docWith([
      tag('a', '2026-12-02T13:00:00Z'),
      tag('a', '2026-12-02T14:00:00Z'),
      tag('b', '2026-12-02T11:00:00Z'),
      tag('c', ''),
      tag('d', 'garbage'),
    ])
    assert.deepEqual(
      liveCardTags(doc, 'test', NOW).map((t) => t.id),
      ['a'],
    )
  })

  it('drops retired brushes.* tags even when still unexpired (stale JSON)', () => {
    const doc = docWith([
      {
        id: 'brushes.open',
        kind: 'status',
        label: 'Щётки открыты',
        severity: 'info',
        expiresAt: '2026-12-02T20:59:59.999Z',
      },
      {
        id: 'brushes.closed',
        kind: 'status',
        label: 'Щётки закрыты',
        severity: 'warn',
        expiresAt: '2026-12-02T20:59:59.999Z',
      },
      tag('restriction.partial', '2026-12-02T20:59:59.999Z', {
        kind: 'warning',
        label: 'Частичное ограничение',
      }),
    ])
    assert.deepEqual(
      liveCardTags(doc, 'test', NOW).map((t) => t.id),
      ['restriction.partial'],
    )
  })

  it('maps remaining tags to the warning badge class', () => {
    assert.equal(
      cardTagBadgeClass({ id: 'restriction.partial', kind: 'warning' }),
      'badge badge--warn',
    )
    assert.equal(
      cardTagBadgeClass({ id: 'closure.until_season', kind: 'closure' }),
      'badge badge--warn',
    )
  })
})

const ALPINE = 'okhta-park'

function importantItem(id, title, extra = {}) {
  return {
    id,
    resortId: ALPINE,
    title,
    body: '',
    severity: 'info',
    updatedAt: '2026-12-02T06:00:00Z',
    publishedAt: '2026-12-02T06:00:00Z',
    ...extra,
  }
}

describe('slopes status: only the newest signal wins', () => {
  it('has no status without any signal', () => {
    assert.equal(resolveSlopesStatus([]), null)
  })

  it('shows «Работает» for a positive signal', () => {
    assert.equal(resolveSlopesStatus([{ open: true, ts: 10 }]), 'Работает')
  })

  it('a newer closed news signal beats an older open scrape flag', () => {
    assert.equal(
      resolveSlopesStatus([
        { open: true, ts: 10 },
        { open: false, ts: 20 },
      ]),
      'Склоны закрыты',
    )
  })

  it('a newer opening signal beats an older closed news', () => {
    assert.equal(
      resolveSlopesStatus([
        { open: false, ts: 10 },
        { open: true, ts: 20 },
      ]),
      'Работает',
    )
  })
})

describe('slopes signals: scrape false is not a closure', () => {
  it('scrape «closed» without news gives no status', () => {
    const hours = { scrapedAt: '2026-12-02T10:00:00Z', slopesOpen: false }
    assert.deepEqual(collectSlopeSignals(ALPINE, hours, []), [])
    assert.equal(resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, [])), null)
  })

  it('scrape «open» is a signal stamped with scrapedAt', () => {
    const hours = { scrapedAt: '2026-12-02T10:00:00Z', slopesOpen: true }
    assert.deepEqual(collectSlopeSignals(ALPINE, hours, []), [
      { open: true, ts: Date.parse('2026-12-02T10:00:00Z') },
    ])
  })

  it('a live closure news (warn) gives «Склоны закрыты» with its publication time', () => {
    const important = [
      importantItem('closed-news', 'Склоны закрыты', { severity: 'warn' }),
    ]
    const hours = { scrapedAt: '2026-12-02T08:00:00Z', slopesOpen: false }
    assert.equal(resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, important)), 'Склоны закрыты')
  })

  it('closure news newer than a scrape «open» wins; older one loses', () => {
    const closed = importantItem('closed-news', 'Склоны закрыты', {
      severity: 'warn',
      publishedAt: '2026-12-02T12:00:00Z',
    })
    const hours = { scrapedAt: '2026-12-02T10:00:00Z', slopesOpen: true }
    assert.equal(resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, [closed])), 'Склоны закрыты')
    const older = { ...closed, publishedAt: '2026-12-02T09:00:00Z' }
    assert.equal(
      resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, [older])),
      'Работает',
    )
  })

  it('a closure text that also says «открыт» and non-warn news are not closures', () => {
    const important = [
      importantItem('mixed', 'Склоны закрыты, трасса открыта', { severity: 'warn' }),
      importantItem('info-closed', 'Склоны закрыты', { severity: 'info' }),
    ]
    assert.deepEqual(collectSlopeSignals(ALPINE, undefined, important), [])
  })

  it('a managed season-open item is an opening signal at its publication time', () => {
    const important = [
      importantItem('closed-news', 'Склоны закрыты', {
        severity: 'warn',
        publishedAt: '2026-12-01T10:00:00Z',
      }),
      importantItem('okhta-season-open', 'Охта: сезон', {
        publishedAt: '2026-12-02T09:00:00Z',
      }),
    ]
    const hours = { scrapedAt: '2026-12-02T08:00:00Z', slopesOpen: false }
    assert.equal(
      resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, important)),
      'Работает',
    )
  })

  it('zoldol-season-open is an opening signal even when hours.slopesOpen is false', () => {
    const important = [
      importantItem('zoldol-season-open', 'Золотая Долина: открытие сезона', {
        publishedAt: '2026-12-02T00:00:00Z',
      }),
    ]
    const hours = { scrapedAt: '2026-12-02T08:00:00Z', slopesOpen: false }
    assert.equal(
      resolveSlopesStatus(collectSlopeSignals(ALPINE, hours, important)),
      'Работает',
    )
  })

  it('drop-season-open managed id → Работает sticky with slopesOpen false (no free-text needed)', () => {
    // Spot/park «Работает» must not depend on free-text opening parse of the
    // authored body — only the managed id (like okhta/zoldol). Body has no
    // opening phrasing so #152 free-text sticky alone cannot invent open.
    const important = [
      {
        id: 'drop-season-open',
        resortId: 'drop-park',
        title: 'Drop Park: сезон',
        body: 'Сноупарк Drop Park. График и прайс на сайте.',
        severity: 'info',
        updatedAt: '2026-12-05T19:09:21Z',
        publishedAt: '2026-11-27T00:00:00Z',
      },
    ]
    const hours = { scrapedAt: '2026-12-05T16:00:10Z', slopesOpen: false }
    const weeksLater = new Date('2026-12-20T12:00:00+03:00')
    assert.equal(parseOpeningDayYmd(important[0]), null)
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('drop-park', hours, important, weeksLater),
      ),
      'Работает',
    )
    const closed = {
      id: 'drop-tg-closed',
      resortId: 'drop-park',
      title: 'Спот временно не работает',
      body: 'Катание сегодня недоступно.',
      severity: 'warn',
      updatedAt: '2026-12-20T10:00:00Z',
      publishedAt: '2026-12-20T10:00:00Z',
    }
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('drop-park', hours, [...important, closed], weeksLater),
      ),
      'Склоны закрыты',
    )
  })

  it('ignores news of other resorts', () => {
    const important = [
      { ...importantItem('closed-news', 'Склоны закрыты', { severity: 'warn' }), resortId: 'snezhny' },
    ]
    assert.deepEqual(collectSlopeSignals(ALPINE, undefined, important), [])
  })
})

/**
 * MH-458: every active card must show a status badge.
 * Live until_season OR evergreen off-season sticky → «Закрыто до сезона»;
 * else slopes signals; else scrape slopesOpen false → «Закрыто до сезона»
 * (ops «склоны закрыты» during the season still come from slope signals).
 * Status must not depend on short-lived until_season card-tag alone.
 */
describe('resolveActiveCardStatus (always a status when known)', () => {
  const hoursClosed = { scrapedAt: '2026-12-15T10:00:00Z', slopesOpen: false }
  const hoursOpen = { scrapedAt: '2026-12-15T10:00:00Z', slopesOpen: true }
  const untilTag = {
    id: 'closure.until_season',
    kind: 'closure',
    label: 'Закрыто до сезона',
    severity: 'warn',
    expiresAt: '2026-12-15T20:59:59.999Z',
  }

  it('prefers live until_season over slopes open', () => {
    const status = resolveActiveCardStatus({
      resortId: 'putilovo-park',
      untilSeasonTag: untilTag,
      hours: hoursOpen,
      important: [],
    })
    assert.deepEqual(status, {
      label: 'Закрыто до сезона',
      className: 'badge badge--warn',
      untilSeason: true,
    })
  })

  it('evergreen off-season sticky → «Закрыто до сезона» without live card-tag', () => {
    // Daily wipe / EOD TTL dropped until_season; managed sticky still in important.
    const status = resolveActiveCardStatus({
      resortId: 'severny-sklon',
      untilSeasonTag: null,
      hours: hoursClosed,
      important: [
        {
          id: 'severny-off-season',
          resortId: 'severny-sklon',
          title: 'Северный склон: сезон закрыт',
          body: 'Горнолыжный сезон пока закрыт.',
          severity: 'warn',
          updatedAt: '2026-12-14T13:01:49Z',
          publishedAt: '2026-12-14T13:01:49Z',
        },
      ],
    })
    assert.deepEqual(status, {
      label: 'Закрыто до сезона',
      className: 'badge badge--warn',
      untilSeason: true,
    })
  })

  it('lazurnye-season-closed id is evergreen until_season', () => {
    const status = resolveActiveCardStatus({
      resortId: 'lazurnye-ozera',
      untilSeasonTag: null,
      hours: hoursClosed,
      important: [
        {
          id: 'lazurnye-season-closed',
          resortId: 'lazurnye-ozera',
          title: 'Лазурные озёра: сезон закрыт',
          body: 'Склоны закрыты до сезона.',
          severity: 'warn',
          updatedAt: '2026-12-01T00:00:00Z',
          publishedAt: '2026-12-01T00:00:00Z',
        },
      ],
    })
    assert.equal(status?.label, 'Закрыто до сезона')
    assert.equal(status?.untilSeason, true)
  })

  it('scrape slopesOpen false with no other signal → «Закрыто до сезона» (never empty)', () => {
    // Off-season fail-soft: yukki / lazurnye without sticky / news.
    for (const resortId of ['yukki', 'lazurnye-ozera']) {
      const status = resolveActiveCardStatus({
        resortId,
        untilSeasonTag: null,
        hours: hoursClosed,
        important: [],
      })
      assert.deepEqual(
        status,
        {
          label: 'Закрыто до сезона',
          className: 'badge badge--warn',
          untilSeason: true,
        },
        resortId,
      )
    }
  })

  it('Snezhny homepage schedule in hours → «Работает» (not until_season)', () => {
    const status = resolveActiveCardStatus({
      resortId: 'snezhny',
      untilSeasonTag: null,
      hours: {
        scrapedAt: '2026-12-16T10:00:00Z',
        slopesOpen: false,
        periods: [
          { days: 'пт', open: '10:00', close: '22:00' },
          { days: 'сб', open: '9:00', close: '23:00' },
        ],
      },
      important: [],
    })
    assert.deepEqual(status, {
      label: 'Работает',
      className: 'badge badge--open',
      untilSeason: false,
    })
  })

  it('opening sticky still → «Работает» when slopesOpen is false', () => {
    const status = resolveActiveCardStatus({
      resortId: 'drop-park',
      untilSeasonTag: null,
      hours: hoursClosed,
      important: [
        {
          id: 'drop-season-open',
          resortId: 'drop-park',
          title: 'Drop Park: открытие сезона',
          body: '',
          severity: 'info',
          updatedAt: '2026-11-27T00:00:00Z',
          publishedAt: '2026-11-27T00:00:00Z',
        },
      ],
    })
    assert.deepEqual(status, {
      label: 'Работает',
      className: 'badge badge--open',
      untilSeason: false,
    })
  })

  it('unknown slopesOpen with no signals stays null (do not invent)', () => {
    const status = resolveActiveCardStatus({
      resortId: 'unknown-resort',
      untilSeasonTag: null,
      hours: { scrapedAt: '2026-12-15T10:00:00Z' },
      important: [],
    })
    assert.equal(status, null)
  })

  it('feeds cardBadgeSlots so active closed cards are never badge-empty', () => {
    const status = resolveActiveCardStatus({
      resortId: 'lazurnye-ozera',
      untilSeasonTag: null,
      hours: hoursClosed,
      important: [],
    })
    assert.deepEqual(
      cardBadgeSlots({
        status,
        partialLabel: 'Частичное ограничение',
        untilSeason: Boolean(status?.untilSeason),
      }).map((s) => s.label),
      ['Закрыто до сезона'],
    )
  })
})

describe('card badge slots', () => {
  const OPEN = { label: 'Работает', className: 'badge badge--open' }
  const CLOSED = { label: 'Склоны закрыты', className: 'badge badge--warn' }
  const base = {
    status: OPEN,
    partialLabel: null,
    untilSeason: false,
  }

  it('shows nothing without a status, whatever else is known', () => {
    assert.deepEqual(
      cardBadgeSlots({
        ...base,
        status: null,
        partialLabel: 'Частичное ограничение',
      }),
      [],
    )
  })

  it('keeps the status first and a partial restriction next to it', () => {
    assert.deepEqual(
      cardBadgeSlots({ ...base, partialLabel: 'Частичное ограничение' }),
      [
        { key: 'status', className: 'badge badge--open', label: 'Работает' },
        { key: 'partial', className: 'badge badge--warn', label: 'Частичное ограничение' },
      ],
    )
  })

  it('orders status then partial only (no brushes slot)', () => {
    assert.deepEqual(
      cardBadgeSlots({
        status: OPEN,
        partialLabel: 'Частичное ограничение',
        untilSeason: false,
      }).map((s) => s.key),
      ['status', 'partial'],
    )
  })

  it('hides partial next to «Закрыто до сезона»', () => {
    assert.deepEqual(
      cardBadgeSlots({
        status: { label: 'Закрыто до сезона', className: 'badge badge--warn' },
        partialLabel: 'Частичное ограничение',
        untilSeason: true,
      }).map((s) => s.label),
      ['Закрыто до сезона'],
    )
  })

  it('hides partial next to «Склоны закрыты»', () => {
    assert.deepEqual(
      cardBadgeSlots({
        status: CLOSED,
        partialLabel: 'Частичное ограничение',
        untilSeason: false,
      }).map((s) => s.label),
      ['Склоны закрыты'],
    )
  })
})

/**
 * Free-text TG/VK openings → «Работает» once opening day ≤ today (MSK),
 * and it stays until a newer closed / «временно не работает» signal wins.
 * Page note «открытые dd.mm» only while openYmd ≥ today (MSK); hidden after
 * the opening day has passed (sticky «Работает» is separate).
 */
describe('opening day: free-text post → Работает once opened (MSK)', () => {
  const hoursClosed = { scrapedAt: '2026-12-04T08:00:00Z', slopesOpen: false }
  const DEC3_DAY = new Date('2026-12-03T12:00:00+03:00')
  const DEC4_DAY = new Date('2026-12-04T12:00:00+03:00')
  const DEC5_DAY = new Date('2026-12-05T12:00:00+03:00')

  const igoraOpening = {
    id: 'igora-tg-5107',
    resortId: 'igora',
    title: 'Игора: Ура! Открываем сезон 2026/2027!',
    body: 'Сегодня первый день зимы, а уже в эту пятницу ее можно будет встретить на лыжах и сноуборде. 4го декабря в 18:00 открываем склоны №4 и инструкторский.',
    severity: 'info',
    updatedAt: '2026-12-01T16:00:00Z',
    publishedAt: '2026-12-01T15:57:51Z',
  }

  it('Igora opening on opening day → open signal → Работает', () => {
    const signals = collectSlopeSignals('igora', hoursClosed, [igoraOpening], DEC4_DAY)
    assert.ok(signals.some((s) => s.open === true))
    assert.equal(resolveSlopesStatus(signals), 'Работает')
    assert.equal(
      resortOpeningDayNote('igora', [igoraOpening], DEC4_DAY),
      'открытые 04.12',
    )
  })

  it('Igora opening after opening day still → Работает (stays open); page note hidden', () => {
    const signals = collectSlopeSignals('igora', hoursClosed, [igoraOpening], DEC5_DAY)
    assert.ok(signals.some((s) => s.open === true))
    assert.equal(resolveSlopesStatus(signals), 'Работает')
    assert.equal(resortOpeningDayNote('igora', [igoraOpening], DEC5_DAY), null)
  })

  it('Igora opening before opening day → no open from opening → status null; page note still announces', () => {
    const signals = collectSlopeSignals('igora', hoursClosed, [igoraOpening], DEC3_DAY)
    assert.equal(signals.some((s) => s.open === true), false)
    assert.equal(resolveSlopesStatus(signals), null)
    assert.equal(
      resortOpeningDayNote('igora', [igoraOpening], DEC3_DAY),
      'открытые 04.12',
    )
  })

  it('Snezhny multi-day: first opening day 04.12; on 05.12 still Работает; page note hidden', () => {
    assert.equal(parseOpeningDayYmd(snezhnyOpening), '2026-12-04')
    assert.equal(openingDayLabel(snezhnyOpening), 'открытые 04.12')
    const signals = collectSlopeSignals(
      'snezhny',
      hoursClosed,
      [snezhnyOpening],
      DEC5_DAY,
    )
    assert.equal(resolveSlopesStatus(signals), 'Работает')
    assert.equal(resortOpeningDayNote('snezhny', [snezhnyOpening], DEC5_DAY), null)
  })

  it('Snezhny on opening day → Работает and page note открытые 04.12', () => {
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('snezhny', hoursClosed, [snezhnyOpening], DEC4_DAY),
      ),
      'Работает',
    )
    assert.equal(
      resortOpeningDayNote('snezhny', [snezhnyOpening], DEC4_DAY),
      'открытые 04.12',
    )
  })

  it('weekday-only opening: Friday from Tuesday publishedAt → Работает from Friday onward', () => {
    const item = {
      id: 'weekday-open',
      resortId: 'test-resort',
      title: 'Открываемся в пятницу',
      body: '',
      severity: 'info',
      updatedAt: '2026-12-01T10:00:00Z',
      publishedAt: '2026-12-01T10:00:00Z', // Tuesday MSK
    }
    assert.equal(parseOpeningDayYmd(item), '2026-12-04')
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('test-resort', hoursClosed, [item], DEC4_DAY),
      ),
      'Работает',
    )
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('test-resort', hoursClosed, [item], DEC5_DAY),
      ),
      'Работает',
    )
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('test-resort', hoursClosed, [item], DEC3_DAY),
      ),
      null,
    )
  })

  it('«сегодня … запускаем учебный склон» → opening day = publishedAt MSK day', () => {
    const item = {
      id: 'today-slope',
      resortId: 'tuutari-park',
      title: 'Хорошие новости',
      body: 'Сегодня мы запускаем учебный склон в тестовом режиме.',
      severity: 'info',
      updatedAt: '2026-12-04T09:00:00Z',
      publishedAt: '2026-12-04T09:00:00Z',
    }
    assert.equal(parseOpeningDayYmd(item), '2026-12-04')
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('tuutari-park', hoursClosed, [item], DEC4_DAY),
      ),
      'Работает',
    )
  })

  it('Tuutari «открыт учебный склон» (no calendar day) → sticky Работает from publishedAt', () => {
    // Without status, cardBadgeSlots hides the live restriction.partial badge.
    const item = {
      id: 'tuutari-tg-882',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: ЗИМА В ТУУТАРИ НАБИРАЕТ ОБОРОТЫ!',
      body:
        'Сейчас в Парке открыт учебный склон и работает инструкторская служба. Для открытия центрального склона требуется чуть больше времени.',
      severity: 'info',
      publishedAt: '2026-12-10T09:35:25Z',
      sourceUrl: 'https://t.me/tuutaripark/882',
    }
    assert.equal(parseOpeningDayYmd(item), '2026-12-10')
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals(
          'tuutari-park',
          hoursClosed,
          [item],
          new Date('2026-12-11T00:30:00+03:00'),
        ),
      ),
      'Работает',
    )
  })

  it('Tuutari open-ended lifts partial («открыты центральные склоны») → sticky Работает', () => {
    const item = {
      id: 'tuutari-lifts-partial',
      resortId: 'tuutari-park',
      title: 'Туутари-парк: частичная работа подъёмников',
      body:
        'В будние дни для вас открыты центральные склоны (подъёмники №1 и №2), а также «Учебный» склон.',
      severity: 'warn',
      publishedAt: '2026-12-09T03:59:15Z',
      sourceUrl: 'https://www.2-park.ru/prices/lift/',
    }
    assert.equal(parseOpeningDayYmd(item), '2026-12-09')
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals(
          'tuutari-park',
          hoursClosed,
          [item],
          new Date('2026-12-11T00:30:00+03:00'),
        ),
      ),
      'Работает',
    )
  })

  it('Igora weekly schedule (instructor + склон №4) → sticky Работает so partial badge shows', () => {
    // Prod important often has only igora-tg-5124 until /slopes/ managed ids land.
    // #184 classified the weekly as restriction.partial, but without status
    // cardBadgeSlots still returned [] (same gate as Tuutari).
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
    const now = new Date('2026-12-11T02:00:00+03:00')
    assert.equal(parseOpeningDayYmd(weekly), '2026-12-07')
    assert.equal(
      resolveSlopesStatus(collectSlopeSignals('igora', hoursClosed, [weekly], now)),
      'Работает',
    )
    assert.deepEqual(
      cardBadgeSlots({
        status: { label: 'Работает', className: 'badge badge--open' },
        partialLabel: 'Частичное ограничение',
        untilSeason: false,
      }).map((s) => s.label),
      ['Работает', 'Частичное ограничение'],
    )
  })

  it('Progression Spot winter «режим работы» VK card → sticky Работает without managed season-open', () => {
    // #184 seeds progression-season-open at scrape time, but until hourly writes
    // it the live VK schedule card alone must still drive «Работает».
    const schedule = {
      id: 'progression-vk-201',
      resortId: 'progression-spot',
      title: 'Progression Spot: Наш режим работы и цены Крутая новость: мы не повышаем цены на зиму',
      body:
        'Наш режим работы и цены Крутая новость: мы не повышаем цены на зиму Если приезжаете катать',
      severity: 'info',
      publishedAt: '2026-12-07T00:00:00Z',
      sourceUrl: 'https://vk.com/wall-218828447_201',
    }
    const now = new Date('2026-12-11T02:00:00+03:00')
    assert.equal(parseOpeningDayYmd(schedule), '2026-12-07')
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('progression-spot', hoursClosed, [schedule], now),
      ),
      'Работает',
    )
  })

  it('undated Tuutari-like (no publishedAt, only «Сегодня») → no badge, no открытые dd.mm', () => {
    const item = {
      id: 'tuutari-vk-9603',
      resortId: 'tuutari-park',
      title:
        'Туутари-парк: Хорошие новости: открываем учебный склон в ТЕСТОВОМ режиме с 12.00 до 18.00 Сезон становится всё ближе. Сегодня мы запускаем учебный скло…',
      body: 'Хорошие новости: открываем учебный склон в ТЕСТОВОМ режиме с 12.00 до 18.00 Сезон становится всё ближе. Сегодня мы запускаем учебный склон в тестовом режиме.',
      severity: 'info',
      updatedAt: '2026-12-05T10:21:24Z',
      // no publishedAt
    }
    assert.equal(parseOpeningDayYmd(item), null)
    assert.equal(openingDayLabel(item), null)
    assert.equal(resortOpeningDayNote('tuutari-park', [item]), null)
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('tuutari-park', hoursClosed, [item], DEC4_DAY),
      ),
      null,
    )
  })

  it('vacancy / non-opening → no opening signal', () => {
    const vacancy = {
      id: 'vacancy',
      resortId: 'igora',
      title: 'Вакансия: инструктор',
      body: 'Приглашаем в команду. Открываем набор сотрудников.',
      severity: 'info',
      updatedAt: '2026-12-04T10:00:00Z',
      publishedAt: '2026-12-04T10:00:00Z',
    }
    assert.equal(parseOpeningDayYmd(vacancy), null)
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('igora', hoursClosed, [vacancy], DEC4_DAY),
      ),
      null,
    )
  })

  it('newer closed / «временно не работает» news hides Работает from an older opening', () => {
    const closed = {
      id: 'igora-tg-closed',
      resortId: 'igora',
      title: 'Склоны временно не работают',
      body: 'Катание сегодня недоступно.',
      severity: 'warn',
      updatedAt: '2026-12-05T10:00:00Z',
      publishedAt: '2026-12-05T10:00:00Z',
    }
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals('igora', hoursClosed, [igoraOpening, closed], DEC5_DAY),
      ),
      'Склоны закрыты',
    )
  })

  it('managed okhta-season-open still Работает with slopesOpen false regardless of today', () => {
    const important = [
      importantItem('okhta-season-open', 'Охта: сезон', {
        publishedAt: '2026-12-02T09:00:00Z',
      }),
    ]
    assert.equal(
      resolveSlopesStatus(
        collectSlopeSignals(ALPINE, hoursClosed, important, DEC5_DAY),
      ),
      'Работает',
    )
  })

  it('openingDayLabel formats открытые dd.mm from opening YMD', () => {
    assert.equal(openingDayLabel(igoraOpening), 'открытые 04.12')
    assert.equal(openingDayLabel({ id: 'x', title: '', body: '', severity: 'info', updatedAt: '' }), null)
  })

  it('ResortPage wires resortOpeningDayNote near hours (not a card-tags badge)', () => {
    const pageSrc = readFileSync(join(root, 'src/pages/ResortPage.tsx'), 'utf8')
    const dataSrc = readFileSync(join(root, 'src/lib/slopes.ts'), 'utf8')
    const cardSrc = readFileSync(join(root, 'src/components/ResortCard.tsx'), 'utf8')
    assert.match(pageSrc, /resortOpeningDayNote/)
    assert.match(dataSrc, /resortOpeningDayNote/)
    // Detail page shows the note; card does not.
    assert.doesNotMatch(cardSrc, /resortOpeningDayNote|openingDayLabel/)
    assert.match(pageSrc, /detail-hours-extra/)
  })
})

it('LAZOORKA opens on the first announced day, not the day of publication', () => {
  const opening = {
    resortId: 'lazurnye-ozera',
    title: 'Лазурные озёра: LAZOORKA ОТКРЫВАЕТ СЕЗОН!',
    body: 'Уже в эти выходные, 19 и 20 декабря, встречаемся на склоне!',
    publishedAt: '2026-12-18T10:21:08Z',
  }
  assert.equal(parseOpeningDayYmd(opening), '2026-12-19')
  const signals = (date) => collectSlopeSignals(opening.resortId, { slopesOpen: false }, [opening], new Date(date))
  assert.deepEqual(signals('2026-12-18T20:59:59Z'), [])
  assert.equal(resolveSlopesStatus(signals('2026-12-19T10:00:00Z')), 'Работает')
  assert.equal(parseOpeningDayYmd({ ...opening, title: 'Готовимся к открытию сезона' }), null)
})

it('only affirmative resort announcements open the season in a skiing context', () => {
  const opening = {
    title: 'Курорт открывает сезон!',
    body: '19 декабря встречаемся на склоне.',
    publishedAt: '2026-12-18T10:21:08Z',
  }
  assert.equal(parseOpeningDayYmd(opening), '2026-12-19')
  assert.equal(parseOpeningDayYmd({ ...opening, title: 'Курорт пока не открывает сезон!' }), null)
  assert.equal(parseOpeningDayYmd({ ...opening, title: 'Кафе открывает сезон!', body: 'Терраса с 19 декабря' }), null)
  assert.equal(parseOpeningDayYmd({ ...opening, title: 'Курорт открывает сезонные продажи' }), null)
})
