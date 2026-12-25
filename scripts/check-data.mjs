import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { monitor, validateData } from './scrape/lib/check-data.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const keys = ['resorts', 'prices', 'hours', 'important', 'cardTags', 'meta']
const path = key => 'public/data/' + (key === 'cardTags' ? 'card-tags' : key) + '.json'

function load(read) {
  return Object.fromEntries(keys.map(key => {
    const file = path(key)
    try {
      return [key, JSON.parse(read(file, key))]
    } catch (error) {
      throw new Error(file + ': ' + error.message)
    }
  }))
}

function summary(message) {
  console.log(message)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n')
}

function run(args) {
  const command = args.join(' ')
  if (!['', '--versions', '--refresh daily', '--refresh hourly'].includes(command)) {
    throw new Error('node scripts/check-data.mjs [--versions | --refresh daily|hourly]')
  }
  const versions = {}
  const data = load((file, key) => {
    const content = readFileSync(root + file, 'utf8')
    if (key !== 'meta') versions[key] = createHash('sha256').update(content).digest('hex')
    return content
  })
  validateData(data)
  if (!command) {
    console.log('Проверка данных пройдена')
    return
  }
  if (args[0] === '--refresh') {
    const previous = load(file => execFileSync('git', ['show', 'HEAD:' + file], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }))
    const { monitoring, warnings, summary: report } = monitor(data, previous, args[1])
    summary(report)
    for (const warning of warnings) console.log('::warning::' + warning)
    data.meta.monitoring = monitoring
  }
  data.meta.versions = versions
  writeFileSync(root + path('meta'), JSON.stringify(data.meta, null, 2) + '\n')
}

try {
  run(process.argv.slice(2))
} catch (error) {
  summary('Ошибка проверки данных: ' + error.message.replace(/[\r\n]/g, ' '))
  process.exitCode = 1
}
