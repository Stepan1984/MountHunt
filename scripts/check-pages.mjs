import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../dist/' + path, import.meta.url), 'utf8')
const shell = read('index.html')
assert.match(shell, /id="root"/)
const entry = shell.match(/<script[^>]+src="\/([^"]+\.js)"/)?.[1]
assert.ok(entry && read(entry).length, 'Missing app entry')
const resorts = JSON.parse(read('data/resorts.json'))
const routes = ['news', 'about', 'contacts', 'privacy', ...resorts.map(r => 'resort/' + r.id)]
for (const route of routes) {
  assert.equal(read(route + '/index.html'), shell, route)
}
assert.equal(read('404.html'), shell)
console.log('Verified home, 404 and %d direct links', routes.length)
