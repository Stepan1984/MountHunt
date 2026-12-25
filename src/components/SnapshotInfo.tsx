import { formatUpdatedAt } from '../lib/formatting'
import { freshness } from '../lib/freshness'
import type { HoursSnapshot, PriceSnapshot } from '../types'

type Props = {
  kind: 'hours' | 'prices'
  snapshot: HoursSnapshot | PriceSnapshot | undefined
  now: Date
  unavailable: boolean
}

export function SnapshotInfo({ kind, snapshot, now, unavailable }: Props) {
  const age = freshness(kind, snapshot, now)
  const success = snapshot?.scrapedAt
  const attempt = snapshot?.lastAttemptAt
  return (
    <p className="muted">
      {unavailable && (
        <span role="status">
          {kind === 'hours' ? 'Обновление расписания' : 'Обновление цен'} временно недоступно.{' '}
        </span>
      )}
      Актуальность: {age}.
      {age !== 'нет информации' && <> Последнее успешное обновление: {formatUpdatedAt(success)}.</>}
      {snapshot?.status === 'partial' && ' Данные неполные.'}
      {snapshot?.status === 'unavailable' && ' Тарифы на сайте не опубликованы.'}
      {attempt && attempt !== success && <> Последняя попытка: {formatUpdatedAt(attempt)}.</>}
      {snapshot?.status === 'failed' && ' Последняя попытка обновления не удалась.'}
    </p>
  )
}
