/**
 * Shared «Важное» helpers: detectors + fail-soft merge for hourly / daily scrapes.
 * Prefs: only site «Важное» as the notification surface (no email/Telegram push).
 * Official resort pages may still announce season status (e.g. Okhta opening).
 *
 * Cards show publishedAt (news / schedule / page date from the source).
 * Scrape time lives on meta.importantScrapedAt (freshness), not on cards.
 */
import { okhtaOpenTrailIds } from './facility-status.mjs'
import { dedupeImportantNewsItems } from './news-dedupe.mjs'
import { cleanText, httpDateToIso, loadHtml, nowIso, ruDateLabelToIso } from './parse.mjs'
import {
  isDuplicateOfSiteNews,
  parseTelegramChannelHtml,
} from './telegram.mjs'
import {
  formatZoldolWorkingPartialBody,
  parseZoldolWorkingWidget,
  zoldolWorkingPartialMatch,
} from './zoldol-working.mjs'
import { parsePuhtolovaWorking, PUHT_HOURS_URL } from './puhtolova-working.mjs'
import { parseVkCommunityHtml } from './vk.mjs'

/** Stable ids owned by automated important scrapers (cleared when a check succeeds without them). */
export const MANAGED_IMPORTANT_IDS = Object.freeze({
  'zolotaya-dolina': Object.freeze([
    'zoldol-slopes-closed',
    'zoldol-season-open',
    'zoldol-slopes-partial',
  ]),
  'lazurnye-ozera': Object.freeze(['lazurnye-season-closed', 'lazurnye-season-open']),
  'krasnoe-ozero': Object.freeze(['krasnoe-slopes-closed']),
  'okhta-park': Object.freeze(['okhta-season-open', 'okhta-presale', 'okhta-slopes-partial']),
  'tuutari-park': Object.freeze([
    'tuutari-season-prep',
    'tuutari-season-open',
    'tuutari-lifts-partial',
  ]),
  snezhny: Object.freeze(['snezhny-hours-notice']),
  'drop-park': Object.freeze(['drop-off-season', 'drop-season-open']),
  'puhtolova-gora': Object.freeze(['puhtolova-off-season', 'puhtolova-season-open', 'puhtolova-slopes-closed']),
  'putilovo-park': Object.freeze(['putilovo-off-season']),
  krestovsky: Object.freeze(['krestovsky-off-season']),
  'jib-palace': Object.freeze(['jib-palace-off-season']),
  'severny-sklon': Object.freeze(['severny-off-season']),
  yukki: Object.freeze(['yukki-off-season']),
  igora: Object.freeze(['igora-season-open', 'igora-slopes-partial']),
  // Clip captions often missing from live VK SSR; sticky until a closed cue.
  'progression-spot': Object.freeze(['progression-season-open']),
})

/**
 * Dynamic managed id prefixes (e.g. Telegram posts). Cleared on successful scrape
 * unless the result sets `clearPrefixes: false` (TG fetch failed — keep previous cards).
 */
export const MANAGED_IMPORTANT_PREFIXES = Object.freeze({
  'okhta-park': Object.freeze(['okhta-tg-', 'okhta-vk-']),
  igora: Object.freeze(['igora-tg-', 'igora-vk-']),
  'tuutari-park': Object.freeze(['tuutari-tg-', 'tuutari-vk-']),
  'krasnoe-ozero': Object.freeze(['krasnoe-tg-', 'krasnoe-vk-']),
  'zolotaya-dolina': Object.freeze(['zoldol-tg-', 'zoldol-vk-']),
  snezhny: Object.freeze(['snezhny-tg-', 'snezhny-vk-']),
  'severny-sklon': Object.freeze(['severny-tg-', 'severny-vk-']),
  'puhtolova-gora': Object.freeze(['puhtolova-vk-']),
  yukki: Object.freeze(['yukki-vk-']),
  'lazurnye-ozera': Object.freeze(['lazurnye-tg-', 'lazurnye-vk-']),
  'drop-park': Object.freeze(['drop-tg-']),
  'putilovo-park': Object.freeze(['putilovo-tg-']),
  krestovsky: Object.freeze(['krestovsky-tg-']),
  'progression-spot': Object.freeze(['progression-vk-']),
  'jib-palace': Object.freeze(['jib-tg-']),
})

/** Max age for dated news cards used as «Важное» (stale season-open posts drop out). */
export const IMPORTANT_NEWS_MAX_AGE_DAYS = 60

/** Cap Telegram-derived Krasnoe cards per scrape. */
export const KRASNOE_TG_IMPORTANT_LIMIT = 5

/** Cap Telegram-derived Putilovo cards per scrape. */
export const PUTILOVO_TG_IMPORTANT_LIMIT = 5

/** Cap Telegram-derived Krestovsky cards per scrape. */
export const KRESTOVSKY_TG_IMPORTANT_LIMIT = 5

/**
 * @param {string | null | undefined} iso
 * @param {number} [maxAgeDays]
 * @param {number} [nowMs] injectable clock (tests / backfills)
 */
export function isFreshPublishedAt(
  iso,
  maxAgeDays = IMPORTANT_NEWS_MAX_AGE_DAYS,
  nowMs = Date.now(),
) {
  if (!iso) return false
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return false
  return nowMs - t <= maxAgeDays * 86_400_000
}

/**
 * Parse «DD.MM.YYYY Title…» news listing blocks (Bitrix / WP / custom).
 * @param {string} text
 * @returns {{ dateLabel: string, publishedAt: string, title: string }[]}
 */
export function parseDatedNewsItems(text) {
  const t = cleanText(text)
  if (!t) return []
  const re = /(\d{1,2}\.\d{1,2}\.\d{2,4})\s+(.+?)(?=\d{1,2}\.\d{1,2}\.\d{2,4}|$)/gs
  /** @type {{ dateLabel: string, publishedAt: string, title: string }[]} */
  const out = []
  let m
  while ((m = re.exec(t))) {
    const dateLabel = m[1]
    const publishedAt = ruDateLabelToIso(dateLabel)
    if (!publishedAt) continue
    const title = cleanText(m[2]).slice(0, 220)
    if (title.length < 8) continue
    out.push({ dateLabel, publishedAt, title })
  }
  return out
}

const OKHTA_MONTHS = Object.freeze({
  января: 1,
  февраля: 2,
  марта: 3,
  апреля: 4,
  мая: 5,
  июня: 6,
  июля: 7,
  августа: 8,
  сентября: 9,
  октября: 10,
  ноября: 11,
  декабря: 12,
})

/**
 * @param {string} text
 * @returns {boolean}
 */
export function okhtaSeasonOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /горнолыжный\s+сезон\s+открыт/i.test(t) ||
    /сезон\s+открыт/i.test(t) ||
    /открытие\s+\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i.test(
      t,
    ) ||
    /открыт\s+первый\s+склон/i.test(t) ||
    /будет\s+открыт\s+первый\s+склон/i.test(t) ||
    /открываем\s+(?:горнолыжный\s+)?склон/i.test(t) ||
    /стартует\s+сезон/i.test(t) ||
    /сезон\s+20\d{2}\s*[–\-—]\s*20\d{2}\s+стартует/i.test(t) ||
    // Official trails service widget: «Горнолыжные трассы» + status «Открыто».
    /горнолыжные\s+трассы\s+открыто/i.test(t) ||
    // Guest notice / lenta: slopes already running or expanding (1→2).
    /будут\s+работать\s+первый(?:\s+и\s+второй)?\s+склон/i.test(t) ||
    /работа(?:ет|ют)\s+первый(?:\s+и\s+второй)?\s+склон/i.test(t) ||
    /учебный\s+склон\s+уже\s+работает/i.test(t) ||
    /открыти[юя]\s+(?:второго\s+)?(?:горнолыжного\s+)?склон/i.test(t)
  )
}

const OKHTA_MONTH_RE =
  'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря'

/**
 * Calendar day only when tied to opening copy («Открытие 22 ноября»,
 * «С 28 ноября будут работать … склон»). Bare «с 30 декабря» from hotel/NY
 * booking promos must not become publishedAt.
 * @param {string} text
 * @returns {string | null}
 */
function extractOkhtaOpeningCalendarPublishedAt(text) {
  if (!text) return null
  const patterns = [
    new RegExp(`открытие\\s+(\\d{1,2})\\s+(${OKHTA_MONTH_RE})`, 'i'),
    new RegExp(
      `с\\s+(\\d{1,2})\\s+(${OKHTA_MONTH_RE})(?=[^\\n.]{0,80}?(?:будет\\s+открыт|открыт|открываем|стартует|будут\\s+работать|работа(?:ет|ют)|склон))`,
      'i',
    ),
  ]
  for (const re of patterns) {
    const m = text.match(re)
    if (!m) continue
    const dd = Number(m[1])
    const mm = OKHTA_MONTHS[m[2].toLowerCase()]
    if (mm && dd >= 1 && dd <= 31) {
      const year = new Date().getUTCFullYear()
      return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}T00:00:00Z`
    }
  }
  return null
}

/**
 * Prefer lenta <time datetime> near an opening post; else opening-tied
 * «Открытие N месяца» / «с N месяца … склон». No generic page/HTTP fallback —
 * opening without a real date stays undated (do not invent from updatedAt).
 * @param {string} lentaHtml
 * @param {string} trailsHtml
 * @param {{ lastModified?: string | null }} [_opts]
 */
function extractOkhtaOpeningPublishedAt(lentaHtml, trailsHtml, _opts = {}) {
  if (lentaHtml) {
    const $ = loadHtml(lentaHtml)
    /** @type {string | null} */
    let best = null
    $('time[datetime]').each((_, el) => {
      const dt = $(el).attr('datetime')
      if (!dt) return
      // TG lenta: <time> lives in .tg_foot; opening copy is on the article.
      const vicinity =
        cleanText($(el).closest('article').text()) ||
        cleanText($(el).parent().text()) ||
        cleanText($(el).closest('div').text())
      if (!okhtaSeasonOpenMatch(vicinity)) return
      const t = Date.parse(dt)
      if (!Number.isFinite(t)) return
      const iso = new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
      if (!best || iso > best) best = iso
    })
    if (best) return best
  }

  const text = cleanText(loadHtml(`${trailsHtml || ''}\n${lentaHtml || ''}`)('body').text())
  return extractOkhtaOpeningCalendarPublishedAt(text)
}

/**
 * Prefer article/og/time metadata from the page; ignore random schedule tables.
 * @param {string} html
 * @returns {string | null}
 */
export function extractPublishedAtFromHtml(html) {
  if (!html) return null
  const $ = loadHtml(html)
  const metas = [
    $('meta[property="article:published_time"]').attr('content'),
    $('meta[property="article:modified_time"]').attr('content'),
    $('meta[property="og:updated_time"]').attr('content'),
    $('meta[name="pubdate"]').attr('content'),
    $('meta[itemprop="datePublished"]').attr('content'),
    $('meta[itemprop="dateModified"]').attr('content'),
  ]
  for (const raw of metas) {
    if (!raw) continue
    const t = Date.parse(raw)
    if (Number.isFinite(t)) return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
  }
  const dt = $('time[datetime]').first().attr('datetime')
  if (dt) {
    const t = Date.parse(dt)
    if (Number.isFinite(t)) return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
  }
  return null
}

/**
 * @param {{ id: string, resortId?: string, title: string, body?: string, severity: 'info'|'warn', sourceUrl?: string, updatedAt?: string, publishedAt?: string | null }} partial
 */
export function importantItem(partial) {
  const item = {
    id: partial.id,
    ...(partial.resortId ? { resortId: partial.resortId } : {}),
    title: partial.title,
    ...(partial.body ? { body: partial.body } : {}),
    severity: partial.severity,
    // Write/scrape stamp — not shown on Important cards.
    updatedAt: partial.updatedAt || nowIso(),
    ...(partial.sourceUrl ? { sourceUrl: partial.sourceUrl } : {}),
  }
  if (partial.publishedAt) item.publishedAt = partial.publishedAt
  return item
}

/**
 * Home banner: «Открываем горнолыжный сезон 02.12.2026 в 12:00»
 * (Tilda may glue date after «сезон» when `<br>` is stripped).
 * @param {string} text
 */
export function zoldolSeasonOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /открываем\s+горнолыжн[а-яё]*\s*сезон/i.test(t) ||
    /открытие\s+горнолыжн[а-яё]*\s*сезон/i.test(t) ||
    /горнолыжн[а-яё]*\s+сезон\s+открыт/i.test(t)
  )
}

/**
 * @param {string} text
 * @returns {string | null}
 */
function extractZoldolOpeningPublishedAt(text) {
  const t = cleanText(text)
  if (!t) return null
  const m = t.match(
    /открываем\s+горнолыжн[а-яё]*\s*сезон\s*(\d{1,2}\.\d{1,2}\.\d{2,4})/i,
  ) || t.match(/(\d{1,2}\.\d{1,2}\.\d{2,4})\s*в\s*\d{1,2}:\d{2}/i)
  if (!m) return null
  return ruDateLabelToIso(m[1])
}

/**
 * Home iframe widget (dash.zoldol.ru/working) → sticky partial slopes regime.
 * @param {string} workingHtml
 * @param {string} sourceUrl
 * @param {{ scrapedAt?: string }} [opts]
 */
function detectZoldolSlopesPartial(workingHtml, sourceUrl, opts = {}) {
  const parsed = parseZoldolWorkingWidget(workingHtml)
  if (!zoldolWorkingPartialMatch(parsed)) return null
  const body = formatZoldolWorkingPartialBody(parsed)
  return importantItem({
    id: 'zoldol-slopes-partial',
    resortId: 'zolotaya-dolina',
    title: 'Золотая Долина: частичная работа склонов',
    body,
    severity: 'warn',
    sourceUrl,
    publishedAt: opts.scrapedAt || nowIso(),
  })
}

/**
 * Zoldol «Важное»: home season opening wins over leftover hours closed banner;
 * dash working widget may emit sticky partial slopes.
 * Accepts hours HTML string (legacy) or `{ homeHtml, hoursHtml, workingHtml }`.
 * @param {string | { homeHtml?: string, hoursHtml?: string, workingHtml?: string }} htmlOrPages
 * @param {string} sourceUrl
 * @param {{ lastModified?: string | null, homeUrl?: string, hoursUrl?: string, workingUrl?: string, scrapedAt?: string }} [opts]
 */
export function detectZoldolImportant(htmlOrPages, sourceUrl, opts = {}) {
  const pages =
    typeof htmlOrPages === 'string'
      ? { hoursHtml: htmlOrPages, homeHtml: '', workingHtml: '' }
      : {
          homeHtml: htmlOrPages?.homeHtml || '',
          hoursHtml: htmlOrPages?.hoursHtml || '',
          workingHtml: htmlOrPages?.workingHtml || '',
        }
  const homeUrl = opts.homeUrl || 'https://zoldol.ru/'
  const hoursUrl = opts.hoursUrl || sourceUrl || 'https://zoldol.ru/vremya-raboty'
  const workingUrl = opts.workingUrl || 'https://dash.zoldol.ru/working'

  /** @type {object[]} */
  const items = []

  const homeText = cleanText(loadHtml(pages.homeHtml || '<body></body>')('body').text())
  if (zoldolSeasonOpenMatch(homeText)) {
    const publishedAt =
      extractZoldolOpeningPublishedAt(homeText) ||
      extractPublishedAtFromHtml(pages.homeHtml) ||
      httpDateToIso(opts.lastModified) ||
      null
    const dateBit = homeText.match(
      /открываем\s+горнолыжн[а-яё]*\s*сезон\s*(\d{1,2}\.\d{1,2}\.\d{2,4}(?:\s*в\s*\d{1,2}:\d{2})?)/i,
    )
    const announce = dateBit
      ? `Открываем горнолыжный сезон ${dateBit[1]}`.replace(/\s+/g, ' ').trim()
      : 'Открываем горнолыжный сезон'
    items.push(
      importantItem({
        id: 'zoldol-season-open',
        resortId: 'zolotaya-dolina',
        title: 'Золотая Долина: открытие сезона',
        body: `${announce}.`,
        severity: 'info',
        sourceUrl: homeUrl,
        ...(publishedAt ? { publishedAt } : {}),
      }),
    )
  } else {
    const hoursText = cleanText(loadHtml(pages.hoursHtml || '<body></body>')('body').text())
    if (/Горнолыжные склоны закрыты/i.test(hoursText)) {
      const publishedAt =
        extractPublishedAtFromHtml(pages.hoursHtml) || httpDateToIso(opts.lastModified) || null
      items.push(
        importantItem({
          id: 'zoldol-slopes-closed',
          resortId: 'zolotaya-dolina',
          title: 'Золотая Долина: склоны закрыты',
          body: 'На странице часов работы указано, что горнолыжные склоны закрыты на летний период.',
          severity: 'warn',
          sourceUrl: hoursUrl,
          ...(publishedAt ? { publishedAt } : {}),
        }),
      )
    }
  }

  const partial = detectZoldolSlopesPartial(pages.workingHtml, workingUrl, opts)
  if (partial) items.push(partial)

  return items
}

/**
 * Home banner «Сезон 20XX закрыт». publishedAt prefers page/HTTP dates; when
 * the hanging banner has neither, refresh from scrapedAt each successful scrape
 * (same open-ended pattern as Okhta/Tuutari partials) so card-tags can emit
 * closure.until_season with end-of-publishedAt-day MSK TTL.
 * @param {string} homeHtml
 * @param {string} sourceUrl
 * @param {{ lastModified?: string | null, scrapedAt?: string }} [opts]
 */
export function detectLazurnyeImportant(homeHtml, sourceUrl, opts = {}) {
  const $ = loadHtml(homeHtml)
  const ribbon = cleanText($('.ribbon_holder').first().text())
  const open = ribbon.match(/^сезон\s+(20\d{2})\s*[-–—/]\s*(20\d{2})\s+открыт(?:[!.\s]|$)/i)
  if (open) {
    // Limit this undated announcement to the winter named in the current ribbon.
    const observed = opts.scrapedAt || nowIso()
    const year = Number(open[1])
    const stamp = Date.parse(observed)
    if (Number(open[2]) === year + 1 &&
        stamp >= Date.parse(year + '-07-01T00:00:00+03:00') &&
        stamp < Date.parse((year + 1) + '-07-01T00:00:00+03:00')) {
      return [importantItem({
        id: 'lazurnye-season-open',
        resortId: 'lazurnye-ozera',
        title: 'Лазурные озёра: сезон открыт',
        body: ribbon,
        severity: 'info',
        sourceUrl,
        publishedAt: observed,
      })]
    }
  }
  const text = cleanText($('body').text())
  const seasonClosed =
    /Сезон\s*20\d{2}\s*закрыт/i.test(text) ||
    /сезон.*закрыт/i.test(text) ||
    // Pre-open winter home copy (fail-soft slopes closed, no alpine open yet).
    /скоро\s+открытие\s+сезон/i.test(text)
  if (!seasonClosed) return []
  const publishedAt =
    extractPublishedAtFromHtml(homeHtml) ||
    httpDateToIso(opts.lastModified) ||
    opts.scrapedAt ||
    nowIso()
  return [
    importantItem({
      id: 'lazurnye-season-closed',
      resortId: 'lazurnye-ozera',
      title: 'Лазурные озёра: сезон закрыт',
      body: 'На сайте курорта есть сообщение о закрытии сезона.',
      severity: 'warn',
      sourceUrl,
      publishedAt,
    }),
  ]
}

/**
 * Igora /slopes/ opening announcement (hero copy).
 * @param {string} text
 */
export function igoraSeasonOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /открываем\s+(?:горнолыжн\w+\s+)?склон/i.test(t) ||
    /открытие\s+(?:горнолыжн\w+\s+)?сезон/i.test(t) ||
    /горнолыжн(?:ый|ого)?\s+сезон\s+открыт/i.test(t) ||
    /сезон\s+открыт/i.test(t) ||
    /склон(?:ы|ов|а)?\s+открыт/i.test(t) ||
    // Live /slopes/ after open day: «Открыты склоны №4 и инструкторский».
    /открыт[аы]?\s+склон/i.test(t) ||
    /стартует\s+сезон/i.test(t)
  )
}

/**
 * Prefer calendar day near opening copy («4 декабря … открываем склон»).
 * Season heading year («2026/27») beats UTC clock year. No catch-all page date
 * (ski-pass promo «до 31 марта 2027» must not become publishedAt) and no
 * scrape-stamp fallback — opening without a tied date stays undated.
 * @param {string} slopesHtml
 * @returns {string | null}
 */
function extractIgoraOpeningPublishedAt(slopesHtml) {
  const text = cleanText(loadHtml(slopesHtml || '<body></body>')('body').text())
  if (!text) return null
  const monthAlt =
    'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря'
  const openVerb = 'открываем|открыты|открыт|открытие|стартует'
  const m =
    text.match(
      new RegExp(
        `(\\d{1,2})\\s+(${monthAlt})(?:\\s+в\\s+\\d{1,2}:\\d{2})?[^\\n.]{0,80}(?:${openVerb})\\s+(?:горнолыжн\\w+\\s+)?склон`,
        'i',
      ),
    ) ||
    text.match(
      new RegExp(
        `(?:${openVerb})\\s+(?:горнолыжн\\w+\\s+)?склон[^\\n.]{0,80}?(\\d{1,2})\\s+(${monthAlt})`,
        'i',
      ),
    )
  if (!m) return null
  const dd = Number(m[1])
  const mm = OKHTA_MONTHS[m[2].toLowerCase()]
  if (!mm || dd < 1 || dd > 31) return null
  const seasonYear = text.match(/сезон\s*(?:20)?(\d{2})\s*[\/–\-—]\s*(?:20)?(\d{2})/i)
  let year = new Date().getUTCFullYear()
  if (seasonYear) {
    const start = Number(seasonYear[1])
    year = start < 100 ? 2000 + start : start
    // Jan–Apr after a Dec open belong to the season end year.
    if (mm <= 4 && start < 100) year = 2000 + Number(seasonYear[2])
  }
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}T00:00:00Z`
}

/**
 * Partial alpine open: numbered / instructor slopes only (not the whole resort).
 * @param {string} text
 */
export function igoraPartialSlopesMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /открываем\s+склон[а-я]*\s*№/i.test(t) ||
    /открываем\s+склон[а-я]*.{0,60}инструкторск/i.test(t) ||
    /открыт[аы]?\s+склон[а-я]*\s*№/i.test(t) ||
    /открыт[аы]?\s+склон[а-я]*.{0,60}инструкторск/i.test(t)
  )
}

/**
 * Open-ended partial from /slopes/ hero. publishedAt refreshes every successful
 * scrape while the notice hangs (not the «4 декабря» start day).
 * @param {string} hero
 * @param {string} sourceUrl
 * @param {{ scrapedAt?: string }} [opts]
 */
function detectIgoraSlopesPartial(hero, sourceUrl, opts = {}) {
  if (!igoraPartialSlopesMatch(hero)) return null
  const body = `${hero.replace(/\.*$/, '')}.`
  return importantItem({
    id: 'igora-slopes-partial',
    resortId: 'igora',
    title: 'Игора: частичная работа склонов',
    body,
    severity: 'warn',
    sourceUrl,
    publishedAt: opts.scrapedAt || nowIso(),
  })
}

/**
 * Igora «Важное» from official /slopes/ opening copy.
 * Hero may also emit a partial-slopes warning (№4 + инструкторский).
 * @param {string} slopesHtml
 * @param {string} sourceUrl
 * @param {{ lastModified?: string | null, scrapedAt?: string }} [opts]
 */
export function detectIgoraImportant(slopesHtml, sourceUrl, opts = {}) {
  const $ = loadHtml(slopesHtml || '<body></body>')
  const hero = cleanText(
    $('.resort-cover__copy p').first().text() ||
      $('h1')
        .first()
        .nextAll('p')
        .first()
        .text(),
  )
  const text = cleanText($('body').text())
  if (!igoraSeasonOpenMatch(hero || text)) return []

  const publishedAt = extractIgoraOpeningPublishedAt(slopesHtml)
  const announce = hero || ''
  const body = /открываем|открытие|открыт|стартует/i.test(announce)
    ? `${announce.replace(/\.*$/, '')}.`
    : 'На странице склонов курорта объявлено открытие.'

  // Always set publishedAt (string|null): explicit null clears a prior bad
  // calendar date on merge (e.g. ski-pass promo «до 31 марта 2027»).
  const openItem = importantItem({
    id: 'igora-season-open',
    resortId: 'igora',
    title: 'Игора: открытие склонов',
    body,
    severity: 'info',
    sourceUrl,
    ...(publishedAt ? { publishedAt } : {}),
  })
  openItem.publishedAt = publishedAt

  /** @type {object[]} */
  const items = [openItem]

  const partial = detectIgoraSlopesPartial(hero || text, sourceUrl, opts)
  if (partial) items.push(partial)

  return items
}

/**
 * Progression Spot open cue from VK channel cards.
 * Clip captions («без перерывов») often vanish from live SSR; winter
 * «режим работы» still proves the spot is operating.
 * @param {string} text
 */
export function progressionSpotOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  if (/работаем\s+без\s+перерыв/i.test(t)) return true
  if (/щ[её]тк/i.test(t) && /работать\s+постоянн/i.test(t)) return true
  // Schedule / hours post while the spot is in season.
  if (/режим\s+работ/i.test(t) || /график\s+работ/i.test(t)) return true
  return false
}

/**
 * Spot closed / off-season (not «не повышаем цены»).
 * @param {string} text
 */
function progressionSpotClosedMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  if (/межсезонь/i.test(t)) return true
  if (/(?:спот|парк)\s+не\s+работает/i.test(t)) return true
  if (/не\s+работает\s+(?:спот|парк)/i.test(t)) return true
  if (/сезон\s+закрыт/i.test(t) || /закрыт[аы]?\s+до\s+сезон/i.test(t)) return true
  return false
}

/**
 * Pack Progression Spot channel cards + sticky managed season-open.
 * @param {object[]} channelItems
 * @param {{ scrapedAt?: string, vkFetched?: boolean }} [opts]
 * @returns {{ items: object[], clearPrefixes?: boolean, preserveManagedIds?: string[] }}
 */
export function detectProgressionSpotImportant(channelItems, opts = {}) {
  if (opts.vkFetched === false) {
    return { items: [], clearPrefixes: false, preserveManagedIds: ['progression-season-open'] }
  }
  const items = Array.isArray(channelItems) ? channelItems.filter(Boolean) : []
  const closed = items.some((i) =>
    progressionSpotClosedMatch(`${i.title || ''} ${i.body || ''}`),
  )
  if (closed) {
    return { items, clearPrefixes: true }
  }

  const openCue = items.find((i) =>
    progressionSpotOpenMatch(`${i.title || ''} ${i.body || ''}`),
  )
  if (openCue) {
    const seasonOpen = importantItem({
      id: 'progression-season-open',
      resortId: 'progression-spot',
      title: 'Progression Spot: спот открыт',
      body: 'Спот работает (режим из официального VK).',
      severity: 'info',
      sourceUrl: openCue.sourceUrl || 'https://vk.com/progression_spot',
      publishedAt: openCue.publishedAt || opts.scrapedAt || nowIso(),
    })
    return { items: [...items, seasonOpen], clearPrefixes: true }
  }

  // No fresh open/schedule cue and no closure → keep prior managed open.
  return {
    items,
    clearPrefixes: true,
    preserveManagedIds: ['progression-season-open'],
  }
}

/**
 * Guest push on Okhta trails: caption «Уважаемые гости» + description.
 * Fail-soft: malformed HTML → null.
 * @param {string} trailsHtml
 * @returns {{ caption: string, description: string } | null}
 */
export function extractOkhtaTrailsGuestNotice(trailsHtml) {
  if (!trailsHtml) return null
  try {
    const $ = loadHtml(trailsHtml)
    const push = $('.service_widget_push').first()
    if (!push.length) return null
    const caption = cleanText(push.find('.service_widget_push_caption').first().text())
    const description = cleanText(push.find('.service_widget_push_description').first().text())
    if (!description) return null
    return { caption, description }
  } catch {
    return null
  }
}

/**
 * Partial alpine operation: numbered slopes working, not the whole resort.
 * @param {string} text
 */
export function okhtaPartialSlopesMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    okhtaOpenTrailIds(t).length > 0 ||
    /будут\s+работать\s+первый(?:\s+и\s+второй)?\s+склон/i.test(t) ||
    /работа(?:ет|ют)\s+первый(?:\s+и\s+второй)?\s+склон/i.test(t) ||
    /первый\s+и\s+второй\s+склон/i.test(t) ||
    /открыт[аы]?\s+1\s+и\s+2\s+склон/i.test(t) ||
    /(?:две|2)\s+трасс[аы]\s+продолжа/i.test(t)
  )
}

/**
 * Open-ended partial from trails guest push. publishedAt is refreshed every
 * successful scrape while the notice hangs (not the «с N месяца» start day).
 * @param {string} trailsHtml
 * @param {string} sourceUrl
 * @param {{ scrapedAt?: string }} [opts]
 */
function detectOkhtaSlopesPartial(trailsHtml, sourceUrl, opts = {}) {
  const notice = extractOkhtaTrailsGuestNotice(trailsHtml)
  if (!notice || !okhtaPartialSlopesMatch(notice.description)) return null
  const body = [notice.caption.replace(/[,.]$/, ''), notice.description].filter(Boolean).join('. ')
  return importantItem({
    id: 'okhta-slopes-partial',
    resortId: 'okhta-park',
    title: 'Охта-Парк: частичная работа склонов',
    body,
    severity: 'warn',
    sourceUrl,
    publishedAt: opts.scrapedAt || nowIso(),
  })
}

/**
 * Okhta «Важное»: season opening wins over leftover nav «предпродажа»;
 * trails guest push may also emit a partial-slopes warning.
 * Accepts a single HTML string (legacy) or `{ trailsHtml, lentaHtml, homeHtml }`.
 *
 * @param {string | { trailsHtml?: string, lentaHtml?: string, homeHtml?: string }} htmlOrPages
 * @param {string} sourceUrl
 * @param {{ lastModified?: string | null, trailsUrl?: string, lentaUrl?: string, winterUrl?: string, scrapedAt?: string }} [opts]
 */
export function detectOkhtaImportant(htmlOrPages, sourceUrl, opts = {}) {
  const pages =
    typeof htmlOrPages === 'string'
      ? { trailsHtml: htmlOrPages, lentaHtml: '', homeHtml: '' }
      : {
          trailsHtml: htmlOrPages?.trailsHtml || '',
          lentaHtml: htmlOrPages?.lentaHtml || '',
          homeHtml: htmlOrPages?.homeHtml || '',
        }

  const trailsText = cleanText(loadHtml(pages.trailsHtml || '<body></body>')('body').text())
  const lentaText = cleanText(loadHtml(pages.lentaHtml || '<body></body>')('body').text())
  const homeText = cleanText(loadHtml(pages.homeHtml || '<body></body>')('body').text())
  const combined = [trailsText, lentaText, homeText].filter(Boolean).join('\n')

  /** @type {object[]} */
  const items = []

  if (okhtaSeasonOpenMatch(combined)) {
    const publishedAt = extractOkhtaOpeningPublishedAt(pages.lentaHtml, pages.trailsHtml, opts)
    const openSource =
      opts.lentaUrl && okhtaSeasonOpenMatch(lentaText)
        ? opts.lentaUrl
        : opts.trailsUrl || sourceUrl
    // Always set publishedAt (string|null): explicit null clears a prior bad
    // calendar date on merge (e.g. NY booking «с 30 декабря»).
    const openItem = importantItem({
      id: 'okhta-season-open',
      resortId: 'okhta-park',
      title: 'Охта-Парк: горнолыжный сезон открыт',
      body: 'На официальных страницах курорта объявлено открытие склонов.',
      severity: 'info',
      sourceUrl: openSource,
      ...(publishedAt ? { publishedAt } : {}),
    })
    openItem.publishedAt = publishedAt
    items.push(openItem)
  } else if (/предпродаж/i.test(combined)) {
    const publishedAt =
      extractPublishedAtFromHtml(pages.trailsHtml) || httpDateToIso(opts.lastModified) || null
    items.push(
      importantItem({
        id: 'okhta-presale',
        resortId: 'okhta-park',
        title: 'Охта-Парк: предпродажа ски-пассов',
        body: 'На сайте курорта открыта предпродажа сезонных ски-пассов.',
        severity: 'info',
        sourceUrl: opts.winterUrl || sourceUrl,
        ...(publishedAt ? { publishedAt } : {}),
      }),
    )
  }

  const partial = detectOkhtaSlopesPartial(pages.trailsHtml, opts.trailsUrl || sourceUrl, opts)
  if (partial) items.push(partial)

  return items
}

/**
 * Build Krasnoe «Важное» from an already-parsed schedule summary.
 * publishedAt comes from the CSV date column (news/schedule day), not scrape time.
 * Do not emit resort-wide until_season when grafik has working alpine hours/open lifts.
 * @param {{ closedUntilSeason: boolean, allClosed: boolean, slopesCount: number, dateCol: string, hasWorkingAlpine?: boolean }} pack
 * @param {string} sourceUrl
 */
export function detectKrasnoeImportantFromFlags(pack, sourceUrl) {
  if (pack.hasWorkingAlpine) return []
  // Day-cell «Закрыто» / allClosed alone is not until_season (staff week feed).
  if (!pack.closedUntilSeason) return []
  const publishedAt = ruDateLabelToIso(pack.dateCol)
  return [
    importantItem({
      id: 'krasnoe-slopes-closed',
      resortId: 'krasnoe-ozero',
      title: 'Красное озеро: склоны закрыты до сезона',
      body: `На ${pack.dateCol} трассы и подъёмники отмечены как закрытые до сезона.`,
      severity: 'warn',
      sourceUrl,
      ...(publishedAt ? { publishedAt } : {}),
    }),
  ]
}

/**
 * Include: schedule/hours, season/slope open/close, lift changes, giveaways, competitions.
 * Skip pure ads / booking promo when they do not also match include signals.
 * @param {string} text
 */
export function krasnoeTelegramPostRelevant(text) {
  const t = cleanText(text)
  if (!t || t.length < 12) return false

  const giveaway = /розыгрыш|разыгрыва\w*|разыграем/i.test(t)
  const competition =
    /соревнован\w*|чемпионат|кубок\b|конкурс\w*(?:\s+\w+){0,3}\s+(?:по|среди|на)\b/i.test(t)
  const schedule =
    /график\s+работ|режим\s+работ|расписан\w*|час[ыа]?\s+работ|работаем\s+с\s+\d/i.test(t)
  // Season / slope: include colloquial openers («открываемся», «стартует сезон»,
  // «запускаем трассу»), not only «открытие сезона» / «сезон открыт».
  const seasonSlope =
    /открываемс|открываем\s+сезон|открытие\s+сезон|стартует\s+(?:\S+\s+){0,2}сезон|сезон\s+стартует|сезон\s+(?:20\d{2}\s*[–\-/]\s*20\d{2}\s+)?(?:открыт|закрыт|закончен|стартует)|открыт[аы]?\s+(?:сезон|склон|трасс)|склон[ыа]?\s+(?:открыт|закрыт)|трасс[ыа]?\s+(?:открыт|закрыт)|закрыт[аы]?\s+до\s+сезон|закрытие\s+сезон|запускаем.{0,80}трасс/i.test(
      t,
    )
  const lift =
    /подъ[её]мник\w*.{0,40}(?:закрыт|открыт|не\s+работает|работает)|(?:закрыт|открыт|не\s+работает)\w*.{0,40}подъ[её]мник/i.test(
      t,
    )

  if (!(giveaway || competition || schedule || seasonSlope || lift)) return false

  // Booking / partner fluff that only name-drops a lift or «сезон» in a promo.
  const promoOnly =
    /успей\s+забронировать|бронирован\w+\s+коттедж|ищем\s+партн|pet-friendly|новогодн\w+\s+банкет|скидка\s*-?\s*\d+\s*%/i.test(
      t,
    )
  if (promoOnly && !(giveaway || competition || schedule || lift)) return false

  return true
}

/** Soft open-announcement cues (keep severity info even when lifts are listed). */
const KRASNOE_TG_SEASON_OPEN_CUE =
  /розыгрыш|соревнован|открытие\s+сезон|сезон\s+открыт|открываемс|открываем\s+сезон|стартует\s+(?:\S+\s+){0,2}сезон|сезон\s+стартует|запускаем.{0,80}трасс/i

/**
 * @param {string} text
 * @returns {'info' | 'warn'}
 */
function krasnoeTelegramSeverity(text) {
  if (
    /график\s+работ|режим\s+работ|закрыт|не\s+работает|подъ[её]мник/i.test(text) &&
    !KRASNOE_TG_SEASON_OPEN_CUE.test(text)
  ) {
    return 'warn'
  }
  return 'info'
}

/**
 * First non-empty line → short Russian title; rest → body.
 * @param {string} text
 */
export function krasnoeTelegramTitleBody(text) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => cleanText(l))
    .filter(Boolean)
  let title = (lines[0] || cleanText(text)).trim()
  title = title
    .replace(/^(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+\s*)+/gu, '')
    .replace(/(?:\s*[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}⤵️👇⬇️⬅➡]+)+$/gu, '')
    .trim()
  if (title.length > 140) title = `${title.slice(0, 137).trim()}…`
  if (!/^красн/i.test(title)) title = `Красное озеро: ${title}`
  const bodyRaw = lines.slice(1).join(' ') || cleanText(text)
  let body = cleanText(bodyRaw)
  if (body.length > 420) body = `${body.slice(0, 417).trim()}…`
  return { title, body }
}

/**
 * Krasnoe official TG (@redlakeclub / t.me/s/redlakeclub) → filtered «Важное» cards.
 * Dedupes against site news titles/descriptions when provided.
 *
 * @param {string} tgHtml
 * @param {string} sourceUrl
 * @param {{ siteNewsTexts?: string[], maxAgeDays?: number, limit?: number }} [opts]
 */
export function detectKrasnoeTelegramImportant(tgHtml, sourceUrl, opts = {}) {
  const posts = parseTelegramChannelHtml(tgHtml)
  const siteTexts = opts.siteNewsTexts || []
  const maxAgeDays = opts.maxAgeDays ?? IMPORTANT_NEWS_MAX_AGE_DAYS
  const limit = opts.limit ?? KRASNOE_TG_IMPORTANT_LIMIT
  /** @type {object[]} */
  const items = []

  // Newest first (channel HTML is usually chronological ascending).
  const ordered = [...posts].reverse()
  for (const post of ordered) {
    if (items.length >= limit) break
    if (!krasnoeTelegramPostRelevant(post.text)) continue
    if (post.publishedAt && !isFreshPublishedAt(post.publishedAt, maxAgeDays)) continue
    if (isDuplicateOfSiteNews(post.text, siteTexts)) continue

    const { title, body } = krasnoeTelegramTitleBody(post.text)
    items.push(
      importantItem({
        id: `krasnoe-tg-${post.postId}`,
        resortId: 'krasnoe-ozero',
        title,
        body,
        severity: krasnoeTelegramSeverity(post.text),
        sourceUrl: post.url || sourceUrl,
        ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
      }),
    )
  }

  return items
}

/**
 * Putilovo TG include: schedule/session hours, season open/close, slope expansion,
 * contests / shred symposium. Skip pure photo-report / «ставь +» fluff.
 * @param {string} text
 */
export function putilovoTelegramPostRelevant(text) {
  const t = cleanText(text)
  if (!t || t.length < 12) return false

  const schedule =
    /(?:с\s*)?\d{1,2}:\d{2}\s*(?:[-–—]|до)\s*\d{1,2}:\d{2}|ждём\s+завтра|ждем\s+завтра|бронируйте\s+(?:своё|свое)?\s*катание|регистрация\s+(?:и\s+)?оплат|открыта\s+регистрация|сбор\s+гостей/i.test(
      t,
    )
  const seasonSlope =
    /следующ(?:ем|ий)\s+сезон|сезон\s+(?:закрыт|закончен|открыт)|увидимся\s+в\s+следующ|расширяем.{0,40}склон|увеличиваем.{0,40}склон|открыт(?:ые)?\s+дни|новый\s+сноупарк|приглашаем.{0,40}сноупарк/i.test(
      t,
    )
  const lift =
    /(?:быстр(?:ый|ым)\s+)?канат\w*|подъ[её]мник\w*/i.test(t) &&
    /(?:открыт|закрыт|работает|не\s+работает|катани)/i.test(t)
  const event =
    /шредсимпозиум|shred\s*symposium|контест\w*|соревнован\w*|призов(?:ой|ым)\s+фонд|cash\s+for\s+lines/i.test(
      t,
    )

  if (!(schedule || seasonSlope || lift || event)) return false

  const fluffOnly =
    /^(?:респект|ловите\s+полный\s+фото|фото\s+отчет|солнечные\s+лайны)/i.test(t) ||
    (/ставь\s*\+|ставьте\s*\+/i.test(t) && !schedule && !event && !seasonSlope)

  if (fluffOnly) return false
  return true
}

/**
 * @param {string} text
 */
export function putilovoOffSeasonMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /увидимся\s+в\s+следующ(?:ем|ий)\s+сезон/i.test(t) ||
    /сезон\s+(?:закрыт|закончен)/i.test(t) ||
    /растопил(?:и|а)?\s+(?:весь\s+)?парк/i.test(t)
  )
}

/** A timed riding session disproves an older seasonal closure, but does not
 * establish that the park is open every day. Compare original post dates,
 * never the hourly refresh stamp on the managed card. */
export function hasRecentPutilovoSession(posts, nowMs = Date.now()) {
  let session = 0
  let closure = 0
  for (const { text, publishedAt } of posts) {
    const timestamp = Date.parse(publishedAt)
    if (!Number.isFinite(timestamp) || timestamp > nowMs) continue
    if (putilovoOffSeasonMatch(text)) {
      closure = Math.max(closure, timestamp)
    } else if (
      isFreshPublishedAt(publishedAt, IMPORTANT_NEWS_MAX_AGE_DAYS, nowMs) &&
      (
        /сессия\s+с\s+\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}/i.test(text) ||
        /можно\s+приехать\s+кататься\s+с\s+\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}/i.test(text)
      ) &&
      /на\s+катку|кататься|райдер/i.test(text) &&
      !/отмен|не\s+состоится/i.test(text)
    ) {
      session = Math.max(session, timestamp)
    }
  }
  return session > closure
}

/**
 * @param {string} text
 */
export function putilovoSeasonOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /открыт(?:ые)?\s+дни\s+в\s+(?:новом\s+)?сноупарк/i.test(t) ||
    /новый\s+сноупарк\s+в\s+спортпарк/i.test(t) ||
    /приглашаем.{0,60}(?:посетить|кататься).{0,40}сноупарк/i.test(t) ||
    /сезон\s+открыт/i.test(t) ||
    /стартует\s+(?:\S+\s+){0,2}сезон/i.test(t)
  )
}

/**
 * @param {string} text
 * @returns {'info' | 'warn'}
 */
function putilovoTelegramSeverity(text) {
  if (putilovoOffSeasonMatch(text) || /закрыт|не\s+работает/i.test(text)) return 'warn'
  return 'info'
}

/**
 * @param {string} text
 */
export function putilovoTelegramTitleBody(text) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => cleanText(l))
    .filter(Boolean)
  let title = (lines[0] || cleanText(text)).trim()
  title = title
    .replace(/^(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+\s*)+/gu, '')
    .replace(/(?:\s*[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}⤵️👇⬇️⬅➡]+)+$/gu, '')
    .trim()
  if (title.length > 140) title = `${title.slice(0, 137).trim()}…`
  if (!/путилов|спортпарк/i.test(title)) title = `Спортпарк Путилово: ${title}`
  const bodyRaw = lines.slice(1).join(' ') || cleanText(text)
  let body = cleanText(bodyRaw)
  if (body.length > 420) body = `${body.slice(0, 417).trim()}…`
  return { title, body }
}

/**
 * Official TG (@SPORTPARKPUTILOVO / t.me/s/SPORTPARKPUTILOVO) → filtered «Важное».
 * Managed off-season card refreshes publishedAt from scrapedAt each successful
 * scrape (hanging notice TTL → closure.until_season), like Krestovsky / Jib Palace.
 *
 * @param {string} tgHtml
 * @param {string} sourceUrl
 * @param {{ maxAgeDays?: number, limit?: number, scrapedAt?: string }} [opts]
 */
export function detectPutilovoTelegramImportant(tgHtml, sourceUrl, opts = {}) {
  const posts = parseTelegramChannelHtml(tgHtml)
  const maxAgeDays = opts.maxAgeDays ?? IMPORTANT_NEWS_MAX_AGE_DAYS
  const limit = opts.limit ?? PUTILOVO_TG_IMPORTANT_LIMIT
  /** @type {object[]} */
  const items = []

  const ordered = [...posts].reverse()
  /** @type {object | null} */
  let offSeasonCard = null

  for (const post of ordered) {
    if (putilovoOffSeasonMatch(post.text) && !offSeasonCard) {
      // Wording matches UNTIL_SEASON_RE; scrapedAt keeps the badge live each hourly run.
      offSeasonCard = importantItem({
        id: 'putilovo-off-season',
        resortId: 'putilovo-park',
        title: 'Спортпарк Путилово: сезон закрыт',
        body: 'Сезон закрыт / закрыто до сезона. В канале парка: снежный сезон закончен, увидимся в следующем сезоне.',
        severity: 'warn',
        sourceUrl: post.url || sourceUrl,
        publishedAt: opts.scrapedAt || nowIso(),
      })
    }

    if (items.length >= limit) continue
    if (!putilovoTelegramPostRelevant(post.text)) continue
    if (post.publishedAt && !isFreshPublishedAt(post.publishedAt, maxAgeDays)) continue

    const { title, body } = putilovoTelegramTitleBody(post.text)
    items.push(
      importantItem({
        id: `putilovo-tg-${post.postId}`,
        resortId: 'putilovo-park',
        title,
        body,
        severity: putilovoTelegramSeverity(post.text),
        sourceUrl: post.url || sourceUrl,
        ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
      }),
    )
  }

  // Stable off-season id (like Drop Park): keep even when the closing post is older than maxAge.
  if (offSeasonCard && !hasRecentPutilovoSession(posts, Date.parse(opts.scrapedAt) || Date.now())) {
    const hasFresherOpen = items.some((i) =>
      putilovoSeasonOpenMatch(`${i.title} ${i.body || ''}`),
    )
    if (!hasFresherOpen) return [offSeasonCard, ...items]
  }

  return items
}

/**
 * Krestovsky TG include: season open/close, streams/schedule, registration, contests.
 * Skip pure photo / «накидаем лайков» fluff.
 * @param {string} text
 */
export function krestovskyTelegramPostRelevant(text) {
  const t = cleanText(text)
  if (!t || t.length < 12) return false

  const schedule =
    /(?:с\s*)?\d{1,2}:\d{2}\s*(?:[-–—]|до)\s*\d{1,2}:\d{2}|поток\S*|регистрац\S*|расписан\S*/i.test(
      t,
    )
  const seasonSlope =
    /сезон\s+(?:закрыт|закончен|открыт|заверш)|закончил\S{0,6}\s+сво[юя]\s+работ|следующ(?:ем|ий)\s+сезон|нет\s+и\s+следа\s+от\s+спота|открыт\S{0,6}\s+спот|ждём\s+вас|ждем\s+вас/i.test(
      t,
    )
  const event =
    /турнир\S*|контест\S*|соревнован\S*|баттл\S*|мастер[-\s]?класс/i.test(t)

  if (!(schedule || seasonSlope || event)) return false

  const fluffOnly =
    /накидаем\s+лайк|подписывайтесь\s+на\s+канал|youtube\.com\/shorts/i.test(t) &&
    !schedule &&
    !seasonSlope &&
    !event

  if (fluffOnly) return false
  return true
}

/**
 * @param {string} text
 */
export function krestovskyOffSeasonMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /закончил\S{0,6}\s+сво[юя]\s+работ\S{0,6}\s+в\s+сезон/i.test(t) ||
    /сезон\s+(?:закрыт|закончен|заверш)/i.test(t) ||
    /нет\s+и\s+следа\s+от\s+спота/i.test(t) ||
    /ожидани\S{0,6}\s+следующ(?:его|ий)\s+сезон/i.test(t) ||
    /увидимся\s+в\s+следующ(?:ем|ий)\s+сезон/i.test(t)
  )
}

/**
 * @param {string} text
 */
export function krestovskySeasonOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  // End-of-season «последние дни работы» is not an open signal.
  if (krestovskyOffSeasonMatch(t)) return false
  return (
    /сезон\s+открыт/i.test(t) ||
    /спот\s+(?:снова\s+)?открыт/i.test(t) ||
    /стартует\s+(?:\S+\s+){0,2}сезон/i.test(t) ||
    /начинаем\s+(?:\S+\s+){0,2}сезон/i.test(t) ||
    /открываем\s+спот/i.test(t)
  )
}

/**
 * @param {string} text
 * @returns {'info' | 'warn'}
 */
function krestovskyTelegramSeverity(text) {
  if (krestovskyOffSeasonMatch(text) || /закрыт|не\s+работает/i.test(text)) return 'warn'
  return 'info'
}

/**
 * @param {string} text
 */
export function krestovskyTelegramTitleBody(text) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => cleanText(l))
    .filter(Boolean)
  let title = (lines[0] || cleanText(text)).trim()
  title = title
    .replace(/^(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+\s*)+/gu, '')
    .replace(/(?:\s*[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}⤵️👇⬇️⬅➡]+)+$/gu, '')
    .trim()
  if (title.length > 140) title = `${title.slice(0, 137).trim()}…`
  if (!/крестовск/i.test(title)) title = `Джиб Спот Крестовский: ${title}`
  const bodyRaw = lines.slice(1).join(' ') || cleanText(text)
  let body = cleanText(bodyRaw)
  if (body.length > 420) body = `${body.slice(0, 417).trim()}…`
  return { title, body }
}

/**
 * Jib Palace (TG @jibpalas): summer brush season closed until spring.
 * Mid-week «не работает» ops posts are not off-season.
 * @param {string} text
 */
export function jibPalaceOffSeasonMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /закрыт\S{0,6}\s+(?:\S+\s+){0,6}(?:летн\S{0,6}\s+)?щ[её]точн\S{0,6}\s+сезон/i.test(t) ||
    /щ[её]точн\S{0,6}\s+сезон\S{0,6}\s+закрыт/i.test(t) ||
    /летн\S{0,6}\s+щ[её]точн\S{0,6}.{0,60}до\s+весн/i.test(t) ||
    /(?:джиб[\s-]*палас|jib\s*palace).{0,80}до\s+весн/i.test(t) ||
    /до\s+весн\S{0,6}.{0,80}(?:джиб[\s-]*палас|jib\s*palace|щ[её]точн)/i.test(t)
  )
}

/**
 * Next summer brush season opening (clears sticky off-season).
 * @param {string} text
 */
export function jibPalaceSeasonOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  if (jibPalaceOffSeasonMatch(t)) return false
  return (
    /открыл\S{0,6}.{0,40}(?:летн\S{0,6}\s+)?щ[её]точн\S{0,6}\s+сезон/i.test(t) ||
    /(?:летн\S{0,6}\s+)?щ[её]точн\S{0,6}\s+сезон\S{0,6}\s+открыт/i.test(t) ||
    /открываем\s+(?:летн\S{0,6}\s+)?щ[её]точн/i.test(t)
  )
}

/**
 * Official TG (@jibpalas) → sticky managed off-season card (if present).
 * Channel ops cards stay in detectChannelNewsFromTelegram; this only owns
 * `jib-palace-off-season` and refreshes publishedAt from scrapedAt each scrape
 * (hanging notice TTL → closure.until_season), like Krestovsky/Lazurnye.
 *
 * @param {string} tgHtml
 * @param {string} sourceUrl
 * @param {{ scrapedAt?: string, channelItems?: object[] }} [opts]
 * @returns {object[]} off-season card only (0 or 1), or [off, ...] when channelItems passed
 */
export function detectJibPalaceTelegramImportant(tgHtml, sourceUrl, opts = {}) {
  const posts = parseTelegramChannelHtml(tgHtml)
  const channelItems = Array.isArray(opts.channelItems) ? opts.channelItems : []
  /** @type {object | null} */
  let offSeasonCard = null

  // Oldest → newest so the latest closing post wins the sourceUrl.
  for (const post of posts) {
    if (!jibPalaceOffSeasonMatch(post.text)) continue
    // Wording avoids brushes.* classification (MH-427 removes those badges);
    // until_season alone is the status for this sticky card.
    offSeasonCard = importantItem({
      id: 'jib-palace-off-season',
      resortId: 'jib-palace',
      title: 'Джиб Палас',
      body: 'Официальное объявление оператора спота: сезон закрыт / закрыто до сезона. Летний сезон закрыт до весны; зимой фигуры в составе Drop Park.',
      severity: 'warn',
      sourceUrl: post.url || sourceUrl,
      publishedAt: opts.scrapedAt || nowIso(),
    })
  }

  if (!offSeasonCard) return [...channelItems]

  const hasFresherOpen = channelItems.some((i) =>
    jibPalaceSeasonOpenMatch(`${i.title || ''} ${i.body || ''}`),
  )
  if (hasFresherOpen) return [...channelItems]
  return [offSeasonCard, ...channelItems]
}

/**
 * Северный склон (TG @Sev_sklon): alpine season still closed until opening news.
 * Prep / «дата открытия будет подтверждена» is not an open signal.
 * @param {string} text
 */
export function severnyOffSeasonMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /сезон.{0,80}(?:пока\s+)?закрыт/i.test(t) ||
    /закрыт[аы]?\s+до\s+сезон/i.test(t) ||
    /сезон\s+(?:закончен|заверш)/i.test(t) ||
    /межсезонь/i.test(t)
  )
}

/**
 * Explicit alpine season / slopes opening (clears sticky off-season).
 * @param {string} text
 */
export function severnySeasonOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  if (severnyOffSeasonMatch(t)) return false
  // Pending date / slope prep must not invent open.
  if (
    /дата\s+открытия\s+будет\s+подтвержд|готовим\s+склон|как\s+только\s+дата\s+открытия/i.test(t)
  ) {
    return false
  }
  return (
    /сезон\s+открыт/i.test(t) ||
    /открываем\s+(?:горнолыжн\S*\s+)?сезон/i.test(t) ||
    /открытие\s+(?:горнолыжн\S*\s+)?сезон/i.test(t) ||
    /стартует\s+(?:\S+\s+){0,2}сезон/i.test(t) ||
    /открываем\s+(?:горнолыжн\S*\s+)?склон/i.test(t) ||
    /склон[ыа]?\s+открыт/i.test(t)
  )
}

/**
 * Official TG (@Sev_sklon) → sticky managed off-season card (if present).
 * Channel ops cards stay in detectChannelNewsFromTelegram; this owns
 * `severny-off-season` and refreshes publishedAt from scrapedAt each scrape.
 *
 * @param {string} tgHtml
 * @param {string} sourceUrl
 * @param {{ scrapedAt?: string, channelItems?: object[] }} [opts]
 */
export function detectSevernyTelegramImportant(tgHtml, sourceUrl, opts = {}) {
  const posts = parseTelegramChannelHtml(tgHtml)
  const channelItems = Array.isArray(opts.channelItems) ? opts.channelItems : []
  /** @type {object | null} */
  let offSeasonCard = null

  for (const post of posts) {
    if (!severnyOffSeasonMatch(post.text)) continue
    offSeasonCard = importantItem({
      id: 'severny-off-season',
      resortId: 'severny-sklon',
      title: 'Северный склон: сезон закрыт',
      body: 'Сезон закрыт / закрыто до сезона. В канале курорта: горнолыжный сезон пока закрыт; дату открытия сообщат отдельно.',
      severity: 'warn',
      sourceUrl: post.url || sourceUrl,
      publishedAt: opts.scrapedAt || nowIso(),
    })
  }

  if (!offSeasonCard) return [...channelItems]

  const hasFresherOpen = channelItems.some((i) =>
    severnySeasonOpenMatch(`${i.title || ''} ${i.body || ''}`),
  )
  if (hasFresherOpen) return [...channelItems]
  return [offSeasonCard, ...channelItems]
}

/**
 * Юкки (VK skyukki): winter alpine season closed until next opening news.
 * Snowmaking / offtopic СТЦ posts are not off-season or open.
 * @param {string} text
 */
export function yukkiOffSeasonMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  const alpine = /горнолыж|склон|сноуборд|зимн\S*\s+сезон/i.test(t)
  if (!alpine) return false
  return (
    /закрыти[еюя]\s+зимн\S*\s+сезон/i.test(t) ||
    /сезон.{0,80}(?:пока\s+)?закрыт/i.test(t) ||
    /закрыт[аы]?\s+до\s+сезон/i.test(t) ||
    /сезон\s+(?:закончен|заверш)/i.test(t) ||
    /в\s+следующ(?:ем|ий)\s+сезон/i.test(t) ||
    /межсезонь/i.test(t)
  )
}

/**
 * Explicit alpine season / slopes opening (clears sticky off-season).
 * @param {string} text
 */
export function yukkiSeasonOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  if (yukkiOffSeasonMatch(t)) return false
  // Snowmaking / prep alone must not invent open.
  if (
    /оснежен|снежн\w+\s+пушк|готовим\s+склон/i.test(t) &&
    !/сезон\s+открыт|открываем\s+сезон|склон[ыа]?\s+открыт|открываем\s+(?:\S+\s+){0,2}склон|открытие\s+(?:\S+\s+){0,2}склон/i.test(
      t,
    )
  ) {
    return false
  }
  return (
    /сезон\s+открыт/i.test(t) ||
    /открываем\s+(?:горнолыжн\S*\s+)?сезон/i.test(t) ||
    /открытие\s+(?:горнолыжн\S*\s+|зимн\S*\s+)?сезон/i.test(t) ||
    /стартует\s+(?:\S+\s+){0,2}сезон/i.test(t) ||
    // «открываем учебный склон» / «Открытие учебного склона» (live wall-3007).
    /открываем\s+(?:\S+\s+){0,2}склон/i.test(t) ||
    /открытие\s+(?:\S+\s+){0,2}склон/i.test(t) ||
    /склон[ыа]?\s+открыт/i.test(t)
  )
}

/**
 * Official VK (skyukki) → sticky managed off-season card.
 * Channel ops cards stay in detectChannelNewsFromVk; this owns
 * `yukki-off-season` and refreshes publishedAt from scrapedAt each scrape.
 *
 * The wall contains many unrelated sports. A missing alpine post is not
 * evidence of closure.
 *
 * @param {string} vkHtml
 * @param {string} sourceUrl
 * @param {{ scrapedAt?: string, channelItems?: object[] }} [opts]
 */
export function detectYukkiVkImportant(vkHtml, sourceUrl, opts = {}) {
  const posts = parseVkCommunityHtml(vkHtml)
  const channelItems = Array.isArray(opts.channelItems) ? opts.channelItems : []

  const hasFresherOpen =
    channelItems.some((i) => yukkiSeasonOpenMatch(`${i.title || ''} ${i.body || ''}`)) ||
    posts.some((p) => yukkiSeasonOpenMatch(p.text))
  if (hasFresherOpen) return [...channelItems]

  /** @type {object | null} */
  let closingPost = null
  // Oldest → newest so the latest closing post wins the sourceUrl.
  for (const post of [...posts].reverse()) {
    if (!yukkiOffSeasonMatch(post.text)) continue
    closingPost = post
  }

  if (!closingPost) return [...channelItems]
  const offSeasonCard = importantItem({
    id: 'yukki-off-season',
    resortId: 'yukki',
    title: 'Юкки: сезон закрыт',
    body: 'Сезон закрыт / закрыто до сезона. В паблике курорта: зимний сезон на горнолыжных склонах закрыт до следующего сезона.',
    severity: 'warn',
    sourceUrl: closingPost?.url || sourceUrl,
    publishedAt: opts.scrapedAt || nowIso(),
  })
  return [offSeasonCard, ...channelItems]
}

/**
 * Official TG (@spotkrestovskiy / t.me/s/spotkrestovskiy) → filtered «Важное».
 * Managed off-season card refreshes publishedAt from scrapedAt each successful
 * scrape (hanging notice TTL → closure.until_season), like Lazurnye.
 *
 * @param {string} tgHtml
 * @param {string} sourceUrl
 * @param {{ maxAgeDays?: number, limit?: number, scrapedAt?: string, seasonSummary?: string }} [opts]
 */
export function detectKrestovskyTelegramImportant(tgHtml, sourceUrl, opts = {}) {
  const posts = parseTelegramChannelHtml(tgHtml)
  const maxAgeDays = opts.maxAgeDays ?? IMPORTANT_NEWS_MAX_AGE_DAYS
  const limit = opts.limit ?? KRESTOVSKY_TG_IMPORTANT_LIMIT
  /** @type {object[]} */
  const items = []

  const ordered = [...posts].reverse()
  /** @type {object | null} */
  let offSeasonCard = null

  for (const post of ordered) {
    if (krestovskyOffSeasonMatch(post.text) && !offSeasonCard) {
      const seasonBit = opts.seasonSummary
        ? ` Сезон по сайту: ${opts.seasonSummary}.`
        : ''
      offSeasonCard = importantItem({
        id: 'krestovsky-off-season',
        resortId: 'krestovsky',
        title: 'Джиб Спот Крестовский: сезон закрыт',
        body: `Сезон закрыт / закрыто до сезона.${seasonBit} Сейчас спот закрыт.`,
        severity: 'warn',
        sourceUrl: post.url || sourceUrl,
        publishedAt: opts.scrapedAt || nowIso(),
      })
    }

    if (items.length >= limit) continue
    if (!krestovskyTelegramPostRelevant(post.text)) continue
    if (post.publishedAt && !isFreshPublishedAt(post.publishedAt, maxAgeDays)) continue

    const { title, body } = krestovskyTelegramTitleBody(post.text)
    items.push(
      importantItem({
        id: `krestovsky-tg-${post.postId}`,
        resortId: 'krestovsky',
        title,
        body,
        severity: krestovskyTelegramSeverity(post.text),
        sourceUrl: post.url || sourceUrl,
        ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
      }),
    )
  }

  if (offSeasonCard) {
    const hasFresherOpen = items.some((i) =>
      krestovskySeasonOpenMatch(`${i.title} ${i.body || ''}`),
    )
    if (!hasFresherOpen) return [offSeasonCard, ...items]
  }

  return items
}

/**
 * Parse Tilda feed JSON (krasnoeozero.ru/events/news/) into plain texts for dedupe.
 * Fail-soft: bad JSON → [].
 * @param {string} jsonText
 * @returns {string[]}
 */
export function parseKrasnoeSiteNewsTexts(jsonText) {
  if (!jsonText) return []
  try {
    const data = JSON.parse(jsonText)
    const posts = Array.isArray(data?.posts) ? data.posts : []
    /** @type {string[]} */
    const out = []
    for (const p of posts) {
      const title = cleanText(p?.title || '')
      const descr = cleanText(p?.descr || p?.description || '')
      if (title) out.push(title)
      if (descr && descr.length >= 8) out.push(descr)
    }
    return out
  } catch {
    return []
  }
}

/**
 * Weekday partial-lifts notice on Tuutari /prices/lift/.
 * @param {string} text
 */
export function tuutariPartialLiftsMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /открыты\s+центральн[а-я]*\s+склон/i.test(t) &&
    /подъ[её]мник/i.test(t) &&
    (/по\s+мере\s+наполняемост/i.test(t) ||
      /будут\s+включаться/i.test(t) ||
      /№\s*3\s*и\s*№\s*4/i.test(t))
  )
}

/**
 * Extract the weekday central-slopes / lifts №3–№4 notice from the lift board.
 * Fail-soft: malformed HTML → null.
 * @param {string} pricesHtml
 * @returns {string | null}
 */
export function extractTuutariLiftPartialNotice(pricesHtml) {
  if (!pricesHtml) return null
  try {
    const text = cleanText(loadHtml(pricesHtml)('body').text())
    if (!text || !tuutariPartialLiftsMatch(text)) return null
    const m =
      text.match(
        /В\s+будние\s+дни\s+для\s+вас\s+открыты\s+центральные\s+склоны[^.]{0,160}\.\s*Подъ[её]мники\s*№\s*3\s*и\s*№\s*4\s+будут\s+включаться\s+по\s+мере\s+наполняемости[^.]{0,100}\./i,
      ) ||
      text.match(/В\s+будние\s+дни.{0,320}наполняемости[^.]{0,100}\./i)
    return m ? cleanText(m[0]) : null
  } catch {
    return null
  }
}

/**
 * Open-ended partial from lift prices notice. publishedAt refreshes every
 * successful scrape while the notice hangs («по мере наполняемости»).
 * @param {string} pricesHtml
 * @param {string} sourceUrl
 * @param {{ scrapedAt?: string }} [opts]
 */
function detectTuutariLiftsPartial(pricesHtml, sourceUrl, opts = {}) {
  const body = extractTuutariLiftPartialNotice(pricesHtml)
  if (!body) return null
  return importantItem({
    id: 'tuutari-lifts-partial',
    resortId: 'tuutari-park',
    title: 'Туутари-парк: частичная работа подъёмников',
    body,
    severity: 'warn',
    sourceUrl,
    publishedAt: opts.scrapedAt || nowIso(),
  })
}

/**
 * Tuutari «Важное»: news listing season prep/open; lift prices may emit
 * a weekday partial-lifts warning.
 * Accepts a single HTML string (news, legacy) or `{ newsHtml, pricesHtml }`.
 *
 * @param {string | { newsHtml?: string, pricesHtml?: string }} htmlOrPages
 * @param {string} sourceUrl
 * @param {{ lastModified?: string | null, pricesUrl?: string, scrapedAt?: string }} [opts]
 */
export function detectTuutariImportant(htmlOrPages, sourceUrl, opts = {}) {
  const pages =
    typeof htmlOrPages === 'string'
      ? { newsHtml: htmlOrPages, pricesHtml: '' }
      : {
          newsHtml: htmlOrPages?.newsHtml || '',
          pricesHtml: htmlOrPages?.pricesHtml || '',
        }

  /** @type {object[]} */
  const out = []
  const newsHtml = pages.newsHtml || ''
  const text = cleanText(loadHtml(newsHtml || '<body></body>')('body').text())
  const items = parseDatedNewsItems(text)
  const open = items.find(
    (it) =>
      isFreshPublishedAt(it.publishedAt) &&
      (/открытие\s+сезон/i.test(it.title) ||
        /открыт[ыа]?\s+(?:детский|учебный|центральный|первый).{0,40}склон/i.test(it.title) ||
        /горнолыжн\w+\s+сезон\s+открыт/i.test(it.title)),
  )
  if (open) {
    out.push(
      importantItem({
        id: 'tuutari-season-open',
        resortId: 'tuutari-park',
        title: 'Туутари-парк: открытие сезона',
        body: 'В официальных новостях курорта есть сообщение об открытии склонов.',
        severity: 'info',
        sourceUrl,
        publishedAt: open.publishedAt,
      }),
    )
  } else {
    const prep = items.find(
      (it) =>
        isFreshPublishedAt(it.publishedAt) &&
        (/сезон\s+20\d{2}\s*[-–—]\s*20\d{2}/i.test(it.title) ||
          /ждём?\s+первых\s+мороз/i.test(it.title) ||
          /ждем\s+первых\s+мороз/i.test(it.title) ||
          /подготовк\w+\s+к\s+(?:новому\s+)?сезон/i.test(it.title)),
    )
    if (prep) {
      out.push(
        importantItem({
          id: 'tuutari-season-prep',
          resortId: 'tuutari-park',
          title: 'Туутари-парк: готовимся к сезону',
          body: 'В новостях курорта — подготовка к горнолыжному сезону.',
          severity: 'info',
          sourceUrl,
          publishedAt: prep.publishedAt,
        }),
      )
    } else if (
      /сезон\s+20\d{2}\s*[-–—]\s*20\d{2}.{0,80}мороз/i.test(text) ||
      /ждём?\s+первых\s+мороз/i.test(text)
    ) {
      // Fallback: undated blob still carries the headline (rare).
      const publishedAt =
        extractPublishedAtFromHtml(newsHtml) || httpDateToIso(opts.lastModified) || null
      if (!publishedAt || isFreshPublishedAt(publishedAt)) {
        out.push(
          importantItem({
            id: 'tuutari-season-prep',
            resortId: 'tuutari-park',
            title: 'Туутари-парк: готовимся к сезону',
            body: 'В новостях курорта — подготовка к горнолыжному сезону.',
            severity: 'info',
            sourceUrl,
            ...(publishedAt ? { publishedAt } : {}),
          }),
        )
      }
    }
  }

  const partial = detectTuutariLiftsPartial(
    pages.pricesHtml,
    opts.pricesUrl || sourceUrl,
    opts,
  )
  if (partial) out.push(partial)

  return out
}

/**
 * Snezhny: fresh «режим работы склонов» / weather shortened day from news or hours post.
 * @param {string} html
 * @param {string} sourceUrl
 * @param {{ lastModified?: string | null }} [opts]
 */
export function detectSnezhnyImportant(html, sourceUrl, opts = {}) {
  const text = cleanText(loadHtml(html)('body').text())
  const publishedAt =
    extractPublishedAtFromHtml(html) ||
    (() => {
      const m = text.match(/(\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s*,?\s*20\d{2})/i)
      if (!m) return null
      // WP often prints «10 декабря, 2025» near the title — not always DD.MM.YYYY.
      return httpDateToIso(opts.lastModified)
    })() ||
    httpDateToIso(opts.lastModified) ||
    null

  // Prefer dated listing items when scanning the news index.
  const dated = parseDatedNewsItems(text).find(
    (it) =>
      isFreshPublishedAt(it.publishedAt) &&
      (/режим\s+работы\s+склон/i.test(it.title) ||
        /аномально\s+тёпл/i.test(it.title) ||
        /аномально\s+тепл/i.test(it.title) ||
        /склон[ыа]?\s+закрыт/i.test(it.title) ||
        /будет\s+работать\s+до/i.test(it.title)),
  )
  if (dated) {
    return [
      importantItem({
        id: 'snezhny-hours-notice',
        resortId: 'snezhny',
        title: 'Снежный: изменение режима склонов',
        body: 'В новостях курорта есть актуальное сообщение о режиме работы склонов.',
        severity: 'warn',
        sourceUrl,
        publishedAt: dated.publishedAt,
      }),
    ]
  }

  const weatherNotice =
    /аномально\s+тёпл/i.test(text) ||
    /аномально\s+тепл/i.test(text) ||
    (/режим\s+работы\s+склон/i.test(text) && /будет\s+работать\s+до/i.test(text)) ||
    (/горнолыжный\s+комплекс.{0,40}будет\s+работать\s+до/i.test(text) && /погод/i.test(text))

  if (!weatherNotice) return []
  // Without a fresh date, do not revive last-season weather posts.
  if (publishedAt && !isFreshPublishedAt(publishedAt, 21)) return []
  if (!publishedAt) return []

  return [
    importantItem({
      id: 'snezhny-hours-notice',
      resortId: 'snezhny',
      title: 'Снежный: изменение режима склонов',
      body: 'На сайте курорта есть сообщение об особом режиме работы склонов (погода). Перед выездом уточните актуальность.',
      severity: 'warn',
      sourceUrl,
      publishedAt,
    }),
  ]
}

/**
 * MountHunt-authored Drop Park open day (YYYY-MM-DD, Europe/Moscow calendar).
 * Wins over stale prior-season «закончен» in TG about until 2026/27 is finished.
 */
export const DROP_PARK_SEASON_OPEN_YMD = '2026-11-27'

/**
 * @param {string} ymd YYYY-MM-DD
 * @returns {string} DD.MM.YYYY
 */
function formatRuDayMonthYear(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!m) return ymd
  return `${m[3]}.${m[2]}.${m[1]}`
}

/**
 * @param {string} text
 */
function dropParkSeasonOpenMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /сезон\s+20\d{2}\s*\/\s*20\d{2}\s+открыт/i.test(t) ||
    /горнолыжн(?:ый|ого|ому)?\s+сезон\s+открыт/i.test(t) ||
    /сезон\s+открыт/i.test(t) ||
    /сноупарк.{0,40}открыт/i.test(t) ||
    /открытие\s+сезон/i.test(t)
  )
}

/**
 * @param {string} text
 */
function dropParkOffSeasonMatch(text) {
  const t = cleanText(text)
  if (!t) return false
  return /сезон\s+[\d/]+\s+закончен/i.test(t) || /сезон\s+закрыт/i.test(t)
}

/**
 * True when copy ends the *current* (2026/27) Drop Park season — not prior 2025/26.
 * @param {string} text
 */
function dropParkCurrentSeasonFinished(text) {
  const t = cleanText(text)
  if (!t) return false
  return (
    /сезон\s+2026\s*\/\s*0?27\s+закончен/i.test(t) ||
    /сезон\s+2026\s*\/\s*2027\s+закончен/i.test(t) ||
    /снежн(?:ый|ого)?\s+сезон\s+2026.{0,12}закончен/i.test(t)
  )
}

/**
 * @param {string} sourceUrl
 * @param {{ pageUrl?: string, tgUrl?: string }} [opts]
 */
function dropParkSeasonOpenItem(sourceUrl, opts = {}) {
  const label = formatRuDayMonthYear(DROP_PARK_SEASON_OPEN_YMD)
  return importantItem({
    id: 'drop-season-open',
    resortId: 'drop-park',
    title: 'Drop Park: открытие сезона',
    body: `${label} стартует зимний сезон на сноупарке Drop Park.`,
    severity: 'info',
    sourceUrl: opts.pageUrl || opts.tgUrl || sourceUrl,
    publishedAt: `${DROP_PARK_SEASON_OPEN_YMD}T00:00:00Z`,
  })
}

/**
 * Drop Park: authored / live open wins; else off-season from TG about / page.
 *
 * Fail-soft: without a successful TG fetch, do not treat an empty match as
 * authoritative clear of managed Drop Park ids (signal lives in TG about). Page-only
 * open/off-season text may still clear/upsert.
 *
 * @param {string | { pageHtml?: string, tgHtml?: string }} htmlOrPages
 * @param {string} sourceUrl
 * @param {{ pageUrl?: string, tgUrl?: string, lastModified?: string | null, tgFetched?: boolean, pageFetched?: boolean }} [opts]
 * @returns {{ items: object[], ok: boolean }}
 */
export function detectDropParkImportant(htmlOrPages, sourceUrl, opts = {}) {
  const pages =
    typeof htmlOrPages === 'string'
      ? { pageHtml: htmlOrPages, tgHtml: '' }
      : { pageHtml: htmlOrPages?.pageHtml || '', tgHtml: htmlOrPages?.tgHtml || '' }
  const pageFetched = opts.pageFetched ?? Boolean(pages.pageHtml)
  const tgFetched = opts.tgFetched ?? Boolean(pages.tgHtml)
  const pageText = cleanText(loadHtml(pages.pageHtml || '<body></body>')('body').text())
  const tgText = cleanText(loadHtml(pages.tgHtml || '<body></body>')('body').text())
  const combined = [pageText, tgText].filter(Boolean).join('\n')

  // End of 2026/27 season → off-season (overrides authored open).
  if (dropParkCurrentSeasonFinished(combined)) {
    const publishedAt =
      extractPublishedAtFromHtml(pages.tgHtml) ||
      extractPublishedAtFromHtml(pages.pageHtml) ||
      httpDateToIso(opts.lastModified) ||
      null
    return {
      ok: true,
      items: [
        importantItem({
          id: 'drop-off-season',
          resortId: 'drop-park',
          title: 'Drop Park: межсезонье',
          body: 'В официальном канале парка указано, что прошлый снежный сезон закончен.',
          severity: 'info',
          sourceUrl: opts.tgUrl || sourceUrl,
          ...(publishedAt ? { publishedAt } : {}),
        }),
      ],
    }
  }

  // Live open copy or MountHunt-authored 27.11.2026 open — keep news + season badge.
  if (dropParkSeasonOpenMatch(combined) || DROP_PARK_SEASON_OPEN_YMD) {
    return { ok: true, items: [dropParkSeasonOpenItem(sourceUrl, opts)] }
  }

  if (dropParkOffSeasonMatch(tgText) || dropParkOffSeasonMatch(pageText)) {
    const publishedAt =
      extractPublishedAtFromHtml(pages.tgHtml) ||
      extractPublishedAtFromHtml(pages.pageHtml) ||
      httpDateToIso(opts.lastModified) ||
      null
    return {
      ok: true,
      items: [
        importantItem({
          id: 'drop-off-season',
          resortId: 'drop-park',
          title: 'Drop Park: межсезонье',
          body: 'В официальном канале парка указано, что прошлый снежный сезон закончен.',
          severity: 'info',
          sourceUrl: opts.tgUrl || sourceUrl,
          ...(publishedAt ? { publishedAt } : {}),
        }),
      ],
    }
  }

  // No open/off-season signal. Clearing managed ids requires an authoritative TG read
  // (or both sources unavailable is also non-authoritative → keep previous).
  if (!tgFetched || (!pageFetched && !tgFetched)) {
    return { ok: false, items: [] }
  }

  return { ok: true, items: [] }
}

// The current lifts table takes precedence over a dated season announcement.
export function detectPuhtolovaImportant(newsHtml, sourceUrl, opts = {}) {
  const resortId = 'puhtolova-gora'
  const table = opts.hoursHtml && parsePuhtolovaWorking(opts.hoursHtml)
  if (table) {
    const title = table.partial ? 'частичная работа склонов' : table.open ? 'склоны открыты' : 'склоны закрыты'
    return [importantItem({
      id: table.open ? 'puhtolova-season-open' : 'puhtolova-slopes-closed',
      resortId,
      title: 'Пухтолова гора: ' + title,
      body: table.body,
      severity: table.open && !table.partial ? 'info' : 'warn',
      sourceUrl: PUHT_HOURS_URL,
      publishedAt: opts.scrapedAt || nowIso(),
    })]
  }

  const $ = loadHtml(newsHtml || '<body></body>')
  $('p,br,li,div').before(' ')
  const nowMs = Date.parse(opts.scrapedAt || nowIso())
  const items = parseDatedNewsItems($('body').text())
    .filter(it => isFreshPublishedAt(it.publishedAt, IMPORTANT_NEWS_MAX_AGE_DAYS, nowMs)
      && Date.parse(it.publishedAt) <= nowMs)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  for (const { title, publishedAt } of items) {
    const closed = /(?:горнолыжный|зимний) сезон (?:закрыт|заверш[её]н)|склоны закрыты до сезона/i.test(title)
    const open = /открытие (?:горнолыжного |зимнего )?сезона|открытие центрального склона|склон[ы]? открыт|горнолыжный сезон (?:уже )?открыт/i.test(title)
    if (!open && !closed) continue
    return [importantItem({
      id: closed ? 'puhtolova-off-season' : 'puhtolova-season-open',
      resortId,
      title: closed ? 'Пухтолова гора: сезон закрыт' : 'Пухтолова гора: открытие сезона',
      body: title,
      severity: closed ? 'warn' : 'info',
      sourceUrl,
      publishedAt,
    })]
  }
  return []
}

/**
 * Lazurnye: home banner still primary; news may announce opening (clears closed).
 * @param {string | { homeHtml?: string, newsHtml?: string }} htmlOrPages
 * @param {string} sourceUrl
 * @param {{ lastModified?: string | null, homeUrl?: string, newsUrl?: string, scrapedAt?: string }} [opts]
 */
export function detectLazurnyeImportantFromPages(htmlOrPages, sourceUrl, opts = {}) {
  const pages =
    typeof htmlOrPages === 'string'
      ? { homeHtml: htmlOrPages, newsHtml: '' }
      : { homeHtml: htmlOrPages?.homeHtml || '', newsHtml: htmlOrPages?.newsHtml || '' }

  const newsText = cleanText(loadHtml(pages.newsHtml || '<body></body>')('body').text())
  const newsItems = parseDatedNewsItems(newsText)
  const open = newsItems.find(
    (it) =>
      isFreshPublishedAt(it.publishedAt) &&
      (/открывает\s+сезон/i.test(it.title) ||
        /открытие.{0,40}сезон/i.test(it.title) ||
        /сезон\s+открыт/i.test(it.title)),
  )
  if (open) {
    return [
      importantItem({
        id: 'lazurnye-season-open',
        resortId: 'lazurnye-ozera',
        title: 'Лазурные озёра: открытие сезона',
        body: 'В новостях курорта есть сообщение об открытии сезона.',
        severity: 'info',
        sourceUrl: opts.newsUrl || sourceUrl,
        publishedAt: open.publishedAt,
      }),
    ]
  }

  return detectLazurnyeImportant(pages.homeHtml || '', opts.homeUrl || sourceUrl, opts)
}

/**
 * Fail-soft merge:
 * - successful resort checks clear that resort's managed ids, then upsert new items
 * - `preserveManagedIds` skips clearing those managed ids (e.g. prices page down)
 * - managed id prefixes (Telegram posts) clear unless `clearPrefixes: false`
 * - failed checks leave previous managed ids untouched
 * - chrome notes (mvp-data-note) always refreshed when provided
 * - publishedAt preserved from previous item when the new scrape has none
 *
 * @param {object[]} prev
 * @param {{ resortId: string, ok: boolean, items?: object[], error?: string, clearPrefixes?: boolean, preserveManagedIds?: string[] }[]} results
 * @param {{ chromeNote?: object | null }} [opts]
 */
export function mergeImportantFailSoft(prev, results, opts = {}) {
  const byId = new Map((Array.isArray(prev) ? prev : []).map((i) => [i.id, i]))

  for (const result of results) {
    const managed = MANAGED_IMPORTANT_IDS[result.resortId] || []
    if (!result.ok) continue
    const preserve = new Set(result.preserveManagedIds || [])
    for (const id of managed) {
      if (preserve.has(id)) continue
      byId.delete(id)
    }
    const clearPrefixes = result.clearPrefixes !== false
    if (clearPrefixes) {
      const prefixes = MANAGED_IMPORTANT_PREFIXES[result.resortId] || []
      if (prefixes.length) {
        for (const id of [...byId.keys()]) {
          if (prefixes.some((p) => id.startsWith(p))) byId.delete(id)
        }
      }
    }
    for (const item of result.items || []) {
      if (!item?.id) continue
      // Managed ids were just cleared from byId — read prior publishedAt from prev.
      const prior = Array.isArray(prev) ? prev.find((p) => p.id === item.id) : null
      const merged = { ...item }
      // Explicit null/empty clears a stale publishedAt; omitted key preserves prior.
      if (Object.prototype.hasOwnProperty.call(item, 'publishedAt')) {
        if (item.publishedAt) merged.publishedAt = item.publishedAt
        else delete merged.publishedAt
      } else if (prior?.publishedAt) {
        merged.publishedAt = prior.publishedAt
      } else {
        delete merged.publishedAt
      }
      byId.set(item.id, merged)
    }
  }

  if (opts.chromeNote?.id) {
    byId.set(opts.chromeNote.id, opts.chromeNote)
  }

  // Cross-source collision: same URL / near-duplicate title+body → keep one card.
  return dedupeImportantNewsItems([...byId.values()])
}

/**
 * Daily full scrape helper: treat every target that returned (even with empty important)
 * as a successful clear for its managed ids when the resort scrape did not hard-fail.
 * `importantInconclusive: true` keeps previous managed ids (e.g. Drop Park TG down).
 * Channel prefixes (`*-tg-` / `*-vk-`) clear only when `clearImportantPrefixes: true`
 * (resort re-fetched channels). Omitting the flag keeps hourly channel cards.
 *
 * @param {object[]} prev
 * @param {object[]} importantAdds
 * @param {{ id: string, error?: string | null, prices?: string | null, hours?: string | null, importantInconclusive?: boolean, clearImportantPrefixes?: boolean }[]} scrapeResults
 */
export function mergeImportantFromDailyScrape(prev, importantAdds, scrapeResults) {
  const results = []
  const addsByResort = new Map()
  for (const item of importantAdds || []) {
    if (!item?.resortId) continue
    const list = addsByResort.get(item.resortId) || []
    list.push(item)
    addsByResort.set(item.resortId, list)
  }

  for (const r of scrapeResults || []) {
    const hardFail = Boolean(r.error) || r.prices === 'failed'
    if (!MANAGED_IMPORTANT_IDS[r.id] && !MANAGED_IMPORTANT_PREFIXES[r.id]) continue
    results.push({
      resortId: r.id,
      ok: !hardFail && !r.importantInconclusive,
      items: addsByResort.get(r.id) || [],
      error: r.error || undefined,
      // Opt-in only: daily waves often skip channel-news; default true wiped hourly TG/VK cards.
      clearPrefixes: r.clearImportantPrefixes === true,
    })
  }

  // Also upsert any important items for resorts without managed-id registry.
  for (const [resortId, items] of addsByResort) {
    if (MANAGED_IMPORTANT_IDS[resortId] || MANAGED_IMPORTANT_PREFIXES[resortId]) continue
    results.push({ resortId, ok: true, items })
  }

  return mergeImportantFailSoft(prev, results, {
    chromeNote: importantItem({
      id: 'mvp-data-note',
      title: 'Данные обновляются регулярно',
      body: 'Цены и часы — дважды в день (около 10:00 и 22:00 МСК); блок «Важное» — примерно каждый час с официальных страниц курортов.',
      severity: 'info',
    }),
  })
}
