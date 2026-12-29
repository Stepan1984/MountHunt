/**
 * Пометки актуальности к расписаниям, которые нельзя выдавать за текущие.
 * Клиент показывает scheduleContext в карточке и на странице курорта.
 */
export const SCHEDULE_CONTEXT_BY_RESORT = Object.freeze({
  'progression-spot': 'Актуальность графика не подтверждена',
  'jib-palace': 'Летний график завершившегося сезона',
  krestovsky: 'Сезон: 9 февраля — 25 марта 2026',
})

const KNOWN_STATIC_SCHEDULES = Object.freeze({
  'progression-spot': Object.freeze({
    sourceUrl: 'https://taplink.cc/progression_spot',
    summary: 'пн–вт: выходной\nср–вс: 10:45–20:45',
    periods: Object.freeze([
      Object.freeze({ days: 'пн–вт', open: '', close: '' }),
      Object.freeze({ days: 'ср–вс', open: '10:45', close: '20:45' }),
    ]),
  }),
  'jib-palace': Object.freeze({
    sourceUrl: 'https://t.me/jibpalas',
    summary: 'пн: техдень\nвт–вс: 11:00–19:00',
    periods: Object.freeze([
      Object.freeze({ days: 'пн', open: '', close: 'техдень' }),
      Object.freeze({ days: 'вт–вс', open: '11:00', close: '19:00' }),
    ]),
  }),
})

const KRESTOVSKY_OLD_WINDOW_SUMMARY = 'Сезон: 9 февраля — 25 марта'

function samePeriods(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  return a.every(
    (p, i) =>
      p &&
      b[i] &&
      p.days === b[i].days &&
      p.open === b[i].open &&
      p.close === b[i].close,
  )
}

function isKnownStaticSchedule(row, id) {
  const known = KNOWN_STATIC_SCHEDULES[id]
  if (!known) return false
  const sourceOk =
    typeof row.sourceUrl === 'string' && row.sourceUrl.trim() === known.sourceUrl
  const summaryOk =
    typeof row.summary === 'string' && row.summary.trim() === known.summary
  return (sourceOk && summaryOk) || samePeriods(row.periods, known.periods)
}

function isKnownClosedKrestovsky(row) {
  if (row.slopesOpen !== false) return false
  const summary = typeof row.summary === 'string' ? row.summary.trim() : ''
  return (
    summary === KRESTOVSKY_OLD_WINDOW_SUMMARY ||
    summary === `${KRESTOVSKY_OLD_WINDOW_SUMMARY} · сейчас закрыто`
  )
}

/**
 * Проставляет scheduleContext только к узнаваемым старым/статичным расписаниям.
 * Уже заданную пометку (например, из scrape с распознанным годом) не меняет.
 * @param {object[]} hoursList
 */
export function withScheduleContext(hoursList) {
  return (Array.isArray(hoursList) ? hoursList : []).map((row) => {
    if (!row || typeof row !== 'object') return row
    const own =
      typeof row.scheduleContext === 'string' ? row.scheduleContext.trim() : ''
    if (own) {
      return own === row.scheduleContext ? row : { ...row, scheduleContext: own }
    }
    const fallback = SCHEDULE_CONTEXT_BY_RESORT[row.resortId]
    if (!fallback) return row
    const matches =
      row.resortId === 'krestovsky'
        ? isKnownClosedKrestovsky(row)
        : isKnownStaticSchedule(row, row.resortId)
    if (!matches) return row
    return { ...row, scheduleContext: fallback }
  })
}
