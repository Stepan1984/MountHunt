// Exercise the production bundle without contacting external maps, feeds or cameras.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'

const read = name => JSON.parse(readFileSync(new URL('../dist/data/' + name + '.json', import.meta.url)))
const resort = read('resorts').find(r => r.status === 'active' && !r.booking_url)
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const baseURL = server.resolvedUrls.local[0]
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const page = await browser.newPage({ baseURL })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', error => errors.push(error))
  const broken = new Set()
  const requested = new Set()
  let revision = 1
  const versions = { resorts: '1', hours: '1', prices: '1', important: '1', cardTags: '1' }

  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(baseURL).origin) return route.abort()
    const file = url.pathname.match(/^\/data\/(.+)\.json$/)?.[1]
    if (!file) return route.continue()
    requested.add(file)
    if (broken.has(file)) return route.fulfill({ status: 503 })
    if (file === 'meta') {
      return route.fulfill({ json: { ...read(file), versions: { ...versions, important: String(revision) } } })
    }
    if (file === 'important') {
      return route.fulfill({ json: [{
        id: 'preview-news', resortId: resort.id, title: 'Проверка новостей ' + revision,
        body: 'Сегодня на курорте открылась новая трасса.', severity: 'info',
        updatedAt: new Date().toISOString(), publishedAt: new Date().toISOString(),
      }] })
    }
    return route.continue()
  })

  await page.goto('/')
  await page.locator('#resorts a').first().waitFor()
  await page.goto('/news?resort=' + resort.id)
  await page.getByText('Проверка новостей 1', { exact: false }).first().waitFor()
  requested.clear()
  revision++
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
  await page.getByText('Проверка новостей 2', { exact: false }).first().waitFor()
  assert.equal(new URL(page.url()).searchParams.get('resort'), resort.id)
  assert.deepEqual([...requested].sort(), ['important', 'meta'])

  for (const file of ['hours', 'prices', 'important', 'card-tags', 'meta']) broken.add(file)
  await page.goto('/resort/' + resort.id)
  await page.getByRole('heading', { name: resort.name, exact: true }).first().waitFor()
  await page.getByText('Обновление расписания временно недоступно.', { exact: false }).waitFor()
  await page.getByText('Обновление цен временно недоступно.', { exact: false }).waitFor()
  await page.goto('/news')
  await page.locator('#news-title').waitFor()
  await page.getByText('Обновление новостей временно недоступно.', { exact: false }).waitFor()
  broken.add('resorts')
  await page.goto('/')
  await page.getByRole('heading', { name: 'Не удалось загрузить данные' }).waitFor()
  requested.clear()
  for (const route of ['about', 'contacts', 'privacy']) {
    await page.goto('/' + route)
    await page.locator('#' + route + '-title').waitFor()
  }
  assert.equal(requested.size, 0, 'Static pages should not request catalog data')
  assert.deepEqual(errors, [])
  console.log('Browser checks passed')
} finally {
  await browser?.close()
  await server.close()
}
