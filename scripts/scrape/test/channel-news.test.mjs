import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeEach, describe, it } from 'node:test'
import { freezeNewsClock } from './fixture-clock.mjs'
import { fileURLToPath } from 'node:url'
import {
  channelTitleBody,
  dedupeImportantNewsItems,
  detectChannelNewsFromTelegram,
  detectChannelNewsFromVk,
  isNewsCollision,
  RESORT_CHANNEL_SOURCES,
  resortChannelPostRelevant,
  puhtolovaVkPostRelevant,
  yukkiVkPostRelevant,
} from '../lib/channel-news.mjs'
import { MANAGED_IMPORTANT_PREFIXES, mergeImportantFailSoft } from '../lib/important.mjs'
import { detectDropParkBrushExtras } from '../lib/slope-status.mjs'
import {
  fetchTelegramChannelDeep,
  telegramOlderBeforeId,
} from '../lib/telegram.mjs'
import { parseVkCommunityHtml } from '../lib/vk.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const tgFixture = join(root, 'fixtures/ohtapark-tg.html')
const dropTgFixture = join(root, 'fixtures/dropsnowpark-tg.html')
const sevSklonTgFixture = join(root, 'fixtures/sev_sklon-tg.html')
const tuutariTgFixture = join(root, 'fixtures/tuutaripark-tg.html')
const vkFixture = join(root, 'fixtures/ohtapark-vk.html')
const yukkiVkFixture = join(root, 'fixtures/skyukki-vk.html')
const puhtolovaVkFixture = join(root, 'fixtures/puhgora-vk.html')

describe('channel-news', () => {
  beforeEach(freezeNewsClock)

  it('lists TG/VK for every active resort with community channels in seed', () => {
    const byId = Object.fromEntries(RESORT_CHANNEL_SOURCES.map((s) => [s.resortId, s]))
    assert.ok(byId['okhta-park']?.telegram && byId['okhta-park']?.vk)
    assert.ok(byId.igora?.telegram && byId.igora?.vk)
    assert.equal(byId['tuutari-park']?.telegram, 'tuutaripark')
    assert.equal(byId['tuutari-park']?.vk, 'tyytari_activity')
    assert.notEqual(byId['tuutari-park']?.skipTelegram, true)
    assert.deepEqual(MANAGED_IMPORTANT_PREFIXES['tuutari-park'], ['tuutari-tg-', 'tuutari-vk-'])
    assert.ok(byId['krasnoe-ozero']?.skipTelegram && byId['krasnoe-ozero']?.vk)
    assert.ok(byId['putilovo-park']?.skipTelegram)
    assert.ok(byId.krestovsky?.skipTelegram && byId.krestovsky?.telegram === 'spotkrestovskiy')
    assert.equal(byId.krestovsky?.vk, null)
    assert.ok(byId['drop-park']?.telegram)
    assert.ok(byId['progression-spot']?.vk && !byId['progression-spot']?.telegram)
    assert.equal(byId['progression-spot']?.vk, 'progression_spot')
    assert.equal(byId['jib-palace']?.telegram, 'jibpalas')
    assert.equal(byId['jib-palace']?.vk, null)
    assert.equal(byId['severny-sklon']?.telegram, 'Sev_sklon')
    assert.equal(byId['severny-sklon']?.vk, 'ssklon')
    assert.equal(byId['severny-sklon']?.skipTelegram, undefined)
    assert.equal(byId['puhtolova-gora']?.vk, 'puhgora')
    assert.equal(byId['puhtolova-gora']?.telegram, null)
    assert.equal(RESORT_CHANNEL_SOURCES.length, 15)
    assert.deepEqual(MANAGED_IMPORTANT_PREFIXES['progression-spot'], ['progression-vk-'])
    assert.deepEqual(MANAGED_IMPORTANT_PREFIXES.krestovsky, ['krestovsky-tg-'])
    assert.deepEqual(MANAGED_IMPORTANT_PREFIXES['jib-palace'], ['jib-tg-'])
    assert.deepEqual(MANAGED_IMPORTANT_PREFIXES['severny-sklon'], ['severny-tg-', 'severny-vk-'])
    const importantSrc = readFileSync(join(root, '../../scrape-important.mjs'), 'utf8')
    assert.match(importantSrc, /id:\s*'progression-spot'/)
    assert.match(importantSrc, /id:\s*'krestovsky'/)
    assert.match(importantSrc, /id:\s*'jib-palace'/)
    assert.match(importantSrc, /id:\s*'severny-sklon'/)
  })

  it('filters relevant resort channel posts', () => {
    assert.equal(resortChannelPostRelevant('Горнолыжный сезон открыт! Склон ждёт гостей.'), true)
    assert.equal(resortChannelPostRelevant('График работы курорта с 16 по 22 ноября'), true)
    assert.equal(resortChannelPostRelevant('Доброе утро! Зимняя сказка и спа.'), false)
    assert.equal(
      resortChannelPostRelevant(
        'Важно о работе Джиб Палас. По техническим причинам Джиб Палас в четверг и пятницу не работает.',
      ),
      true,
      'Drop Park Jib Palace closure must count as news',
    )
    assert.equal(
      resortChannelPostRelevant(
        'Подушка сегодня открыта с 10:45. Ждём на Progression Spot!',
      ),
      true,
      'Progression Spot cushion ops must count as news',
    )
    assert.equal(resortChannelPostRelevant('Красота в Drop ⛩️'), false)
    // dropsnowpark/931 — jam brief without the word «контест» (921 teaser has it).
    assert.equal(
      resortChannelPostRelevant(
        'Райдеры, уже завтра 5.12\nВсех ждём на споте с 10 утра! Райдерс митинг (общий сбор) в 14:00. Отдельный зачет для любителей и PRO, лыжи и сноуборд\nЧто нужно сделать:\n• приехать к нам на спот\n• зарегистрироваться на админке\n• получить браслет участника',
      ),
      true,
      'Drop Park jam / riders meeting must count as contest news',
    )
    assert.equal(resortChannelPostRelevant('Мы начинаем PRO джем'), true)
    assert.equal(
      resortChannelPostRelevant('Привет от нашего райдера Никиты Васильева и его бренда PARADISE PEOPLE'),
      false,
      'rider brand promo stays out',
    )
    assert.equal(
      resortChannelPostRelevant(
        'Дорогие гости! Горнолыжный сезон на «Северном склоне» пока закрыт. Как только дата открытия будет подтверждена, мы сразу сообщим вам об этом.',
      ),
      true,
      'Severny season-closed phrasing must count as news',
    )
    assert.equal(
      resortChannelPostRelevant('Спешим поздравить всех мам с праздником!'),
      false,
      'holiday greetings stay out',
    )
  })

  it('parses Severny TG: keeps season-closed, skips fluff', () => {
    const html = readFileSync(sevSklonTgFixture, 'utf8')
    const items = detectChannelNewsFromTelegram(html, {
      resortId: 'severny-sklon',
      resortName: 'Северный склон',
      idPrefix: 'severny',
    })
    const ids = items.map((i) => i.id)
    assert.ok(ids.includes('severny-tg-2000'), `season-closed missing: ${ids}`)
    assert.ok(!ids.includes('severny-tg-1995'), 'bath promo must not become news')
    assert.ok(!ids.includes('severny-tg-2002'), 'Mother’s Day greeting must not become news')
    const closed = items.find((i) => i.id === 'severny-tg-2000')
    assert.equal(closed?.severity, 'warn')
    assert.match(closed?.sourceUrl || '', /t\.me\/Sev_sklon\/2000/i)
    assert.match(`${closed?.title || ''} ${closed?.body || ''}`, /сезон|закрыт/i)
  })

  it('Yukki VK: keeps alpine slope / resort-ops, rejects offtopic', () => {
    assert.equal(
      yukkiVkPostRelevant(
        'Уважаемые посетители, сообщаем Вам о закрытии зимнего сезона 2025 - 2026г.г. Ждём вас снова на горнолыжных склонах.',
      ),
      true,
      'season close on slopes',
    )
    assert.equal(
      yukkiVkPostRelevant(
        'На склонах ещё много снега! 6, 7, 8 марта работаем с 10 до 20.30. С 10 марта комплекс работает вт-сб с 10 до 20.30.',
      ),
      true,
      'slope hours',
    )
    assert.equal(
      yukkiVkPostRelevant(
        'На комплексе «Юкки» началось искусственное оснежение учебных склонов!',
      ),
      true,
      'snowmaking',
    )
    assert.equal(
      yukkiVkPostRelevant(
        'Областные соревнования по Сноуборду прошли на склоне спортивного комплекса «Юкки».',
      ),
      true,
      'snowboard contest on slope',
    )
    assert.equal(
      yukkiVkPostRelevant(
        'Новый Прейскурант с 01.09.2026г. Актуальные цены на катание и прокат на горнолыжном комплексе Юкки.',
      ),
      true,
      'ski price list',
    )

    // Shared filter false positives that Yukki must reject.
    assert.equal(
      yukkiVkPostRelevant(
        'В Ленобласти второй день выборов! Избирательные участки открыты с 8:00 до 20:00.',
      ),
      false,
      'elections hours',
    )
    assert.equal(
      yukkiVkPostRelevant(
        'Регистрация на «Спортивный диктант» уже открыта! Масштабное интеллектуальное соревнование для любителей спорта. sportdiktant.ru',
      ),
      false,
      'sports dictation',
    )
    assert.equal(
      yukkiVkPostRelevant(
        'Чайный турнир РОО «СФСЛЛО» 27 сентября в Юкках. Соревнования по стрельбе из лука.',
      ),
      false,
      'archery tea tournament',
    )
    assert.equal(
      yukkiVkPostRelevant('Дорогие мамы! Поздравляем вас с Днём матери!'),
      false,
      'Mother’s Day',
    )
    assert.equal(
      yukkiVkPostRelevant(
        'Вечеринка в спортивном комплексе Юкки! Дискотека и праздничный банкет. Ждём на танцполе с 19:00.',
      ),
      false,
      'party / banquet',
    )
    assert.equal(
      yukkiVkPostRelevant(
        '4-й этап Кубка Губернатора Ленинградской области по лыжным гонкам прошел на территории СК Юкки.',
      ),
      false,
      'nordic racing without alpine slopes',
    )
  })

  it('Yukki VK fixture: only slope/ops posts become news cards', () => {
    const html = readFileSync(yukkiVkFixture, 'utf8')
    const items = detectChannelNewsFromVk(html, {
      resortId: 'yukki',
      resortName: 'Юкки',
      idPrefix: 'yukki',
      maxAgeDays: 400,
    })
    const ids = items.map((i) => i.id)
    assert.ok(ids.includes('yukki-vk-2322'), `season close missing: ${ids}`)
    assert.ok(ids.includes('yukki-vk-1453'), `slope hours missing: ${ids}`)
    assert.ok(ids.includes('yukki-vk-1778'), `snowmaking missing: ${ids}`)
    assert.ok(ids.includes('yukki-vk-1409'), `snowboard contest missing: ${ids}`)
    assert.ok(!ids.includes('yukki-vk-1498'), 'elections must not become news')
    assert.ok(!ids.includes('yukki-vk-1499'), 'dictation must not become news')
    assert.ok(!ids.includes('yukki-vk-1504'), 'archery must not become news')
    assert.ok(!ids.includes('yukki-vk-1505'), 'Mother’s Day must not become news')
    assert.ok(!ids.includes('yukki-vk-1600'), 'party must not become news')
  })

  it('Puhtolova VK: alpineCue keeps slope/snow ops, rejects cottages and offtopic', () => {
    assert.equal(
      puhtolovaVkPostRelevant(
        'Устоялись ночные морозы: Снегопушки дуют вовсю — Специально для вас! Готовим склоны к открытию сезона.',
      ),
      true,
      'snow guns + slopes',
    )
    assert.equal(
      puhtolovaVkPostRelevant(
        'Склоны замерли в ожидании первых пушистых метелей и запуска снежных пушек. Мы вовсю готовимся к сезону.',
      ),
      true,
      'slopes waiting / prep',
    )
    assert.equal(
      puhtolovaVkPostRelevant(
        '13.11.2026 На Пухтоловой Горе выпал первый снег! Будем готовить склоны.',
      ),
      true,
      'first snow + slopes',
    )
    assert.equal(
      puhtolovaVkPostRelevant(
        'Бронируйте коттеджи на Пухтоловой горе! В наших коттеджах есть камины, сауны и бассейн. puhgora.ru/kottedzhi',
      ),
      false,
      'cottage booking',
    )
    assert.equal(
      puhtolovaVkPostRelevant(
        'Поздравляем всех мам с международным Днем матери! Мама — это тот человек, которому не страшно доверить проверку вашего снаряжения.',
      ),
      false,
      'Mother’s Day',
    )
    assert.equal(
      puhtolovaVkPostRelevant(
        'Индивидуальные нейтральные горнолыжники из России выиграли сразу две медали на турнире FIS в китайском Чжанцзякоу!',
      ),
      false,
      'foreign FIS news without local slopes',
    )
  })

  it('Puhtolova VK fixture: only slope/ops posts become news cards', () => {
    const html = readFileSync(puhtolovaVkFixture, 'utf8')
    const items = detectChannelNewsFromVk(html, {
      resortId: 'puhtolova-gora',
      resortName: 'Пухтолова гора',
      idPrefix: 'puhtolova',
      maxAgeDays: 400,
    })
    const ids = items.map((i) => i.id)
    assert.ok(ids.includes('puhtolova-vk-4811'), `snow guns missing: ${ids}`)
    assert.ok(ids.includes('puhtolova-vk-4788'), `slopes prep missing: ${ids}`)
    assert.ok(ids.includes('puhtolova-vk-4796'), `first snow missing: ${ids}`)
    assert.ok(!ids.includes('puhtolova-vk-4804'), 'cottage booking must not become news')
    assert.ok(!ids.includes('puhtolova-vk-4815'), 'Mother’s Day must not become news')
    assert.ok(!ids.includes('puhtolova-vk-4818'), 'foreign FIS must not become news')
    assert.ok(!ids.includes('puhtolova-vk-4794'), 'foreign Sölden open must not become news')
  })

  it('parses Drop Park TG: keeps Jib ops, skips video notes and pins', () => {
    const html = readFileSync(dropTgFixture, 'utf8')
    const items = detectChannelNewsFromTelegram(html, {
      resortId: 'drop-park',
      resortName: 'Drop Park',
      idPrefix: 'drop',
    })
    const ids = items.map((i) => i.id)
    assert.ok(ids.includes('drop-tg-875'), `Jib closed missing: ${ids}`)
    assert.ok(ids.includes('drop-tg-876'), `opening Q&A missing: ${ids}`)
    assert.ok(ids.includes('drop-tg-885'), `schedule post missing: ${ids}`)
    assert.ok(ids.includes('drop-tg-931'), `jam brief missing: ${ids}`)
    assert.ok(!ids.includes('drop-tg-866'), 'round video note must not become news')
    assert.ok(!ids.includes('drop-tg-867'), 'pinned service copy must not become news')
    assert.ok(!ids.includes('drop-tg-877'), 'subscriber milestone fluff skipped')
    assert.ok(!ids.includes('drop-tg-923'), 'rider brand promo skipped')
    assert.equal(items.find((i) => i.id === 'drop-tg-875')?.severity, 'warn')
  })

  it('parses Tuutari TG fixture into Important cards', () => {
    const src = RESORT_CHANNEL_SOURCES.find((s) => s.resortId === 'tuutari-park')
    assert.ok(src?.telegram, 'tuutari-park must have a Telegram channel')
    const html = readFileSync(tuutariTgFixture, 'utf8')
    const items = detectChannelNewsFromTelegram(html, {
      resortId: src.resortId,
      resortName: src.name,
      idPrefix: src.idPrefix,
    })
    const ids = items.map((i) => i.id)
    assert.ok(ids.includes('tuutari-tg-872'), `snowmaking post missing: ${ids}`)
    assert.ok(!ids.includes('tuutari-tg-879'), 'seasonal sound fluff skipped')
    const card = items.find((i) => i.id === 'tuutari-tg-872')
    assert.match(card.title, /Туутари/)
    assert.match(card.title, /снегогенератор/i)
    assert.equal(card.sourceUrl, 'https://t.me/tuutaripark/872')
    assert.equal(card.resortId, 'tuutari-park')
  })

  it('seed lists Tuutari Telegram in community_links', () => {
    const seed = JSON.parse(readFileSync(join(root, '../../../data/seed/resorts.json'), 'utf8'))
    const tuutari = seed.find((r) => r.id === 'tuutari-park')
    assert.deepEqual(tuutari.community_links, [
      'https://t.me/tuutaripark',
      'https://vk.com/tyytari_activity',
    ])
  })

  it('parses Telegram fixture into Important cards', () => {
    const html = readFileSync(tgFixture, 'utf8')
    const items = detectChannelNewsFromTelegram(html, {
      resortId: 'okhta-park',
      resortName: 'Охта-Парк',
      idPrefix: 'okhta',
    })
    const ids = items.map((i) => i.id)
    assert.ok(ids.includes('okhta-tg-9001'), `got ${ids}`)
    assert.ok(ids.includes('okhta-tg-9003'), `got ${ids}`)
    assert.ok(!ids.includes('okhta-tg-9002'), 'promo morning post skipped')
    assert.match(items.find((i) => i.id === 'okhta-tg-9001').title, /Охта|сезон/i)
  })

  it('parses VK fixture posts', () => {
    const html = readFileSync(vkFixture, 'utf8')
    const posts = parseVkCommunityHtml(html)
    assert.ok(posts.length >= 2)
    assert.equal(posts[0].url, 'https://vk.com/wall-80896849_31546')
    assert.ok(posts[0].publishedAt?.startsWith('2026-11-20'))
  })

  it('detects VK channel news and prefixes resort name', () => {
    const html = readFileSync(vkFixture, 'utf8')
    const items = detectChannelNewsFromVk(html, {
      resortId: 'okhta-park',
      resortName: 'Охта-Парк',
      idPrefix: 'okhta',
    })
    assert.ok(items.some((i) => i.id.startsWith('okhta-vk-')))
    assert.ok(items.every((i) => /vk\.com\/wall/i.test(i.sourceUrl)))
  })

  it('dedupes TG against site news texts', () => {
    const html = readFileSync(tgFixture, 'utf8')
    const items = detectChannelNewsFromTelegram(html, {
      resortId: 'okhta-park',
      resortName: 'Охта-Парк',
      idPrefix: 'okhta',
      siteNewsTexts: ['Горнолыжный сезон открыт! Сегодня стартует сезон'],
    })
    assert.ok(!items.some((i) => i.id === 'okhta-tg-9001'))
    assert.ok(items.some((i) => i.id === 'okhta-tg-9003'))
  })

  it('dedupes near-duplicate cards across TG and VK in the feed', () => {
    const tg = detectChannelNewsFromTelegram(readFileSync(tgFixture, 'utf8'), {
      resortId: 'okhta-park',
      resortName: 'Охта-Парк',
      idPrefix: 'okhta',
    })
    const vk = detectChannelNewsFromVk(readFileSync(vkFixture, 'utf8'), {
      resortId: 'okhta-park',
      resortName: 'Охта-Парк',
      idPrefix: 'okhta',
    })
    const merged = dedupeImportantNewsItems([...tg, ...vk])
    const seasonCards = merged.filter((i) => /сезон открыт/i.test(`${i.title} ${i.body || ''}`))
    assert.equal(seasonCards.length, 1, 'season open once across TG+VK')
    assert.ok(/t\.me\//i.test(seasonCards[0].sourceUrl), 'prefer Telegram over VK')
  })

  it('isNewsCollision matches same URL', () => {
    assert.equal(
      isNewsCollision(
        { id: 'a', resortId: 'x', title: 'One', sourceUrl: 'https://t.me/ch/1?x=1' },
        { id: 'b', resortId: 'x', title: 'Two', sourceUrl: 'https://t.me/ch/1#frag' },
      ),
      true,
    )
  })

  it('channelTitleBody prefixes resort name', () => {
    const { title } = channelTitleBody('Сезон открыт\nПодробности на сайте', 'Игора')
    assert.match(title, /^Игора:/)
  })

  it('mergeImportantFailSoft applies feed dedupe', () => {
    const next = mergeImportantFailSoft(
      [],
      [
        {
          resortId: 'okhta-park',
          ok: true,
          items: [
            {
              id: 'okhta-tg-1',
              resortId: 'okhta-park',
              title: 'Охта-Парк: Горнолыжный сезон открыт',
              body: 'Склон ждёт гостей на первые спуски',
              severity: 'info',
              sourceUrl: 'https://t.me/OhtaPark/1',
              updatedAt: '2026-11-20T10:00:00Z',
              publishedAt: '2026-11-20T10:00:00Z',
            },
            {
              id: 'okhta-vk-2',
              resortId: 'okhta-park',
              title: 'Охта-Парк: Горнолыжный сезон открыт',
              body: 'Склон ждёт гостей на первые спуски',
              severity: 'info',
              sourceUrl: 'https://vk.com/wall-1_2',
              updatedAt: '2026-11-20T10:00:00Z',
              publishedAt: '2026-11-20T10:00:00Z',
            },
          ],
        },
      ],
    )
    assert.equal(next.filter((i) => i.resortId === 'okhta-park').length, 1)
  })
})

describe('telegram channel deep fetch', () => {
  beforeEach(freezeNewsClock)

  it('reads older-page before id from preview HTML', () => {
    const html = `
      <html><body>
        <link rel="prev" href="/s/dropsnowpark?before=910">
        <div class="tgme_widget_message_centered js-messages_more_wrap">
          <a href="/s/dropsnowpark?before=910" class="tme_messages_more js-messages_more" data-before="910"></a>
        </div>
      </body></html>`
    assert.equal(telegramOlderBeforeId(html), '910')
    assert.equal(telegramOlderBeforeId('<html><body></body></html>'), null)
  })

  it('paginates t.me/s preview so Drop brush signals off page 1 still apply', async () => {
    const page1 = `
      <html><body>
        <link rel="prev" href="/s/dropsnowpark?before=892">
        <a class="tme_messages_more js-messages_more" data-before="892"></a>
        <div class="tgme_widget_message" data-post="dropsnowpark/912">
          <div class="tgme_widget_message_text">Напоминаем временный режим работы: будни 11:00–21:30. Ждём вас катать</div>
        </div>
      </body></html>`
    const page2 = `
      <html><body>
        <div class="tgme_widget_message" data-post="dropsnowpark/892">
          <div class="tgme_widget_message_text">
            Это сейчас у нас на споте в Drop парке. Ждём вас в парке.
            Чтобы приобрести проходку, переходите в бот «Джиб Палас».
          </div>
        </div>
      </body></html>`
    const urls = []
    const html = await fetchTelegramChannelDeep('dropsnowpark', {
      maxPages: 2,
      delayMs: 0,
      fetchFn: async (url) => {
        urls.push(url)
        if (url.includes('before=892')) return page2
        return page1
      },
    })
    assert.deepEqual(urls, [
      'https://t.me/s/dropsnowpark',
      'https://t.me/s/dropsnowpark?before=892',
    ])
    assert.equal(
      detectDropParkBrushExtras('<html><body></body></html>', page1).brushesOpen,
      false,
      'page-1-only must not invent open brushes',
    )
    assert.equal(
      detectDropParkBrushExtras('<html><body></body></html>', html).brushesOpen,
      true,
      'deep fetch must surface Jib Palace open signal',
    )
  })
})
