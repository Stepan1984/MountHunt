#!/usr/bin/env node
/**
 * MountHunt daily scrape — wave 1 (P1) + wave 2 (P2) + wave 3 (P3).
 *
 * Usage:
 *   npm run scrape
 *   npm run scrape -- --dry-run          # scrape but do not write files
 *   npm run scrape -- --only=tuutari-park,snezhny
 *   npm run scrape -- --wave=3           # only wave 3 targets
 *   SCRAPE_DELAY_MS=2000 npm run scrape
 *   IGORA_HTML_DIR=data/snapshots/igora npm run scrape -- --only=igora
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DELAY_MS, sleep } from './scrape/lib/http.mjs'
import { mergeImportantFromDailyScrape } from './scrape/lib/important.mjs'
import { enrichHoursFromImportant } from './scrape/lib/news-hours.mjs'
import { mergeSnapshot, nowIso } from './scrape/lib/parse.mjs'
import { withScheduleContext } from './scrape/lib/schedule-context.mjs'
import { scrapeTuutari } from './scrape/resorts/tuutari-park.mjs'
import { scrapeZolotayaDolina } from './scrape/resorts/zolotaya-dolina.mjs'
import { scrapeLazurnyeOzera } from './scrape/resorts/lazurnye-ozera.mjs'
import { reconcilePuhtolova, scrapePuhtolovaGora } from './scrape/resorts/puhtolova-gora.mjs'
import { scrapeYukki } from './scrape/resorts/yukki.mjs'
import { scrapeKrasnoeOzero } from './scrape/resorts/krasnoe-ozero.mjs'
import { scrapeSnezhny } from './scrape/resorts/snezhny.mjs'
import { scrapeDropPark } from './scrape/resorts/drop-park.mjs'
import { scrapeOkhtaPark } from './scrape/resorts/okhta-park.mjs'
import { scrapeIgora } from './scrape/resorts/igora.mjs'
import { scrapeSevernySklon } from './scrape/resorts/severny-sklon.mjs'
import { scrapePutilovoPark } from './scrape/resorts/putilovo-park.mjs'
import { scrapeKrestovsky } from './scrape/resorts/krestovsky.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'data')
const seedPath = join(root, 'data', 'seed', 'resorts.json')

const PARSERS = {
  'tuutari-park': scrapeTuutari,
  'zolotaya-dolina': scrapeZolotayaDolina,
  'lazurnye-ozera': scrapeLazurnyeOzera,
  'puhtolova-gora': scrapePuhtolovaGora,
  yukki: scrapeYukki,
  'krasnoe-ozero': scrapeKrasnoeOzero,
  snezhny: scrapeSnezhny,
  'drop-park': scrapeDropPark,
  'okhta-park': scrapeOkhtaPark,
  igora: scrapeIgora,
  'severny-sklon': scrapeSevernySklon,
  'putilovo-park': scrapePutilovoPark,
  krestovsky: scrapeKrestovsky,
}

const WAVE1 = ['tuutari-park', 'zolotaya-dolina', 'lazurnye-ozera', 'puhtolova-gora', 'yukki']
const WAVE2 = ['krasnoe-ozero', 'snezhny', 'drop-park', 'okhta-park']
const WAVE3 = ['igora', 'severny-sklon', 'putilovo-park', 'krestovsky']

function parseArgs(argv) {
  const args = { dryRun: false, only: null, skipOptional: false, wave: null }
  for (const a of argv) {
    if (a === '--dry-run') args.dryRun = true
    else if (a === '--skip-optional') args.skipOptional = true
    else if (a.startsWith('--only=')) args.only = a.slice(7).split(',').map((s) => s.trim()).filter(Boolean)
    else if (a.startsWith('--wave=')) args.wave = a.slice(7).trim()
  }
  return args
}

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback
  return JSON.parse(readFileSync(path, 'utf8'))
}

function writeJson(path, data) {
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`)
}

function blankPrice(resortId, resorts) {
  const r = resorts.find((x) => x.id === resortId)
  if (r?.booking_url) {
    return {
      resortId,
      scrapedAt: null,
      sourceUrl: r.booking_url,
      currency: 'RUB',
      items: [],
      status: 'unavailable',
      note: 'Цены на странице не публикуем — бронирование и оплата по ссылке на сайте курорта',
    }
  }
  return {
    resortId,
    scrapedAt: null,
    sourceUrl: r?.prices_url || r?.website || null,
    currency: 'RUB',
    items: [],
    status: 'pending',
    note: 'Цены пока не собраны — смотрите на официальном сайте курорта',
  }
}

function blankHours(resortId, resorts) {
  const r = resorts.find((x) => x.id === resortId)
  return {
    resortId,
    scrapedAt: null,
    sourceUrl: r?.website ?? null,
    summary: 'Часы работы появятся после ежедневного обновления данных',
    periods: [],
    status: 'pending',
  }
}

function applySeedFixes(resorts) {
  const patches = {
    'tuutari-park': {
      prices_format: 'html',
      prices_url: 'https://www.2-park.ru/prices/lift/',
      webcam_url: 'https://www.2-park.ru/about/webcam/',
      sourcesAdd: [
        'https://www.2-park.ru/prices/lift/',
        'https://www.2-park.ru/about/news/',
        'https://www.2-park.ru/about/webcam/',
      ],
      sourcesDrop: [/^http:\/\/www\.2-park\.ru\/prices\/lift\/$/],
      community_links: ['https://t.me/tuutaripark', 'https://vk.com/tyytari_activity'],
    },
    'krasnoe-ozero': {
      webcam_url: 'https://krasnoeozero.ru/cam/',
      prices_format: 'csv',
      sourcesAdd: [
        'https://krasnoeozero.ru/',
        'https://krasnoeozero.ru/cam/',
        'https://krasnoeozero.ru/grafik/',
        'https://krasnoeozero.ru/events/news/',
        'https://t.me/s/redlakeclub',
      ],
      sourcesDrop: [/cam\.html/],
      community_links: ['https://vk.com/redlakeclub', 'https://t.me/redlakeclub'],
      notes:
        'Крупнейший курорт кластера Коробицыно; ~13–18 трасс.',
    },
    'lazurnye-ozera': {
      webcam_url: 'https://lazoorsnow.ru/',
      prices_format: 'html',
      prices_url: 'https://lazoorsnow.ru/ceny',
      sourcesAdd: ['https://lazoorsnow.ru/ceny', 'https://lazoorsnow.ru/news'],
      community_links: ['https://vk.com/lazurnyi_spb', 'https://t.me/lazoorsnow'],
    },
    'puhtolova-gora': {
      prices_format: 'html',
      prices_url: 'https://puhgora.ru/uslugi/ceny-na-podyomniki',
      sourcesAdd: [
        'https://puhgora.ru/uslugi/ceny-na-podyomniki',
        'https://puhgora.ru/o-kurorte/novosti-i-akcii',
        'https://puhgora.ru/o-kurorte/chasy-raboty',
      ],
      community_links: ['https://vk.com/puhgora'],
    },
    yukki: {
      prices_format: 'pdf',
      notes:
        'ГАУ ЛО СТЦ; учебный и основные склоны; VK https://vk.com/skyukki. Координаты приблизительные. Цены — прейскурант на сайте.',
      community_links: ['https://vk.com/skyukki'],
      sourcesAdd: ['https://stc.lenobl.ru/ru/news/news/'],
    },
    snezhny: {
      prices_format: 'html',
      prices_url: 'https://snegny.ru/ски-пассы/',
      webcam_url: 'https://snegny.ru/',
      sourcesAdd: [
        'https://snegny.ru/ски-пассы/',
        'https://snegny.ru/category/news/',
        'https://snegny.ru/режим-работы/',
        'https://snegny.ru/wp-content/themes/snegny/twocam.php',
      ],
      community_links: ['https://vk.com/kurort_snegny', 'https://t.me/kurort_snegny'],
    },
    'drop-park': {
      prices_format: 'html',
      prices_url: 'https://drop-park.ru/snow-park',
      webcam_url: 'https://drop-park.ru/snow-park',
      sourcesAdd: ['https://drop-park.ru/snow-park', 'https://t.me/s/dropsnowpark'],
      community_links: ['https://t.me/dropsnowpark'],
    },
    'putilovo-park': {
      prices_format: 'booking_url',
      prices_url: null,
      booking_url: 'https://sportpark.pro/snowrider',
      // «Сайт курорта» → Telegram; бронирование — отдельная ссылка в блоке цен.
      website: 'https://t.me/SPORTPARKPUTILOVO',
      sourcesAdd: [
        'https://sportpark.pro/',
        'https://sportpark.pro/snowrider',
        'https://t.me/SPORTPARKPUTILOVO',
        'https://t.me/s/SPORTPARKPUTILOVO',
      ],
      community_links: ['https://t.me/SPORTPARKPUTILOVO'],
      notes:
        'Сноупарк с быстрым канатом; катание по предварительной регистрации и оплате.',
    },
    krestovsky: {
      name: 'Джиб Спот Крестовский',
      prices_format: 'none',
      prices_url: null,
      // Не ставим booking_url: scrape.mjs тогда затирает free-price snapshot.
      website: 'https://jib.style/',
      phone: '+7 (911) 840-89-77',
      email: 'contact@spbsnowboard.ru',
      sourcesAdd: [
        'http://jib.style/',
        'https://jib.style/',
        'https://t.me/spotkrestovskiy',
        'https://t.me/s/spotkrestovskiy',
        'https://vk.com/spbrsf',
        'https://t.me/spbrsf',
      ],
      community_links: ['https://t.me/spotkrestovskiy', 'https://vk.com/spbrsf'],
      notes:
        'Городской джиб-спот Федерации сноуборда СПб: бесплатное катание по регистрации, бесплатный прокат при наличии. Сезон 9 февраля — 25 марта; вне этого окна спот закрыт до следующего сезона. Потоки в течение дня в сезон. Регистрация: https://forms.yandex.ru/cloud/69a842a149af471281a15aa5/',
    },
    'okhta-park': {
      prices_format: 'html_mixed',
      prices_url: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
      webcam_url: 'https://www.ohtapark.ru/webcam/',
      sourcesAdd: [
        'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
        'https://www.ohtapark.ru/services/others/ski-servis/',
        'https://www.ohtapark.ru/lenta/',
        'https://winter.ohtapark.ru/',
        'https://www.ohtapark.ru/webcam/',
      ],
      community_links: [
        'https://t.me/OhtaPark',
        'https://vk.com/ohtapark',
        'https://www.instagram.com/ohtapark/',
      ],
    },
    'zolotaya-dolina': {
      prices_url: 'https://zoldol.ru/price-winter',
      webcam_url: 'https://zoldol.ru/webcamera',
      sourcesAdd: ['https://zoldol.ru/price-winter', 'https://zoldol.ru/vremya-raboty', 'https://zoldol.ru/webcamera'],
      community_links: [
        'https://vk.com/zoldol_official',
        'https://t.me/zoldoll',
        'https://www.instagram.com/zoldol_official/',
      ],
    },
    igora: {
      prices_format: 'pdf_ocr',
      prices_url: 'https://igora.ru/slopes/',
      webcam_url: 'https://igora.ru/cam/',
      sourcesAdd: [
        'https://igora.ru/slopes/',
        'https://igora.ru/work/',
        'https://igora.ru/slopes/ceny-na-zanyatiya-s-instructorom/',
        'https://igora.ru/slopes/ceny-na-prokat/',
        'https://igora.ru/slopes/ceny-na-remont/',
        'https://igora.ru/cam/',
        'https://igora.ru/news/',
      ],
      sourcesDrop: [/igora\.ru\/price\/?$/i, /igora\.ru\/(?:en\/)?working-hours\/?/i],
      community_links: ['https://vk.com/igora_kurort', 'https://t.me/igora_kurort'],
      notes:
        'Всесезонный курорт; ~9–10 трасс до ~1,2 км, перепад до ~118 м. Цены: PDF скипасс + постеры /slopes/ceny-*; часы — /work/.',
    },
    'severny-sklon': {
      website: 'https://severnysklon.ru/',
      prices_format: 'image_ocr',
      prices_url: 'https://severnysklon.ru/',
      webcam_url: null,
      phone: '+7 (911) 924-81-81',
      email: 'sevsklon_toxovo@mail.ru',
      sourcesAdd: ['https://severnysklon.ru/'],
      sourcesDrop: [/sev-sklon\.ru/],
      community_links: [
        'https://t.me/Sev_sklon',
        'https://vk.com/ssklon',
        'https://max.ru/join/vvFZpjgzC9kPllpcOfsQiEZzEEz00AmbiHT9OJoKQTw',
      ],
      notes: '4 склона у оз. Хепоярви; бугели.',
    },
  }
  return resorts.map((r) => {
    const p = patches[r.id]
    if (!p) return r
    const fixed = {
      ...r,
      ...Object.fromEntries(
        Object.entries(p).filter(([k]) => !['sourcesAdd', 'sourcesDrop', 'community_links'].includes(k)),
      ),
    }
    let sources = Array.isArray(r.sources) ? [...r.sources] : []
    if (p.sourcesDrop) sources = sources.filter((s) => !p.sourcesDrop.some((re) => re.test(s)))
    if (p.sourcesAdd) sources = [...sources, ...p.sourcesAdd]
    fixed.sources = [...new Set(sources)]
    if (p.community_links) {
      const prev = Array.isArray(r.community_links) ? r.community_links : []
      fixed.community_links = [...new Set([...prev, ...p.community_links])]
    }
    return fixed
  })
}

function defaultTargets(args) {
  if (args.wave === '1') return [...WAVE1]
  if (args.wave === '2') return [...WAVE2]
  if (args.wave === '3') return [...WAVE3]
  // Default: wave1 + wave2 + wave3. --skip-optional keeps historical meaning (omit krasnoe only in wave1 era);
  // for wave2+ krasnoe is first-class — skip-optional still runs full wave2/3 minus nothing else.
  if (args.skipOptional) return [...WAVE1, ...WAVE2.filter((id) => id !== 'krasnoe-ozero'), ...WAVE3]
  return [...WAVE1, ...WAVE2, ...WAVE3]
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  mkdirSync(outDir, { recursive: true })

  if (!existsSync(seedPath)) {
    console.error('Не найден data/seed/resorts.json')
    process.exit(1)
  }

  const seedResorts = applySeedFixes(JSON.parse(readFileSync(seedPath, 'utf8')))
  let resorts = seedResorts.map((r) => ({ ...r }))

  const prevPrices = readJson(join(outDir, 'prices.json'), [])
  const prevHours = readJson(join(outDir, 'hours.json'), [])
  const prevImportant = readJson(join(outDir, 'important.json'), [])

  const pricesById = new Map(prevPrices.map((p) => [p.resortId, p]))
  const hoursById = new Map(prevHours.map((h) => [h.resortId, h]))

  for (const r of resorts) {
    if (!pricesById.has(r.id)) pricesById.set(r.id, blankPrice(r.id, resorts))
    if (!hoursById.has(r.id)) hoursById.set(r.id, blankHours(r.id, resorts))
  }

  const targets = args.only?.length ? args.only : defaultTargets(args)

  const results = []
  const importantAdds = []

  console.log(`MountHunt scrape · delay ${DELAY_MS}ms · targets: ${targets.join(', ')}`)

  for (let i = 0; i < targets.length; i++) {
    const id = targets[i]
    const fn = PARSERS[id]
    if (!fn) {
      console.warn(`Нет парсера для ${id}, пропуск`)
      continue
    }
    process.stdout.write(`→ ${id} … `)
    const started = Date.now()
    let result
    try {
      result = await fn()
    } catch (err) {
      result = { resortId: id, error: String(err?.message || err) }
    }
    const ms = Date.now() - started
    const priceStatus = result.prices?.status
    const hoursStatus = result.hours?.status
    const okish =
      (priceStatus && priceStatus !== 'failed') || (hoursStatus && hoursStatus !== 'failed')
    console.log(
      `${okish ? 'ok' : 'FAIL'} (${ms}ms)` +
        (result.error ? ` err=${result.error}` : '') +
        ` prices=${priceStatus ?? '—'} hours=${hoursStatus ?? '—'} items=${result.prices?.items?.length ?? 0}`,
    )

    // booking_url resorts never scrape/store tariff rows — keep the empty placeholder.
    const resortRec = resorts.find((x) => x.id === id)
    if (resortRec?.booking_url) {
      pricesById.set(id, blankPrice(id, resorts))
    } else if (result.prices) {
      const merged = mergeSnapshot(pricesById.get(id), result.prices, id, (rid) =>
        blankPrice(rid, resorts),
      )
      pricesById.set(id, merged)
    } else if (result.error) {
      pricesById.set(
        id,
        mergeSnapshot(pricesById.get(id), { status: 'failed', note: result.error }, id, (rid) =>
          blankPrice(rid, resorts),
        ),
      )
    }

    if (result.hours || result.error) {
      hoursById.set(
        id,
        mergeSnapshot(hoursById.get(id), result.hours ?? { status: 'failed', note: result.error },
          id, (rid) => blankHours(rid, resorts)),
      )
    }

    if (result.webcamUrl !== undefined) {
      resorts = resorts.map((r) => (r.id === id ? { ...r, webcam_url: result.webcamUrl } : r))
    }
    if (result.cameraEmbeds !== undefined) {
      resorts = resorts.map((r) =>
        r.id === id ? { ...r, webcam_embeds: [...new Set(result.cameraEmbeds.filter(Boolean))] } : r,
      )
    }
    if (result.website) {
      resorts = resorts.map((r) => (r.id === id ? { ...r, website: result.website } : r))
    }
    // Contacts belong on the resort record («Контакты»), never in prices.note.
    if (result.contacts && typeof result.contacts === 'object') {
      const { phone, email } = result.contacts
      resorts = resorts.map((r) => {
        if (r.id !== id) return r
        const next = { ...r }
        if (phone) next.phone = phone
        if (email) next.email = email
        return next
      })
    }
    if (result.important?.length && !result.importantInconclusive) {
      importantAdds.push(...result.important)
    }

    results.push({
      id,
      error: result.error || null,
      prices: priceStatus || null,
      hours: hoursStatus || null,
      itemCount: result.prices?.items?.length ?? 0,
      summary: result.hours?.summary || null,
      importantInconclusive: Boolean(result.importantInconclusive),
      // Opt-in: only clear *-tg-/*-vk- when the resort scrape re-fetched channels.
      clearImportantPrefixes: result.clearImportantPrefixes === true,
    })

    if (i < targets.length - 1) await sleep()
  }

  const prices = resorts.map((r) =>
    r.booking_url ? blankPrice(r.id, resorts) : pricesById.get(r.id) || blankPrice(r.id, resorts),
  )
  const hoursFromScrape = resorts.map((r) => hoursById.get(r.id) || blankHours(r.id, resorts))
  const merged = mergeImportantFromDailyScrape(prevImportant, importantAdds, results)
  const { important, hours: primary } = results.some(r => r.id === 'puhtolova-gora' && !r.error)
    ? reconcilePuhtolova(merged, hoursFromScrape)
    : { important: merged, hours: hoursFromScrape }
  // News clocks are additive (newsPeriods) — never replace site-scrape periods.
  const hours = withScheduleContext(
    enrichHoursFromImportant(primary, important),
    prevHours,
  )

  const success = results.filter(
    (r) => (r.prices && r.prices !== 'failed') || (r.hours && r.hours !== 'failed'),
  )
  const failed = results.filter((r) => r.error || r.prices === 'failed' || r.hours === 'failed')

  // When --only=…, merge into previous meta.resortsScraped so a partial refresh
  // does not pretend the other resorts were not scraped.
  const prevMeta = readJson(join(outDir, 'meta.json'), null)
  let resortsScraped = results
  if (args.only?.length && prevMeta?.resortsScraped?.length) {
    const byId = new Map(prevMeta.resortsScraped.map((r) => [r.id, r]))
    for (const r of results) byId.set(r.id, r)
    resortsScraped = [...byId.values()]
  }
  const scrapedSuccess = resortsScraped.filter(
    (r) => (r.prices && r.prices !== 'failed') || (r.hours && r.hours !== 'failed'),
  )
  const scrapedFailed = resortsScraped.filter((r) => r.error || r.prices === 'failed' || r.hours === 'failed')
  const meta = {
    ...prevMeta,
    updatedAt: nowIso(),
    source: 'scrape-wave1+wave2+wave3',
    note: `Волны 1–3: ${scrapedSuccess.map((r) => r.id).join(', ') || 'нет успешных'}; failed: ${
      scrapedFailed.map((r) => r.id).join(', ') || 'нет'
    }`,
    resortsScraped,
  }

  if (args.dryRun) {
    console.log('\n[dry-run] файлы не записаны')
    console.log(JSON.stringify({ meta, results }, null, 2))
    return
  }

  writeJson(seedPath, seedResorts)
  writeJson(join(outDir, 'resorts.json'), resorts)
  writeJson(join(outDir, 'prices.json'), prices)
  writeJson(join(outDir, 'hours.json'), hours)
  writeJson(join(outDir, 'important.json'), important)
  writeJson(join(outDir, 'meta.json'), meta)

  console.log(`\nЗаписано public/data · meta ${meta.updatedAt}`)
  console.log(
    `Успешно (не failed): ${success.map((r) => r.id).join(', ') || '—'}\nFailed: ${
      failed.map((r) => r.id).join(', ') || '—'
    }`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
