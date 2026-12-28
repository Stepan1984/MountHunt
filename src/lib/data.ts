import type { DataKey, Meta, SiteData } from '../types'
import { validDocument } from './data-validation.ts'

const base = import.meta.env?.BASE_URL ?? '/'

async function readDocument<K extends DataKey | 'meta'>(
  key: K, read: typeof fetch,
): Promise<SiteData[K] | null> {
  const name = key === 'cardTags' ? 'card-tags' : key
  try {
    const response = await read(`${base}data/${name}.json`, {
      cache: 'no-cache', signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) return null
    const value: unknown = await response.json()
    return validDocument(key, value) ? value as SiteData[K] : null
  } catch {
    return null
  }
}

function version(meta: Meta, key: DataKey) {
  if (meta.versions?.[key]) return meta.versions[key]
  // Older deployments have only scrape stamps. Hourly news may also update hours.
  if (key === 'important') return meta.importantScrapedAt ?? meta.updatedAt
  if (key === 'cardTags') return meta.cardTagsUpdatedAt ?? meta.updatedAt
  if (key === 'hours') return `${meta.updatedAt}/${meta.importantScrapedAt}`
  return meta.updatedAt
}

export async function loadSiteData(
  previous?: SiteData, read: typeof fetch = fetch,
): Promise<SiteData> {
  const metadata = readDocument('meta', read)
  // Initial requests are parallel. Later checks wait for the manifest first.
  const next = previous ? await metadata : null
  const unavailable = new Set<DataKey | 'meta'>()
  async function load<K extends DataKey>(key: K): Promise<SiteData[K] | null> {
    if (previous && !previous.unavailable.has(key) &&
        (!next || (previous.meta && version(previous.meta, key) === version(next, key)))) {
      return previous[key]
    }
    const value = await readDocument(key, read)
    if (value !== null) return value
    unavailable.add(key)
    return key === 'cardTags' ? null : previous?.[key] ?? null
  }
  const [resorts, hours, prices, important, cardTags, meta] = await Promise.all([
    load('resorts'), load('hours'), load('prices'), load('important'), load('cardTags'), metadata,
  ])
  if (!meta) unavailable.add('meta')
  if (!resorts) throw new Error('Каталог временно недоступен. Попробуйте позже.')
  return {
    resorts, hours: hours ?? [], prices: prices ?? [], important: important ?? [],
    cardTags, unavailable,
    // Preserve the last known versions during outages but suppress the date in the UI.
    meta: meta ?? previous?.meta ?? null,
  }
}
