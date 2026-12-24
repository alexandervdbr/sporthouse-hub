// Vergelijkt de structuur van de echte database met de lokale testdatabase.
//
//   npm run testdb:compare -- pad/naar/resultaat.csv
//
// Het bestand is het resultaat van sql/structuur.sql op de echte database. Dit
// script maakt zelf geen verbinding met de echte database.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import pg from 'pg'
import { dbUrl } from './stack.mjs'

// Export uit de SQL-editor (CSV of JSON, één rij), of de JSON zelf.
function parse(text) {
  const t = text.replace(/^\uFEFF/, '').trim()
  if (t.startsWith('[')) return JSON.parse(JSON.parse(t)[0].structuur)
  if (t.startsWith('{')) return JSON.parse(t)
  const cell = t.slice(t.indexOf('\n') + 1).trim()
  return JSON.parse(cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"') : cell)
}

const file = process.argv[2]
if (!file) {
  console.error('Gebruik: npm run testdb:compare -- pad/naar/resultaat.csv')
  process.exit(1)
}
const live = parse(readFileSync(resolve(process.env.INIT_CWD ?? '.', file), 'utf8'))

const client = new pg.Client({ connectionString: dbUrl })
await client.connect()
let local
try {
  const { rows } = await client.query(readFileSync(join(import.meta.dirname, 'sql/structuur.sql'), 'utf8'))
  local = JSON.parse(rows[0].structuur)
} finally {
  await client.end()
}

const onlyLive = Object.keys(live).filter((k) => !(k in local)).sort()
const onlyLocal = Object.keys(local).filter((k) => !(k in live)).sort()
const changed = Object.keys(live).filter((k) => k in local && live[k] !== local[k]).sort()

console.log(`Alleen op de echte database (${onlyLive.length})`)
for (const k of onlyLive) console.log(`  ${k}\n      ${live[k]}`)
console.log(`\nAlleen in de testdatabase (${onlyLocal.length})`)
for (const k of onlyLocal) console.log(`  ${k}\n      ${local[k]}`)
console.log(`\nVerschillend (${changed.length})`)
for (const k of changed) console.log(`  ${k}\n      echt: ${live[k]}\n      test: ${local[k]}`)

const total = onlyLive.length + onlyLocal.length + changed.length
console.log(`\n${Object.keys(live).length} onderdelen op de echte database, ${total} verschillen.`)
process.exitCode = total ? 1 : 0
