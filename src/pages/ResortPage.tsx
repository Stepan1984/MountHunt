import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { DataTable } from '../components/DataTable'
import { FacilityHoursCards } from '../components/FacilityHoursCards'
import { ExternalLink, LinkedText } from '../components/LinkedText'
import { ResortMap } from '../components/ResortMap'
import { SkipassTables } from '../components/SkipassTables'
import { WebcamSection } from '../components/WebcamPlayer'
import { SnapshotInfo } from '../components/SnapshotInfo'
import { liveCardTags } from '../lib/card-tags'
import {
  cardNewsHoursOverlayText,
  formatFacilityHoursCards,
  formatHoursTablePeriods,
  holidayHoursText,
  hoursFor,
  hoursLeadText,
  hoursPeriodDisplayValue,
  hoursTableLabelColumn,
  isOpeningDayNoteRedundant,
  mergeSeasonSummaryWithContext,
  scheduleContextText,
} from '../lib/hours'
import { formatUpdatedAt, resortAddressQuery, yandexMapsUrl } from '../lib/formatting'
import { localizePublicText, publicImportantBody } from '../lib/public-text'
import { pricesFor, publicPriceNote } from '../lib/prices'
import { resortOpeningDayNote, resolveActiveCardStatus } from '../lib/slopes'
import {
  INSTAGRAM_META_DISCLAIMER,
  isInstagramCommunityUrl,
  linkLabelForUrl,
  newsSourceLabel,
  resortExternalLinks,
  sameExternalUrl,
} from '../lib/links'
import { restrictionNoteRows, restrictionNoteText } from '../lib/restriction-notes'
import { resolveWebcamPlayers, webcamExternalLink } from '../lib/webcam'
import { useCardTagClock } from '../lib/use-card-tag-clock'
import type { SiteData } from '../types'

const PRICE_PREVIEW = 8

/**
 * Shared resort-detail section order:
 * header → site / news → webcam → [hours → prices if active] →
 * features → location → links → contacts (last)
 * Hours / prices sections are omitted for дикие / неясные / закрытые (status !== active).
 * Address lives only under «Локация» (Yandex link); phone/email only under «Контакты».
 * Features (щётки, подушка…) are in-resort sections — never separate catalog entries.
 * News live on /news?resort=<id> — no inline «Важное» block on detail pages.
 */
export function ResortPage({ data }: { data: SiteData }) {
  const { id } = useParams()
  const resort = data.resorts.find((r) => r.id === id)
  const [showAllPrices, setShowAllPrices] = useState(false)
  const hours = hoursFor(id ?? '', data.hours)
  const prices = resort?.status === 'active' ? pricesFor(resort.id, data.prices) : undefined
  const tagClock = useCardTagClock(
    data.cardTags,
    id ?? '',
    hours?.scrapedAt,
    prices?.scrapedAt,
    hours,
  )

  function formatRub(price: number | null | undefined): string {
    if (price == null) return '—'
    return `${price.toLocaleString('ru-RU')} ₽`
  }

  function featureHoursCell(open: string, close: string): string {
    if (!open || open === '—') return close
    if (!close || close === '—') return open
    return `${open}–${close}`
  }

  if (!resort) {
    return (
      <section className="section page-narrow">
        <h1>Курорт не найден</h1>
        <p>Такой страницы нет в каталоге MountHunt.</p>
        <Link to="/">На главную</Link>
      </section>
    )
  }

  // Same inactive/secondary flag as catalog cards and gray map (PR #57).
  const inactive = resort.status !== 'active'
  const hasCoords = resort.lat != null && resort.lon != null
  // Booking outbound link replaces the tariff table (no scraped prices).
  const bookingUrl = !inactive ? resort.booking_url || undefined : undefined
  const hasBookingLink = Boolean(bookingUrl)
  // Dedicated tariff page only — do not fall back to homepage (already «Сайт курорта»).
  const tariffsUrl = hasBookingLink
    ? undefined
    : prices?.sourceUrl || resort.prices_url || undefined
  const hoursSourceUrl = hours?.sourceUrl || undefined
  // Skip section source links when they duplicate the official homepage button.
  const hoursLink =
    !inactive &&
    hoursSourceUrl &&
    !sameExternalUrl(hoursSourceUrl, resort.website)
      ? hoursSourceUrl
      : undefined
  const tariffsLink =
    !inactive && tariffsUrl && !sameExternalUrl(tariffsUrl, resort.website)
      ? tariffsUrl
      : undefined
  const hoursSummaryRaw =
    !inactive && hours?.summary ? localizePublicText(hours.summary) : null
  const hoursLead = hoursLeadText(hoursSummaryRaw, hours?.periods)
  // Additive news overlay — above the main table, highlighted (no «из новости» label).
  const newsHoursRaw = inactive ? null : cardNewsHoursOverlayText(hours, tagClock.getTime())
  const holidayHours = inactive ? null : holidayHoursText(hours, tagClock.getTime())
  // A «Нет данных…» stub must not sit above real news hours, and an identical
  // news line must not repeat the main schedule.
  // Opening-day note for the detail page (even when the card has no «Работает»).
  const openingDayNoteRaw = !inactive
    ? resortOpeningDayNote(resort.id, data.important)
    : null
  const openingDayNote =
    openingDayNoteRaw && !isOpeningDayNoteRedundant(hours) ? openingDayNoteRaw : null
  const hoursLeadIsStub = Boolean(hoursLead && /^нет\s+данных(?:\s|$)/i.test(hoursLead))
  // Suppress the stub when news hours or an opening-day note already inform the visitor.
  const effectiveHoursLead =
    hoursLeadIsStub && (newsHoursRaw || openingDayNote) ? null : hoursLead
  const newsHoursExtra =
    newsHoursRaw && newsHoursRaw !== effectiveHoursLead ? newsHoursRaw : null
  const hoursSummary = inactive
    ? null
    : (effectiveHoursLead ??
      (hours?.periods?.length || newsHoursExtra || openingDayNote ? null : 'Нет данных'))
  const hoursTableRows = inactive ? null : formatHoursTablePeriods(hours?.periods)
  const facilityHoursCards = inactive ? null : formatFacilityHoursCards(hours?.periods)
  const scheduleContextRaw = inactive
    ? null
    : scheduleContextText(hours, [
        openingDayNote,
        newsHoursExtra,
        holidayHours,
        hoursSummary,
        hoursTableRows
          ?.map((p) => `${p.days}: ${hoursPeriodDisplayValue(p.open, p.close)}`)
          .join('\n'),
      ])
  const mergedSeason = mergeSeasonSummaryWithContext(hoursSummary, scheduleContextRaw)
  const detailHoursSummary = mergedSeason?.summary ?? hoursSummary
  const scheduleContext = mergedSeason ? mergedSeason.context : scheduleContextRaw
  const liveTags = !inactive ? liveCardTags(data.cardTags, resort.id, tagClock) : []
  const untilSeasonTag = liveTags.find((tag) => tag.id === 'closure.until_season')
  const restrictionNotes = restrictionNoteRows(liveTags, data.important, resort.id)
  // Prefer live «Закрыто до сезона» / evergreen sticky over slopes warn.
  const activeStatus = !inactive
    ? resolveActiveCardStatus({
        resortId: resort.id,
        untilSeasonTag,
        hours,
        important: data.important,
        now: tagClock,
      })
    : null
  const badge = activeStatus?.label ?? null
  const closed =
    Boolean(activeStatus?.untilSeason) || badge === 'Склоны закрыты'
  const visitorPriceNote = inactive || hasBookingLink ? null : publicPriceNote(prices?.note)
  const priceItems = hasBookingLink ? [] : (prices?.items ?? [])
  const priceGroups = hasBookingLink ? [] : (prices?.groups ?? [])
  const hasSkipassTables = priceGroups.some((g) => g.rows?.length > 0)
  const webcamStreams = resolveWebcamPlayers(resort.webcam_url, resort.webcam_embeds)
  const webcamLink = webcamExternalLink(resort.webcam_url, resort.webcam_embeds)
  // Active: community only; inactive: community + scrape/catalog sources (see resortExternalLinks).
  const externalLinks = resortExternalLinks(resort)
  const features = resort.features ?? []
  const phone = resort.phone?.trim() || null
  const email = resort.email?.trim() || null
  const hasContacts = Boolean(phone || email)
  const mapsUrl = yandexMapsUrl({
    lat: resort.lat,
    lon: resort.lon,
    query: resortAddressQuery(resort),
  })
  const telHref = phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : undefined
  const showNewsCta = !inactive
  const showActions = Boolean(resort.website) || showNewsCta

  return (
    <article className="section page-narrow resort-detail">
      <p className="crumb">
        <Link to="/">Курорты</Link>
        <span aria-hidden="true"> / </span>
        <span>{resort.name}</span>
      </p>

      <header className="resort-detail__header">
        <h1>{resort.name}</h1>
        {!inactive && badge ? (
          <div className="resort-detail__badges">
            {closed ? (
              <span className="badge badge--warn">{badge}</span>
            ) : (
              <span className="badge badge--open">{badge}</span>
            )}
          </div>
        ) : null}
      </header>
      {activeStatus?.needsCheck && <p className="muted">Статус склонов требует уточнения</p>}

      {/* Top CTAs: official site + news feed (news hidden for inactive / wild / closed). */}
      {showActions ? (
        <div className="resort-detail__actions" role="group" aria-label="Ссылки курорта">
          {resort.website ? (
            <ExternalLink className="btn btn--primary" href={resort.website}>
              Сайт курорта
            </ExternalLink>
          ) : null}
          {showNewsCta ? (
            <Link
              className="btn btn--primary"
              to={`/news?resort=${encodeURIComponent(resort.id)}`}
            >
              Новости курорта
            </Link>
          ) : null}
        </div>
      ) : null}

      {webcamLink && (
        <WebcamSection
          key={resort.id}
          resortName={resort.name}
          externalUrl={webcamLink}
          streams={webcamStreams}
        />
      )}

      <div className="detail-grid">
        {/* Live «Закрыто до сезона» and partial restrictions; excerpts are deterministic, not generated. */}
        {restrictionNotes.length > 0 && (
          <section
            className="detail-grid__wide resort-restrictions"
            aria-labelledby="resort-restrictions-title"
          >
            <div className="detail-section__head">
              <h2 id="resort-restrictions-title">Ограничения</h2>
            </div>
            <ul className="resort-restrictions__list">
              {restrictionNotes.map(({ tag, item }) => {
                const sourceUrl = (item?.sourceUrl || tag.sourceUrl || '').trim()
                const sourceKind = sourceUrl ? newsSourceLabel(sourceUrl) : ''
                const noteText = restrictionNoteText(
                  tag,
                  item
                    ? { ...item, body: publicImportantBody(item.body) ?? item.body ?? '' }
                    : null,
                )
                return (
                  <li key={`${tag.id}-${item?.id ?? tag.detail ?? ''}`} className="resort-restrictions__item">
                    <span className="badge badge--warn">{tag.label}</span>
                    {noteText ? <p>{noteText}</p> : null}
                    {sourceUrl ? (
                      <ExternalLink className="resort-restrictions__source" href={sourceUrl}>
                        {sourceKind === 'Источник' ? 'Источник' : `Источник · ${sourceKind}`}
                      </ExternalLink>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {/* Active only — same rule as ResortCard: no empty / stub hours·prices for secondary. */}
        {!inactive && (
          <section className="detail-grid__wide" aria-labelledby="resort-hours-title">
            <div className="detail-section__head">
              <h2 id="resort-hours-title">Часы работы</h2>
              {hoursLink && (
                <ExternalLink className="detail-section__source" href={hoursLink}>
                  Расписание на сайте
                </ExternalLink>
              )}
            </div>
            {openingDayNote ? (
              <p className="detail-hours-extra">{openingDayNote}</p>
            ) : null}
            {newsHoursExtra ? (
              <p className="detail-hours-extra">{newsHoursExtra}</p>
            ) : null}
            {holidayHours ? (
              <p className="detail-hours-extra">{holidayHours}</p>
            ) : null}
            {detailHoursSummary && (hours || !data.unavailable.has('hours')) && (
              <p className="detail-lead resort-card__hours">
                <LinkedText text={detailHoursSummary} />
              </p>
            )}
            {facilityHoursCards && facilityHoursCards.length > 0 ? (
              <FacilityHoursCards cards={facilityHoursCards} />
            ) : null}
            {!facilityHoursCards?.length && hoursTableRows && hoursTableRows.length > 0 ? (
              <DataTable aria-label="Часы работы">
                <thead>
                  <tr>
                    <th scope="col">{hoursTableLabelColumn(hours?.periods)}</th>
                    <th scope="col" className="mh-table__num">
                      Часы
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {hoursTableRows.map((period) => (
                    <tr key={`${period.days}-${period.open}-${period.close}`}>
                      <th scope="row">{period.days}</th>
                      <td className="mh-table__num">
                        <span className="mh-table__amount">
                          {hoursPeriodDisplayValue(period.open, period.close)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            ) : null}
            {scheduleContext ? (
              <p className="detail-hours-note">{scheduleContext}</p>
            ) : null}
            <SnapshotInfo
              kind="hours"
              snapshot={hours}
              now={tagClock}
              unavailable={data.unavailable.has('hours')}
            />
          </section>
        )}

        {!inactive && (
          <section
            className="detail-grid__wide"
            aria-labelledby="resort-prices-title"
          >
            <div className="detail-section__head">
              <h2 id="resort-prices-title">Цены</h2>
              {tariffsLink && (
                <ExternalLink className="detail-section__source" href={tariffsLink}>
                  Тарифы на сайте
                </ExternalLink>
              )}
            </div>
            {hasBookingLink && bookingUrl ? (
              <p>
                <ExternalLink href={bookingUrl}>бронирование и оплата</ExternalLink>
              </p>
            ) : !prices && data.unavailable.has('prices') ? null : priceItems.length > 0 || hasSkipassTables ? (
              <SkipassTables
                groups={priceGroups}
                items={priceItems}
                showAll={showAllPrices}
                previewLimit={PRICE_PREVIEW}
                onToggleShowAll={() => setShowAllPrices((v) => !v)}
              />
            ) : (
              <p>
                {visitorPriceNote ? (
                  <LinkedText text={visitorPriceNote} />
                ) : (
                  'Цены появятся после ежедневного обновления данных.'
                )}
              </p>
            )}
            {!hasBookingLink && visitorPriceNote && (priceItems.length > 0 || hasSkipassTables) && (
              <p className="muted">
                <LinkedText text={visitorPriceNote} />
              </p>
            )}
            {!hasBookingLink && (
              <SnapshotInfo
                kind="prices"
                snapshot={prices}
                now={tagClock}
                unavailable={data.unavailable.has('prices')}
              />
            )}
          </section>
        )}

        {features.map((feature) => {
          const featureTel = feature.phone?.trim()
            ? `tel:${feature.phone.replace(/[^\d+]/g, '')}`
            : undefined
          const featurePrices = feature.prices ?? []
          const featurePeriods = feature.periods ?? []
          const titleId = `resort-feature-${feature.id}-title`
          return (
            <section
              key={feature.id}
              className="detail-grid__wide"
              aria-labelledby={titleId}
            >
              <div className="detail-section__head">
                <h2 id={titleId}>{feature.title}</h2>
                {feature.sourceUrl && (
                  <ExternalLink className="detail-section__source" href={feature.sourceUrl}>
                    {feature.sourceLabel || linkLabelForUrl(feature.sourceUrl, 'Подробнее')}
                  </ExternalLink>
                )}
              </div>
              {feature.season && <p className="feature-season">{feature.season}</p>}
              <p className="detail-lead">
                <LinkedText text={feature.summary} />
              </p>
              {feature.hoursSummary && localizePublicText(feature.hoursSummary) && (
                <p>
                  <LinkedText text={localizePublicText(feature.hoursSummary)} />
                </p>
              )}
              {featurePeriods.length > 0 && (
                <DataTable aria-label={`Часы: ${feature.title}`}>
                  <thead>
                    <tr>
                      <th scope="col">Дни</th>
                      <th scope="col" className="mh-table__num">
                        Часы
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {featurePeriods.map((period) => (
                      <tr key={`${feature.id}-${period.days}-${period.open}-${period.close}`}>
                        <th scope="row">{period.days}</th>
                        <td className="mh-table__num">
                          <span className="mh-table__amount">
                            {featureHoursCell(period.open, period.close)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              )}
              {featurePrices.length > 0 && (
                <DataTable aria-label={`Цены: ${feature.title}`}>
                  <thead>
                    <tr>
                      <th scope="col" />
                      <th scope="col" className="mh-table__num">
                        Цена
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {featurePrices.map((row) => (
                      <tr key={`${feature.id}-${row.title}`}>
                        <th scope="row">
                          {row.title}
                          {row.unit ? (
                            <span className="muted"> · {row.unit}</span>
                          ) : null}
                        </th>
                        <td className="mh-table__num">
                          <span className="mh-table__amount">{formatRub(row.price)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              )}
              {featureTel && feature.phone && (
                <p className="feature-phone">
                  <span className="contact-list__label">Телефон спота </span>
                  <a href={featureTel}>{feature.phone}</a>
                </p>
              )}
              {feature.note && localizePublicText(feature.note) && (
                <p className="muted">
                  <LinkedText text={localizePublicText(feature.note)} />
                </p>
              )}
            </section>
          )
        })}

        <section className="detail-grid__wide" aria-labelledby="resort-location-title">
          <div className="detail-section__head">
            <h2 id="resort-location-title">Локация</h2>
          </div>
          {/* Address once here — hyperlink to Яндекс Карты (#37); not repeated in header. */}
          {mapsUrl ? (
            <p>
              <ExternalLink className="resort-detail__address" href={mapsUrl}>
                {resort.area}
              </ExternalLink>
            </p>
          ) : (
            <p>{resort.area}</p>
          )}
          {hasCoords ? (
            <>
              <p className="muted">
                {resort.lat}, {resort.lon}
                {resort.coords_precision === 'approximate' ? ' (приблизительно)' : ''}
              </p>
              <div className="resort-detail__map">
                <ResortMap
                  resorts={[resort]}
                  selectedId={resort.id}
                  embedded
                  size="detail"
                  variant={resort.status === 'active' ? 'active' : 'inactive'}
                />
              </div>
            </>
          ) : (
            <p className="muted">Точные координаты пока не указаны.</p>
          )}
        </section>

        {externalLinks.length > 0 && (
          <section className="detail-grid__wide" aria-labelledby="resort-links-title">
            <h2 id="resort-links-title">Ссылки</h2>
            <ul className="link-list">
              {externalLinks.map((url) => (
                <li key={url}>
                  <ExternalLink href={url}>{linkLabelForUrl(url, 'Сообщество')}</ExternalLink>
                  {isInstagramCommunityUrl(url) ? (
                    <span className="link-list__note">{INSTAGRAM_META_DISCLAIMER}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Last visitor section: resort phone/email only (never mixed into prices). */}
        {hasContacts && (
          <section
            className="detail-grid__wide"
            aria-labelledby="resort-contacts-title"
          >
            <div className="detail-section__head">
              <h2 id="resort-contacts-title">Контакты</h2>
            </div>
            <ul className="contact-list">
              {phone && telHref && (
                <li>
                  <span className="contact-list__label">Телефон</span>
                  <a href={telHref}>{phone}</a>
                </li>
              )}
              {email && (
                <li>
                  <span className="contact-list__label">Почта</span>
                  <a href={`mailto:${email}`}>{email}</a>
                </li>
              )}
            </ul>
          </section>
        )}
      </div>

      <p className="muted resort-detail__meta">
        {data.meta && !data.unavailable.has('meta') && <>Данные каталога: {formatUpdatedAt(data.meta.updatedAt)}.</>}
        {inactive
          ? ' Не оферта.'
          : ' Цены и часы — с официальных публичных страниц курортов; где данных ещё нет — смотрите ссылку на сайт. Не оферта.'}
      </p>
    </article>
  )
}
