/**
 * Пометки актуальности к расписаниям, которые нельзя выдавать за текущие.
 * Клиент показывает scheduleContext в карточке и на странице курорта.
 */
export const SCHEDULE_CONTEXT_BY_RESORT = Object.freeze({
  'progression-spot':
    'Статичный график (taplink.cc/progression_spot); актуальность не подтверждена',
  'jib-palace': 'Летний график завершённого сезона по t.me/jibpalas/113',
  krestovsky: 'График сезона 9 февраля — 25 марта 2026 по jib.style',
})

/**
 * Не теряет уже записанную пометку (например, новый сезон со scrape),
 * иначе восстанавливает из прошлого снимка или ставит базовую.
 * @param {object[]} hoursList
 * @param {object[]} [previousList]
 */
export function withScheduleContext(hoursList, previousList = []) {
  const prevById = new Map(
    (Array.isArray(previousList) ? previousList : []).map((h) => [h?.resortId, h]),
  )
  return (Array.isArray(hoursList) ? hoursList : []).map((row) => {
    if (!row || typeof row !== 'object') return row
    const fallback = SCHEDULE_CONTEXT_BY_RESORT[row.resortId]
    if (!fallback) return row
    const own =
      typeof row.scheduleContext === 'string' ? row.scheduleContext.trim() : ''
    if (own) {
      return own === row.scheduleContext ? row : { ...row, scheduleContext: own }
    }
    const prev = prevById.get(row.resortId)
    const prevContext =
      typeof prev?.scheduleContext === 'string' ? prev.scheduleContext.trim() : ''
    return { ...row, scheduleContext: prevContext || fallback }
  })
}
