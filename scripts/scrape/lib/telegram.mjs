/**
 * Public Telegram channel helpers (t.me/s/… HTML preview — no Bot API / secrets).
 */
import { DELAY_MS, fetchUrl, sleep } from './http.mjs'
import { cleanText, loadHtml } from './parse.mjs'

/**
 * @typedef {{ id: string, channel: string, postId: string, url: string, text: string, publishedAt: string | null }} TelegramPost
 */

/**
 * Parse posts from a t.me/s/<channel> HTML page.
 * @param {string} html
 * @returns {TelegramPost[]}
 */
export function parseTelegramChannelHtml(html) {
  if (!html) return []
  const $ = loadHtml(html)
  /** @type {TelegramPost[]} */
  const out = []
  const seen = new Set()

  $('.tgme_widget_message[data-post]').each((_, el) => {
    const dataPost = cleanText($(el).attr('data-post') || '')
    const m = dataPost.match(/^([^/]+)\/(\d+)$/)
    if (!m) return
    const channel = m[1]
    const postId = m[2]
    const id = `${channel}/${postId}`
    if (seen.has(id)) return
    seen.add(id)

    const classes = String($(el).attr('class') || '')
    // Video notes («кружочки»): skip even if a caption appears later — preference.
    if (
      /roundvideo/i.test(classes) ||
      $(el).find('.tgme_widget_message_roundvideo, .tgme_widget_message_roundvideo_player').length
    ) {
      return
    }
    // Channel service rows («pinned a video/photo») are not news.
    if (/service_message/i.test(classes)) return

    const textEl = $(el).find('.tgme_widget_message_text').first()
    // Keep <br> as newlines for title/body split — do not run cleanText on the whole blob
    // (it collapses whitespace and would glue the first line to the rest).
    textEl.find('br').replaceWith('\n')
    const text = textEl
      .text()
      .replace(/\u00a0/g, ' ')
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
    if (!text || text.length < 8) return
    // Service-copy sometimes lands in a normal bubble without service_message class.
    if (/^[A-Za-z0-9_]+\s+pinned a (?:video|photo|message)\b/i.test(text)) return

    const dt =
      $(el).find('time[datetime]').first().attr('datetime') ||
      $(el).find('.tgme_widget_message_date time').first().attr('datetime') ||
      null
    let publishedAt = null
    if (dt) {
      const t = Date.parse(dt)
      if (Number.isFinite(t)) publishedAt = new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
    }

    out.push({
      id,
      channel,
      postId,
      url: `https://t.me/${channel}/${postId}`,
      text,
      publishedAt,
    })
  })

  return out
}

/**
 * Older-page cursor from t.me/s/<channel> preview («load older» / rel=prev).
 * @param {string} html
 * @returns {string | null}
 */
export function telegramOlderBeforeId(html) {
  if (!html) return null
  const $ = loadHtml(html)
  const dataBefore = cleanText(
    $('a.js-messages_more[data-before], a.tme_messages_more[data-before]')
      .first()
      .attr('data-before') || '',
  )
  if (/^\d+$/.test(dataBefore)) return dataBefore
  const prevHref =
    $('link[rel="prev"]').attr('href') ||
    $('a.js-messages_more, a.tme_messages_more').first().attr('href') ||
    ''
  const m = String(prevHref).match(/[?&]before=(\d+)/i)
  return m ? m[1] : null
}

/**
 * Fetch one or more t.me/s/<channel> preview pages (newest → older).
 * Concatenated HTML keeps all `.tgme_widget_message` widgets for detectors
 * that only see the latest ~5 posts on page 1.
 *
 * @param {string} channelOrUrl channel username or full https://t.me/s/… URL
 * @param {{
 *   maxPages?: number,
 *   delayMs?: number,
 *   fetchFn?: (url: string) => Promise<string>,
 * }} [opts]
 * @returns {Promise<string>}
 */
export async function fetchTelegramChannelDeep(channelOrUrl, opts = {}) {
  const maxPages = Math.max(1, Math.min(Number(opts.maxPages) || 3, 8))
  const delayMs = opts.delayMs ?? DELAY_MS
  const fetchFn = opts.fetchFn || fetchUrl
  const channel = String(channelOrUrl || '')
    .replace(/^https?:\/\/t\.me\/s\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
  if (!channel) return ''

  /** @type {string[]} */
  const pages = []
  /** @type {string | null} */
  let before = null
  for (let i = 0; i < maxPages; i++) {
    const url = before
      ? `https://t.me/s/${channel}?before=${before}`
      : `https://t.me/s/${channel}`
    const html = await fetchFn(url)
    if (!html) break
    pages.push(html)
    const next = telegramOlderBeforeId(html)
    if (!next || next === before) break
    before = next
    if (i + 1 < maxPages && delayMs > 0) await sleep(delayMs)
  }
  return pages.join('\n')
}

/**
 * Normalize Russian text for near-duplicate checks.
 * @param {string} s
 */
export function normalizeNewsText(s) {
  return cleanText(s)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/["«»„“”]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * @param {string} a
 * @param {string} b
 */
function jaccardWords(a, b) {
  const wa = new Set(a.split(' ').filter((w) => w.length > 2))
  const wb = new Set(b.split(' ').filter((w) => w.length > 2))
  if (!wa.size || !wb.size) return 0
  let inter = 0
  for (const w of wa) if (wb.has(w)) inter++
  return inter / (wa.size + wb.size - inter)
}

/**
 * True when a Telegram post is the same story as a site news title/descr.
 * @param {string} postText
 * @param {string[]} siteTexts
 */
export function isDuplicateOfSiteNews(postText, siteTexts) {
  const postNorm = normalizeNewsText(postText)
  if (!postNorm || !siteTexts?.length) return false
  const postFirst = normalizeNewsText(postText.split('\n')[0] || postText.slice(0, 160))

  for (const raw of siteTexts) {
    const site = normalizeNewsText(raw)
    if (site.length < 10) continue
    if (postNorm.includes(site) || site.includes(postFirst)) return true
    if (postFirst.length >= 12 && site.includes(postFirst)) return true
    if (jaccardWords(postFirst, site) >= 0.55) return true
    // First ~12 significant words of the post vs title.
    if (jaccardWords(postNorm.split(' ').slice(0, 14).join(' '), site) >= 0.6) return true
  }
  return false
}
