// Start, bouwt en stopt de lokale testdatabase van deze map (zie README.md).
//
//   npm run testdb:reset   database leegmaken en volledig opnieuw bouwen
//   npm run testdb:seed    alleen de nepdata terugzetten
//   npm run testdb:stop    stoppen en alles wissen
//
// Raakt nooit de echte database: het adres is altijd 127.0.0.1 en de sleutels
// uit .env.local worden niet gelezen.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import pg from 'pg'
import { requireLocal, saveBasis, seed } from './nepdata.mjs'

const here = realpathSync(import.meta.dirname)
const root = join(here, '..')
const hash = createHash('sha256').update(root).digest()

// Elke worktree krijgt een eigen blok van 10 poorten, onder de poorten die
// macOS zelf uitdeelt.
const base = 20000 + (hash.readUInt32BE(0) % 2000) * 10
const projectId = `sporthouse-test-${hash.toString('hex').slice(0, 8)}`
const network = `${projectId}-localhost`

export const apiUrl = `http://127.0.0.1:${base + 1}`
export const appPort = base + 3
export const dbUrl = `postgresql://postgres:postgres@127.0.0.1:${base + 2}/postgres`

// Eenmalige kopieën van live gegevens, die op een lege database weigeren. Wat ze
// verder nog aan de structuur doen, staat in het vervangende bestand.
const DATA_COPIES = new Map([
  ['0073_gear_copy_legacy_catalog.sql', null],
  ['0075_gear_convert_kits.sql', 'sql/vervangt-0075.sql'],
  ['0076_gear_merge_video.sql', null],
])

// 0028 legt de tabellen vast waar 0001 e.v. op verder bouwen, dus die gaat
// eerst.
const BASELINE = '0028_baseline_undocumented_tables.sql'

// Wat op de echte database buiten de migraties om gebeurde, en na welke migratie.
const EXTRA_AFTER = new Map([
  ['0063_drive_storingen.sql', 'sql/postlude.sql'],
  ['0100_freelancers_opruimen.sql', 'sql/na-0100.sql'],
])

export function buildOrder() {
  const dir = join(root, 'supabase/migrations')
  const all = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  for (const f of [BASELINE, ...EXTRA_AFTER.keys(), ...DATA_COPIES.keys()]) {
    if (!all.includes(f)) throw new Error(`Migratie ${f} ontbreekt; pas testdb/stack.mjs aan.`)
  }
  const files = [join(here, 'sql/prelude.sql'), join(root, 'supabase/schema.sql'), join(dir, BASELINE)]
  for (const f of all) {
    if (DATA_COPIES.has(f)) {
      const replacement = DATA_COPIES.get(f)
      if (replacement) files.push(join(here, replacement))
    } else if (f !== BASELINE) {
      files.push(join(dir, f))
    }
    if (EXTRA_AFTER.has(f)) files.push(join(here, EXTRA_AFTER.get(f)))
  }
  return files
}

const env = {
  ...process.env,
  TESTDB_PROJECT_ID: projectId,
  TESTDB_SHADOW_PORT: String(base),
  TESTDB_API_PORT: String(base + 1),
  TESTDB_DB_PORT: String(base + 2),
  SUPABASE_TELEMETRY_DISABLED: '1',
  DO_NOT_TRACK: '1',
}

const run = (command, args) => execFileSync(command, args, { cwd: here, env, stdio: 'inherit' })
const output = (command, args) =>
  execFileSync(command, args, { cwd: here, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const supabase = (...args) =>
  run(join(here, 'node_modules/.bin/supabase'), [...args, '--workdir', here, '--network-id', network])

export const isRunning = () => output('docker', ['ps', '-q', '--filter', `name=_${projectId}$`]) !== ''

const portInUse = (port) => new Promise((resolve) => {
  const socket = createConnection({ port, host: '127.0.0.1' })
  socket.once('connect', () => { socket.destroy(); resolve(true) })
  socket.once('error', () => resolve(false))
})

function stop() {
  supabase('stop', '--no-backup')
  if (output('docker', ['network', 'ls', '-q', '--filter', `name=^${network}$`])) {
    run('docker', ['network', 'rm', network])
  }
}

async function start() {
  for (const port of [base, base + 1, base + 2]) {
    if (await portInUse(port)) throw new Error(`Poort ${port} is al in gebruik door een ander programma.`)
  }
  // Via dit netwerk is de database alleen vanaf deze computer bereikbaar.
  if (!output('docker', ['network', 'ls', '-q', '--filter', `name=^${network}$`])) {
    run('docker', [
      'network', 'create',
      '--opt', 'com.docker.network.bridge.host_binding_ipv4=127.0.0.1',
      '--label', `com.supabase.cli.project=${projectId}`,
      network,
    ])
  }
  supabase('start', '--exclude',
    'realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor')
}

// De sleutels van de lokale testdatabase, niet die uit .env.local.
export function apiKeys() {
  const status = JSON.parse(output(join(here, 'node_modules/.bin/supabase'),
    ['status', '-o', 'json', '--workdir', here, '--network-id', network]))
  return { anonKey: status.ANON_KEY, serviceKey: status.SERVICE_ROLE_KEY }
}

export async function withDb(work) {
  const client = new pg.Client({ connectionString: requireLocal(dbUrl) })
  await client.connect()
  try {
    await work(client)
  } finally {
    await client.end()
  }
}

export const refill = () => withDb((client) => seed(client, { apiUrl, serviceKey: apiKeys().serviceKey }))

async function fill() {
  await refill()
  console.log('Nepdata klaar. De testaccounts staan in testdb/README.md.')
}

// Elk bestand gaat in één keer naar de database, zoals in de SQL-editor.
async function build() {
  const files = buildOrder()
  await withDb(async (client) => {
    for (const file of files) {
      const sql = readFileSync(file, 'utf8')
      try {
        await client.query(sql)
      } catch (e) {
        const line = e.position ? `:${sql.slice(0, Number(e.position)).split('\n').length}` : ''
        throw new Error(`${file.slice(root.length + 1)}${line}: ${e.message}`)
      }
    }
    await client.query(`notify pgrst, 'reload schema'`)
    await client.query(readFileSync(join(here, 'sql/nepdata-basis.sql'), 'utf8'))
    await saveBasis(client)
  })
  console.log(`\nTestdatabase klaar: ${files.length} bestanden uitgevoerd, ${DATA_COPIES.size} kopieën van live gegevens overgeslagen.`)
  console.log(`  API       ${apiUrl}\n  Database  ${dbUrl}`)
}

// Alleen bij rechtstreeks uitvoeren: andere scripts importeren dit bestand.
const command = process.argv[2]
if (import.meta.main === false) {
  // niets te doen
} else if (command === 'reset') {
  if (isRunning()) stop()
  await start()
  await build()
  await fill()
} else if (command === 'seed') {
  if (!isRunning()) throw new Error('De testdatabase draait niet. Voer eerst npm run testdb:reset uit.')
  await fill()
} else if (command === 'stop') {
  stop()
} else {
  console.error('Gebruik: npm run testdb:reset, testdb:seed of testdb:stop')
  process.exitCode = 1
}
