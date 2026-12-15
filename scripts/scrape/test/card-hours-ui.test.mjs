/**
 * Card hours display: no slope status badge duplicates; unified schedule lines.
 * Formatting helpers live in scripts/scrape/lib/card-hours-format.mjs
 * (keep in sync with src/lib/data.ts).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  aggregateFacilityHoursForCard,
  formatCardHoursFromPeriods,
  formatFacilityHoursCards,
  facilityHoursPillLabel,
  formatHoursTablePeriods,
  groupHoursPeriods,
  groupPeriodsByIdenticalHours,
  hoursTableLabelColumn,
  isNamedFacilityHoursSchedule,
  isNamedFacilityPeriod,
  reformatCardHoursSummaryText,
  stripWeekdayAbbrDots,
  hoursLeadText,
  isNewsHoursRedundantWithPrimary,
  cardNewsHoursOverlayText,
  stripPeriodScheduleFromLead,
  trimFacilityHoursLead,
} from '../lib/card-hours-format.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const CY = '[а-яёa-z]*'

function stripSlopeStatusFromCardHours(text) {
  let t = text.trim()
  if (!t) return ''
  t = t.replace(
    new RegExp(
      `^(?:на\\s+\\d{1,2}\\.\\d{1,2}(?:\\.\\d{2,4})?\\s*:\\s*)?(?:горнолыжн${CY}\\s+)?(?:склон(?:ы|ов|а)?|трасс${CY})(?:\\s*\\/\\s*подъ[её]мник${CY})?\\s+(?:открыт${CY}|закрыт${CY})(?:\\s+на\\s+летн${CY}\\s+период)?(?:\\s+до\\s+сезон${CY})?[.!?]?\\s*`,
      'gi',
    ),
    '',
  )
  t = t.replace(new RegExp(`^(?:снежн${CY}\\s+)?сезон\\s+закрыт\\.?\\s*`, 'gi'), '')
  t = t.replace(new RegExp(`^закрыт(?:ы|а|о)?\\s+до\\s+сезон${CY}[.!?]?\\s*`, 'gi'), '')
  t = t.replace(
    new RegExp(`\\s*[.]\\s*(?:снежн${CY}\\s+)?сезон\\s+закрыт(?:\\s*[—–-].*)?$`, 'gi'),
    '',
  )
  t = t.replace(
    new RegExp(
      `\\s*[.]\\s*(?:горнолыжн${CY}\\s+)?склон${CY}\\s+(?:открыт${CY}|закрыт${CY})(?:\\s+на\\s+летн${CY}\\s+период)?(?:\\s+до\\s+сезон${CY})?.*$`,
      'gi',
    ),
    '',
  )
  t = t.replace(
    new RegExp(`\\s*[—–-]\\s*(?:снежн${CY}\\s+)?сезон\\s+закрыт(?:\\s*[—–-].*)?$`, 'gi'),
    '',
  )
  t = t.replace(/^\s*ближайший\s+график\s*\([^)]*\)\s*:\s*/i, '')
  t = t.replace(new RegExp(`закрыт(?:ы|а|о)?\\s+до\\s+сезон${CY}`, 'gi'), '')
  return t
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/^[,;.\s]+|[,;.\s]+$/g, '')
    .trim()
}

function hasRealCardHoursTimes(text) {
  if (/\d{1,2}:\d{2}/.test(text)) return true
  if (
    /\b([01]?\d|2[0-3])\.[0-5]\d\s*[-−—–]\s*([01]?\d|2[0-3])\.[0-5]\d(?!\s*:)/.test(text)
  ) {
    return true
  }
  return false
}

function isBlankHoursScheduleLabel(text) {
  const t = text.trim()
  if (!t) return true
  if (hasRealCardHoursTimes(t)) return false
  if (/^(?:график\s+)?на\s+\d{1,2}\.\d{1,2}(?:\.\d{2,4})?\.?$/i.test(t)) return true
  if (/^график\s+на\s+\d{1,2}\.\d{1,2}(?:\.\d{2,4})?\s*:/i.test(t)) return true
  return false
}

function isPureSlopeStatusHours(text) {
  const t = text.trim()
  if (!t) return true
  if (hasRealCardHoursTimes(t)) return false
  return new RegExp(
    `сезон\\s+закрыт|склон${CY}\\s+(?:открыт|закрыт)|закрыт${CY}\\s+до\\s+сезон|горнолыжн${CY}\\s+склон`,
    'i',
  ).test(t)
}

function normalizeCardHoursSummary(text) {
  let t = stripSlopeStatusFromCardHours(text)
  if (!t || isPureSlopeStatusHours(t) || isBlankHoursScheduleLabel(t)) return ''
  t = t
    .replace(/\n+/g, ';')
    .replace(/\s*[;|]\s*/g, '; ')
    .replace(
      /\b([01]?\d|2[0-3])\.([0-5]\d)\s*[-−—–]\s*([01]?\d|2[0-3])\.([0-5]\d)(?!\s*:)/g,
      '$1:$2–$3:$4',
    )
    .replace(/(\d{1,2}:\d{2})\s*[-−—]\s*(\d{1,2}:\d{2})/g, '$1–$2')
    .replace(
      /(^|;\s*)([^;:]+?)\s+(\d{1,2}:\d{2}\s*–\s*\d{1,2}:\d{2})/g,
      '$1$2: $3',
    )
    .replace(/\s+/g, ' ')
    .replace(/^[,;.\s]+|[,;.\s]+$/g, '')
    .replace(/…\s*$/g, '')
    .trim()
  if (!t || isBlankHoursScheduleLabel(t)) return ''
  return reformatCardHoursSummaryText(t)
}

function cardHoursText(hours) {
  if (!hours) return 'нет данных'
  const cardLinePeriods = hours.cardPeriods?.length ? hours.cardPeriods : hours.periods
  const aggregated = aggregateFacilityHoursForCard(cardLinePeriods)
  if (aggregated) return aggregated
  const fromPeriods = formatCardHoursFromPeriods(cardLinePeriods)
  if (fromPeriods) return fromPeriods
  const raw = (hours.summary || '').trim()
  if (!raw) return 'нет данных'
  return normalizeCardHoursSummary(raw) || 'нет данных'
}

/** Krasnoe-like named lift periods (trailing date notes). */
const KRASNOE_SAME_HOURS = [
  { days: 'Кресельный подъемник №1 (03.12.2026)', open: '11:00', close: '17:45' },
  { days: 'Ленточный подъемник № 6 (03.12.2026)', open: '11:00', close: '17:45' },
]

const KRASNOE_DIFF_HOURS = [
  { days: 'Кресельный подъемник №1 (03.12.2026)', open: '10:00', close: '18:00' },
  { days: 'Ленточный подъемник № 6 (03.12.2026)', open: '11:00', close: '17:00' },
]

const STATUS_LEAK =
  /склон[а-яё]*\s+(открыт|закрыт)|сезон\s+закрыт|закрыт[а-яё]*\s+до\s+сезон|горнолыжн[а-яё]*\s+склон/i

describe('card hours UI helpers', () => {
  it('strips slope status duplicates and keeps schedule', () => {
    assert.equal(
      normalizeCardHoursSummary(
        'Горнолыжные склоны закрыты на летний период. Ближайший график (прочее): Понедельник: закрыто; Вторник: закрыто; Среда: 12:00–22:00',
      ),
      'пн–вт: выходной\nср: 12:00–22:00',
    )
    assert.equal(
      normalizeCardHoursSummary('Сезон закрыт. пн: выходной; вт–пт: 11:00–22:00'),
      'пн: выходной\nвт–пт: 11:00–22:00',
    )
    assert.equal(
      normalizeCardHoursSummary('На 25.11.2026: склоны/подъёмники закрыты до сезона'),
      '',
    )
    assert.equal(
      normalizeCardHoursSummary('по сеансам: 12:00–19:00. Снежный сезон закрыт'),
      'по сеансам: 12:00–19:00',
    )
    assert.equal(
      normalizeCardHoursSummary('будни 12:00–18:00; выходные 10:00–18:00'),
      'пн–пт: 12:00–18:00\nсб–вс: 10:00–18:00',
    )
    assert.equal(
      normalizeCardHoursSummary(
        'Подъемник кресельный №10: закрыт\nПодъемник с крыши гостиницы: закрыт\nКресельный подъемник №1: закрыт\nЛенточный подъемник № 6: закрыт',
      ),
      'Подъемник кресельный №10: закрыт\nПодъемник с крыши гостиницы: закрыт\nКресельный подъемник №1: закрыт\nЛенточный подъемник № 6: закрыт',
    )
  })

  it('date-only schedule labels become нет данных on cards', () => {
    assert.equal(normalizeCardHoursSummary('График на 25.11.2026'), '')
    assert.equal(normalizeCardHoursSummary('На 25.11.2026'), '')
    assert.equal(
      normalizeCardHoursSummary('График на 25.11.2026: данные по склонам не найдены'),
      '',
    )
    assert.equal(
      cardHoursText({
        resortId: 'krasnoe-ozero',
        summary: 'График на 25.11.2026',
        periods: [],
      }),
      'нет данных',
    )
    assert.equal(
      cardHoursText({
        resortId: 'krasnoe-ozero',
        summary: 'Нет данных о режиме склонов',
        periods: [],
      }),
      'Нет данных о режиме склонов',
    )
    // Real times after a date label must stay.
    assert.equal(
      normalizeCardHoursSummary('График на 25.11.2026: 10:00–18:00'),
      'График на 25.11.2026: 10:00–18:00',
    )
  })

  it('keeps date-range headers intact and still converts dotted clocks', () => {
    assert.equal(
      normalizeCardHoursSummary('30.11–06.12: 11:00–17:45'),
      '30.11–06.12: 11:00–17:45',
    )
    assert.equal(
      normalizeCardHoursSummary('01.12–03.12: 11:00–17:45'),
      '01.12–03.12: 11:00–17:45',
    )
    assert.equal(normalizeCardHoursSummary('График работы: 12.12 - 19.45'), 'График работы: 12:12–19:45')
    assert.equal(normalizeCardHoursSummary('График работы: 11.00 - 21.45'), 'График работы: 11:00–21:45')
  })

  it('formats cards: abbr, Mon-first, consecutive grouping (detail table keeps perDay)', () => {
    assert.equal(
      formatCardHoursFromPeriods([
        { days: 'пн', open: '11:00', close: '22:00' },
        { days: 'вт', open: '11:00', close: '22:00' },
        { days: 'ср', open: '11:00', close: '22:00' },
      ]),
      'пн–ср: 11:00–22:00',
    )
    assert.equal(
      formatCardHoursFromPeriods([
        { days: 'ср., чт., пт.', open: '15:00', close: '21:00' },
        { days: 'сб., вс.', open: '10:00', close: '21:00' },
        { days: 'пн., вт.', open: '', close: '' },
      ]),
      'пн–вт: выходной\nср–пт: 15:00–21:00\nсб–вс: 10:00–21:00',
    )
    const zoldolRaw = [
      { days: 'Понедельник', open: '', close: '' },
      { days: 'Вторник', open: '', close: '' },
      { days: 'Среда', open: '12:00', close: '22:00' },
      { days: 'Четверг', open: '12:00', close: '22:00' },
      { days: 'Пятница', open: '12:00', close: '23:00' },
      { days: 'Суббота', open: '11:00', close: '23:00' },
    ]
    assert.equal(
      formatCardHoursFromPeriods(zoldolRaw),
      'пн–вт: выходной\nср–чт: 12:00–22:00\nпт: 12:00–23:00\nсб: 11:00–23:00',
    )
    assert.deepEqual(groupHoursPeriods(zoldolRaw), [
      { days: 'пн–вт', open: '', close: '' },
      { days: 'ср–чт', open: '12:00', close: '22:00' },
      { days: 'пт', open: '12:00', close: '23:00' },
      { days: 'сб', open: '11:00', close: '23:00' },
    ])
    assert.deepEqual(groupHoursPeriods(zoldolRaw, { perDay: true }), [
      { days: 'пн', open: '', close: '' },
      { days: 'вт', open: '', close: '' },
      { days: 'ср', open: '12:00', close: '22:00' },
      { days: 'чт', open: '12:00', close: '22:00' },
      { days: 'пт', open: '12:00', close: '23:00' },
      { days: 'сб', open: '11:00', close: '23:00' },
      { days: 'вс', open: '', close: '' },
    ])
    assert.equal(
      formatCardHoursFromPeriods([
        { days: 'будни', open: '12:00', close: '18:00' },
        { days: 'выходные', open: '10:00', close: '18:00' },
      ]),
      'пн–пт: 12:00–18:00\nсб–вс: 10:00–18:00',
    )
    assert.equal(
      formatCardHoursFromPeriods([
        { days: 'пн–пт', open: '11:00', close: '22:30' },
        { days: 'сб–вс', open: '9:00', close: '22:30' },
      ]),
      'пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30',
    )
    assert.equal(
      formatCardHoursFromPeriods([{ days: 'ежедневно', open: '10:00', close: '18:00' }]),
      'ежедневно: 10:00–18:00',
    )
    const okhtaLike = [
      { days: 'Понедельник', open: '11:00', close: '22:00' },
      { days: 'Вторник', open: '11:00', close: '22:00' },
      { days: 'Среда', open: '11:00', close: '22:00' },
      { days: 'Четверг', open: '11:00', close: '22:00' },
      { days: 'Пятница', open: '11:00', close: '22:00' },
      { days: 'Суббота', open: '10:00', close: '22:00' },
      { days: 'Воскресенье', open: '10:00', close: '22:00' },
    ]
    assert.equal(
      formatCardHoursFromPeriods(okhtaLike),
      'пн–пт: 11:00–22:00\nсб–вс: 10:00–22:00',
    )
    assert.equal(formatHoursTablePeriods(okhtaLike)?.length, 7)
  })

  it('committed Zolotaya hours are abbr+merged and match card summary', () => {
    const hours = JSON.parse(readFileSync(join(root, 'public/data/hours.json'), 'utf8'))
    const z = hours.find((h) => h.resortId === 'zolotaya-dolina')
    assert.ok(z)
    assert.deepEqual(
      z.periods.map((p) => p.days),
      ['пн–чт', 'пт', 'сб', 'вс'],
    )
    assert.doesNotMatch(z.periods.map((p) => p.days).join(' '), /Понедельник|Вторник|Среда/i)
    assert.equal(formatCardHoursFromPeriods(z.periods), z.summary)
  })

  it('strips weekday abbr dots and keeps commas (Puhtolova)', () => {
    assert.equal(stripWeekdayAbbrDots('пн., вт.'), 'пн, вт')
    assert.equal(stripWeekdayAbbrDots('ср., чт., пт.'), 'ср, чт, пт')
    assert.equal(stripWeekdayAbbrDots('сб., вс.'), 'сб, вс')
    assert.equal(stripWeekdayAbbrDots('пн–вт'), 'пн–вт')
    const hours = JSON.parse(readFileSync(join(root, 'public/data/hours.json'), 'utf8'))
    const p = hours.find((h) => h.resortId === 'puhtolova-gora')
    assert.ok(p)
    assert.deepEqual(
      p.periods.map((row) => row.days),
      ['Среда, Четверг', 'Пятница', 'Суббота'],
    )
    assert.doesNotMatch(p.periods.map((row) => row.days).join(' '), /\bпн\.|\bвт\.|\bср\./)
    assert.equal(formatCardHoursFromPeriods(p.periods), p.summary)
  })

  it('committed Игора / Красное have merged cardPeriods from weekly scrape (#203 #207)', () => {
    const hours = JSON.parse(readFileSync(join(root, 'public/data/hours.json'), 'utf8'))
    const igora = hours.find((h) => h.resortId === 'igora')
    const kras = hours.find((h) => h.resortId === 'krasnoe-ozero')
    assert.ok(igora?.cardPeriods?.length >= 3, 'igora cardPeriods')
    assert.ok(kras?.cardPeriods?.length >= 4, 'krasnoe cardPeriods')
    assert.doesNotMatch(
      kras.periods.map((p) => p.days).join('\n'),
      /\d{1,2}\.\d{1,2}\.\d{4}/,
      'krasnoe periods must not use single-day date headers',
    )
    assert.match(cardHoursText(igora), /пн.*11:00–22:00/)
    assert.match(cardHoursText(igora), /сб.*10:00–23:00/)
    assert.match(cardHoursText(kras), /пн.*11:00–19:45/)
    assert.match(cardHoursText(kras), /пт.*11:00–20:45/)
  })

  it('active committed hours have no status-leak on the card line', () => {
    const hours = JSON.parse(readFileSync(join(root, 'public/data/hours.json'), 'utf8'))
    const resorts = JSON.parse(readFileSync(join(root, 'public/data/resorts.json'), 'utf8'))
    const active = new Set(resorts.filter((r) => r.status === 'active').map((r) => r.id))
    for (const h of hours) {
      if (!active.has(h.resortId)) continue
      const line = cardHoursText(h)
      assert.doesNotMatch(line, STATUS_LEAK, h.resortId)
      assert.ok(line.length > 0, h.resortId)
      // Never a bare date-only «График на …» with empty schedule.
      assert.doesNotMatch(line, /^(?:график\s+)?на\s+\d{1,2}\.\d{1,2}/i, h.resortId)
      // Card hours never use `;` — multi-segment schedules are newline-separated.
      assert.doesNotMatch(line, /;/, h.resortId)
      if (line.includes('\n')) {
        assert.doesNotMatch(line, /;\n|; [^\n]/, h.resortId)
      }
    }
  })

  it('aggregates named-facility periods to min–max on the card (no lift names)', () => {
    assert.equal(isNamedFacilityPeriod('Кресельный подъемник №1 (03.12.2026)'), true)
    assert.equal(isNamedFacilityHoursSchedule(KRASNOE_SAME_HOURS), true)
    assert.equal(aggregateFacilityHoursForCard(KRASNOE_SAME_HOURS), '11:00–17:45')
    assert.equal(cardHoursText({ periods: KRASNOE_SAME_HOURS, summary: '' }), '11:00–17:45')
    assert.doesNotMatch(
      cardHoursText({ periods: KRASNOE_SAME_HOURS, summary: '' }),
      /подъемник|подъёмник/i,
    )
  })

  it('aggregates different facility open/close to min open–max close', () => {
    assert.equal(aggregateFacilityHoursForCard(KRASNOE_DIFF_HOURS), '10:00–18:00')
    assert.equal(cardHoursText({ periods: KRASNOE_DIFF_HOURS, summary: '' }), '10:00–18:00')
  })

  it('cardHoursText uses cardPeriods (merged slopes), not lift aggregate', () => {
    const igoraCard = {
      cardPeriods: [
        { days: 'пн–пт', open: '11:00', close: '22:00' },
        { days: 'сб', open: '10:00', close: '23:00' },
        { days: 'вс', open: '10:00', close: '21:00' },
      ],
      periods: [{ days: 'Склон №1 · пн–пт', open: '11:00', close: '22:00' }],
      summary: '',
    }
    const line = cardHoursText(igoraCard)
    assert.match(line, /пн–пт: 11:00–22:00/)
    assert.match(line, /сб: 10:00–23:00/)
    assert.match(line, /вс: 10:00–21:00/)

    const krasnoeCard = {
      cardPeriods: [
        { days: 'пн–чт', open: '11:00', close: '19:45' },
        { days: 'пт', open: '11:00', close: '20:45' },
        { days: 'сб', open: '11:00', close: '20:00' },
        { days: 'вс', open: '11:00', close: '19:00' },
      ],
      periods: [
        { days: 'Ленточный подъемник №6 (15.12.2026)', open: '11:00', close: '19:45' },
      ],
      summary: '',
    }
    const kLine = cardHoursText(krasnoeCard)
    assert.match(kLine, /пн–чт: 11:00–19:45/)
    assert.match(kLine, /пт: 11:00–20:45/)
    assert.doesNotMatch(kLine, /^11:00–/m)
  })

  it('weekday periods stay formatted as before (no facility aggregate)', () => {
    const weekdays = [
      { days: 'пн–пт', open: '11:00', close: '22:30' },
      { days: 'сб–вс', open: '9:00', close: '22:30' },
    ]
    assert.equal(isNamedFacilityHoursSchedule(weekdays), false)
    assert.equal(aggregateFacilityHoursForCard(weekdays), null)
    assert.equal(
      cardHoursText({ periods: weekdays, summary: '' }),
      'пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30',
    )
  })

  it('groups Igora facility × day bands into card rows with pills', () => {
    const periods = [
      { days: 'Склон №1 · пн–пт', open: '11:00', close: '22:00' },
      { days: 'Склон №4 · пн–пт', open: '11:00', close: '22:00' },
      { days: 'Склон №4 · сб', open: '10:00', close: '23:00' },
      { days: 'Склон №4 · вс', open: '10:00', close: '21:00' },
      { days: 'Инструкторский склон · пн–пт', open: '11:00', close: '22:00' },
      { days: 'Инструкторский склон · сб', open: '10:00', close: '23:00' },
      { days: 'Инструкторский склон · вс', open: '10:00', close: '21:00' },
    ]
    const cards = formatFacilityHoursCards(periods)
    assert.ok(cards)
    assert.equal(cards.length, 3)
    assert.equal(cards[0].name, 'Склон №1')
    assert.equal(cards[0].slots.length, 1)
    assert.equal(cards[1].name, 'Склон №4')
    assert.equal(cards[1].slots.length, 3)
    assert.equal(
      facilityHoursPillLabel('пн–пт', '11:00', '22:00'),
      'Пн–Пт 11:00–22:00',
    )
    assert.equal(formatFacilityHoursCards([{ days: 'пн–пт', open: '11:00', close: '22:00' }]), null)
  })

  it('groups identical facility hours into one table row (dates stripped)', () => {
    assert.deepEqual(groupPeriodsByIdenticalHours(KRASNOE_SAME_HOURS), [
      {
        days: 'Кресельный подъемник №1, Ленточный подъемник № 6',
        open: '11:00',
        close: '17:45',
      },
    ])
    assert.deepEqual(formatHoursTablePeriods(KRASNOE_SAME_HOURS), [
      {
        days: 'Кресельный подъемник №1, Ленточный подъемник № 6',
        open: '11:00',
        close: '17:45',
      },
    ])
    assert.deepEqual(groupPeriodsByIdenticalHours(KRASNOE_DIFF_HOURS), [
      { days: 'Кресельный подъемник №1', open: '10:00', close: '18:00' },
      { days: 'Ленточный подъемник № 6', open: '11:00', close: '17:00' },
    ])
    assert.equal(hoursTableLabelColumn(KRASNOE_SAME_HOURS), 'Подъёмники / склоны')
    assert.equal(hoursTableLabelColumn([{ days: 'пн–пт', open: '11:00', close: '22:00' }]), 'Дни')
  })

  it('facility detail lead keeps only closed lines (no open-lift laundry list)', () => {
    const summary = [
      'Подъемник кресельный №10: закрыт',
      'Подъемник с крыши гостиницы: закрыт',
      'Кресельный подъемник №1: 11:00–17:45',
      'Ленточный подъемник № 6: 11:00–17:45',
    ].join('\n')
    assert.equal(
      trimFacilityHoursLead(summary, KRASNOE_SAME_HOURS),
      'Подъемник кресельный №10: закрыт\nПодъемник с крыши гостиницы: закрыт',
    )
    assert.equal(
      trimFacilityHoursLead(
        'Кресельный подъемник №1: 11:00–17:45\nЛенточный подъемник № 6: 11:00–17:45',
        KRASNOE_SAME_HOURS,
      ),
      null,
    )
    // Weekday summaries are left alone.
    assert.equal(
      trimFacilityHoursLead('пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30', [
        { days: 'пн–пт', open: '11:00', close: '22:30' },
        { days: 'сб–вс', open: '9:00', close: '22:30' },
      ]),
      'пн–пт: 11:00–22:30\nсб–вс: 9:00–22:30',
    )
  })

  it('detail lead drops session windows already shown in the table (Крестовский)', () => {
    const periods = [
      { days: 'ежедневно', open: '10:00', close: '13:00' },
      { days: 'ежедневно', open: '14:00', close: '17:00' },
      { days: 'ежедневно', open: '18:00', close: '21:00' },
    ]
    const mixed =
      'Сезон: 9 февраля — 25 марта · сейчас закрыто. ежедневно: 10:00–13:00, 14:00–17:00, 18:00–21:00'
    assert.equal(
      stripPeriodScheduleFromLead(mixed, periods),
      'Сезон: 9 февраля — 25 марта · сейчас закрыто',
    )
    assert.equal(hoursLeadText(mixed, periods), 'Сезон: 9 февраля — 25 марта · сейчас закрыто')
    assert.equal(
      hoursLeadText('ежедневно: 10:00–13:00, 14:00–17:00, 18:00–21:00', periods),
      null,
    )
    // Unique note without table times stays.
    assert.equal(
      hoursLeadText('Сезон: 9 февраля — 25 марта · сейчас закрыто', periods),
      'Сезон: 9 февраля — 25 марта · сейчас закрыто',
    )
  })

  it('ежедневно and date-range periods are not treated as facilities', () => {
    assert.equal(isNamedFacilityPeriod('ежедневно'), false)
    assert.equal(isNamedFacilityPeriod('30.11–06.12'), false)
    assert.equal(isNamedFacilityPeriod('01.12–03.12'), false)
    assert.equal(isNamedFacilityPeriod('25.11.2026'), false)
    assert.equal(
      isNamedFacilityHoursSchedule([{ days: 'ежедневно', open: '10:00', close: '18:00' }]),
      false,
    )
    assert.equal(
      isNamedFacilityHoursSchedule([{ days: '30.11–06.12', open: '11:00', close: '17:45' }]),
      false,
    )
    assert.equal(
      aggregateFacilityHoursForCard([{ days: '30.11–06.12', open: '11:00', close: '17:45' }]),
      null,
    )
    assert.equal(groupPeriodsByIdenticalHours([{ days: 'ежедневно', open: '10:00', close: '18:00' }]), null)
    assert.equal(hoursTableLabelColumn([{ days: 'ежедневно', open: '10:00', close: '18:00' }]), 'Дни')
  })

  it('isNewsHoursRedundantWithPrimary hides overlay when news matches site schedule', () => {
  const tuutari = {
    periods: [
      { days: 'будни', open: '12:00', close: '21:00' },
      { days: 'выходные', open: '10:00', close: '21:00' },
    ],
    newsPeriods: [{ days: 'пн–пт', open: '12:00', close: '21:00' }],
    newsSummary: 'пн–пт: 12:00–21:00',
  }
  assert.equal(isNewsHoursRedundantWithPrimary(tuutari), true)

  const igora = {
    cardPeriods: [
      { days: 'пн–пт', open: '11:00', close: '22:00' },
      { days: 'сб', open: '10:00', close: '23:00' },
      { days: 'вс', open: '10:00', close: '21:00' },
    ],
    periods: [{ days: 'Склон №4 · Пн–Пт', open: '11:00', close: '22:00' }],
    newsPeriods: [{ days: '14.12–20.12', open: '11:00', close: '22:00' }],
    newsSummary: '14.12–20.12: 11:00–22:00',
  }
  assert.equal(isNewsHoursRedundantWithPrimary(igora), true)

  const krasnoe = {
    cardPeriods: [
      { days: 'пн–чт', open: '11:00', close: '19:45' },
      { days: 'пт', open: '11:00', close: '20:45' },
      { days: 'сб', open: '11:00', close: '20:00' },
      { days: 'вс', open: '11:00', close: '19:00' },
    ],
    periods: [
      { days: 'Трасса №4 · пн–чт', open: '11:00', close: '19:45' },
      { days: 'Трасса №4 · пт', open: '11:00', close: '20:45' },
    ],
    newsPeriods: [{ days: '15.12', open: '11:00', close: '19:45' }],
    newsSummary: '15.12: 11:00–19:45',
    scrapedAt: '2026-12-15T10:00:00Z',
  }
  assert.equal(isNewsHoursRedundantWithPrimary(krasnoe), true)

  const freshNews = {
    periods: [
      { days: 'пн–пт', open: '11:00', close: '22:00' },
      { days: 'сб–вс', open: '9:00', close: '22:30' },
    ],
    newsPeriods: [{ days: '28.11', open: '9:00', close: '22:30' }],
    newsSummary: '28.11: 9:00–22:30',
  }
  assert.equal(isNewsHoursRedundantWithPrimary(freshNews), false)
})

  it('cardNewsHoursOverlayText hides past TG day and duplicate of weekly grafik', () => {
    const krasnoe = {
      cardPeriods: [
        { days: 'пн–чт', open: '11:00', close: '19:45' },
        { days: 'пт', open: '11:00', close: '20:45' },
      ],
      periods: [{ days: 'Трасса №4 · пн–чт', open: '11:00', close: '19:45' }],
      newsPeriods: [{ days: '15.12', open: '11:00', close: '19:45' }],
      newsSummary: '15.12: 11:00–19:45',
      scrapedAt: '2026-12-15T10:00:00Z',
    }
    const dec16 = Date.parse('2026-12-16T10:00:00+03:00')
    assert.equal(cardNewsHoursOverlayText(krasnoe, dec16), null)
    const dec15 = Date.parse('2026-12-15T18:00:00+03:00')
    assert.equal(cardNewsHoursOverlayText(krasnoe, dec15), null)
  })

  it('ResortCard wires cardHoursText + resort-card__hours + pre-line', () => {
    const cardSrc = readFileSync(join(root, 'src/components/ResortCard.tsx'), 'utf8')
    const pageSrc = readFileSync(join(root, 'src/pages/ResortPage.tsx'), 'utf8')
    const dataSrc = readFileSync(join(root, 'src/lib/data.ts'), 'utf8')
    const cssSrc = readFileSync(join(root, 'src/index.css'), 'utf8')
    assert.match(cardSrc, /cardHoursText/)
    assert.match(cardSrc, /cardNewsHoursOverlayText/)
    assert.doesNotMatch(cardSrc, /<dt>Часы<\/dt>/)
    assert.match(cardSrc, /resort-card__hours/)
    assert.match(cardSrc, /resort-card__hours-extra/)
    // News hours live in the same <dd> as primary (shared text-flow left edge).
    assert.match(cardSrc, /span className=\"resort-card__hours-extra\"/)
    // «из новости» label is never shown — news hours are a highlighted extra line.
    assert.doesNotMatch(cardSrc, /resort-card__hours-note/)
    assert.doesNotMatch(cardSrc, /h\?\.hoursNote|hours\.hoursNote/)
    assert.match(pageSrc, /cardNewsHoursOverlayText/)
    assert.match(pageSrc, /detail-lead resort-card__hours/)
    assert.match(pageSrc, /detail-hours-extra/)
    assert.doesNotMatch(pageSrc, /hours\?\.hoursNote|hours\.hoursNote/)
    assert.match(pageSrc, /formatHoursTablePeriods/)
    assert.match(pageSrc, /formatFacilityHoursCards/)
    assert.match(pageSrc, /FacilityHoursCards/)
    assert.match(pageSrc, /hoursPeriodDisplayValue/)
    assert.match(pageSrc, /hoursTableLabelColumn/)
    assert.match(cssSrc, /\.resort-card__hours-extra/)
    // Zero padding on the highlight span (same glyph left edge as primary).
    assert.match(cssSrc, /\.resort-card__hours-extra[\s\S]*padding:\s*0;/)
    assert.match(cssSrc, /detail-hours-extra/)
    assert.match(dataSrc, /stripSlopeStatusFromCardHours/)
    assert.match(dataSrc, /formatCardHoursFromPeriods/)
    assert.match(dataSrc, /cardNewsHoursText/)
    assert.match(dataSrc, /cardNewsHoursOverlayText/)
    assert.match(dataSrc, /isNewsHoursRedundantWithPrimary/)
    assert.match(dataSrc, /stripWeekdayAbbrDots/)
    assert.match(dataSrc, /formatHoursTablePeriods/)
    assert.match(dataSrc, /formatFacilityHoursCards/)
    assert.match(dataSrc, /groupHoursPeriods/)
    assert.match(dataSrc, /formatDayIndices/)
    assert.match(dataSrc, /aggregateFacilityHoursForCard/)
    assert.match(dataSrc, /groupPeriodsByIdenticalHours/)
    assert.match(dataSrc, /hoursTableLabelColumn/)
    assert.match(dataSrc, /isNamedFacilityHoursSchedule/)
    // cardHoursText prefers facility aggregate before formatCardHoursFromPeriods.
    assert.match(
      dataSrc,
      /aggregateFacilityHoursForCard[\s\S]*formatCardHoursFromPeriods/,
    )
    // formatHoursTablePeriods groups facility schedules.
    assert.match(dataSrc, /formatHoursTablePeriods[\s\S]*groupPeriodsByIdenticalHours/)
    assert.match(cssSrc, /\.resort-card__hours[\s\S]*white-space:\s*pre-line/)
    assert.match(cssSrc, /\.facility-hours-cards__pill/)
  })
})
