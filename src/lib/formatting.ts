import type { Resort } from '../types'

export function statusLabel(status: Resort['status']): string {
  switch (status) {
    case 'active':
      return 'Действует'
    case 'unclear':
      return 'Статус неясен'
    case 'closed':
      return 'Закрыт'
  }
}

export function formatUpdatedAt(iso: string | null | undefined): string {
  if (!iso) return 'ещё не обновлялись'
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Europe/Moscow',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

/** News/publication date on Important cards — date-only when source had no time. */
export function formatImportantDate(iso: string | null | undefined): string {
  if (!iso) return ''
  try {
    const dateOnly = /T00:00:00(\.000)?Z$/.test(iso)
    return new Intl.DateTimeFormat('ru-RU', {
      dateStyle: 'medium',
      ...(dateOnly ? {} : { timeStyle: 'short' }),
      timeZone: 'Europe/Moscow',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

/**
 * Yandex Maps link for a resort: pin at coordinates when known,
 * otherwise search by address / name query.
 */
export function yandexMapsUrl(input: {
  lat?: number | null
  lon?: number | null
  /** Fallback search text when coords are missing (address and/or name). */
  query?: string | null
}): string | null {
  if (input.lat != null && input.lon != null) {
    return `https://yandex.ru/maps/?pt=${input.lon},${input.lat}&z=14&l=map`
  }
  const query = input.query?.trim()
  if (query) {
    return `https://yandex.ru/maps/?text=${encodeURIComponent(query)}`
  }
  return null
}

/** Human-readable address line used in UI and as maps search fallback. */
export function resortAddressQuery(resort: Pick<Resort, 'name' | 'area'>): string {
  const area = resort.area?.trim()
  if (!area) return resort.name
  // Include name so vague areas (e.g. «ЛО, Токсово») still find the slope.
  if (area.includes(resort.name)) return area
  return `${resort.name}, ${area}`
}
