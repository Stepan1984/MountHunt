/**
 * scheduleContext для статичных/завершённых расписаний:
 * Progression Spot, Jib Palace, Джиб Спот Крестовский.
 * Офлайн-тесты: фикстуры + временный изолированный прогон refresh-seed.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { applyNewsHoursToSnapshot } from '../lib/news-hours.mjs'
import { hoursSnapshot } from '../lib/parse.mjs'
import { resolveKrestovskyHours } from '../resorts/krestovsky.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(root, '../../..')
const siteFixture = join(repoRoot, 'data/snapshots/krestovsky/jib-style.html')
const tgFixture = join(root, 'fixtures/spotkrestovskiy-tg.html')

const PROGRESSION_EXISTING = {
  resortId: 'progression-spot',
  scrapedAt: '2026-12-05T23:59:38Z',
  sourceUrl: 'https://taplink.cc/progression_spot',
  summary: 'пн–вт: выходной\nср–вс: 10:45–20:45',
  periods: [
    { days: 'пн–вт', open: '', close: '' },
    { days: 'ср–вс', open: '10:45', close: '20:45' },
  ],
  status: 'ok',
}

const JIB_EXISTING = {
  resortId: 'jib-palace',
  scrapedAt: null,
  sourceUrl: 'https://t.me/jibpalas',
  summary: 'пн: техдень\nвт–вс: 11:00–19:00',
  periods: [
    { days: 'пн', open: '', close: 'техдень' },
    { days: 'вт–вс', open: '11:00', close: '19:00' },
  ],
  status: 'ok',
}

const KRESTOVSKY_EXISTING = {
  resortId: 'krestovsky',
  scrapedAt: '2026-12-29T07:21:39Z',
  sourceUrl: 'https://jib.style/',
  summary: 'Сезон: 9 февраля — 25 марта · сейчас закрыто',
  periods: [
    { days: 'ежедневно', open: '10:00', close: '13:00' },
    { days: 'ежедневно', open: '14:00', close: '17:00' },
    { days: 'ежедневно', open: '18:00', close: '21:00' },
  ],
  status: 'ok',
  slopesOpen: false,
  lastAttemptAt: '2026-12-29T07:21:39Z',
}

function runRefreshSeed(existingHours) {
  const dir = mkdtempSync(join(tmpdir(), 'mounthunt-schedule-context-'))
  try {
    mkdirSync(join(dir, 'scripts', 'scrape', 'lib'), { recursive: true })
    mkdirSync(join(dir, 'data', 'seed'), { recursive: true })
    mkdirSync(join(dir, 'public', 'data'), { recursive: true })
    cpSync(join(repoRoot, 'scripts/refresh-seed.mjs'), join(dir, 'scripts/refresh-seed.mjs'))
    cpSync(
      join(repoRoot, 'scripts/scrape/lib/schedule-context.mjs'),
      join(dir, 'scripts/scrape/lib/schedule-context.mjs'),
    )
    cpSync(
      join(repoRoot, 'data/seed/resorts.json'),
      join(dir, 'data/seed/resorts.json'),
    )
    writeFileSync(join(dir, 'public/data/hours.json'), JSON.stringify(existingHours, null, 2))

    const run = spawnSync(process.execPath, [join(dir, 'scripts/refresh-seed.mjs')], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.equal(run.status, 0, run.stderr || run.stdout)
    return JSON.parse(readFileSync(join(dir, 'public/data/hours.json'), 'utf8'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('scheduleContext для статичных и завершённых расписаний', () => {
  it('data:refresh с существующим снимком добавляет/сохраняет пометки без изменения часов и статусов', () => {
    const hours = runRefreshSeed([PROGRESSION_EXISTING, JIB_EXISTING, KRESTOVSKY_EXISTING])
    const byId = new Map(hours.map((h) => [h.resortId, h]))

    const progression = byId.get('progression-spot')
    assert.ok(progression)
    assert.match(progression.scheduleContext, /статич/i)
    assert.match(progression.scheduleContext, /актуальность не подтверждена/i)
    assert.match(progression.scheduleContext, /taplink\.cc\/progression_spot/i)
    assert.deepEqual(
      { ...progression, scheduleContext: undefined },
      {
        resortId: 'progression-spot',
        scrapedAt: null,
        sourceUrl: 'https://taplink.cc/progression_spot',
        summary: 'пн–вт: выходной\nср–вс: 10:45–20:45',
        periods: [
          { days: 'пн–вт', open: '', close: '' },
          { days: 'ср–вс', open: '10:45', close: '20:45' },
        ],
        status: 'ok',
        scheduleContext: undefined,
      },
    )

    const jib = byId.get('jib-palace')
    assert.ok(jib)
    assert.match(jib.scheduleContext, /летн/i)
    assert.match(jib.scheduleContext, /заверш/i)
    assert.match(jib.scheduleContext, /t\.me\/jibpalas\/113/i)
    assert.deepEqual(
      { ...jib, scheduleContext: undefined },
      { ...JIB_EXISTING, scheduleContext: undefined },
    )

    const krestovsky = byId.get('krestovsky')
    assert.ok(krestovsky)
    assert.match(krestovsky.scheduleContext, /9 февраля — 25 марта 2026/)
    assert.match(krestovsky.scheduleContext, /jib\.style/i)
    assert.deepEqual(
      { ...krestovsky, scheduleContext: undefined },
      { ...KRESTOVSKY_EXISTING, scheduleContext: undefined },
    )
  })

  it('data:refresh сохраняет уже записанную свежую пометку Крестовского', () => {
    const fresh = {
      ...KRESTOVSKY_EXISTING,
      scheduleContext: 'График сезона 9 февраля — 25 марта 2027 по jib.style',
    }
    const hours = runRefreshSeed([PROGRESSION_EXISTING, JIB_EXISTING, fresh])
    const krestovsky = hours.find((h) => h.resortId === 'krestovsky')
    assert.equal(krestovsky.scheduleContext, fresh.scheduleContext)
  })

  it('Крестовский: resolveKrestovskyHours задаёт контекст периода и источника, не меняя часы/статус', () => {
    const siteHtml = readFileSync(siteFixture, 'utf8')
    const tgHtml = readFileSync(tgFixture, 'utf8')
    const pack = resolveKrestovskyHours(siteHtml, tgHtml)
    assert.ok(pack)
    assert.match(pack.scheduleContext, /9 февраля — 25 марта 2026/)
    assert.match(pack.scheduleContext, /jib\.style/i)
    assert.equal(pack.status, 'ok')
    assert.equal(pack.slopesOpen, false)
    assert.equal(pack.summary, 'Сезон: 9 февраля — 25 марта · сейчас закрыто')
    assert.deepEqual(pack.periods, KRESTOVSKY_EXISTING.periods)

    // Без сайта не подставляем период прошлого сезона к TG-статусу.
    assert.equal(resolveKrestovskyHours('', tgHtml)?.scheduleContext, undefined)

    const snap = hoursSnapshot({
      resortId: 'krestovsky',
      sourceUrl: 'https://jib.style/',
      summary: pack.summary,
      periods: pack.periods,
      status: pack.status,
      slopesOpen: pack.slopesOpen,
      scheduleContext: pack.scheduleContext,
      scrapedAt: '2026-12-29T07:21:39Z',
    })
    assert.equal(snap.scheduleContext, pack.scheduleContext)
    assert.equal(snap.status, 'ok')
    assert.deepEqual(snap.periods, KRESTOVSKY_EXISTING.periods)
  })

  it('news overlay сохраняет scheduleContext и основной график без изменений', () => {
    const prev = {
      ...KRESTOVSKY_EXISTING,
      scheduleContext: 'График сезона 9 февраля — 25 марта 2026 по jib.style',
    }
    const next = applyNewsHoursToSnapshot(
      prev,
      {
        summary: '28.12: 11:00–19:00',
        periods: [{ days: '28.12', open: '11:00', close: '19:00' }],
        sourceUrl: 'https://t.me/spotkrestovskiy/1',
      },
      'krestovsky',
    )
    assert.equal(next.scheduleContext, prev.scheduleContext)
    assert.equal(next.summary, prev.summary)
    assert.equal(next.status, prev.status)
    assert.equal(next.scrapedAt, prev.scrapedAt)
    assert.equal(next.slopesOpen, prev.slopesOpen)
    assert.deepEqual(next.periods, prev.periods)
    assert.deepEqual(next.newsPeriods, [{ days: '28.12', open: '11:00', close: '19:00' }])
  })

  it('пост-обработка дневного scrape возвращает пометки и не трогает остальные поля', async () => {
    const { withScheduleContext } = await import('../lib/schedule-context.mjs')
    const prevHours = [
      KRESTOVSKY_EXISTING,
      { ...PROGRESSION_EXISTING, scheduleContext: 'Старый контекст Progression' },
      { ...JIB_EXISTING, scheduleContext: 'Летний график завершённого сезона по t.me/jibpalas/113' },
    ]
    const scraped = [
      { ...KRESTOVSKY_EXISTING, summary: 'Сезон: 9 февраля — 25 марта · сейчас закрыто', scrapedAt: '2026-12-30T07:00:00Z' },
      PROGRESSION_EXISTING,
      { ...JIB_EXISTING },
      { resortId: 'tuutari-park', summary: 'ежедневно 10:00–19:00', periods: [], status: 'ok', scrapedAt: null },
    ]
    const next = withScheduleContext(scraped, prevHours)
    const byId = new Map(next.map((h) => [h.resortId, h]))

    assert.match(byId.get('krestovsky').scheduleContext, /9 февраля — 25 марта 2026/)
    assert.equal(byId.get('krestovsky').summary, scraped[0].summary)
    assert.equal(byId.get('krestovsky').scrapedAt, scraped[0].scrapedAt)
    assert.equal(byId.get('krestovsky').status, 'ok')
    assert.deepEqual(byId.get('krestovsky').periods, scraped[0].periods)

    assert.equal(
      byId.get('progression-spot').scheduleContext,
      'Старый контекст Progression',
    )
    assert.equal(
      byId.get('jib-palace').scheduleContext,
      'Летний график завершённого сезона по t.me/jibpalas/113',
    )
    assert.deepEqual(byId.get('tuutari-park'), scraped[3])
    assert.equal(Object.hasOwn(byId.get('tuutari-park'), 'scheduleContext'), false)
  })

  it('дневной scrape использует withScheduleContext после news-overlay', () => {
    const scrapeSrc = readFileSync(join(repoRoot, 'scripts/scrape.mjs'), 'utf8')
    assert.match(scrapeSrc, /withScheduleContext/)
    assert.match(scrapeSrc, /enrichHoursFromImportant\(primary, important\)/)
  })
})
