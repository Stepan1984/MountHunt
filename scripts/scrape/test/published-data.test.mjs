import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { cardHoursText } from '../../../src/lib/hours.ts'
import { isLegacyNewsWipedSnapshot } from '../lib/news-hours.mjs'

const root = join(import.meta.dirname, '../../..')
const readData = (key) => JSON.parse(readFileSync(join(root, 'public/data', key + '.json'), 'utf8'))
const hours = readData('hours')
const resorts = readData('resorts')
const prices = readData('prices')
const important = readData('important')

const STATUS_LEAK =
  /склон[а-яё]*\s+(открыт|закрыт)|сезон\s+закрыт|закрыт[а-яё]*\s+до\s+сезон|горнолыжн[а-яё]*\s+склон/i

describe('published data quality', () => {
  it('active committed hours have no status-leak on the card line', () => {
    const active = new Set(resorts.filter((r) => r.status === 'active').map((r) => r.id))
    for (const h of hours) {
      if (!active.has(h.resortId)) continue
      const line = cardHoursText(h)
      assert.doesNotMatch(line, STATUS_LEAK, h.resortId)
      assert.ok(line.length > 0, h.resortId)
      // Never a bare date-only «График на …» with empty schedule.
      assert.doesNotMatch(line, /^(?:график\s+)?на\s+\d{1,2}\.\d{1,2}/i, h.resortId)
      // Card hours never use `;` — multi-segment schedules are newline-separated.
      assert.doesNotMatch(line, /;/, h.resortId)
      if (line.includes('\n')) {
        assert.doesNotMatch(line, /;\n|; [^\n]/, h.resortId)
      }
    }
  })

  it('no active resort has news wiping primary (hoursNote / TG-only periods)', () => {
    const active = new Set(resorts.filter((r) => r.status === 'active').map((r) => r.id))
    for (const h of hours) {
      if (!active.has(h.resortId)) continue
      assert.equal(h.hoursNote, undefined, h.resortId)
      assert.equal(isLegacyNewsWipedSnapshot(h), false, h.resortId)
      // News overlay never lives in primary periods.
      if (h.newsPeriods?.length) {
        assert.ok(
          Array.isArray(h.periods),
          `${h.resortId}: primary periods array required when news overlay present`,
        )
      }
    }
    const okhta = hours.find((h) => h.resortId === 'okhta-park')
    const kras = hours.find((h) => h.resortId === 'krasnoe-ozero')
    // Okhta: primary site schedule must stay. Live TG/VK often has no temporary
    // hours overlay (last one-day «28.11: 9:00–22:30» correctly expired) — do not
    // require newsPeriods when the channel has no applicable schedule post.
    assert.ok(okhta)
    assert.ok(okhta.periods?.length, 'missing primary schedule')
    assert.match(okhta.sourceUrl || '', /ohtapark\.ru/i)
    if (okhta.newsPeriods?.length) {
      assert.ok(Array.isArray(okhta.periods))
      assert.ok(okhta.newsSummary)
    }
    // Krasnoe: primary stays the grafik CSV; TG day-schedules expire and often
    // leave no live news overlay (same as Okhta) — do not require newsPeriods.
    assert.ok(kras)
    assert.match(kras.sourceUrl || '', /krasnoeozero\.ru/i)
    // Holiday schedules can collapse to one weekday band.
    assert.ok(kras.cardPeriods?.length, 'weekly grafik → cardPeriods')
    assert.match(kras.summary || '', /\d{1,2}:\d{2}/)
    if (kras.newsPeriods?.length) {
      assert.ok(Array.isArray(kras.periods))
      assert.ok(kras.newsSummary)
    }
  })

  it('hours summary is plain Russian schedule without JS/виджет jargon', () => {
    const src = readFileSync(join(root, 'scripts/scrape/resorts/snezhny.mjs'), 'utf8')
    const sne = hours.find((h) => h.resortId === 'snezhny')
    assert.match(src, /Нет данных о режиме склонов/)
    assert.doesNotMatch(src, /виджет|без JS|уточняйте/i)
    assert.ok(sne?.summary)
    assert.doesNotMatch(sne.summary, /виджет|без JS|playwright|уточняйте/i)
    assert.match(sne.summary, /пт:|сб:|вс:|Нет данных|Важное|новост/i)
    assert.ok(Array.isArray(sne.periods))
  })

  it('committed hours/important/resorts avoid CSV/JS/виджет asides', () => {
    const jargon = /виджет|без JS|\bCSV\b|snow-park|ski-pass|playwright|Tilda(?!\.ws\b)|nohref|PDF-прейскурант/i
    for (const h of hours) {
      assert.doesNotMatch(h.summary || '', jargon, h.resortId)
    }
    for (const item of important) {
      assert.doesNotMatch(`${item.title} ${item.body || ''}`, jargon, item.id)
    }
    for (const r of resorts) {
      assert.doesNotMatch(r.notes || '', /CSV виджетов|без JS|виджет|PDF-прейскурант/i, r.id)
    }
    const yukki = resorts.find((r) => r.id === 'yukki')
    assert.match(yukki?.notes || '', /прейскурант на сайте/)
  })

  it('committed data keeps Severny OCR ski-pass groups / Snezhny home schedule', () => {
    const sev = prices.find((p) => p.resortId === 'severny-sklon')
    const sne = hours.find((h) => h.resortId === 'snezhny')
    assert.ok(sev?.groups?.some((g) => /^Ски-пасс$/i.test(g.category)))
    assert.ok((sev?.items || []).length > 0)
    assert.ok(sev?.status === 'ok' || sev?.status === 'partial')
    assert.ok(sne?.status === 'ok' || sne?.status === 'partial')
    assert.ok((sne?.periods || []).some((p) => /пт|сб|вс/i.test(p.days)))
  })

  it('Severny price note has no contacts/address; contacts live on resort', () => {
    const sevPrice = prices.find((p) => p.resortId === 'severny-sklon')
    const sev = resorts.find((r) => r.id === 'severny-sklon')
    assert.ok(sevPrice?.note)
    assert.doesNotMatch(sevPrice.note, /Контакты|924-81-81|@mail\.ru|Офицерская/i)
    assert.match(sevPrice.note, /скан|прейскурант|не опубликованы/i)
    assert.match(sev?.phone || '', /924/)
    assert.match(sev?.email || '', /@mail\.ru/i)
  })

  it('active resorts with an official site keep visitor phone (and email when published)', () => {
    const seed = JSON.parse(readFileSync(join(root, 'data/seed/resorts.json'), 'utf8'))
    const active = seed.filter((r) => r.status === 'active')
    assert.ok(active.length >= 12)
    for (const r of active) {
      assert.ok(r.phone, `seed ${r.id} missing phone`)
      const p = resorts.find((x) => x.id === r.id)
      assert.equal(p?.phone, r.phone, `public phone drift for ${r.id}`)
      if (r.email) assert.equal(p?.email, r.email, `public email drift for ${r.id}`)
    }
    // Wild / closed slopes: no invented contacts.
    for (const r of seed.filter((x) => x.status !== 'active')) {
      assert.equal(r.phone, undefined, `unexpected phone on ${r.id}`)
      assert.equal(r.email, undefined, `unexpected email on ${r.id}`)
    }
    assert.match(seed.find((r) => r.id === 'okhta-park')?.email || '', /info@ohtapark\.ru/i)
    assert.match(seed.find((r) => r.id === 'puhtolova-gora')?.email || '', /info@puhgora\.ru/i)
    assert.equal(seed.find((r) => r.id === 'lazurnye-ozera')?.email, undefined)
  })

  it('committed prices keep groups for split resorts including drop-park', () => {
    const needGroups = [
      'tuutari-park',
      'lazurnye-ozera',
      'zolotaya-dolina',
      'snezhny',
      'krasnoe-ozero',
      'okhta-park',
      'igora',
      'drop-park',
      'severny-sklon',
    ]
    for (const id of needGroups) {
      const snap = prices.find((p) => p.resortId === id)
      assert.ok(snap?.groups?.length, `${id} should have skipass groups`)
    }
    const okhta = prices.find((p) => p.resortId === 'okhta-park')
    assert.ok(
      okhta?.groups?.some((g) => /подъёмники|Ски-пасс/i.test(g.category)),
      'okhta-park should keep day lift tariffs, not only seasonal presale',
    )
    // The ski-service image isn't always available. OCR is tested on a fixed
    // board in scrape-quality.test.mjs. Validate the rows whenever published.
    for (const group of okhta.groups.filter((g) => /ски-сервис/i.test(g.category))) {
      assert.match(group.category, /горные\s*лыжи/i)
      assert.ok(group.rows.length > 0)
    }
    assert.match(String(okhta?.sourceUrl || ''), /gornolyzhnye-trassy/)
    const drop = prices.find((p) => p.resortId === 'drop-park')
    assert.ok((drop?.items || []).length > 0)
    assert.ok(drop?.groups?.some((g) => /^Ски-пасс$/i.test(g.category)), 'drop-park ski-pass group')
    assert.ok(drop?.groups?.some((g) => /Сезонный абонемент/i.test(g.category)), 'drop-park season group')
    assert.ok(
      !drop?.groups?.some((g) => /проход|разов/i.test(g.category)),
      'drop-park must not invent ride categories',
    )

    const igora = prices.find((p) => p.resortId === 'igora')
    assert.ok(igora?.groups?.some((g) => /почасов/i.test(g.category)), 'Igora hourly group')
    assert.ok(igora?.groups?.some((g) => /проход/i.test(g.category)), 'Igora passes group')
    assert.ok(
      igora?.groups?.some((g) => /^Занятия с инструктором$/i.test(g.category)),
      'Igora lessons group',
    )
    assert.ok(
      !igora?.groups?.some((g) => /^Инструктор$/i.test(g.category)),
      'Igora must not use catch-all «Инструктор»',
    )
    assert.ok(
      (igora?.items || []).some((i) => /Базовый · 1 час/i.test(i.title || '')),
      'committed Igora items should include ski-pass hourly',
    )
    for (const it of igora?.items || []) {
      assert.doesNotMatch(it.title || '', /\bпрофи\b/i, `committed Igora item: ${it.title}`)
    }
    for (const g of igora?.groups || []) {
      for (const row of g.rows || []) {
        assert.doesNotMatch(row.name || '', /\bпрофи\b/i, `committed Igora row: ${row.name}`)
      }
    }
    assert.ok(
      (igora?.items || []).some((i) => /с тренером/i.test(i.title || '')),
      'committed Igora items should use «с тренером»',
    )
  })

  it('committed Snezhny keeps season and unified groups', () => {
    const sne = prices.find((p) => p.resortId === 'snezhny')
    assert.ok(sne?.groups?.some((g) => /^Абонементы$/i.test(g.category)))
    assert.ok(sne?.groups?.some((g) => /Единый ски-пасс/i.test(g.category)))
    const lift = sne?.groups?.find((g) => /часы и проходы/i.test(g.category))
    assert.ok(lift?.rows?.some((r) => r.duration === '1 проход'), 'duration without redundant «Ски-пасс ·»')
    assert.ok(
      (sne?.groups?.find((g) => /^Абонементы$/i.test(g.category))?.rows || []).length >= 3,
    )
  })

  it('lazurnye durations are not doubled «ч ч»', () => {
    const snap = prices.find((p) => p.resortId === 'lazurnye-ozera')
    for (const g of snap?.groups || []) {
      for (const row of g.rows || []) {
        assert.ok(row.duration, 'expected duration')
        assert.doesNotMatch(row.duration, /ч\s+ч/)
        assert.match(row.duration, /^\d+\s*ч/)
      }
    }
    const enrichSrc = readFileSync(join(root, 'scripts/enrich-skipass-groups.mjs'), 'utf8')
    const scrapeSrc = readFileSync(join(root, 'scripts/scrape/resorts/lazurnye-ozera.mjs'), 'utf8')
    assert.match(enrichSrc, /час\|\\bч\\b/)
    assert.match(scrapeSrc, /час\|\\bч\\b/)
  })
})
