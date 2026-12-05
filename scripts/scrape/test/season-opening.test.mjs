/**
 * Season opening announcements from scraped news (Krasnoe TG filter).
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isSeasonOpeningAnnouncement } from '../lib/season-opening.mjs'

describe('season opening announcement', () => {
  it('detects Krasnoe TG 1849-style opening announcement', () => {
    const body =
      'Друзья, в эту субботу, 28.11 стартует зимний сезон! Снежная магия уже в процессе'
    assert.equal(isSeasonOpeningAnnouncement(body), true)
  })

  it('ignores contest posts that ask to guess the opening date', () => {
    const body =
      'Разыгрываем 2 ски‑пасса — для тех, кто первым угадает дату открытия сезона! Напиши в комментариях дату старта сезона 26/27'
    assert.equal(isSeasonOpeningAnnouncement(body), false)
  })

  it('detects Okhta-style «Открытие 22 ноября»', () => {
    const body = 'Открытие 22 ноября! С 22 ноября будет открыт первый склон'
    assert.equal(isSeasonOpeningAnnouncement(body), true)
  })

  it('detects Zoldol home «Открываем горнолыжный сезон» (Cyrillic after горнолыжн)', () => {
    // Break: `(?:горнолыжн\w+\s+)?` used ASCII \w, so «горнолыжный сезон» never matched.
    assert.equal(
      isSeasonOpeningAnnouncement('Открываем горнолыжный сезон02.12.2026 в 12:00!'),
      true,
    )
  })
})
