import { cleanText, loadHtml } from './parse.mjs'

export const PUHT_HOURS_URL = 'https://puhgora.ru/o-kurorte/chasy-raboty'

const areas = [
  ['основной склон', /(?:основн|центральн)[а-я]*\s+склон|склон[а-я]*\s+(?:основн|центральн)/],
  ['западный склон', /западн[а-я]*\s+склон|склон[а-я]*\s+западн/],
  ['учебный склон', /учебн[а-я]*\s+склон|склон[а-я]*\s+учебн/],
  ['все склоны', /все\s+(?:горнолыжные\s+)?склоны/],
]

// Each row is an observation. Neither the timetable nor the rink/tubing rows
// establish that any alpine lift is running.
export function parsePuhtolovaWorking(html) {
  const $ = loadHtml(html)
  const open = new Set()
  const closed = new Set()
  $('table').each((_, table) => {
    let group
    let remaining = 0
    $(table).find('tr').each((_, row) => {
      const cells = $(row).children('th,td')
      const texts = cells.map((_, cell) => cleanText($(cell).text()).toLowerCase().replace(/ё/g, 'е')).get()
      const label = texts.join(' ')
      const area = areas.find(([, re]) => re.test(label))?.[0]
      if (remaining-- <= 0) group = undefined
      if (area && Number(cells.first().attr('rowspan')) > 1) {
        group = area
        remaining = Number(cells.first().attr('rowspan')) - 1
      }
      const name = area || group
      if (!name || /ватруш|тюбинг|каток|прокат|касс|кафе/.test(label)) return
      for (const cell of texts) {
        if (/^(?:не\s+работа(?:ет|ют)|закрыт[аы]?)[.!]?$/.test(cell)) closed.add(name)
        if (/^(?:работа(?:ет|ют)|открыт[аы]?)[.!]?$/.test(cell)) open.add(name)
      }
    })
  })
  if (!open.size) {
    return closed.has('все склоны') || closed.size === 3
      ? { open: false, body: 'Склоны закрыты. Следите за режимом работы на сайте курорта.' }
      : null
  }
  const lines = [...open].map(name => closed.has(name)
    ? `${name} — часть подъёмников работает`
    : `${name} — работает`)
  for (const name of closed) {
    if (!open.has(name)) lines.push(`${name} — не работает`)
  }
  return { open: true, partial: closed.size > 0, body: lines.join('. ') + '.' }
}
