import { Link } from 'react-router-dom'
import { cardTagBadgeClass, liveBrushNews, liveCardTags } from '../lib/card-tags'
import { useCardTagClock } from '../lib/use-card-tag-clock'
import {
  brushesBadgeLabel,
  cardHoursText,
  cardNewsHoursText,
  hoursFor,
  slopesBadgeLabel,
} from '../lib/data'
import { seasonOpenBadgeLabel } from '../lib/season-open-badge'
import type { CardTagsDocument, HoursSnapshot, ImportantItem, Resort } from '../types'

type Props = {
  resort: Resort
  hours: HoursSnapshot[]
  important?: ImportantItem[]
  cardTags?: CardTagsDocument | null
}

export function ResortCard({
  resort,
  hours,
  important = [],
  cardTags = null,
}: Props) {
  const inactive = resort.status !== 'active'
  const h = hoursFor(resort.id, hours)
  // News-derived badges (rules, MSK end-of-day expiry). The clock re-renders
  // at the nearest expiry, so a badge cannot outlive midnight in an open tab.
  const tagClock = useCardTagClock(cardTags, resort.id)
  const rawNewsTags = !inactive ? liveCardTags(cardTags, resort.id, tagClock) : []
  const newsUntilSeason = rawNewsTags.some((tag) => tag.id === 'closure.until_season')
  const restricted = rawNewsTags.some((tag) => tag.id === 'restriction.partial')
  // Slope status only on active resorts; «Закрыто до сезона» hides every other status.
  const badge =
    !inactive && !newsUntilSeason
      ? slopesBadgeLabel(resort.id, h, important, restricted)
      : null
  const closed = badge === 'Склоны закрыты' || newsUntilSeason
  // Brush state: scrape flag vs live brush news, whichever is newer (see resolveBrushesStatus).
  const brushBadge =
    !inactive && !newsUntilSeason
      ? brushesBadgeLabel(resort, h, liveBrushNews(rawNewsTags, important))
      : null
  const brushesClosed = brushBadge === 'Щётки закрыты'
  // Future season start from scraped news (hide once the date has passed, MSK).
  // A closed-until-season signal contradicts an old opening date.
  const seasonBadge =
    !inactive && !newsUntilSeason ? seasonOpenBadgeLabel(resort.id, important) : null
  // Brush state is shown by the brush badge, not as a news tag.
  const newsTags = rawNewsTags.filter((tag) => tag.kind !== 'status')
  // One ordered badge list: status, brush, season, news. The card shows at most
  // three, so the stacked column stays compact on narrow screens.
  const cardBadges = [
    ...(badge
      ? [
          {
            key: 'slopes',
            className: `badge ${closed ? 'badge--warn' : 'badge--open'}`,
            label: badge,
          },
        ]
      : []),
    ...(brushBadge
      ? [
          {
            key: 'brushes',
            className: `badge ${brushesClosed ? 'badge--warn' : 'badge--open'}`,
            label: brushBadge,
          },
        ]
      : []),
    ...(seasonBadge
      ? [{ key: 'season', className: 'badge badge--season', label: seasonBadge }]
      : []),
    ...newsTags.map((tag) => ({
      key: tag.id,
      className: cardTagBadgeClass(tag),
      label: tag.label,
    })),
  ].slice(0, 3)

  // Active only: primary site schedule + optional highlighted news overlay.
  // Дикие / неясные / закрытые — omit facts entirely.
  // No «из новости» label on cards (prefs).
  // Primary + news share one <dd> so the news line is the same text flow /
  // left edge as «пн–пт» (separate <dd> + highlight chrome was shifting ink).
  const hoursText = !inactive ? cardHoursText(h) : null
  const newsHoursRaw = !inactive ? cardNewsHoursText(h) : null
  const isExactNoData = hoursText === 'нет данных'
  const isNoDataStub = Boolean(hoursText && /^нет\s+данных(?:\s|$)/i.test(hoursText))
  const hasPrimaryHours = Boolean(
    hoursText && !isExactNoData && (!isNoDataStub || !newsHoursRaw),
  )
  // Do not repeat an identical news line under the main schedule.
  const newsHoursText =
    newsHoursRaw && newsHoursRaw !== hoursText ? newsHoursRaw : null
  const showHours = !inactive && (hasPrimaryHours || newsHoursText)

  return (
    <article className={`resort-card resort-card--${resort.status}${closed ? ' resort-card--slopes-closed' : ''}`}>
      <Link to={`/resort/${resort.id}`} className="resort-card__hit" aria-label={`${resort.name} — подробнее`}>
        <span className="visually-hidden">{resort.name}</span>
      </Link>
      <div className="resort-card__top">
        <h3>
          <Link to={`/resort/${resort.id}`}>{resort.name}</Link>
        </h3>
        {!inactive && cardBadges.length > 0 ? (
          <div className="resort-card__badges">
            {cardBadges.map((item) => (
              <span key={item.key} className={item.className}>
                {item.label}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <p className="resort-card__area">{resort.city_or_district || resort.area}</p>
      {showHours ? (
        <dl className="resort-card__facts">
          <div>
            <dt>Часы</dt>
            <dd className="resort-card__hours">
              {hasPrimaryHours ? hoursText : null}
              {newsHoursText ? (
                <>
                  {hasPrimaryHours ? '\n' : null}
                  <span className="resort-card__hours-extra">{newsHoursText}</span>
                </>
              ) : null}
            </dd>
          </div>
        </dl>
      ) : null}
    </article>
  )
}
