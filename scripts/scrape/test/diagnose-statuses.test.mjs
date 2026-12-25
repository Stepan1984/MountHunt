import assert from 'node:assert/strict'
import { test } from 'node:test'
import { conflictingNews } from '../../diagnose-statuses.mjs'

const now = new Date('2026-12-25T02:00:00+03:00')
const post = (body, day = 20) => ({
  id: 'test-vk-' + day, title: 'Курорт', body, publishedAt: `2026-12-${day}T08:00:00Z`,
})

test('audit flags season closures against channel openings and session notices', () => {
  for (const body of [
    'Горнолыжный сезон на Пухтоловой Горе уже открыт!',
    'LAZOORKA ОТКРЫВАЕТ СЕЗОН!',
    'Завтра вечерняя сессия с 16:00-22:00! Всех ждем на катку',
  ]) {
    const item = post(body)
    assert.equal(conflictingNews('Закрыто до сезона', [item], now), item)
    assert.equal(conflictingNews('Работает', [item], now), null)
  }
})

test('audit uses the latest dated evidence and ignores future posts and managed markers', () => {
  const opening = post('Сезон открыт!')
  const closed = post('Горнолыжный сезон закрыт', 21)
  const items = [post('Сезон открыт!', 26), closed, opening, { ...opening, publishedAt: null },
    { ...post('Сезон открыт!', 24), id: 'test-season-open' }]
  assert.equal(conflictingNews('Закрыто до сезона', items, now), null)
  assert.equal(conflictingNews('Работает', items, now), closed)
  assert.equal(conflictingNews(null, items, now), null)
})
