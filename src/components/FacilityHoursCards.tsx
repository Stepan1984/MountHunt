import {
  facilityHoursPillLabel,
  type FacilityHoursCard,
} from '../lib/data'

type Props = {
  cards: FacilityHoursCard[]
  'aria-label'?: string
}

export function FacilityHoursCards({ cards, 'aria-label': ariaLabel }: Props) {
  return (
    <ul className="facility-hours-cards" aria-label={ariaLabel ?? 'Часы работы'}>
      {cards.map((card) => (
        <li key={card.name} className="facility-hours-cards__row">
          <span className="facility-hours-cards__name">{card.name}</span>
          <div className="facility-hours-cards__pills">
            {card.slots.map((slot) => (
              <span
                key={`${slot.days}-${slot.open}-${slot.close}`}
                className="facility-hours-cards__pill"
              >
                {facilityHoursPillLabel(slot.days, slot.open, slot.close)}
              </span>
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}