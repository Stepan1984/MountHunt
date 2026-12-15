import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  extractIgoraStackedImageUrl,
  HOURS_URL,
  parseIgoraHours,
  parseIgoraInstructorOcrText,
  parseIgoraRentOcrText,
  parseIgoraRepairOcrText,
  parseIgoraSkipassPdfText,
} from '../resorts/igora.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)))
const fx = (name) => readFileSync(join(root, 'fixtures', name), 'utf8')

describe('extractIgoraStackedImageUrl', () => {
  it('reads tariff poster from stacked-images block', () => {
    const html = fx('igora-instructor-page.html')
    const url = extractIgoraStackedImageUrl(html)
    assert.match(url || '', /instructors-decemer-26-base\.webp/)
  })

  it('reads rent and repair posters', () => {
    assert.match(
      extractIgoraStackedImageUrl(fx('igora-rent-page.html')) || '',
      /ceny-na-prokat-snariazeniia-compressed-base\.webp/,
    )
    assert.match(
      extractIgoraStackedImageUrl(fx('igora-repair-page.html')) || '',
      /remont-oborudovaniia-dekabr-26/,
    )
  })
})

describe('parseIgoraSkipassPdfText', () => {
  it('builds hourly + pass groups preferring ONLINE with cash note', () => {
    const { groups, items } = parseIgoraSkipassPdfText(fx('igora-skipass-pdftotext.txt'))
    const hourly = groups.find((g) => /почасов/i.test(g.category))
    assert.ok(hourly, 'expected hourly group')
    assert.deepEqual(hourly.columns, ['1 час', '2 часа', '3 часа'])
    const base = hourly.rows.find((r) => /базов/i.test(r.name))
    assert.equal(base.prices[0].price, 2610)
    assert.match(base.prices[0].note || '', /в кассе 2900/)
    assert.equal(base.prices[1].price, 3510)
    assert.equal(base.prices[2].price, 4500)

    const lgot = hourly.rows.find((r) => /льгот/i.test(r.name))
    assert.equal(lgot.prices[0].price, 2400)
    assert.match(lgot.prices[0].note || '', /только в кассе/i)

    const passes = groups.find((g) => /проход/i.test(g.category))
    assert.ok(passes)
    assert.deepEqual(passes.columns, ['1 проход', '8 проходов', '16 проходов', '24 прохода'])
    const pBase = passes.rows.find((r) => /базов/i.test(r.name))
    assert.equal(pBase.prices[0].price, 405)
    assert.match(pBase.prices[0].note || '', /в кассе 450/)
    assert.equal(pBase.prices[3].price, 4860)

    assert.ok(items.some((i) => /Базовый · 1 час/i.test(i.title) && i.price === 2610))
    assert.ok(items.some((i) => /Базовый · 1 проход/i.test(i.title) && i.price === 405))
  })

  it('includes special offers, kids room and lockers', () => {
    const { groups } = parseIgoraSkipassPdfText(fx('igora-skipass-pdftotext.txt'))
    const specials = groups.filter((g) => /специальн|вечер|утро/i.test(g.category))
    assert.ok(specials.length >= 1, 'expected special-offer group(s)')
    const kids = groups.find((g) => /детск/i.test(g.category))
    assert.ok(kids)
    assert.equal(kids.rows[0].prices[0].price, 950)
    const lockers = groups.find((g) => /ячейк|хранен/i.test(g.category))
    assert.ok(lockers)
    assert.ok(lockers.rows.some((r) => r.prices?.[0]?.price === 400))
  })
})

describe('parseIgoraInstructorOcrText', () => {
  it('parses lesson matrix with «с тренером» instead of «профи»', () => {
    const { groups, items } = parseIgoraInstructorOcrText(fx('igora-instructor-ocr.txt'))
    const lessons = groups.find((g) => /^Занятия с инструктором$/i.test(g.category))
    assert.ok(lessons)
    assert.equal(lessons.columns.length, 6)
    assert.equal(lessons.columnGroups?.length, 2)
    const one = lessons.rows.find((r) => /^1 человек$/i.test(r.name))
    assert.ok(one)
    assert.equal(one.prices[0].price, 3900)
    assert.equal(one.prices[2].price, 5900)
    assert.equal(one.prices[5].price, 6900)
    const withTrainer = lessons.rows.find((r) => /1 человек с тренером/i.test(r.name))
    assert.ok(withTrainer)
    assert.equal(withTrainer.prices[0].price, 4700)
    for (const row of lessons.rows) {
      assert.doesNotMatch(row.name, /\bпрофи\b/i)
    }
    assert.ok(items.some((i) => /1 человек · 1 час · будни/i.test(i.title) && i.price === 3900))
  })

  it('parses instructor pack and mini-group', () => {
    const { groups } = parseIgoraInstructorOcrText(fx('igora-instructor-ocr.txt'))
    const pack = groups.find((g) => /абонемент на занятия/i.test(g.category))
    assert.ok(pack)
    assert.equal(pack.rows[0].prices[0].price, 14400)
    const mini = groups.find((g) => /мини/i.test(g.category))
    assert.ok(mini)
    assert.equal(mini.rows[0].prices[0].price, 4000)
  })
})

describe('parseIgoraRentOcrText', () => {
  it('parses weekday/weekend rental matrix and splits tubing', () => {
    const { groups } = parseIgoraRentOcrText(fx('igora-rent-ocr.txt'))
    const rental = groups.find((g) => g.category === 'Прокат снаряжения')
    assert.ok(rental)
    assert.equal(rental.columnGroups?.length, 5)
    assert.equal(rental.columns.length, 10)
    const kit = rental.rows.find((r) => /горнолыжный комплект/i.test(r.name) && !/детск/i.test(r.name))
    assert.ok(kit)
    assert.equal(kit.prices[0].price, 1300)
    assert.equal(kit.prices[1].price, 1900)
    assert.equal(kit.prices[8].price, 8400)
    const tubing = groups.find((g) => /тюбинг/i.test(g.category))
    assert.ok(tubing)
    assert.equal(tubing.rows[0].prices[0].price, 650)
  })
})

describe('parseIgoraRepairOcrText', () => {
  it('parses ski-service list with slash ski/snowboard prices', () => {
    const { groups } = parseIgoraRepairOcrText(fx('igora-repair-ocr.txt'))
    const service = groups.find((g) => /ски-сервис|ремонт/i.test(g.category))
    assert.ok(service)
    assert.ok(service.rows.length >= 10)
    const install = service.rows.find((r) => /установка креплений/i.test(r.name))
    assert.ok(install)
    assert.equal(install.prices[0].price, 1000)
    const conserv = service.rows.find((r) => /консервация/i.test(r.name))
    assert.ok(conserv)
    assert.equal(conserv.prices[0].price, 750)
    assert.match(conserv.prices[0].note || '', /сноуборд 950/)
  })
})

describe('parseIgoraHours from /work/', () => {
  it('points scraper at https://igora.ru/work/', () => {
    assert.equal(HOURS_URL, 'https://igora.ru/work/')
  })

  it('reads slope weekday/weekend periods in Russian', () => {
    const hours = parseIgoraHours(fx('igora-work-hours.html'))
    assert.equal(hours.status, 'ok')
    assert.ok(hours.cardPeriods?.length >= 3)
    assert.ok(hours.periods.some((p) => /Склон №4/i.test(p.days) && /пн/i.test(p.days)))
    const weekday = hours.cardPeriods.find((p) => /пн/i.test(p.days))
    assert.equal(weekday?.open, '11:00')
    assert.equal(weekday?.close, '22:00')
    assert.ok(hours.cardPeriods.some((p) => /сб/i.test(p.days) && p.open === '10:00'))
  })
})
