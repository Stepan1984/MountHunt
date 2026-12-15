import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  collectNewsHoursByResort,
  enrichHoursFromImportant,
  extractDatedDayPeriodsFromNewsText,
  extractOperatingClockFromNewsText,
  extractNewsHoursDaysLabel,
  extractWeekdayBulletPeriodsFromNewsText,
  isLegacyNewsWipedSnapshot,
  newsHoursDayIsPast,
  newsTextHasOperatingHours,
  parseHoursFromImportantItem,
} from '../lib/news-hours.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const snezhnyOpening = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/snezhny-tg-2467-opening.json'), 'utf8'),
)

describe('news → hours extractors', () => {
  it('parses Игора weekly TG slope bullets (Пн–Пт / Сб / Вс)', () => {
    const item = JSON.parse(
      readFileSync(join(root, 'public/data/important.json'), 'utf8'),
    ).find((i) => i.id === 'igora-tg-5145')
    assert.ok(item)
    const bullets = extractWeekdayBulletPeriodsFromNewsText(`${item.title}\n${item.body}`)
    assert.ok(bullets.length >= 3)
    assert.ok(bullets.some((p) => /пн/i.test(p.days) && p.open === '11:00'))
    assert.ok(bullets.some((p) => /сб/i.test(p.days) && p.open === '10:00'))
    const pack = parseHoursFromImportantItem(item, {
      nowMs: Date.parse('2026-12-16T10:00:00+03:00'),
    })
    assert.ok(pack)
    assert.match(pack.periods[0].days, /14\.12–20\.12/)
  })

  it('parses Krasnoe TG slope schedule clocks', () => {
    const text =
      'Завтра, 28.11 открывается УЧЕБНЫЙ СКЛОН №10 и ленточный подъемник! График работы: 12.00 - 21.45 Мы очень хотели вас порадовать'
    assert.equal(newsTextHasOperatingHours(text), true)
    assert.deepEqual(extractOperatingClockFromNewsText(text), {
      open: '12:00',
      close: '21:45',
    })
    const pack = parseHoursFromImportantItem(
      {
        id: 'krasnoe-tg-1864',
        resortId: 'krasnoe-ozero',
        title: 'Красное озеро: UPD:',
        body: text,
        publishedAt: '2026-11-27T12:00:00Z',
        sourceUrl: 'https://t.me/redlakeclub/1864',
      },
      { nowMs: Date.parse('2026-11-28T10:00:00Z') },
    )
    assert.ok(pack)
    assert.equal(pack.periods[0].open, '12:00')
    assert.equal(pack.periods[0].close, '21:45')
    assert.equal(pack.periods[0].days, '28.11')
    assert.equal(pack.hoursNote, undefined)
  })

  it('parses Okhta TG «на склоне с … до …»', () => {
    const body =
      'Отвечаем – полным ходом идет подготовка к завтрашнему открытию второго горнолыжного склона. Ждем вас уже завтра на склоне с 09:00 до 22:30!'
    const pack = parseHoursFromImportantItem(
      {
        id: 'okhta-tg-10554',
        resortId: 'okhta-park',
        title: 'Охта-Парк: А что это у нас здесь происходит?',
        body,
        publishedAt: '2026-11-27T15:00:00Z',
      },
      { nowMs: Date.parse('2026-11-28T10:00:00Z') },
    )
    assert.ok(pack)
    assert.equal(pack.periods[0].open, '9:00')
    assert.equal(pack.periods[0].close, '22:30')
    assert.match(pack.periods[0].days, /28\.11|завтра/)
  })

  it('rejects vacancy / election / camp noise', () => {
    assert.equal(
      newsTextHasOperatingHours(
        'Приглашаем в команду курорта Снежный! Горничная • Формат работы: постоянная • График: с 9:00 до 18:00',
      ),
      false,
    )
    assert.equal(
      newsTextHasOperatingHours(
        'Избирательные участки открыты с 8:00 до 20:00. Приходите и сделайте свой выбор!',
      ),
      false,
    )
    assert.equal(
      newsTextHasOperatingHours(
        'Детский спортивно-развлекательный лагерь Lazoorka Пн–пт, 10:00–17:00',
      ),
      false,
    )
  })

  it('skips café-adjacent clocks in weekly Krasnoe bulletin', () => {
    const text =
      'График работы "Красного Озера" с 9 по 15 ноября. Кафе (коттеджный поселок): ежедневно, с 10:00 до 18:00 Кресельный подъемник №10: закрыт'
    // No alpine clock range — only café.
    assert.equal(extractOperatingClockFromNewsText(text), null)
  })

  it('marks past named days as stale', () => {
    assert.equal(
      newsHoursDayIsPast('20.11', '2026-11-19T12:00:00Z', Date.parse('2026-11-28T10:00:00Z')),
      true,
    )
    assert.equal(
      newsHoursDayIsPast('28.11', '2026-11-27T12:00:00Z', Date.parse('2026-11-28T10:00:00Z')),
      false,
    )
  })

  it('uses the last day of a date range for staleness', () => {
    const published = '2026-11-29T10:00:00Z'
    assert.equal(
      newsHoursDayIsPast('30.11–06.12', published, Date.parse('2026-12-02T10:00:00Z')),
      false,
    )
    assert.equal(
      newsHoursDayIsPast('30.11–06.12', published, Date.parse('2026-12-07T10:00:00Z')),
      true,
    )
    // «30.12–06.01» ends next year, not in the past.
    assert.equal(
      newsHoursDayIsPast('30.12–06.01', '2026-12-28T10:00:00Z', Date.parse('2026-12-31T10:00:00Z')),
      false,
    )
  })

  it('labels «с 7 по 13 декабря» as 07.12–13.12 (not пн–пт) and drops after the range', () => {
    const item = {
      id: 'igora-tg-5124',
      resortId: 'igora',
      title: 'Режим работы курорта «Игора» с 7 по 13 декабря',
      body:
        'СКЛОНЫ И ПОДЪЁМНИКИ Инструкторский склон, склон № 4 и 4-кресельный подъёмник Пн–Пт: 11:00–22:00 Сб: 10:00–23:00 Вс: 10:00–21:00',
      publishedAt: '2026-12-07T17:04:19Z',
      sourceUrl: 'https://t.me/igoraski/5124',
    }
    const text = `${item.title}\n${item.body}`
    assert.equal(extractNewsHoursDaysLabel(text, item.publishedAt), '07.12–13.12')
    const live = parseHoursFromImportantItem(item, {
      nowMs: Date.parse('2026-12-08T12:00:00+03:00'),
    })
    assert.ok(live)
    assert.equal(live.periods[0].days, '07.12–13.12')
    const past = parseHoursFromImportantItem(item, {
      nowMs: Date.parse('2026-12-14T00:00:00+03:00'),
    })
    assert.equal(past, null)
  })

  it('ignores impossible calendar days instead of rolling them over', () => {
    // Date.UTC would silently turn 31.02 into 03.03 and mark it past.
    assert.equal(
      newsHoursDayIsPast('31.02', '2026-12-01T10:00:00Z', Date.parse('2026-04-01T10:00:00Z')),
      false,
    )
    assert.equal(
      newsHoursDayIsPast('29.02', '2026-12-01T10:00:00Z', Date.parse('2026-04-01T10:00:00Z')),
      false,
    )
    assert.equal(
      newsHoursDayIsPast('31.04', '2026-12-01T10:00:00Z', Date.parse('2026-04-01T10:00:00Z')),
      false,
    )
  })
})

describe('Snezhny multi-day opening hours (TG 2467)', () => {
  const text = `${snezhnyOpening.title}\n${snezhnyOpening.body}`

  it('extracts each dated day+clock line, not only the first', () => {
    assert.deepEqual(extractDatedDayPeriodsFromNewsText(text), [
      { days: '04.12', open: '12:00', close: '22:00' },
      { days: '05.12', open: '9:00', close: '23:00' },
      { days: '06.12', open: '9:00', close: '21:00' },
    ])
  })

  it('keeps all three periods while the opening weekend is ahead', () => {
    const pack = parseHoursFromImportantItem(snezhnyOpening, {
      nowMs: Date.parse('2026-12-04T10:00:00Z'),
    })
    assert.ok(pack)
    assert.deepEqual(pack.periods, [
      { days: '04.12', open: '12:00', close: '22:00' },
      { days: '05.12', open: '9:00', close: '23:00' },
      { days: '06.12', open: '9:00', close: '21:00' },
    ])
    assert.match(pack.summary, /04\.12:\s*12:00–22:00/)
    assert.match(pack.summary, /05\.12:\s*9:00–23:00/)
    assert.match(pack.summary, /06\.12:\s*9:00–21:00/)
  })

  it('drops only past days so 5–6 Dec still overlay on 5 Dec', () => {
    const pack = parseHoursFromImportantItem(snezhnyOpening, {
      nowMs: Date.parse('2026-12-05T14:00:00Z'),
    })
    assert.ok(pack, 'must not discard the whole post when only 04.12 is past')
    assert.deepEqual(pack.periods, [
      { days: '05.12', open: '9:00', close: '23:00' },
      { days: '06.12', open: '9:00', close: '21:00' },
    ])
    assert.doesNotMatch(pack.summary, /04\.12/)
  })

  it('enriches snezhny hours as additive news overlay (no «из новости»)', () => {
    const prev = [
      {
        resortId: 'snezhny',
        scrapedAt: '2026-12-05T01:30:27Z',
        sourceUrl: 'https://snegny.ru/',
        summary: 'Нет данных о режиме склонов',
        periods: [],
        status: 'partial',
        slopesOpen: false,
      },
    ]
    const next = enrichHoursFromImportant(prev, [snezhnyOpening], {
      nowMs: Date.parse('2026-12-05T14:00:00Z'),
    })
    const h = next.find((x) => x.resortId === 'snezhny')
    assert.ok(h)
    assert.equal(h.hoursNote, undefined)
    assert.equal(h.summary, 'Нет данных о режиме склонов')
    assert.deepEqual(h.periods, [])
    assert.equal(h.sourceUrl, 'https://snegny.ru/')
    assert.deepEqual(h.newsPeriods, [
      { days: '05.12', open: '9:00', close: '23:00' },
      { days: '06.12', open: '9:00', close: '21:00' },
    ])
    assert.ok(h.newsSummary)
    assert.doesNotMatch(h.newsSummary, /из новости|по новости/i)
  })
})

describe('news hours date label (cards never say «по новости»)', () => {
  it('renders a weekly bulletin range as дд.мм–дд.мм', () => {
    const text =
      'График работы «Красного Озера» на ближайшую неделю с 30 ноября по 6 декабря. Время работы: с 11:00 до 17:45'
    assert.equal(extractNewsHoursDaysLabel(text, '2026-11-29T20:05:10Z'), '30.11–06.12')
  })

  it('renders a Russian date from an opening post as дд.мм', () => {
    const text =
      '4 декабря открываем зимний сезон! Планируем первые встречи: 4 декабря, пятница — 12:00–22:00'
    assert.equal(extractNewsHoursDaysLabel(text, '2026-12-01T13:23:16Z'), '04.12')
  })

  it('does not read weekday abbreviations inside words', () => {
    const text =
      'Напоминаем, со вторника (с 1.12) временный режим работы: будни – 11:00–21:30 выходные – 10:00–20:30'
    assert.equal(extractNewsHoursDaysLabel(text, '2026-11-30T15:22:35Z'), 'пн–пт')
  })

  it('falls back to the publication day (MSK) when the text has no date', () => {
    assert.equal(
      extractNewsHoursDaysLabel('Время работы: 11:00–17:45', '2026-12-01T13:23:16Z'),
      '01.12',
    )
    // 21:30 UTC is already the next day in Moscow.
    assert.equal(
      extractNewsHoursDaysLabel('Время работы: 11:00–17:45', '2026-12-01T21:30:00Z'),
      '02.12',
    )
  })

  it('does not read clock ranges as dates', () => {
    assert.equal(
      extractNewsHoursDaysLabel('Работаем 10.15 - 18.00', '2026-12-01T10:00:00Z'),
      '01.12',
    )
  })

  it('does not treat bare H.MM as a calendar day in hours context', () => {
    const pub = '2026-12-01T10:00:00Z'
    assert.equal(extractNewsHoursDaysLabel('Работаем 12.12 на склоне', pub), '01.12')
    assert.equal(extractNewsHoursDaysLabel('График работы: 12.12', pub), '01.12')
    assert.equal(
      extractNewsHoursDaysLabel('Склон открыт с 12.12, затем 19.45–22.00', pub),
      '01.12',
    )
  })

  it('still reads a real 12 December date (named or bare without clock cue)', () => {
    const pub = '2026-12-01T10:00:00Z'
    assert.equal(
      extractNewsHoursDaysLabel('12 декабря работаем с 10:00 до 22:00', pub),
      '12.12',
    )
    assert.equal(extractNewsHoursDaysLabel('Праздник 12.12 на курорте', pub), '12.12')
    assert.equal(extractNewsHoursDaysLabel('Открытие 12.12.2026 с 10:00', pub), '12.12')
  })

  it('parses ordinal day forms before a month name', () => {
    const pub = '2026-12-01T10:00:00Z'
    assert.equal(extractNewsHoursDaysLabel('4-е декабря — 12:00–22:00', pub), '04.12')
    assert.equal(extractNewsHoursDaysLabel('4-ое декабря — 12:00–22:00', pub), '04.12')
    assert.equal(extractNewsHoursDaysLabel('4 ое декабря — 12:00–22:00', pub), '04.12')
    assert.equal(extractNewsHoursDaysLabel('4ое декабря — 12:00–22:00', pub), '04.12')
  })

  it('returns null when neither text nor post carries a date', () => {
    assert.equal(extractNewsHoursDaysLabel('Время работы: 11:00–17:45', null), null)
  })

  it('drops an undated post from the hours overlay', () => {
    const pack = parseHoursFromImportantItem({
      id: 'undated',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро',
      body: 'График работы: 11:00–17:45',
      publishedAt: null,
    })
    assert.equal(pack, null)
  })

  it('strips a one-day overlay whose date has passed, even from a fresh post', () => {
    const prev = [
      {
        resortId: 'okhta-park',
        scrapedAt: '2026-11-28T07:00:00Z',
        sourceUrl: 'https://ohtapark.ru/',
        summary: 'пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30',
        periods: [],
        status: 'ok',
        newsSummary: '28.11: 9:00–22:30',
        newsPeriods: [{ days: '28.11', open: '9:00', close: '22:30' }],
        newsSourceUrl: 'https://t.me/ohtapark/1',
      },
    ]
    const important = [
      {
        id: 'okhta-one-day',
        resortId: 'okhta-park',
        title: 'Охта-Парк',
        body: 'В субботу, 28.11, работаем с 9:00 до 22:30',
        publishedAt: '2026-11-27T10:00:00Z',
      },
    ]
    const next = enrichHoursFromImportant(prev, important, {
      nowMs: Date.parse('2026-12-02T10:00:00Z'),
    })
    assert.equal(next[0].newsSummary, undefined)
    assert.equal(next[0].newsPeriods, undefined)
    assert.equal(next[0].newsSourceUrl, undefined)
  })
})

describe('recurring news schedules expire with the post', () => {
  const recurring = {
    id: 'drop-tg-912',
    resortId: 'drop-park',
    title: 'Drop Park: режим работы',
    body: 'Напоминаем, со вторника (с 1.12) временный режим работы: будни – 11:00–21:30 выходные – 10:00–20:30',
    publishedAt: '2026-11-30T15:22:35Z',
  }

  it('keeps a weekday label while the post is fresh', () => {
    const pack = parseHoursFromImportantItem(recurring, {
      nowMs: Date.parse('2026-12-05T10:00:00Z'),
    })
    assert.equal(pack?.summary, 'пн–пт: 11:00–21:30')
  })

  it('drops it after NEWS_HOURS_MAX_AGE_DAYS', () => {
    const pack = parseHoursFromImportantItem(recurring, {
      nowMs: Date.parse('2026-12-20T10:00:00Z'),
    })
    assert.equal(pack, null)
  })

  it('strips a stale overlay from hours.json', () => {
    const prev = [
      {
        resortId: 'drop-park',
        scrapedAt: '2026-11-30T07:00:00Z',
        sourceUrl: 'https://drop-park.ru/',
        summary: '',
        periods: [],
        status: 'ok',
        newsSummary: 'пн–пт: 11:00–21:30',
        newsPeriods: [{ days: 'пн–пт', open: '11:00', close: '21:30' }],
        newsSourceUrl: 'https://t.me/dropsnowpark/912',
      },
    ]
    const next = enrichHoursFromImportant(prev, [recurring], {
      nowMs: Date.parse('2026-12-20T10:00:00Z'),
    })
    assert.equal(next[0].newsSummary, undefined)
    assert.equal(next[0].newsPeriods, undefined)
    assert.equal(next[0].newsSourceUrl, undefined)
  })
})

describe('enrichHoursFromImportant', () => {
  it('keeps primary periods and adds news overlay', () => {
    const important = [
      {
        id: 'krasnoe-tg-1864',
        resortId: 'krasnoe-ozero',
        title: 'Красное озеро: UPD:',
        body: 'Завтра, 28.11 открывается УЧЕБНЫЙ СКЛОН №10! График работы: 12.00 - 21.45',
        publishedAt: '2026-11-27T12:00:00Z',
        sourceUrl: 'https://t.me/redlakeclub/1864',
      },
    ]
    const prev = [
      {
        resortId: 'krasnoe-ozero',
        scrapedAt: '2026-11-27T07:00:00Z',
        sourceUrl: 'https://krasnoeozero.ru/grafik/',
        summary: 'Подъемник кресельный №10: закрыт',
        periods: [],
        status: 'ok',
        slopesOpen: true,
        brushesOpen: false,
      },
    ]
    const next = enrichHoursFromImportant(prev, important, {
      nowMs: Date.parse('2026-11-28T10:00:00Z'),
    })
    const h = next.find((x) => x.resortId === 'krasnoe-ozero')
    assert.ok(h)
    assert.equal(h.hoursNote, undefined)
    assert.equal(h.slopesOpen, true)
    assert.equal(h.brushesOpen, false)
    assert.equal(h.sourceUrl, 'https://krasnoeozero.ru/grafik/')
    assert.equal(h.summary, 'Подъемник кресельный №10: закрыт')
    assert.deepEqual(h.periods, [])
    assert.equal(h.newsSummary, '28.11: 12:00–21:45')
    assert.equal(h.newsPeriods[0].open, '12:00')
    assert.equal(h.newsSourceUrl, 'https://t.me/redlakeclub/1864')
  })

  it('does not wipe Okhta weekday primary when news applies', () => {
    const important = [
      {
        id: 'okhta-tg-10554',
        resortId: 'okhta-park',
        title: 'Охта',
        body: 'Ждем вас уже завтра на склоне с 09:00 до 22:30!',
        publishedAt: '2026-11-27T15:00:00Z',
        sourceUrl: 'https://t.me/OhtaPark/10554',
      },
    ]
    const prev = [
      {
        resortId: 'okhta-park',
        scrapedAt: '2026-11-28T01:47:00Z',
        sourceUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
        summary: 'пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30',
        periods: [
          { days: 'пн–пт', open: '11:00', close: '22:30' },
          { days: 'сб–вс', open: '9:00', close: '22:30' },
        ],
        status: 'ok',
        slopesOpen: true,
      },
    ]
    const next = enrichHoursFromImportant(prev, important, {
      nowMs: Date.parse('2026-11-28T10:00:00Z'),
    })
    const h = next.find((x) => x.resortId === 'okhta-park')
    assert.ok(h)
    assert.equal(h.periods.length, 2)
    assert.equal(h.periods[0].days, 'пн–пт')
    assert.equal(h.newsPeriods[0].open, '9:00')
    assert.equal(h.hoursNote, undefined)
  })

  it('detects legacy wiped snapshots via hoursNote only', () => {
    assert.equal(
      isLegacyNewsWipedSnapshot({
        hoursNote: 'из новости',
        periods: [{ days: '28.11', open: '9:00', close: '22:30' }],
        sourceUrl: 'https://t.me/OhtaPark/10554',
      }),
      true,
    )
    assert.equal(
      isLegacyNewsWipedSnapshot({
        periods: [
          { days: 'пн–пт', open: '11:00', close: '22:30' },
        ],
        sourceUrl: 'https://www.ohtapark.ru/',
      }),
      false,
    )
    // Putilovo: TG is the legitimate primary source, not a news wipe.
    assert.equal(
      isLegacyNewsWipedSnapshot({
        periods: [{ days: 'по сеансам', open: '12:00', close: '19:00' }],
        sourceUrl: 'https://t.me/SPORTPARKPUTILOVO/23',
      }),
      false,
    )
  })

  it('picks newest applicable post per resort', () => {
    const map = collectNewsHoursByResort(
      [
        {
          id: 'a',
          resortId: 'okhta-park',
          title: 'old',
          body: 'на склоне с 10:00 до 20:00',
          publishedAt: '2026-11-20T12:00:00Z',
        },
        {
          id: 'b',
          resortId: 'okhta-park',
          title: 'new',
          body: 'Ждем вас уже завтра на склоне с 09:00 до 22:30!',
          publishedAt: '2026-11-27T12:00:00Z',
        },
      ],
      { nowMs: Date.parse('2026-11-28T10:00:00Z') },
    )
    assert.equal(map.get('okhta-park').periods[0].open, '9:00')
  })

  it('preserves cardPeriods when applying additive news overlay (Игора #203)', () => {
    const important = [
      JSON.parse(
        readFileSync(join(root, 'public/data/important.json'), 'utf8'),
      ).find((i) => i.id === 'igora-tg-5145'),
    ]
    const prev = [
      {
        resortId: 'igora',
        scrapedAt: '2026-12-15T14:34:58Z',
        sourceUrl: 'https://igora.ru/work/',
        summary: 'пн–пт: 11:00–22:00\nсб: 10:00–23:00\nвс: 10:00–21:00',
        cardPeriods: [
          { days: 'пн–пт', open: '11:00', close: '22:00' },
          { days: 'сб', open: '10:00', close: '23:00' },
          { days: 'вс', open: '10:00', close: '21:00' },
        ],
        periods: [
          { days: 'Склон №4 · Пн–Пт', open: '11:00', close: '22:00' },
          { days: 'Склон №4 · Сб', open: '10:00', close: '23:00' },
        ],
        status: 'ok',
        slopesOpen: true,
      },
    ]
    const next = enrichHoursFromImportant(prev, important, {
      nowMs: Date.parse('2026-12-16T10:00:00+03:00'),
    })
    const h = next.find((x) => x.resortId === 'igora')
    assert.ok(h?.cardPeriods?.length >= 3)
    assert.equal(h.cardPeriods[0].days, 'пн–пт')
  })

  it('drops redundant igora news overlay when cardPeriods already cover it (#204)', () => {
    const important = [
      JSON.parse(
        readFileSync(join(root, 'public/data/important.json'), 'utf8'),
      ).find((i) => i.id === 'igora-tg-5145'),
    ]
    const prev = [
      {
        resortId: 'igora',
        scrapedAt: '2026-12-15T14:34:58Z',
        sourceUrl: 'https://igora.ru/work/',
        summary: 'пн–пт: 11:00–22:00\nсб: 10:00–23:00\nвс: 10:00–21:00',
        cardPeriods: [
          { days: 'пн–пт', open: '11:00', close: '22:00' },
          { days: 'сб', open: '10:00', close: '23:00' },
          { days: 'вс', open: '10:00', close: '21:00' },
        ],
        periods: [{ days: 'Склон №4 · Пн–Пт', open: '11:00', close: '22:00' }],
        status: 'ok',
      },
    ]
    const next = enrichHoursFromImportant(prev, important, {
      nowMs: Date.parse('2026-12-16T10:00:00+03:00'),
    })
    const h = next.find((x) => x.resortId === 'igora')
    assert.equal(h.newsSummary, undefined)
    assert.equal(h.newsPeriods, undefined)
  })

  it('drops past / redundant krasnoe TG overlay when weekly cardPeriods match (#207)', () => {
    const important = [
      JSON.parse(
        readFileSync(join(root, 'public/data/important.json'), 'utf8'),
      ).find((i) => i.id === 'krasnoe-tg-1927'),
    ]
    const prev = [
      {
        resortId: 'krasnoe-ozero',
        scrapedAt: '2026-12-15T14:33:27Z',
        sourceUrl: 'https://krasnoeozero.ru/grafik/',
        summary: 'пн–чт: 11:00–19:45\nпт: 11:00–20:45',
        cardPeriods: [
          { days: 'пн–чт', open: '11:00', close: '19:45' },
          { days: 'пт', open: '11:00', close: '20:45' },
          { days: 'сб', open: '11:00', close: '20:00' },
          { days: 'вс', open: '11:00', close: '19:00' },
        ],
        periods: [
          { days: 'Трасса №4 · пн–чт', open: '11:00', close: '19:45' },
        ],
        status: 'ok',
        slopesOpen: true,
      },
    ]
    const next = enrichHoursFromImportant(prev, important, {
      nowMs: Date.parse('2026-12-16T10:00:00+03:00'),
    })
    const h = next.find((x) => x.resortId === 'krasnoe-ozero')
    assert.ok(h?.cardPeriods?.length >= 4)
    assert.equal(h.newsSummary, undefined)
    assert.equal(h.newsPeriods, undefined)
  })
})

describe('news-hours wiring', () => {
  it('hourly important scrape writes hours.json and workflow commits it', () => {
    const importantSrc = readFileSync(join(root, 'scripts/scrape-important.mjs'), 'utf8')
    assert.match(importantSrc, /enrichHoursFromImportant/)
    assert.match(importantSrc, /hours\.json/)

    const dailySrc = readFileSync(join(root, 'scripts/scrape.mjs'), 'utf8')
    assert.match(dailySrc, /enrichHoursFromImportant/)

    const wf = readFileSync(join(root, '.github/workflows/important-refresh.yml'), 'utf8')
    assert.match(wf, /hours\.json/)

    const cardSrc = readFileSync(join(root, 'src/components/ResortCard.tsx'), 'utf8')
    // Home cards never show «из новости»; news hours use highlighted extra line.
    assert.doesNotMatch(cardSrc, /resort-card__hours-note/)
    assert.doesNotMatch(cardSrc, /h\?\.hoursNote|hours\.hoursNote/)
    assert.match(cardSrc, /cardNewsHoursOverlayText/)
    assert.match(cardSrc, /resort-card__hours-extra/)
    const pageSrc = readFileSync(join(root, 'src/pages/ResortPage.tsx'), 'utf8')
    assert.doesNotMatch(pageSrc, /hours\?\.hoursNote/)
    assert.match(pageSrc, /detail-hours-extra/)
    assert.match(pageSrc, /cardNewsHoursOverlayText/)
  })

  it('no active resort has news wiping primary (hoursNote / TG-only periods)', () => {
    const hours = JSON.parse(readFileSync(join(root, 'public/data/hours.json'), 'utf8'))
    const resorts = JSON.parse(readFileSync(join(root, 'public/data/resorts.json'), 'utf8'))
    const active = new Set(resorts.filter((r) => r.status === 'active').map((r) => r.id))
    for (const h of hours) {
      if (!active.has(h.resortId)) continue
      assert.equal(h.hoursNote, undefined, h.resortId)
      assert.equal(isLegacyNewsWipedSnapshot(h), false, h.resortId)
      // News overlay never lives in primary periods.
      if (h.newsPeriods?.length) {
        assert.ok(
          Array.isArray(h.periods),
          `${h.resortId}: primary periods array required when news overlay present`,
        )
      }
    }
    const okhta = hours.find((h) => h.resortId === 'okhta-park')
    const kras = hours.find((h) => h.resortId === 'krasnoe-ozero')
    // Okhta: primary site schedule must stay. Live TG/VK often has no temporary
    // hours overlay (last one-day «28.11: 9:00–22:30» correctly expired) — do not
    // require newsPeriods when the channel has no applicable schedule post.
    assert.ok(okhta)
    assert.ok(okhta.periods?.length >= 2)
    assert.match(okhta.sourceUrl || '', /ohtapark\.ru/i)
    if (okhta.newsPeriods?.length) {
      assert.ok(Array.isArray(okhta.periods))
      assert.ok(okhta.newsSummary)
    }
    // Krasnoe: primary stays the grafik CSV; TG day-schedules expire and often
    // leave no live news overlay (same as Okhta) — do not require newsPeriods.
    assert.ok(kras)
    assert.match(kras.sourceUrl || '', /krasnoeozero\.ru/i)
    assert.ok(kras.cardPeriods?.length >= 4, 'weekly grafik → cardPeriods')
    assert.match(kras.summary || '', /пн|11:00/)
    if (kras.newsPeriods?.length) {
      assert.ok(Array.isArray(kras.periods))
      assert.ok(kras.newsSummary)
    }
  })
})
