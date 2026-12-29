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
import {
  krestovskyScheduleContextFromHtml,
  resolveKrestovskyHours,
} from '../resorts/krestovsky.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(root, '../../..')
const siteFixture = join(repoRoot, 'data/snapshots/krestovsky/jib-style.html')
const tgFixture = join(root, 'fixtures/spotkrestovskiy-tg.html')

const PROGRESSION_CONTEXT = 'Актуальность графика не подтверждена'
const JIB_CONTEXT = 'Летний график завершившегося сезона'
const KRESTOVSKY_CONTEXT = 'Сезон: 9 февраля — 25 марта 2026'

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

const KRESTOVSKY_NEW_PUBLICATION = {
  ...KRESTOVSKY_EXISTING,
  scrapedAt: '2027-02-10T07:00:00Z',
  summary: 'Сезон: 10 февраля — 26 марта · сейчас закрыто',
  periods: [
    { days: 'ежедневно', open: '11:00', close: '14:00' },
    { days: 'ежедневно', open: '15:00', close: '19:00' },
  ],
  lastAttemptAt: '2027-02-10T07:00:00Z',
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
  it('data:refresh с существующим снимком добавляет/сохраняет пометки без технических URL', () => {
    const hours = runRefreshSeed([PROGRESSION_EXISTING, JIB_EXISTING, KRESTOVSKY_EXISTING])
    const byId = new Map(hours.map((h) => [h.resortId, h]))

    const progression = byId.get('progression-spot')
    assert.ok(progression)
    assert.equal(progression.scheduleContext, PROGRESSION_CONTEXT)
    assert.doesNotMatch(progression.scheduleContext, /taplink|https?:|t\.me/i)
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
    assert.equal(jib.scheduleContext, JIB_CONTEXT)
    assert.doesNotMatch(jib.scheduleContext, /t\.me|https?:/i)
    assert.deepEqual(
      { ...jib, scheduleContext: undefined },
      { ...JIB_EXISTING, scheduleContext: undefined },
    )

    const krestovsky = byId.get('krestovsky')
    assert.ok(krestovsky)
    assert.equal(krestovsky.scheduleContext, KRESTOVSKY_CONTEXT)
    assert.doesNotMatch(krestovsky.scheduleContext, /jib\.style|https?:/i)
    assert.deepEqual(
      { ...krestovsky, scheduleContext: undefined },
      { ...KRESTOVSKY_EXISTING, scheduleContext: undefined },
    )
  })

  it('data:refresh сохраняет уже записанную свежую пометку Крестовского', () => {
    const freshContext = 'Сезон: 9 февраля — 25 марта 2027'
    const fresh = {
      ...KRESTOVSKY_EXISTING,
      summary: 'Сезон: 9 февраля — 25 марта · сейчас закрыто',
      scheduleContext: freshContext,
    }
    const hours = runRefreshSeed([PROGRESSION_EXISTING, JIB_EXISTING, fresh])
    const krestovsky = hours.find((h) => h.resortId === 'krestovsky')
    assert.equal(krestovsky.scheduleContext, freshContext)
  })

  it('data:refresh не переносит старую пометку на новую публикацию Крестовского', () => {
    const hours = runRefreshSeed([PROGRESSION_EXISTING, JIB_EXISTING, KRESTOVSKY_NEW_PUBLICATION])
    const krestovsky = hours.find((h) => h.resortId === 'krestovsky')
    assert.equal(Object.hasOwn(krestovsky, 'scheduleContext'), false)
    assert.equal(krestovsky.summary, KRESTOVSKY_NEW_PUBLICATION.summary)
    assert.deepEqual(krestovsky.periods, KRESTOVSKY_NEW_PUBLICATION.periods)
  })

  it('withScheduleContext: новая публикация не получает старую пометку', async () => {
    const { withScheduleContext } = await import('../lib/schedule-context.mjs')
    const oldWithContext = {
      ...KRESTOVSKY_EXISTING,
      scheduleContext: KRESTOVSKY_CONTEXT,
    }
    const newProgression = {
      resortId: 'progression-spot',
      sourceUrl: 'https://example.test/progression',
      summary: 'пн–вс: 12:00–18:00',
      periods: [{ days: 'пн–вс', open: '12:00', close: '18:00' }],
      status: 'ok',
    }
    const newJib = {
      resortId: 'jib-palace',
      sourceUrl: 'https://example.test/jib',
      summary: 'вт–вс: 12:00–20:00',
      periods: [{ days: 'вт–вс', open: '12:00', close: '20:00' }],
      status: 'ok',
    }
    const next = withScheduleContext(
      [newProgression, newJib, KRESTOVSKY_NEW_PUBLICATION],
      [oldWithContext],
    )
    assert.equal(Object.hasOwn(next[0], 'scheduleContext'), false)
    assert.equal(Object.hasOwn(next[1], 'scheduleContext'), false)
    assert.equal(Object.hasOwn(next[2], 'scheduleContext'), false)
  })

  it('withScheduleContext: пометки только для известных статичных часов и старого окна Крестовского', async () => {
    const { withScheduleContext } = await import('../lib/schedule-context.mjs')
    assert.equal(withScheduleContext.length, 1)

    const progressionBySourceAndSummary = {
      ...PROGRESSION_EXISTING,
      scrapedAt: null,
    }
    const progressionByPeriods = {
      resortId: 'progression-spot',
      sourceUrl: 'https://other.test/',
      summary: 'иное расписание',
      periods: PROGRESSION_EXISTING.periods,
      status: 'ok',
    }
    const jibByPeriods = {
      resortId: 'jib-palace',
      sourceUrl: 'https://other.test/',
      summary: 'иное расписание',
      periods: JIB_EXISTING.periods,
      status: 'ok',
    }
    const krestovskyClosed = { ...KRESTOVSKY_EXISTING }
    const krestovskyOpen = { ...KRESTOVSKY_EXISTING, slopesOpen: true }
    const krestovskyNewOwn = {
      ...KRESTOVSKY_NEW_PUBLICATION,
      scheduleContext: 'Сезон: 10 февраля — 26 марта 2027',
    }
    const tuutari = {
      resortId: 'tuutari-park',
      summary: 'ежедневно 10:00–19:00',
      periods: [],
      status: 'ok',
      scrapedAt: null,
    }

    const next = withScheduleContext([
      progressionBySourceAndSummary,
      progressionByPeriods,
      jibByPeriods,
      krestovskyClosed,
      krestovskyOpen,
      krestovskyNewOwn,
      tuutari,
    ])
    const byKey = new Map(next.map((h, i) => [i, h]))
    assert.equal(byKey.get(0).scheduleContext, PROGRESSION_CONTEXT)
    assert.equal(byKey.get(1).scheduleContext, PROGRESSION_CONTEXT)
    assert.equal(byKey.get(2).scheduleContext, JIB_CONTEXT)
    assert.equal(byKey.get(3).scheduleContext, KRESTOVSKY_CONTEXT)
    assert.equal(Object.hasOwn(byKey.get(4), 'scheduleContext'), false)
    assert.equal(byKey.get(5).scheduleContext, 'Сезон: 10 февраля — 26 марта 2027')
    assert.deepEqual(byKey.get(6), tuutari)
    assert.equal(Object.hasOwn(byKey.get(6), 'scheduleContext'), false)
    // Исходные объекты не мутируем.
    assert.equal(Object.hasOwn(progressionBySourceAndSummary, 'scheduleContext'), false)
    assert.deepEqual(progressionByPeriods.periods, PROGRESSION_EXISTING.periods)
  })

  it('Крестовский: контекст задаётся только при распознанном годе из HTML', () => {
    const siteHtml = readFileSync(siteFixture, 'utf8')
    const tgHtml = readFileSync(tgFixture, 'utf8')
    assert.equal(
      krestovskyScheduleContextFromHtml(siteHtml),
      KRESTOVSKY_CONTEXT,
    )
    assert.equal(
      krestovskyScheduleContextFromHtml(
        '<body>Спот работает ежедневно с 9 февраля по 25 марта 2027.</body>',
      ),
      'Сезон: 9 февраля — 25 марта 2027',
    )
    assert.equal(
      krestovskyScheduleContextFromHtml(
        '<body>Спот работает ежедневно с 9 февраля по 25 марта.</body>',
      ),
      null,
    )

    const pack = resolveKrestovskyHours(siteHtml, tgHtml)
    assert.ok(pack)
    assert.equal(pack.scheduleContext, KRESTOVSKY_CONTEXT)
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
      scheduleContext: KRESTOVSKY_CONTEXT,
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

  it('news overlay и hoursSnapshot сохраняют holidayPeriods', () => {
    const holidays = [
      { days: '31.12', open: '10:00', close: '18:00', endDate: '2026-12-31' },
      { days: '01.01', open: '', close: '', endDate: '2027-01-01' },
      { days: '02.01–09.01', open: '10:00', close: '22:30', endDate: '2027-01-09' },
    ]
    const prev = {
      resortId: 'okhta-park',
      scrapedAt: '2026-12-29T07:20:33Z',
      sourceUrl: 'https://www.ohtapark.ru/services/servisy-kurorta/gornolyzhnye-trassy/',
      summary: 'пн–чт: 11:00–22:30\nпт–вс: 9:00–22:30',
      periods: [
        { days: 'пн–чт', open: '11:00', close: '22:30' },
        { days: 'пт–вс', open: '9:00', close: '22:30' },
      ],
      holidayPeriods: holidays,
      status: 'ok',
      slopesOpen: true,
    }
    const next = applyNewsHoursToSnapshot(
      prev,
      {
        summary: '28.12: 11:00–21:00',
        periods: [{ days: '28.12', open: '11:00', close: '21:00' }],
        sourceUrl: 'https://t.me/OhtaPark/1',
      },
      'okhta-park',
    )
    assert.deepEqual(next.holidayPeriods, holidays)
    assert.deepEqual(next.periods, prev.periods)
    assert.equal(next.summary, prev.summary)
    assert.equal(next.status, prev.status)
    assert.equal(next.slopesOpen, prev.slopesOpen)

    const snap = hoursSnapshot({
      resortId: 'okhta-park',
      sourceUrl: prev.sourceUrl,
      summary: prev.summary,
      periods: prev.periods,
      holidayPeriods: holidays,
      status: 'ok',
    })
    assert.deepEqual(snap.holidayPeriods, holidays)
    const withoutHolidays = hoursSnapshot({
      resortId: 'okhta-park',
      sourceUrl: prev.sourceUrl,
      summary: prev.summary,
      periods: prev.periods,
      holidayPeriods: [],
      status: 'ok',
    })
    assert.equal(Object.hasOwn(withoutHolidays, 'holidayPeriods'), false)
  })

  it('дневной scrape использует withScheduleContext после news-overlay без previousList', () => {
    const scrapeSrc = readFileSync(join(repoRoot, 'scripts/scrape.mjs'), 'utf8')
    assert.match(scrapeSrc, /withScheduleContext/)
    assert.match(scrapeSrc, /enrichHoursFromImportant\(primary, important\)/)
    assert.doesNotMatch(scrapeSrc, /withScheduleContext\([\s\S]*prevHours/)
  })
})
