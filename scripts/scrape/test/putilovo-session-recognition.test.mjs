/**
 * Putilovo: a newer «кататься с …» session (post /62 wording) must count
 * as a session, so a stale slopesOpen:false (old until-season inference)
 * is cleared by the hourly sync. A technical stop is not a session.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { hasRecentPutilovoSession } from '../lib/important.mjs'
import { enrichHoursFromImportant } from '../lib/news-hours.mjs'

const nowMs = Date.parse('2026-12-28T18:45:10Z')

describe('Putilovo session recognition (post /62 wording)', () => {
  it('recognizes «кататься с 16:00-22:00» as a recent session', () => {
    const posts = [{
      text: 'Доброе воскресное утро! Канат сегодня запустили! Парк сейчас освежим и можно приехать кататься с 16:00-22:00 2000₽',
      publishedAt: '2026-12-27T08:47:44Z',
    }]
    assert.equal(hasRecentPutilovoSession(posts, nowMs), true)
  })

  it('does not count bare «Кататься с 16:00-22:00» as a session', () => {
    const posts = [{
      text: 'Кататься с 16:00-22:00',
      publishedAt: '2026-12-27T08:47:44Z',
    }]
    assert.equal(hasRecentPutilovoSession(posts, nowMs), false)
  })

  it('does not count «Нельзя кататься с 16:00-22:00» as a session', () => {
    const posts = [{
      text: 'Нельзя кататься с 16:00-22:00',
      publishedAt: '2026-12-27T08:47:44Z',
    }]
    assert.equal(hasRecentPutilovoSession(posts, nowMs), false)
  })

  it('does not count «Невозможно приехать кататься с 16:00-22:00» as a session', () => {
    const posts = [{
      text: 'Невозможно приехать кататься с 16:00-22:00',
      publishedAt: '2026-12-27T08:47:44Z',
    }]
    assert.equal(hasRecentPutilovoSession(posts, nowMs), false)
  })

  it('does not treat a technical stop as a session', () => {
    const posts = [{
      text: 'По техническим причинам сегодня не можем запустить канат!СНОУПАРК сегодня НЕ РАБОТАЕТ',
      publishedAt: '2026-12-25T10:30:13Z',
    }]
    assert.equal(hasRecentPutilovoSession(posts, nowMs), false)
  })

  it('clears a stale slopesOpen:false when the current source is a session', () => {
    const session = {
      id: 'putilovo-tg-62',
      resortId: 'putilovo-park',
      sourceUrl: 'https://t.me/SPORTPARKPUTILOVO/62',
      publishedAt: '2026-12-27T08:47:44Z',
      title: 'Спортпарк Путилово: Доброе воскресное утро!',
      body: 'Канат сегодня запустили! Парк сейчас освежим и можно приехать кататься с 16:00-22:00 2000₽',
      severity: 'info',
    }
    const hours = [{
      resortId: 'putilovo-park',
      sourceUrl: session.sourceUrl,
      slopesOpen: false,
      summary: 'по сеансам: 16:00–22:00',
    }]
    const out = enrichHoursFromImportant([hours[0]], [session], { nowMs })[0]
    assert.equal(out.slopesOpen, undefined)
  })
})
