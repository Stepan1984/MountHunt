/**
 * Public VK community wall helpers (HTML SSR — no API token / secrets).
 * Prefer `fetchUrlResult(url, { userAgent: VK_FETCH_UA })` — default bot UA gets an empty SPA shell.
 */
import { cleanText, loadHtml, ruDateLabelToIso } from './parse.mjs'

/**
 * @typedef {{ id: string, ownerId: string, postId: string, url: string, text: string, publishedAt: string | null }} VkPost
 */

/**
 * «26-11-2026» / «26.11.2026» → ISO date at UTC midnight.
 * @param {string} label
 */
function vkDateLabelToIso(label) {
  const raw = cleanText(label)
  const iso = ruDateLabelToIso(raw.replace(/-/g, '.'))
  if (iso) return iso
  const m = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/)
  if (!m) return null
  return ruDateLabelToIso(`${m[1]}.${m[2]}.${m[3]}`)
}

/**
 * Strip tags from a post_text SSR chunk (stop before footer / next post chrome).
 * @param {string} inner
 */
function extractPostTextHtml(inner) {
  const cut = inner.split(
    /data-testid="post_footer|data-testid="post_date_block|data-testid="post"|class="vkuiSeparator/i,
  )[0]
  return cleanText(
    cut
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\u00a0/g, ' '),
  )
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

/**
 * VK React SSR wraps dates as `<!--$-->03-12-2026<!-- -->`.
 * @param {string} html
 * @param {string} fullId `-218828447_200` or `218828447_200`
 */
function dateLabelForPost(html, fullId) {
  const wallId = fullId.startsWith('-') || fullId.startsWith('+') ? fullId : `-${fullId.replace(/^-/, '')}`
  const plain = wallId.replace(/^-/, '')
  const re = new RegExp(
    `post_date_block_preview"[^>]*href="/wall-?${plain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>[\\s\\S]*?(\\d{1,2}[-./]\\d{1,2}[-./]\\d{2,4})`,
    'i',
  )
  const m = html.match(re)
  if (m) return cleanText(m[1])
  // Positional fallback: preview nodes in document order (legacy fixtures).
  return null
}

/**
 * Video-only clips: caption lives in JSON-LD VideoObject.description.
 * @param {string} html
 * @param {string} fullId
 */
function jsonLdTextForPost(html, fullId) {
  const plain = fullId.replace(/^-/, '')
  const wallNeedle = `wall-${plain}`
  const wallNeedleAlt = `wall${fullId.startsWith('-') ? fullId : `-${plain}`}`
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    const raw = m[1].trim()
    if (!raw.includes(wallNeedle) && !raw.includes(wallNeedleAlt) && !raw.includes(plain)) continue
    try {
      const data = JSON.parse(raw)
      const nodes = Array.isArray(data) ? data : [data]
      for (const node of nodes) {
        const id = String(node?.['@id'] || node?.url || '')
        if (id && !id.includes(plain)) continue
        const videos = Array.isArray(node?.video) ? node.video : node?.video ? [node.video] : []
        for (const v of videos) {
          const desc = cleanText(String(v?.description || '').replace(/\\n/g, '\n'))
          if (desc && desc.length >= 8) return desc
        }
        const body = cleanText(String(node?.articleBody || node?.description || '').replace(/\\n/g, '\n'))
        if (body && body.length >= 8) return body
      }
    } catch {
      /* ignore bad JSON-LD */
    }
  }
  return null
}

/**
 * ISO publishedAt from JSON-LD datePublished when wall date chrome is missing.
 * @param {string} html
 * @param {string} fullId
 */
function jsonLdPublishedAt(html, fullId) {
  const plain = fullId.replace(/^-/, '')
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    const raw = m[1].trim()
    if (!raw.includes(plain)) continue
    try {
      const data = JSON.parse(raw)
      const nodes = Array.isArray(data) ? data : [data]
      for (const node of nodes) {
        const id = String(node?.['@id'] || '')
        if (id && !id.includes(plain)) continue
        const dp = node?.datePublished
        if (typeof dp === 'string' && dp) {
          const t = Date.parse(dp)
          if (Number.isFinite(t)) return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
        }
      }
    } catch {
      /* ignore */
    }
  }
  return null
}

/**
 * post_text inside the slice for one wall post (between this data-post-id and the next).
 * @param {string} slice
 */
function postTextInSlice(slice) {
  const m = slice.match(/data-testid="post_text"[^>]*>/)
  if (!m || m.index == null) return null
  const chunk = slice.slice(m.index + m[0].length, m.index + m[0].length + 6000)
  const text = extractPostTextHtml(chunk)
  return text && text.length >= 8 ? text : null
}

/**
 * Wall post refs visible on a community page (including video-only clips without post_text).
 * Used to hydrate captions from `/wall-…` pages.
 * @param {string} html
 * @returns {{ fullId: string, ownerId: string, postId: string, publishedAt: string | null }[]}
 */
export function listVkWallPostRefs(html) {
  if (!html) return []
  const postIds = [...html.matchAll(/data-post-id="(-?\d+_\d+)"/g)].map((m) => m[1])
  const uniqueIds = [...new Set(postIds)]
  const legacyDateLabels = [
    ...html.matchAll(/data-testid="post_date_block_preview"[^>]*>\s*(?:<!--\$-->)?\s*([\d./-]+)/g),
  ].map((m) => cleanText(m[1]))

  /** @type {{ fullId: string, ownerId: string, postId: string, publishedAt: string | null }[]} */
  const out = []
  for (let i = 0; i < uniqueIds.length; i++) {
    const fullId = uniqueIds[i]
    const [ownerId, postId] = fullId.split('_')
    if (!ownerId || !postId) continue
    const label = dateLabelForPost(html, fullId) || legacyDateLabels[i] || null
    const publishedAt =
      (label ? vkDateLabelToIso(label) : null) || jsonLdPublishedAt(html, fullId)
    out.push({ fullId, ownerId, postId, publishedAt })
  }
  return out
}

/**
 * Merge community-wall posts with captions hydrated from individual `/wall-…` HTML.
 * Video-only clips often have no `post_text` on the community page.
 * @param {string} communityHtml
 * @param {Record<string, string>} wallHtmlByFullId map `-218828447_200` → wall page HTML
 * @returns {VkPost[]}
 */
export function mergeVkCommunityWithWallHydration(communityHtml, wallHtmlByFullId = {}) {
  const posts = parseVkCommunityHtml(communityHtml)
  const have = new Set(posts.map((p) => p.id))
  for (const ref of listVkWallPostRefs(communityHtml)) {
    if (have.has(ref.fullId)) continue
    const wallHtml =
      wallHtmlByFullId[ref.fullId] ||
      wallHtmlByFullId[ref.fullId.replace(/^-/, '')] ||
      wallHtmlByFullId[`-${ref.fullId.replace(/^-/, '')}`]
    if (!wallHtml) continue
    for (const p of parseVkCommunityHtml(wallHtml)) {
      if (have.has(p.id)) continue
      posts.push(p)
      have.add(p.id)
    }
  }
  return posts
}

/**
 * Parse posts from a vk.com/<screen> (or wall) HTML page with SSR content.
 * @param {string} html
 * @returns {VkPost[]}
 */
export function parseVkCommunityHtml(html) {
  if (!html) return []
  /** @type {VkPost[]} */
  const out = []
  const seen = new Set()

  const postIdMatches = [...html.matchAll(/data-post-id="(-?\d+_\d+)"/g)]
  const uniqueIds = [...new Set(postIdMatches.map((m) => m[1]))]

  // Legacy sequential date labels (fixtures without href on the date node).
  const legacyDateLabels = [
    ...html.matchAll(/data-testid="post_date_block_preview"[^>]*>\s*(?:<!--\$-->)?\s*([\d./-]+)/g),
  ].map((m) => cleanText(m[1]))

  for (let i = 0; i < uniqueIds.length; i++) {
    const fullId = uniqueIds[i]
    if (seen.has(fullId)) continue
    const [ownerId, postId] = fullId.split('_')
    if (!ownerId || !postId) continue

    const start = postIdMatches.find((m) => m[1] === fullId)?.index ?? 0
    const nextId = uniqueIds[i + 1]
    const nextMatch = nextId ? postIdMatches.find((m) => m[1] === nextId) : null
    const end = nextMatch?.index ?? html.length
    const slice = html.slice(start, end)

    let text = postTextInSlice(slice) || jsonLdTextForPost(html, fullId)
    if (!text || text.length < 8) continue

    const label = dateLabelForPost(html, fullId) || legacyDateLabels[i] || null
    const publishedAt = (label ? vkDateLabelToIso(label) : null) || jsonLdPublishedAt(html, fullId)

    seen.add(fullId)
    out.push({
      id: fullId,
      ownerId,
      postId,
      url: `https://vk.com/wall${ownerId}_${postId}`,
      text,
      publishedAt,
    })
  }

  // Fallback: cheerio walk when regex pairing fails but post_text nodes exist.
  if (!out.length) {
    const $ = loadHtml(html)
    const nodes = $('[data-testid="post_text"]')
    nodes.each((i, el) => {
      if (i >= uniqueIds.length) return
      const fullId = uniqueIds[i]
      if (!fullId || seen.has(fullId)) return
      const text = cleanText(
        $(el)
          .html()
          ?.replace(/<br\s*\/?>/gi, '\n')
          .replace(/<[^>]+>/g, ' ') || $(el).text(),
      )
        .split('\n')
        .map((line) => line.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n')
      if (!text || text.length < 8) return
      seen.add(fullId)
      const [ownerId, postId] = fullId.split('_')
      out.push({
        id: fullId,
        ownerId,
        postId,
        url: `https://vk.com/wall${ownerId}_${postId}`,
        text,
        publishedAt: legacyDateLabels[i] ? vkDateLabelToIso(legacyDateLabels[i]) : null,
      })
    })
  }

  return out
}

/**
 * Normalize a community screen name from a vk.com URL or raw slug.
 * @param {string} urlOrSlug
 */
export function vkScreenFromUrl(urlOrSlug) {
  const s = cleanText(urlOrSlug)
  if (!s) return null
  const m = s.match(/vk\.com\/(?:public|club)?([A-Za-z0-9._]+)/i) || s.match(/^([A-Za-z0-9._]+)$/)
  if (!m) return null
  const screen = m[1].replace(/^public/i, '').replace(/^club(?=\d)/i, 'club')
  if (/^(feed|login|wall)$/i.test(screen)) return null
  return screen
}

/**
 * @param {string} screen
 */
export function vkCommunityUrl(screen) {
  return `https://vk.com/${screen}`
}
