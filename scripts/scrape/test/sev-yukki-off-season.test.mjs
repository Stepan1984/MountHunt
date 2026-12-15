/**
 * MH-433: Северный склон + Юкки — sticky «Закрыто до сезона».
 * Managed off-season → closure.until_season (как Путилово / Крестовский / Джиб Палас).
 * Opening only from explicit open news; snowmaking / «готовим склоны» do not invent open.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildResortTags, classifyItem } from '../lib/card-tags.mjs'
import {
  detectSevernyTelegramImportant,
  detectYukkiVkImportant,
  MANAGED_IMPORTANT_IDS,
  severnyOffSeasonMatch,
  severnySeasonOpenMatch,
  yukkiOffSeasonMatch,
  yukkiSeasonOpenMatch,
} from '../lib/important.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const sevFixture = readFileSync(
  join(root, 'scripts/scrape/test/fixtures/sev_sklon-tg.html'),
  'utf8',
)
const yukkiFixture = readFileSync(
  join(root, 'scripts/scrape/test/fixtures/skyukki-vk.html'),
  'utf8',
)

const SEV_CLOSED =
  'Дорогие гости! Горнолыжный сезон на «Северном склоне» пока закрыт. Как только дата открытия будет подтверждена, мы сразу сообщим вам об этом.'

const YUKKI_CLOSED =
  'Уважаемые посетители, сообщаем Вам о закрытии зимнего сезона 2025 - 2026г.г. Благодарим всех спортсменов, тренеров и частных посетителей за активное посещение нашего спортивного комплекса «Юкки» и ждём вас снова на горнолыжных склонах в следующем сезоне.'

describe('Severny off-season (MH-433)', () => {
  it('matches season still closed; prep posts are not open', () => {
    assert.equal(severnyOffSeasonMatch(SEV_CLOSED), true)
    assert.equal(
      severnyOffSeasonMatch('Каждый день готовим склоны к горнолыжному сезону'),
      false,
      'slope prep is not until-season alone',
    )
    assert.equal(severnySeasonOpenMatch(SEV_CLOSED), false)
    assert.equal(
      severnySeasonOpenMatch(
        'Каждый день готовим склоны к горнолыжному сезону. Как только дата открытия будет подтверждена, мы сразу сообщим вам об этом.',
      ),
      false,
      'must not invent open from prep / pending date',
    )
    assert.equal(
      severnySeasonOpenMatch('Открываем горнолыжный сезон на Северном склоне — ждём вас!'),
      true,
    )
  })

  it('emits sticky severny-off-season with refreshed publishedAt', () => {
    assert.deepEqual(MANAGED_IMPORTANT_IDS['severny-sklon'], ['severny-off-season'])
    const scrapedAt = '2026-12-06T01:00:00Z'
    const items = detectSevernyTelegramImportant(sevFixture, 'https://t.me/s/Sev_sklon', {
      scrapedAt,
    })
    const off = items.find((i) => i.id === 'severny-off-season')
    assert.ok(off, `expected severny-off-season, got ${items.map((i) => i.id)}`)
    assert.equal(off.resortId, 'severny-sklon')
    assert.equal(off.severity, 'warn')
    assert.equal(off.publishedAt, scrapedAt)
    assert.match(off.title, /Северн|сезон\s+закрыт/i)
    assert.match(`${off.title} ${off.body || ''}`, /сезон\s+закрыт|закрыто\s+до\s+сезон/i)
    assert.match(off.sourceUrl || '', /Sev_sklon\/2000/i)
  })

  it('managed off-season → live closure.until_season; November stamp expires by December', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const items = detectSevernyTelegramImportant(sevFixture, 'https://t.me/s/Sev_sklon', {
      scrapedAt,
    })
    const off = items.find((i) => i.id === 'severny-off-season')
    assert.ok(off)
    assert.deepEqual(classifyItem(off, 'severny-sklon'), ['closure.until_season'])
    const live = buildResortTags('severny-sklon', [off], new Date('2026-12-06T12:00:00+03:00'))
    assert.deepEqual(
      live.map((t) => t.id),
      ['closure.until_season'],
    )
    assert.equal(live[0].expiresAt, '2026-12-06T20:59:59.999Z')

    const stale = { ...off, publishedAt: '2026-11-26T10:29:35Z' }
    const gone = buildResortTags('severny-sklon', [stale], new Date('2026-12-06T12:00:00+03:00'))
    assert.deepEqual(gone, [])
  })

  it('fresher open channel card clears sticky off-season', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const channelItems = [
      {
        id: 'severny-tg-2100',
        resortId: 'severny-sklon',
        title: 'Северный склон: Открываем горнолыжный сезон',
        body: 'Открываем горнолыжный сезон — склоны работают, ждём вас!',
        severity: 'info',
        publishedAt: scrapedAt,
      },
    ]
    const items = detectSevernyTelegramImportant(sevFixture, 'https://t.me/s/Sev_sklon', {
      scrapedAt,
      channelItems,
    })
    assert.equal(
      items.find((i) => i.id === 'severny-off-season'),
      undefined,
      'opening news must clear until_season sticky',
    )
    assert.ok(items.some((i) => i.id === 'severny-tg-2100'))
  })
})

describe('Yukki off-season (MH-433)', () => {
  it('matches winter season closed; snowmaking is not open', () => {
    assert.equal(yukkiOffSeasonMatch(YUKKI_CLOSED), true)
    assert.equal(
      yukkiOffSeasonMatch(
        'На нашем спортивном комплексе «Юкки» началось искусственное оснежение учебных склонов!',
      ),
      false,
    )
    assert.equal(yukkiSeasonOpenMatch(YUKKI_CLOSED), false)
    assert.equal(
      yukkiSeasonOpenMatch(
        'На нашем спортивном комплексе «Юкки» началось искусственное оснежение учебных склонов!',
      ),
      false,
      'must not invent open from snowmaking',
    )
    assert.equal(
      yukkiSeasonOpenMatch('Открываем горнолыжный сезон на склонах Юкки — ждём вас!'),
      true,
    )
    // Live skyukki / wall-210315202_3007: training-slope opening must clear sticky.
    const yukkiTrainingOpen =
      'Открытие учебного склона! Сегодня в 15:00 мы открываем учебный склон в СК «Юкки»! Это отличная новость для всех, кто хочет встать на лыжи или сноуборд.'
    assert.equal(
      yukkiSeasonOpenMatch(yukkiTrainingOpen),
      true,
      '«открываем учебный склон» / «Открытие учебного склона» is opening news',
    )
  })

  it('emits sticky yukki-off-season with refreshed publishedAt', () => {
    assert.deepEqual(MANAGED_IMPORTANT_IDS.yukki, ['yukki-off-season'])
    const scrapedAt = '2026-12-06T01:00:00Z'
    const items = detectYukkiVkImportant(yukkiFixture, 'https://vk.com/skyukki', {
      scrapedAt,
    })
    const off = items.find((i) => i.id === 'yukki-off-season')
    assert.ok(off, `expected yukki-off-season, got ${items.map((i) => i.id)}`)
    assert.equal(off.resortId, 'yukki')
    assert.equal(off.severity, 'warn')
    assert.equal(off.publishedAt, scrapedAt)
    assert.match(off.title, /Юкки|сезон\s+закрыт/i)
    assert.match(`${off.title} ${off.body || ''}`, /сезон\s+закрыт|закрыто\s+до\s+сезон/i)
    assert.match(off.sourceUrl || '', /wall-137912979_2322/)
  })

  it('managed off-season → live closure.until_season; March stamp expires by December', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const items = detectYukkiVkImportant(yukkiFixture, 'https://vk.com/skyukki', {
      scrapedAt,
    })
    const off = items.find((i) => i.id === 'yukki-off-season')
    assert.ok(off)
    assert.deepEqual(classifyItem(off, 'yukki'), ['closure.until_season'])
    const live = buildResortTags('yukki', [off], new Date('2026-12-06T12:00:00+03:00'))
    assert.deepEqual(
      live.map((t) => t.id),
      ['closure.until_season'],
    )
    assert.equal(live[0].expiresAt, '2026-12-06T20:59:59.999Z')

    const stale = { ...off, publishedAt: '2026-03-20T00:00:00Z' }
    const gone = buildResortTags('yukki', [stale], new Date('2026-12-06T12:00:00+03:00'))
    assert.deepEqual(gone, [])
  })

  it('fresher open channel card clears sticky off-season', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const channelItems = [
      {
        id: 'yukki-vk-9999',
        resortId: 'yukki',
        title: 'Юкки: Открываем горнолыжный сезон',
        body: 'Открываем горнолыжный сезон на склонах Юкки — ждём вас!',
        severity: 'info',
        publishedAt: scrapedAt,
      },
    ]
    const items = detectYukkiVkImportant(yukkiFixture, 'https://vk.com/skyukki', {
      scrapedAt,
      channelItems,
    })
    assert.equal(
      items.find((i) => i.id === 'yukki-off-season'),
      undefined,
      'opening news must clear until_season sticky',
    )
    assert.ok(items.some((i) => i.id === 'yukki-vk-9999'))
  })

  it('training-slope opening channel card clears sticky off-season (live 3007)', () => {
    const scrapedAt = '2026-12-15T12:00:00Z'
    const channelItems = [
      {
        id: 'yukki-vk-3007',
        resortId: 'yukki',
        title:
          'Открытие учебного склона! Сегодня в 15:00 мы открываем учебный склон в СК «Юкки»!',
        body: 'Открытие учебного склона! Сегодня в 15:00 мы открываем учебный склон в СК «Юкки»! Это отличная новость для всех, кто хочет встать на лыжи или сноуборд.',
        severity: 'info',
        publishedAt: '2026-12-14T00:00:00Z',
        sourceUrl: 'https://vk.com/wall-210315202_3007',
      },
    ]
    const items = detectYukkiVkImportant(yukkiFixture, 'https://vk.com/skyukki', {
      scrapedAt,
      channelItems,
    })
    assert.equal(
      items.find((i) => i.id === 'yukki-off-season'),
      undefined,
      'учебный склон opening must clear until_season sticky',
    )
    assert.ok(items.some((i) => i.id === 'yukki-vk-3007'))
    assert.deepEqual(classifyItem(channelItems[0], 'yukki'), ['restriction.partial'])
  })

  it('holds sticky until_season when wall has no closing post and no open news', () => {
    const scrapedAt = '2026-12-06T01:00:00Z'
    const offtopicOnly = `<!DOCTYPE html><html><body>
<div data-post-id="-137912979_1498"></div>
<div data-testid="post_text">В Ленобласти второй день выборов ! Избирательные участки открыты с 8:00 до 20:00.</div>
<div data-testid="post_date_block_preview">19-09-2026</div>
</body></html>`
    const items = detectYukkiVkImportant(offtopicOnly, 'https://vk.com/skyukki', {
      scrapedAt,
      channelItems: [],
    })
    const off = items.find((i) => i.id === 'yukki-off-season')
    assert.ok(off, 'prefs: hold until opening news even when closing post aged off')
    assert.equal(off.publishedAt, scrapedAt)
    assert.equal(off.sourceUrl, 'https://vk.com/skyukki')
    assert.deepEqual(classifyItem(off, 'yukki'), ['closure.until_season'])
  })
})

describe('MH-458: daily scrapers do not wipe hourly off-season stickies', () => {
  it('Severny daily pack marks importantInconclusive (channel owns sticky)', () => {
    const src = readFileSync(join(root, 'scripts/scrape/resorts/severny-sklon.mjs'), 'utf8')
    assert.match(
      src,
      /importantInconclusive:\s*true/,
      'daily site scrape must not clear severny-off-season',
    )
  })

  it('Yukki daily pack marks importantInconclusive (channel owns sticky)', () => {
    const src = readFileSync(join(root, 'scripts/scrape/resorts/yukki.mjs'), 'utf8')
    assert.match(
      src,
      /importantInconclusive:\s*true/,
      'daily site scrape must not clear yukki-off-season',
    )
  })
})
