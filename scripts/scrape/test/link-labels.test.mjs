/**
 * Visitor-facing labels for external URLs (community links, inline text).
 * Offline: no network.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  INSTAGRAM_META_DISCLAIMER,
  isInstagramCommunityUrl,
  linkLabelForUrl,
  resortExternalLinks,
} from '../../../src/lib/links.ts'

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

  it('labels known aggregator/catalog hosts by site name', () => {
    assert.equal(linkLabelForUrl('https://ski2.ru/region/leningradskaya-oblast'), 'Ski2')
    assert.equal(linkLabelForUrl('https://www.exsnow.ru/kurorts/id464.html'), 'ExSnow')
    assert.equal(
      linkLabelForUrl('https://orekhovosite.narod.ru/all.htm'),
      'orekhovosite.narod.ru',
    )
    assert.equal(
      linkLabelForUrl('https://sgorkivniz.narod.ru/d11t12tokskav.htm'),
      'sgorkivniz.narod.ru',
    )
  })
})

describe('resortExternalLinks', () => {
  it('active resort: only community_links, deduped vs website', () => {
    assert.deepEqual(
      resortExternalLinks({
        status: 'active',
        website: 'https://jib.style/',
        community_links: [
          'https://t.me/spotkrestovskiy',
          'https://jib.style/',
          'https://vk.com/spbrsf',
        ],
        sources: ['https://ski2.ru/ignored-for-active'],
      }),
      ['https://t.me/spotkrestovskiy', 'https://vk.com/spbrsf'],
    )
  })

  it('inactive: community_links then sources, deduped, excluding website', () => {
    assert.deepEqual(
      resortExternalLinks({
        status: 'unclear',
        website: null,
        community_links: ['https://t.me/orehovosklon'],
        sources: [
          'https://www.exsnow.ru/kurorts/id464.html',
          'https://t.me/orehovosklon',
          'https://orekhovosite.narod.ru/all.htm',
        ],
      }),
      [
        'https://t.me/orehovosklon',
        'https://www.exsnow.ru/kurorts/id464.html',
        'https://orekhovosite.narod.ru/all.htm',
      ],
    )
  })

  it('inactive closed: sources only when no community_links', () => {
    assert.deepEqual(
      resortExternalLinks({
        status: 'closed',
        website: null,
        sources: [
          'https://www.exsnow.ru/kurorts/id463.html',
          'https://ski2.ru/resort/orlinaya-gora',
        ],
      }),
      [
        'https://www.exsnow.ru/kurorts/id463.html',
        'https://ski2.ru/resort/orlinaya-gora',
      ],
    )
  })

  it('empty arrays yield an empty list; does not invent URLs', () => {
    assert.deepEqual(
      resortExternalLinks({ status: 'active' }),
      [],
    )
    assert.deepEqual(
      resortExternalLinks({ status: 'unclear', community_links: [], sources: [] }),
      [],
    )
  })
})

describe('Instagram Meta disclaimer helpers', () => {
  it('detects Instagram community hosts', () => {
    assert.equal(isInstagramCommunityUrl('https://www.instagram.com/ohtapark/'), true)
    assert.equal(isInstagramCommunityUrl('https://instagram.com/zoldol_official'), true)
    assert.equal(isInstagramCommunityUrl('https://t.me/OhtaPark'), false)
    assert.equal(isInstagramCommunityUrl('https://vk.com/ohtapark'), false)
    assert.equal(isInstagramCommunityUrl('not-a-url'), false)
  })

  it('exposes the locked Meta disclaimer copy', () => {
    assert.equal(
      INSTAGRAM_META_DISCLAIMER,
      'Instagram принадлежит компании Meta, признанной экстремистской организацией и запрещённой в РФ',
    )
  })
})
