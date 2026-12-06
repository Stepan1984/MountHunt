/**
 * Visitor-facing labels for external URLs (community links, inline text).
 * Offline: no network.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { linkLabelForUrl } from '../../../src/lib/links.ts'

describe('linkLabelForUrl community platforms', () => {
  it('labels Telegram as «Сообщество в Telegram»', () => {
    assert.equal(
      linkLabelForUrl('https://t.me/ohtapark'),
      'Сообщество в Telegram',
    )
    assert.equal(
      linkLabelForUrl('https://telegram.me/sev_slope'),
      'Сообщество в Telegram',
    )
  })

  it('labels VK as «Сообщество в VK»', () => {
    assert.equal(
      linkLabelForUrl('https://vk.com/ohtapark'),
      'Сообщество в VK',
    )
    assert.equal(
      linkLabelForUrl('https://www.vk.ru/club123'),
      'Сообщество в VK',
    )
  })

  it('labels other community hosts by platform', () => {
    assert.equal(
      linkLabelForUrl('https://ok.ru/group/123'),
      'Сообщество в Одноклассниках',
    )
    assert.equal(
      linkLabelForUrl('https://www.instagram.com/ohtapark/'),
      'Сообщество в Instagram',
    )
    assert.equal(
      linkLabelForUrl('https://max.ru/join/abc'),
      'Сообщество в MAX',
    )
  })

  it('keeps non-community purpose labels', () => {
    assert.equal(
      linkLabelForUrl('https://yandex.ru/maps/-/CDabc'),
      'Яндекс Карты',
    )
    assert.equal(
      linkLabelForUrl('https://example-resort.ru/'),
      'Сайт курорта',
    )
  })
})
