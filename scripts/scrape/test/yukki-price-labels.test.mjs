import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseYukkiPrices } from '../resorts/yukki.mjs'

/** OCR-ish visit block used by scrape-quality; keeps morning 1,5ч special. */
const YUKKI_VISIT_FIXTURE = `
  Разовое посещение + смарт-карта (Вторник-пятница 1,5 часа 1100,00
  с 9-00до 15-00)
  30 минут 500,00
  1 час 1000,00
  1,5 часа 1300,00
  Разовое посещение + смарт-карта Зимний сезон 2 часа 1700,00
  3 часа 2600,00
  4 часа 3500,00
  Разовое посещение + смарт-карта (льготный тариф 50%) 30 минут 250,00
  1 час 500,00
  1,5 часа 650,00
  Сезонный ски-пасс группа 15000,00
`

describe('Yukki price labels (no title·unit duration dup)', () => {
  it('omits unit when duration is already in the tariff title', () => {
    const items = parseYukkiPrices(YUKKI_VISIT_FIXTURE)
    const thirty = items.find((i) => /30\s*минут/i.test(i.title))
    assert.ok(thirty, 'expected 30 минут tariff')
    assert.equal(thirty.price, 500)
    // Avoid «Разовое посещение 30 минут · 30 мин»
    assert.equal(
      thirty.unit == null || String(thirty.unit).trim() === '',
      true,
      `unexpected unit on ${thirty.title}: ${thirty.unit}`,
    )

    const oneHour = items.find((i) => /1 час$/i.test(i.title) && !/1,5/.test(i.title))
    assert.ok(oneHour)
    assert.equal(
      oneHour.unit == null || String(oneHour.unit).trim() === '',
      true,
      `unexpected unit on ${oneHour.title}: ${oneHour.unit}`,
    )

    const general15 = items.find((i) => /^Разовое посещение 1,5 часа$/i.test(i.title))
    assert.ok(general15)
    assert.equal(
      general15.unit == null || String(general15.unit).trim() === '',
      true,
      `unexpected unit on ${general15.title}: ${general15.unit}`,
    )

    const morning = items.find((i) => /вт–пт/i.test(i.title))
    assert.ok(morning)
    assert.equal(
      morning.unit == null || String(morning.unit).trim() === '',
      true,
      `unexpected unit on ${morning.title}: ${morning.unit}`,
    )
  })

  it('does not emit title·unit labels that repeat the same duration words', () => {
    const items = parseYukkiPrices(YUKKI_VISIT_FIXTURE)
    for (const item of items) {
      const unit = String(item.unit || '').trim()
      if (!unit) continue
      const title = String(item.title || '').toLowerCase()
      const u = unit.toLowerCase()
      const min = u.match(/^(\d+)\s*мин/)
      if (min) {
        assert.equal(
          new RegExp(`${min[1]}\\s*мин`).test(title),
          false,
          `duration unit «${unit}» duplicates title «${item.title}»`,
        )
      }
      if (u === 'час' || /^час/.test(u)) {
        assert.equal(/час/.test(title), false, `unit «${unit}» duplicates title «${item.title}»`)
      }
    }
  })
})
