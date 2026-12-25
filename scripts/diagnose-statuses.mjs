// Offline review of the published snapshot. Run with node scripts/diagnose-statuses.mjs.
// A session announcement warrants checking a seasonal closure but does not prove
// slopes are open now. Never use these review hints to generate badges.
import { readFileSync } from 'node:fs'
import { liveCardTags } from '../src/lib/card-tags.ts'
import { resolveActiveCardStatus } from '../src/lib/slopes.ts'
import { isFreshPublishedAt } from './scrape/lib/important.mjs'
import { alpineSlopesClosedMatch, alpineSlopesOpenMatch } from './scrape/lib/slope-status.mjs'

const openingHint = /сезон[^.!?]{0,60}уже открыт|открывает сезон|сессия с \d{1,2}:\d{2}/i

export function conflictingNews(label, items, now) {
  if (!label) return null
  const posts = items.filter((item) =>
    /-(?:tg|vk)-/.test(item.id) && Date.parse(item.publishedAt) <= now.getTime() &&
    isFreshPublishedAt(item.publishedAt, undefined, now.getTime()),
  ).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  for (const item of posts) {
    const text = `${item.title} ${item.body ?? ''}`.replace(/\s+/g, ' ')
    const closed = alpineSlopesClosedMatch(text)
    const open = alpineSlopesOpenMatch(text) || openingHint.test(text)
    if (open === closed) continue
    return (label === 'Работает') !== open ? item : null
  }
  return null
}

if (import.meta.main) {
  const read = (file) =>
    JSON.parse(readFileSync(new URL(`../public/data/${file}.json`, import.meta.url), 'utf8'))
  const meta = read('meta')
  const now = new Date(Math.max(...[
    meta.updatedAt, meta.importantScrapedAt, meta.cardTagsUpdatedAt,
  ].map(Date.parse).filter(Number.isFinite)))
  const important = read('important')
  const tags = read('card-tags')
  const hours = read('hours')
  const active = read('resorts').filter((r) => r.status === 'active')
  let count = 0
  for (const { id } of active) {
    const status = resolveActiveCardStatus({
      resortId: id, now, important,
      hours: hours.find((h) => h.resortId === id),
      untilSeasonTag: liveCardTags(tags, id, now).find((t) => t.id === 'closure.until_season'),
    })
    const post = conflictingNews(status?.label, important.filter((i) => i.resortId === id), now)
    if (post) count++
    console.log(id, status?.label ?? 'Без статуса', post ? `⚠ ${post.id} ${post.sourceUrl ?? ''}` : '')
  }
  console.log(`Снимок ${now.toISOString()}. Проверено ${active.length}. Требуют проверки ${count}.`)
}
