import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

// Preserve stable test paths for targeted node --test runs. New files default
// to unit so CI always discovers them, even before an explicit classification.
const quality = new Set([
  'brush-status-badge', 'facility-catalog', 'jib-palace-resort',
  'progression-spot-layout', 'published-data',
])
const integration = new Set([
  'card-hours-ui', 'channel-news', 'hourly-hours-partial-pipeline',
  'igora-hours-merge', 'igora-new-prices', 'important', 'jib-palace-off-season',
  'krasnoe-hours', 'krestovsky', 'news-hours', 'progression-spot-open',
  'puhtolova-off-season', 'putilovo-off-season', 'scrape-quality',
  'sev-yukki-off-season', 'slope-status', 'snezhny-hours', 'zoldol-working',
])

function suite(name) {
  if (quality.has(name)) return 'quality'
  if (integration.has(name)) return 'integration'
  return 'unit'
}

const suffix = '.test.mjs'
const files = readdirSync(import.meta.dirname)
  .filter((name) => name.endsWith(suffix) && suite(name.slice(0, -suffix.length)) === process.argv[2])
  .map((name) => join(import.meta.dirname, name))
if (!files.length) throw new Error('Empty test suite: ' + process.argv[2])
const run = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' })
if (run.error) throw run.error
process.exitCode = run.status ?? 1
