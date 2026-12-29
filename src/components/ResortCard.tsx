import { Link } from 'react-router-dom'
import { resolveActiveCardStatus } from '../lib/slopes'
import { freshness } from '../lib/freshness'
import { cardBadgeSlots, liveCardTags } from '../lib/card-tags'
import { useCardTagClock } from '../lib/use-card-tag-clock'
import {
  cardHoursText,
  cardNewsHoursOverlayText,
  holidayHoursText,
  hoursFor,
  scheduleContextText,
} from '../lib/hours'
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
  const tagClock = useCardTagClock(cardTags, resort.id, h?.scrapedAt, undefined, h)
  const age = freshness('hours', h, tagClock)
  const rawNewsTags = !inactive ? liveCardTags(cardTags, resort.id, tagClock) : []
  const untilSeasonTag = rawNewsTags.find((tag) => tag.id === 'closure.until_season')
  const partialTag = rawNewsTags.find((tag) => tag.id === 'restriction.partial')
  // Status: until_season / evergreen off-season / slopes / scrape closed.
  const status = !inactive
    ? resolveActiveCardStatus({
        resortId: resort.id,
        untilSeasonTag,
        hours: h,
        important,
        now: tagClock,
      })
    : null
  const closed =
    Boolean(status?.untilSeason) || status?.label === 'Склоны закрыты'
  // Ordered badges: status → partial; see cardBadgeSlots.
  const cardBadges = cardBadgeSlots({
    status,
    partialLabel: partialTag?.label ?? null,
    untilSeason: Boolean(status?.untilSeason),
  })

  // Active only: primary site schedule + optional highlighted news overlay.
  // Дикие / неясные / закрытые — omit facts entirely.
  // No «из новости» label on cards (prefs).
  // Primary + news share one <dd> so the news line is the same text flow /
  // left edge as «пн–пт» (separate <dd> + highlight chrome was shifting ink).
  const hoursText = !inactive ? cardHoursText(h) : null
  const holidayText = !inactive ? holidayHoursText(h, tagClock.getTime()) : null
  const newsHoursRaw = !inactive ? cardNewsHoursOverlayText(h, tagClock.getTime()) : null
  const isExactNoData = hoursText === 'нет данных'
  const isNoDataStub = Boolean(hoursText && /^нет\s+данных(?:\s|$)/i.test(hoursText))
  const hasPrimaryHours = Boolean(
    hoursText && !isExactNoData && (!isNoDataStub || !newsHoursRaw),
  )
  // Do not repeat an identical news line under the main schedule.
  const newsHoursText =
    newsHoursRaw && newsHoursRaw !== hoursText ? newsHoursRaw : null
  const contextText = !inactive
    ? scheduleContextText(h, [
        holidayText,
        hasPrimaryHours ? hoursText : null,
        newsHoursText,
      ])
    : null
  const showHours =
    !inactive && (hasPrimaryHours || newsHoursText || holidayText || contextText)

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
      {status?.needsCheck && <small className="muted">Статус склонов требует уточнения</small>}
      {showHours ? (
        <div className="resort-card__facts">
          <div className="resort-card__hours">
            {holidayText ? (
              <>
                <span className="resort-card__hours-extra">{holidayText}</span>
                {hasPrimaryHours || newsHoursText ? '\n' : null}
              </>
            ) : null}
            {hasPrimaryHours ? hoursText : null}
            {newsHoursText ? (
              <>
                {hasPrimaryHours ? '\n' : null}
                <span className="resort-card__hours-extra">{newsHoursText}</span>
              </>
            ) : null}
          </div>
          {contextText ? (
            <small className="muted resort-card__hours-context">{contextText}</small>
          ) : null}
          {hasPrimaryHours && !contextText && age !== 'актуально' && (
            <small className="muted">Актуальность расписания: {age}</small>
          )}
        </div>
      ) : null}
    </article>
  )
}
