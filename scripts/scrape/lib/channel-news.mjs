/**
 * Shared Telegram / VK channel → «Важное» / news cards for all resorts.
 * Prefer existing t.me/s HTML + VK SSR patterns; fail-soft per source.
 */
import { fetchUrlResult, sleep, VK_FETCH_UA } from './http.mjs'
import {
  IMPORTANT_NEWS_MAX_AGE_DAYS,
  importantItem,
  isFreshPublishedAt,
} from './important.mjs'
import { dedupeImportantNewsItems, isNewsCollision, normalizeNewsUrl } from './news-dedupe.mjs'
import { cleanText } from './parse.mjs'
import { isDuplicateOfSiteNews, parseTelegramChannelHtml } from './telegram.mjs'
import {
  listVkWallPostRefs,
  mergeVkCommunityWithWallHydration,
  parseVkCommunityHtml,
  vkCommunityUrl,
} from './vk.mjs'

export { dedupeImportantNewsItems, isNewsCollision, normalizeNewsUrl }

/** Cap channel-derived cards per source (TG or VK) per scrape. */
export const CHANNEL_NEWS_LIMIT = 5

/**
 * Official TG / VK screens from seed `community_links` (active resorts).
 * `skipTelegram: true` — resort already has a specialized TG detector.
 * @type {readonly {
 *   resortId: string,
 *   name: string,
 *   telegram?: string | null,
 *   vk?: string | null,
 *   skipTelegram?: boolean,
 *   idPrefix: string,
 * }[]}
 */
export const RESORT_CHANNEL_SOURCES = Object.freeze([
  {
    resortId: 'okhta-park',
    name: 'Охта-Парк',
    telegram: 'OhtaPark',
    vk: 'ohtapark',
    idPrefix: 'okhta',
  },
  {
    resortId: 'igora',
    name: 'Игора',
    telegram: 'igora_kurort',
    vk: 'igora_kurort',
    idPrefix: 'igora',
  },
  {
    resortId: 'tuutari-park',
    name: 'Туутари-парк',
    telegram: 'tuutaripark',
    vk: 'tyytari_activity',
    idPrefix: 'tuutari',
  },
  {
    resortId: 'krasnoe-ozero',
    name: 'Красное озеро',
    telegram: 'redlakeclub',
    vk: 'redlakeclub',
    skipTelegram: true,
    idPrefix: 'krasnoe',
  },
  {
    resortId: 'zolotaya-dolina',
    name: 'Золотая Долина',
    telegram: 'zoldoll',
    vk: 'zoldol_official',
    idPrefix: 'zoldol',
  },
  {
    resortId: 'snezhny',
    name: 'Снежный',
    telegram: 'kurort_snegny',
    vk: 'kurort_snegny',
    idPrefix: 'snezhny',
  },
  {
    resortId: 'severny-sklon',
    name: 'Северный склон',
    // Primary news: official channel https://t.me/Sev_sklon (VK ssklon secondary).
    telegram: 'Sev_sklon',
    vk: 'ssklon',
    idPrefix: 'severny',
  },
  {
    resortId: 'puhtolova-gora',
    name: 'Пухтолова гора',
    telegram: null,
    // Primary news: https://vk.ru/puhgora (same community as club313388).
    vk: 'puhgora',
    idPrefix: 'puhtolova',
  },
  {
    resortId: 'yukki',
    name: 'Юкки',
    telegram: null,
    vk: 'skyukki',
    idPrefix: 'yukki',
  },
  {
    resortId: 'lazurnye-ozera',
    name: 'Лазурные озёра',
    telegram: 'lazoorsnow',
    vk: 'lazurnyi_spb',
    idPrefix: 'lazurnye',
  },
  {
    resortId: 'drop-park',
    name: 'Drop Park',
    telegram: 'dropsnowpark',
    vk: null,
    idPrefix: 'drop',
  },
  {
    resortId: 'putilovo-park',
    name: 'Спортпарк Путилово',
    telegram: 'SPORTPARKPUTILOVO',
    vk: null,
    skipTelegram: true,
    idPrefix: 'putilovo',
  },
  {
    resortId: 'krestovsky',
    name: 'Джиб Спот Крестовский',
    telegram: 'spotkrestovskiy',
    // VK федерации — в community_links; TG cards владеет detectKrestovskyTelegramImportant.
    vk: null,
    skipTelegram: true,
    idPrefix: 'krestovsky',
  },
  {
    resortId: 'progression-spot',
    name: 'Progression Spot',
    telegram: null,
    vk: 'progression_spot',
    idPrefix: 'progression',
  },
  {
    resortId: 'jib-palace',
    name: 'Джиб Палас',
    telegram: 'jibpalas',
    vk: null,
    idPrefix: 'jib',
  },
])

/**
 * Managed id prefixes for channel cards (`{prefix}-tg-`, `{prefix}-vk-`).
 * @returns {Readonly<Record<string, readonly string[]>>}
 */
export function channelManagedPrefixes() {
  /** @type {Record<string, string[]>} */
  const out = {}
  for (const src of RESORT_CHANNEL_SOURCES) {
    const list = out[src.resortId] || (out[src.resortId] = [])
    if (src.telegram && !src.skipTelegram) list.push(`${src.idPrefix}-tg-`)
    if (src.vk) list.push(`${src.idPrefix}-vk-`)
    // Krasnoe VK uses krasnoe-vk- alongside existing krasnoe-tg-.
    if (src.resortId === 'krasnoe-ozero' && src.vk) {
      if (!list.includes('krasnoe-vk-')) list.push('krasnoe-vk-')
    }
  }
  return Object.freeze(
    Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Object.freeze([...new Set(v)])])),
  )
}

/** Cyrillic-safe letter run (JS `\\w` is ASCII-only without the unicode flag). */
const YK = '[а-яёa-z]*'

/**
 * Yukki VK (skyukki) dictionary: alpine slopes / resort ops only.
 * Rejects GAУ offtopic (выборы, диктант, лук, вечеринки, праздники)
 * even when the shared channel filter would keep them via hours/competition cues.
 * @param {string} text
 */
export function yukkiVkPostRelevant(text) {
  const t = cleanText(text)
  if (!t || t.length < 12) return false

  // Hard rejects — multi-sport complex posts that are not ski-slope ops.
  // Avoid bare «выбор*» (false positive on «Выборг»).
  if (
    new RegExp(
      `выборы|голосован${YK}|избирательн${YK}|госдум|законодательн${YK}\\s+собрани|#едг|#выбираемвместе`,
      'i',
    ).test(t)
  ) {
    return false
  }
  if (new RegExp(`спортивн${YK}\\s+диктант|sportdiktant`, 'i').test(t)) return false
  if (
    new RegExp(
      `стрельб${YK}\\s+из\\s+лук|из\\s+лук[аи]|арбалет|дух\\s+лес[аы]|сфслло|3d\\s*стрельб`,
      'i',
    ).test(t)
  ) {
    return false
  }
  if (/вечер[ия]нк|дискотек|танцпол|банкет(?!\s+на\s+склон)|корпоратив/i.test(t)) {
    return false
  }
  if (
    new RegExp(
      `день\\s+матер|день\\s+знан|день\\s+молодеж|день\\s+росс|день\\s+побед|день\\s+физкультур|с\\s+днём\\s+рожден|поздравляем\\s+вас\\s+с\\s+днём|живопис|сериал|беспилотник|бпла|гто|тхэквондо`,
      'i',
    ).test(t)
  ) {
    return false
  }
  // Nordic racing at the complex without alpine slope cues.
  if (
    new RegExp(`лыжн${YK}\\s+гонк|гонк${YK}\\s+на\\s+лыж|двоебор|прыжк${YK}\\s+на\\s+лыж`, 'i').test(
      t,
    ) &&
    !new RegExp(`горнолыж|сноуборд|склон|учебн${YK}\\s+склон|основн${YK}\\s+склон`, 'i').test(t)
  ) {
    return false
  }

  const alpineCue = new RegExp(
    `горнолыж|сноуборд|склон|учебн${YK}\\s+склон|основн${YK}\\s+склон|тюбинг|ватрушк|прокат\\s+снаряжен|прейскурант|искусственн${YK}\\s+оснежен|снежн${YK}\\s+пушк|кат[ае]ни[еюя]\\s+на\\s+(?:горн${YK}\\s+)?лыж|хруст\\s+снега\\s+под\\s+кантом`,
    'i',
  ).test(t)
  const slopeOps = new RegExp(
    `(?:склон${YK}|трасс${YK}).{0,40}(?:открыт|закрыт|работает|не\\s+работает|готов)|(?:открыт|закрыт|работает).{0,40}(?:склон|трасс)|закрыти${YK}\\s+зимн${YK}\\s+сезон|открыти${YK}\\s+зимн${YK}\\s+сезон|зимн${YK}\\s+сезон\\s+(?:20\\d{2}.{0,12})?(?:открыт|закрыт|закончен)|на\\s+склон${YK}.{0,40}снег|ещ[её]\\s+много\\s+снег`,
    'i',
  ).test(t)
  const lift = new RegExp(
    `подъ[её]мник${YK}.{0,40}(?:закрыт|открыт|не\\s+работает|работает)|(?:закрыт|открыт|не\\s+работает)${YK}.{0,40}подъ[её]мник`,
    'i',
  ).test(t)
  const scheduleOnSlope =
    alpineCue &&
    /график\s+работ|режим\s+работ|работаем\s+(?:с\s+)?\d|работаем\s+для\s+вас|вт-сб|с\s+\d{1,2}(?:[:.]\d{2})?\s*(?:[-–—]|до)\s*\d{1,2}/i.test(
      t,
    )
  const alpineContest =
    alpineCue && new RegExp(`соревнован${YK}|чемпионат|кубок|контест|приз`, 'i').test(t)

  return Boolean(
    alpineCue &&
      (slopeOps ||
        lift ||
        scheduleOnSlope ||
        alpineContest ||
        /прейскурант|прокат|оснежен|пушк/i.test(t)),
  )
}

/**
 * Пухтолова гора VK (puhgora): reuse Yukki alpineCue dictionary for slope/ops
 * posts; reject cottages, greetings, and foreign alpine news without local slopes.
 * @param {string} text
 */
export function puhtolovaVkPostRelevant(text) {
  const t = cleanText(text)
  if (!t || t.length < 12) return false

  // Cottage / lodging promo — not slope ops (even if «зимние каникулы»).
  if (
    /бронир\w*.{0,40}коттедж|коттедж\w*.{0,60}бронир|puhgora\.ru\/kottedzh|\/kottedzhi/i.test(
      t,
    )
  ) {
    return false
  }
  // Foreign race / resort opening without local Puhtolova slope prep.
  if (
    /(?:\bфис\b|чжанцзякоу|зёльден|зелден|австри\w*|китайск\w*)/i.test(t) &&
    !/пухтолов|снегопушк|готов\w*\s+склон|на\s+склон\w*|наших\s+склон/i.test(t)
  ) {
    return false
  }

  if (yukkiVkPostRelevant(t)) return true

  // Season-prep on the mountain (alpineCue-adjacent: first snow / snow guns / slopes).
  const localAlpine = /пухтолов|склон|снегопушк|снежн\w*\s+пушк|горнолыж/i.test(t)
  const seasonPrep =
    /перв\w*\s+снег|выпал.{0,40}снег|готов\w*.{0,40}(?:к\s+)?сезон|готов\w*\s+склон|ожидан\w*.{0,40}(?:снег|метел|пушк)/i.test(
      t,
    )
  return Boolean(localAlpine && seasonPrep)
}

/**
 * Shared include filter (schedule / season / slopes / lifts / contests /
 * snowpark brushes / Jib Palace ops). Mirrors Krasnoe TG relevance without
 * resort-specific promo rules.
 * @param {string} text
 */
export function resortChannelPostRelevant(text) {
  const t = cleanText(text)
  if (!t || t.length < 12) return false

  const giveaway = /розыгрыш|разыгрыва\w*|разыграем/i.test(t)
  // Contests + snowpark jams (Drop often says «джем» / «зачет» without «контест»).
  // Avoid \\b/\\w on Cyrillic: JS word chars are ASCII-only without \\p{L}.
  const competition =
    /соревнован\w*|чемпионат|кубок\b|контест\w*|конкурс\w*(?:\s+\w+){0,3}\s+(?:по|среди|на)\b|(?:drop\s+)?jam\b|джем|зач[её]т\s+для|райдерс\s+митинг|cash\s+for\s+tricks/i.test(
      t,
    )
  const schedule =
    /график\s+работ|режим\s+работ|расписан\w*|час[ыа]?\s+работ|работаем\s+с\s+\d|с\s+\d{1,2}:\d{2}\s*(?:[-–—]|до)\s*\d{1,2}:\d{2}/i.test(
      t,
    )
  const seasonSlope =
    /открываемс|открываем\s+сезон|открываем.{0,60}склон|открытие\s+сезон|стартует\s+(?:\S+\s+){0,2}сезон|сезон\s+стартует|сезон\s+(?:20\d{2}\s*[–\-/]\s*20\d{2}\s+)?(?:открыт|закрыт|закончен|стартует)|сезон.{0,80}(?:пока\s+)?закрыт|открыт[аы]?\s+(?:сезон|склон|трасс|второй\s+склон)|склон[ыа]?\s+(?:открыт|закрыт)|трасс[ыа]?\s+(?:открыт|закрыт)|закрыт[аы]?\s+до\s+сезон|закрытие\s+сезон|запускаем.{0,80}трасс|горнолыжн\w+\s+сезон\s+открыт|межсезонь/i.test(
      t,
    )
  const lift =
    /подъ[её]мник\w*.{0,40}(?:закрыт|открыт|не\s+работает|работает)|(?:закрыт|открыт|не\s+работает)\w*.{0,40}подъ[её]мник|канат\w*.{0,30}(?:открыт|закрыт|работает)/i.test(
      t,
    )
  // Drop Park / Progression Spot: Jib Palace, brushes, cushion/airbag ops.
  // Match щетк* forms (щётки / щетках), not only nominative «щётки».
  const jibOrBrushes =
    /джиб\s*палас|jib\s*palace|щ[её]точн\w*\s+спот|щ[её]тк|подушк|airbag|progression\s*spot/i.test(
      t,
    )
  const snowparkOps =
    jibOrBrushes &&
    /(?:не\s+работает|открыт|закрыт|работаем|работать|работает|график|режим|техническ|жд[её]м\s+вас|временн\w+\s+график|без\s+перерыв)/i.test(
      t,
    )
  const spotClosed =
    /(?:спот|парк)\s+не\s+работает|не\s+работает\s+(?:спот|парк)|техническ\w*\s+день/i.test(t) &&
    (jibOrBrushes || /сноупарк|snow\s*park|drop\b/i.test(t))

  if (!(giveaway || competition || schedule || seasonSlope || lift || snowparkOps || spotClosed)) {
    return false
  }

  const promoOnly =
    /успей\s+забронировать|бронирован\w+\s+коттедж|ищем\s+партн|pet-friendly|новогодн\w+\s+банкет|скидка\s*-?\s*\d+\s*%|тариф\s+«|спа-комплекс|ohtakai/i.test(
      t,
    )
  if (
    promoOnly &&
    !(
      giveaway ||
      competition ||
      schedule ||
      lift ||
      snowparkOps ||
      spotClosed ||
      /склон|сезон\s+открыт|открываемс/i.test(t)
    )
  ) {
    return false
  }

  return true
}

/**
 * @param {string} text
 * @returns {'info' | 'warn'}
 */
function channelSeverity(text) {
  if (
    /график\s+работ|режим\s+работ|закрыт|не\s+работает|межсезонь|сезон\s+закончен|техническ\w*\s+день/i.test(
      text,
    ) &&
    !/розыгрыш|соревнован|открытие\s+сезон|сезон\s+открыт|открываемс|стартует\s+(?:\S+\s+){0,2}сезон/i.test(
      text,
    )
  ) {
    return 'warn'
  }
  return 'info'
}

/**
 * @param {string} text
 * @param {string} resortName
 */
export function channelTitleBody(text, resortName) {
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
  const name = cleanText(resortName)
  if (name && !title.toLowerCase().includes(name.split(/\s+/)[0].toLowerCase())) {
    title = `${name}: ${title}`
  }
  const bodyRaw = lines.slice(1).join(' ') || cleanText(text)
  let body = cleanText(bodyRaw)
  if (body.length > 420) body = `${body.slice(0, 417).trim()}…`
  return { title, body }
}

/**
 * @param {{ text: string, url: string, publishedAt?: string | null, postId: string }[]} posts
 * @param {{
 *   resortId: string,
 *   resortName: string,
 *   idPrefix: string,
 *   sourceKind: 'tg' | 'vk',
 *   siteNewsTexts?: string[],
 *   maxAgeDays?: number,
 *   limit?: number,
 * }} opts
 */
export function detectChannelNewsFromPosts(posts, opts) {
  const siteTexts = opts.siteNewsTexts || []
  const maxAgeDays = opts.maxAgeDays ?? IMPORTANT_NEWS_MAX_AGE_DAYS
  const limit = opts.limit ?? CHANNEL_NEWS_LIMIT
  /** @type {object[]} */
  const items = []

  for (const post of posts) {
    if (items.length >= limit) break
    const relevant =
      opts.resortId === 'yukki'
        ? yukkiVkPostRelevant(post.text)
        : opts.resortId === 'puhtolova-gora'
          ? puhtolovaVkPostRelevant(post.text)
          : resortChannelPostRelevant(post.text)
    if (!relevant) continue
    if (post.publishedAt && !isFreshPublishedAt(post.publishedAt, maxAgeDays)) continue
    if (isDuplicateOfSiteNews(post.text, siteTexts)) continue

    const { title, body } = channelTitleBody(post.text, opts.resortName)
    items.push(
      importantItem({
        id: `${opts.idPrefix}-${opts.sourceKind}-${post.postId}`,
        resortId: opts.resortId,
        title,
        body,
        severity: channelSeverity(post.text),
        sourceUrl: post.url,
        ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
      }),
    )
  }

  return items
}

/**
 * @param {string} tgHtml
 * @param {object} opts
 */
export function detectChannelNewsFromTelegram(tgHtml, opts) {
  const posts = parseTelegramChannelHtml(tgHtml)
  const ordered = [...posts].reverse()
  return detectChannelNewsFromPosts(
    ordered.map((p) => ({
      text: p.text,
      url: p.url,
      publishedAt: p.publishedAt,
      postId: p.postId,
    })),
    { ...opts, sourceKind: 'tg' },
  )
}

/**
 * @param {string} vkHtml
 * @param {object} opts
 */
export function detectChannelNewsFromVk(vkHtml, opts) {
  const wallHtmlByFullId = opts.wallHtmlByFullId || {}
  const posts = Object.keys(wallHtmlByFullId).length
    ? mergeVkCommunityWithWallHydration(vkHtml, wallHtmlByFullId)
    : parseVkCommunityHtml(vkHtml)
  return detectChannelNewsFromPosts(
    posts.map((p) => ({
      text: p.text,
      url: p.url,
      publishedAt: p.publishedAt,
      postId: p.postId,
    })),
    { ...opts, sourceKind: 'vk' },
  )
}

/** Max individual `/wall-…` fetches to hydrate video-only captions per community page. */
const VK_WALL_HYDRATE_LIMIT = 5

/**
 * Fetch captions for community posts that have no SSR post_text (VK clips).
 * @param {string} communityHtml
 * @param {{ max?: number }} [opts]
 * @returns {Promise<Record<string, string>>}
 */
export async function fetchVkWallHtmlForMissingPosts(communityHtml, opts = {}) {
  const max = opts.max ?? VK_WALL_HYDRATE_LIMIT
  const have = new Set(parseVkCommunityHtml(communityHtml).map((p) => p.id))
  const missing = listVkWallPostRefs(communityHtml)
    .filter((ref) => !have.has(ref.fullId))
    .filter((ref) => !ref.publishedAt || isFreshPublishedAt(ref.publishedAt))
    .slice(0, max)

  /** @type {Record<string, string>} */
  const out = {}
  for (let i = 0; i < missing.length; i++) {
    const ref = missing[i]
    if (i > 0) await sleep()
    try {
      const url = `https://vk.com/wall${ref.ownerId}_${ref.postId}`
      const { body } = await fetchUrlResult(url, { userAgent: VK_FETCH_UA })
      out[ref.fullId] = body
    } catch {
      /* fail-soft per wall post */
    }
  }
  return out
}

/**
 * Fetch TG and/or VK for one resort. Fail-soft per source.
 * @param {(typeof RESORT_CHANNEL_SOURCES)[number]} src
 * @param {{ siteNewsTexts?: string[], skipTelegram?: boolean }} [opts]
 * @returns {Promise<{ items: object[], clearPrefixes: boolean, tgFetched: boolean, vkFetched: boolean }>}
 */
export async function fetchResortChannelNews(src, opts = {}) {
  /** @type {object[]} */
  const items = []
  let tgFetched = false
  let vkFetched = false
  const skipTg = opts.skipTelegram ?? src.skipTelegram
  const siteNewsTexts = opts.siteNewsTexts || []

  if (src.telegram && !skipTg) {
    try {
      const url = `https://t.me/s/${src.telegram}`
      const { body } = await fetchUrlResult(url)
      tgFetched = true
      items.push(
        ...detectChannelNewsFromTelegram(body, {
          resortId: src.resortId,
          resortName: src.name,
          idPrefix: src.idPrefix,
          siteNewsTexts,
        }),
      )
    } catch {
      tgFetched = false
    }
  }

  if (src.vk) {
    if (src.telegram && !skipTg) await sleep()
    try {
      const url = vkCommunityUrl(src.vk)
      const { body } = await fetchUrlResult(url, { userAgent: VK_FETCH_UA })
      vkFetched = true
      const existingTexts = [
        ...siteNewsTexts,
        ...items.map((i) => `${i.title || ''} ${i.body || ''}`),
      ]
      const wallHtmlByFullId = await fetchVkWallHtmlForMissingPosts(body)
      items.push(
        ...detectChannelNewsFromVk(body, {
          resortId: src.resortId,
          resortName: src.name,
          idPrefix: src.idPrefix,
          siteNewsTexts: existingTexts,
          wallHtmlByFullId,
        }),
      )
    } catch {
      vkFetched = false
    }
  }

  const expectedTg = Boolean(src.telegram && !skipTg)
  const expectedVk = Boolean(src.vk)
  const clearPrefixes =
    (!expectedTg || tgFetched) && (!expectedVk || vkFetched)

  return { items, clearPrefixes, tgFetched, vkFetched }
}
