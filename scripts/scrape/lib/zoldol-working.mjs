import { cleanText, loadHtml } from './parse.mjs'

export const ZOLDOL_WORKING_URL = 'https://dash.zoldol.ru/working'

/**
 * @param {string} homeHtml
 * @returns {string}
 */
export function extractZoldolWorkingIframeUrl(homeHtml) {
  const $ = loadHtml(homeHtml || '<body></body>')
  const src = $('iframe[src*="dash.zoldol.ru/working"]').first().attr('src')
  if (!src) return ZOLDOL_WORKING_URL
  return src.split('?')[0].replace(/\/$/, '') || ZOLDOL_WORKING_URL
}

/**
 * @typedef {{ openSlopes: string, workingLifts: string, snowboardPark: string, liftHours: string }} ZoldolWorkingWidget
 */

/**
 * Parse dash.zoldol.ru/working (iframe on the home page).
 * @param {string} html
 * @returns {ZoldolWorkingWidget}
 */
export function parseZoldolWorkingWidget(html) {
  const $ = loadHtml(html || '<body></body>')
  /** @type {ZoldolWorkingWidget} */
  const out = {
    openSlopes: '',
    workingLifts: '',
    snowboardPark: '',
    liftHours: '',
  }
  $('.wdiv').each((_, el) => {
    const titleEl = $(el).find('.wtitle')
    titleEl.find('br').replaceWith(' ')
    const title = cleanText(titleEl.text()).replace(/\s+/g, ' ').toLowerCase()
    const descr = cleanText($(el).find('.wdescr').first().text())
    if (!title || !descr) return
    if (/^открыты\s+склон/.test(title)) out.openSlopes = descr
    else if (/^работают\s+подъ/.test(title)) out.workingLifts = descr
    else if (/сноуборд\s+парк/.test(title)) out.snowboardPark = descr
    else if (/^работа\s+подъ/.test(title)) out.liftHours = descr
  })
  return out
}

/**
 * @param {ZoldolWorkingWidget | null | undefined} parsed
 * @returns {boolean}
 */
export function zoldolWorkingPartialMatch(parsed) {
  if (!parsed?.openSlopes) return false
  const slopes = cleanText(parsed.openSlopes)
  if (!slopes || /^(?:закрыт|нет|0|—|-)/i.test(slopes) || /не\s+работа/i.test(slopes)) {
    return false
  }
  if (/все\s+склон|все\s+трасс/i.test(slopes)) return false

  const park = cleanText(parsed.snowboardPark || '')
  if (/закрыт/i.test(park)) return true

  const nums = slopes.match(/\d+/g) || []
  const training = /учебн/i.test(slopes)
  const impliedOpen = nums.length + (training ? 1 : 0)
  return impliedOpen > 0 && impliedOpen < 6
}

/**
 * @param {ZoldolWorkingWidget} parsed
 * @returns {string}
 */
export function formatZoldolWorkingPartialBody(parsed) {
  /** @type {string[]} */
  const parts = []
  if (parsed.openSlopes) {
    parts.push(`Открыты склоны: ${cleanText(parsed.openSlopes).toLowerCase()}.`)
  }
  if (parsed.workingLifts) {
    parts.push(`Работают подъёмники: ${cleanText(parsed.workingLifts)}.`)
  }
  if (parsed.snowboardPark) {
    parts.push(`Сноуборд парк: ${cleanText(parsed.snowboardPark).toLowerCase()}.`)
  }
  return parts.join(' ')
}