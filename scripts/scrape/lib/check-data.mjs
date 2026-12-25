import { CARD_TAG_CATALOG } from './card-tags.mjs'
import { FACILITY_STATUS_VALUES, getResortFacilities } from './facility-catalog.mjs'

const units = new Set(['час', '30 мин', 'день', 'сезон', 'подъём', 'проход', 'аренда', 'услуга', 'тариф', 'сеанс', 'комплект'])
const time = /^(?:[01]?\d|2[0-3]):[0-5]\d$/
const text = value => typeof value === 'string' && value.trim().length > 0
const record = value => value && typeof value === 'object' && !Array.isArray(value)

function check(ok, path) {
  if (!ok) throw new Error(`Некорректные данные: ${path}`)
}

function date(value, path, dayOnly = false) {
  const pattern = dayOnly ? /^\d{4}-\d\d-\d\d$/ : /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/
  check(typeof value === 'string' && pattern.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value.slice(0, 10)).toISOString().slice(0, 10) === value.slice(0, 10), path)
}

function unique(rows, path, key = 'id') {
  check(Array.isArray(rows), path)
  const ids = new Set()
  for (const row of rows) {
    const id = row?.[key]
    check(text(id) && !ids.has(id), `${path}.${key} = ${id}`)
    ids.add(id)
  }
  return ids
}

function periods(rows, path) {
  check(Array.isArray(rows), path)
  for (const { days, open, close } of rows) {
    const closed = open === '' && ['', 'техдень', 'выходной', 'закрыто'].includes(close)
    check(text(days) && (closed || (time.test(open) && (time.test(close) || close === '24:00'))),
      `${path}: ${days} ${open}–${close}`)
  }
}

function price(item, path) {
  check(item.price === null || (Number.isFinite(item.price) && item.price >= 0), path + '.price')
  if (item.unit !== undefined) check(units.has(item.unit), path + '.unit')
}

function tariffs(row, path) {
  check(row.currency === 'RUB' && Array.isArray(row.items), path + '.currency/items')
  check(row.status !== 'ok' || row.items.length, path + '.items пусто')
  for (const item of row.items) {
    check(text(item.title), path + '.title')
    price(item, path)
  }
  for (const group of row.groups ?? []) {
    check(Array.isArray(group.columns) && group.columns.length && Array.isArray(group.rows) && group.rows.length,
      path + '.groups')
    if (group.columnGroups) {
      check(group.columnGroups.every(c => Number.isInteger(c.span) && c.span > 0)
        && group.columnGroups.reduce((n, c) => n + c.span, 0) === group.columns.length, path + '.columnGroups')
    }
    for (const line of group.rows) {
      check(Array.isArray(line.prices) && line.prices.length === group.columns.length, path + '.rows')
      for (const cell of line.prices) price(cell, path + '.rows')
    }
  }
}

function facilities(id, data) {
  const catalog = getResortFacilities(id)
  for (const key of ['lifts', 'slopes']) {
    for (const [name, status] of Object.entries(data[key] ?? {})) {
      check(catalog?.[key].some(item => item.id === name) && FACILITY_STATUS_VALUES.includes(status),
        `facilities.${id}.${key}.${name}`)
    }
  }
}

export function validateData({ resorts, prices, hours, important, cardTags, meta }) {
  const ids = unique(resorts, 'resorts')
  check(ids.size, 'resorts пусто')
  for (const r of resorts) {
    check(/^[a-z0-9-]+$/.test(r.id) && text(r.name) && ['active', 'closed', 'unclear'].includes(r.status), r.id)
    check((r.lat === null && r.lon === null)
      || (Number.isFinite(r.lat) && Math.abs(r.lat) <= 90 && Number.isFinite(r.lon) && Math.abs(r.lon) <= 180),
      r.id + '.lat/lon')
    unique(r.features ?? [], r.id + '.features')
    for (const f of r.features ?? []) {
      periods(f.periods ?? [], r.id + '.' + f.id)
      for (const item of f.prices ?? []) price(item, r.id + '.' + f.id)
    }
  }
  for (const [key, rows] of Object.entries({ hours, prices })) {
    const seen = unique(rows, key, 'resortId')
    for (const id of ids) check(seen.has(id), key + ': отсутствует ' + id)
    for (const row of rows) {
      const path = key + '.' + row.resortId
      check(ids.has(row.resortId), path)
      check(['ok', 'partial', 'pending', 'failed'].includes(row.status)
        || (key === 'prices' && row.status === 'unavailable'), path + '.status')
      if (row.scrapedAt !== null) date(row.scrapedAt, path + '.scrapedAt')
      if (row.lastAttemptAt != null) {
        date(row.lastAttemptAt, path + '.lastAttemptAt')
        check(!row.scrapedAt || Date.parse(row.scrapedAt) <= Date.parse(row.lastAttemptAt), path + '.scrapedAt')
      }
      if (key === 'prices') tariffs(row, path)
      else {
        for (const field of ['periods', 'newsPeriods', 'cardPeriods']) periods(row[field] ?? [], path + '.' + field)
        check(typeof row.summary === 'string' && (row.status !== 'ok' || text(row.summary) || row.periods?.length),
          path + '.summary')
      }
    }
  }
  check(prices.some(p => p.items.length) && hours.some(h => ['ok', 'partial', 'failed'].includes(h.status)
    && (h.periods?.length || text(h.summary))), 'пустые цены или расписания')
  unique(important, 'important')
  for (const item of important) {
    check((item.resortId === undefined || ids.has(item.resortId)) && text(item.title)
      && ['info', 'warn'].includes(item.severity), 'important.' + item.id)
    date(item.updatedAt, item.id + '.updatedAt')
    if (item.publishedAt != null) date(item.publishedAt, item.id + '.publishedAt')
  }
  date(cardTags.updatedAt, 'cardTags.updatedAt')
  check(cardTags.mode === 'rules' && record(cardTags.resorts), 'cardTags')
  for (const [id, tags] of Object.entries(cardTags.resorts)) {
    check(ids.has(id), 'cardTags.' + id)
    unique(tags, 'cardTags.' + id)
    for (const tag of tags) {
      const spec = CARD_TAG_CATALOG[tag.id]
      check(Object.hasOwn(CARD_TAG_CATALOG, tag.id) && spec.kind === tag.kind
        && spec.label === tag.label && spec.severity === tag.severity, id + '.' + tag.id)
      date(tag.expiresAt, id + '.expiresAt')
      if (tag.eventDate != null) date(tag.eventDate, id + '.eventDate', true)
      if (tag.updatedAt != null) date(tag.updatedAt, id + '.updatedAt')
      if (tag.facilities) facilities(id, tag.facilities)
    }
  }
  for (const [id, entry] of Object.entries(cardTags.facilities ?? {})) {
    check(ids.has(id) && entry.resortId === id, 'facilities.' + id)
    if (entry.updatedAt != null) date(entry.updatedAt, id + '.updatedAt')
    facilities(id, entry)
  }
  for (const key of ['resortsScraped', 'importantResults']) {
    const results = meta[key] ?? []
    unique(results, key)
    for (const result of results) {
      check(ids.has(result.id), key + '.' + result.id)
      if (key === 'importantResults') check(typeof result.ok === 'boolean', key + '.ok')
    }
  }
  for (const [mode, state] of Object.entries(meta.monitoring ?? {})) {
    check(['daily', 'hourly'].includes(mode) && record(state), 'monitoring.' + mode)
    for (const [id, entry] of Object.entries(state)) {
      check(ids.has(id) && Number.isInteger(entry.consecutiveFailures) && entry.consecutiveFailures >= 0,
        'monitoring.' + mode + '.' + id)
      date(entry.lastAttemptAt, id + '.lastAttemptAt')
      if (entry.lastSuccessAt != null) date(entry.lastSuccessAt, id + '.lastSuccessAt')
    }
  }
  date(meta.updatedAt, 'meta.updatedAt')
  for (const key of ['importantLastAttemptAt', 'importantScrapedAt', 'cardTagsUpdatedAt']) {
    if (meta[key] != null) date(meta[key], 'meta.' + key)
  }
}

// Compare titles as a multiset: the same title can occur in several tariff bands.
function removedTitles(before, after) {
  const remaining = after.map(item => item.title)
  return before.flatMap(({ title }) => {
    const index = remaining.indexOf(title)
    if (index === -1) return [title]
    remaining.splice(index, 1)
    return []
  })
}

function metrics(data, id) {
  const prices = data.prices.find(row => row.resortId === id)
  const hours = data.hours.find(row => row.resortId === id)
  return {
    items: prices?.items ?? [],
    groups: prices?.groups?.length ?? 0,
    periods: hours?.periods?.length ?? 0,
    news: data.important.filter(row => row.resortId === id).length,
  }
}

function markdown(value) {
  return String(value).replace(/[\r\n]/g, ' ').replace(/[|<>[\]!`*_]/g, '\\$&')
}

export function monitor(data, previous, mode) {
  const daily = mode === 'daily'
  const results = daily ? data.meta.resortsScraped : data.meta.importantResults
  const attempt = daily ? data.meta.updatedAt : data.meta.importantLastAttemptAt
  date(attempt, mode + '.lastAttemptAt')
  check(unique(results, mode).size, mode + ': нет результатов сбора')
  const history = previous.meta.monitoring ?? {}
  const monitoring = { ...history, [mode]: {} }
  const warnings = []
  const lines = [
    '### MountHunt · ' + mode + ' · ' + attempt,
    '',
    '| Курорт | Ошибка | Сбоев подряд | Последний успех | Изменения |',
    '|---|---|---:|---|---|',
  ]
  for (const result of results) {
    const { id } = result
    check(data.resorts.some(r => r.id === id), mode + '.' + id)
    const prior = history[mode]?.[id]
    const errors = daily
      ? ['prices', 'hours'].filter(field => result[field] === 'failed')
      : result.ok ? [] : ['новости']
    if (result.error) errors.push(result.error)
    const consecutiveFailures = errors.length ? (prior?.consecutiveFailures ?? 0) + 1 : 0
    // On rollout only the daily job has historical per-resort outcomes.
    const oldResult = previous.meta.resortsScraped?.find(r => r.id === id)
    const previousSuccess = daily && oldResult && !oldResult.error
      && ['ok', 'partial'].includes(oldResult.hours)
      && ['ok', 'partial', 'unavailable'].includes(oldResult.prices)
      ? previous.meta.updatedAt : null
    const lastSuccessAt = errors.length ? prior?.lastSuccessAt ?? previousSuccess : attempt
    monitoring[mode][id] = { consecutiveFailures, lastSuccessAt, lastAttemptAt: attempt }
    if (consecutiveFailures >= 2) warnings.push(`${id}: сбоев подряд — ${consecutiveFailures}`)

    const old = metrics(previous, id)
    const now = metrics(data, id)
    const changes = []
    function compare(name, before, after) {
      if (before === after) return
      const message = `${name}: ${before} → ${after}`
      changes.push(message)
      if (after <= before / 2) warnings.push(`${id}: ${message}, проверьте структуру источника`)
    }
    if (daily) {
      compare('тарифы', old.items.length, now.items.length)
      compare('таблицы', old.groups, now.groups)
      compare('периоды', old.periods, now.periods)
      const lost = removedTitles(old.items, now.items)
      if (lost.length) changes.push(`исчезло тарифов: ${lost.length} (${lost.join(', ')})`)
      if (lost.length && lost.length >= old.items.length / 2 && now.items.length > old.items.length / 2) {
        warnings.push(`${id}: изменилась структура тарифов, исчезло названий: ${lost.length}`)
      }
    }
    compare('новости', old.news, now.news)
    lines.push('| ' + [id, errors.join(', ') || '—', consecutiveFailures, lastSuccessAt ?? '—',
      changes.join(' · ') || '—'].map(markdown).join(' | ') + ' |')
  }
  if (warnings.length) lines.push('', ...warnings.map(w => '- ⚠ ' + markdown(w)))
  return { monitoring, warnings, summary: lines.join('\n') + '\n' }
}
