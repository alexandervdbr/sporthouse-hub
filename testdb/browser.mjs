// Klikt met een testbrowser door de app, op de lokale testdatabase (README.md).
//
//   npm run testdb:browser         nepdata terugzetten, app bouwen, alle tests
//   npm run testdb:browser:kapot   bewijst dat de tests een kapotte regel zien
//
// Next leest .env.local uit zichzelf. Daarom krijgt de app hier een lege
// omgeving, met elke sleutel uit de .env-bestanden op leeg: zo kan ze de echte
// database, Drive, Asana, mail en meldingen niet bereiken.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { requireLocal } from './nepdata.mjs'
import { apiKeys, apiUrl, appPort, isRunning, refill, withDb } from './stack.mjs'

const here = import.meta.dirname
const root = join(here, '..')
const appUrl = `http://127.0.0.1:${appPort}`
const resultFile = join(here, 'browser/resultaat/resultaat.json')
const nextRequire = createRequire(createRequire(join(root, 'package.json')).resolve('next'))
const nextEnv = nextRequire('@next/env')

function appEnv() {
  const { anonKey, serviceKey } = apiKeys()
  const before = { ...process.env }
  const { loadedEnvFiles } = nextEnv.loadEnvConfig(root, false, { info() {}, error() {} })
  process.env = before

  const env = {}
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'LANG', 'USER', 'SHELL']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  // Een lege waarde wint van .env.local; een ontbrekende niet.
  for (const file of loadedEnvFiles) {
    for (const key of Object.keys(file.env)) env[key] = ''
  }
  return {
    ...env,
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: requireLocal(apiUrl),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    NEXT_PUBLIC_SITE_URL: requireLocal(appUrl),
  }
}

// Leest de omgeving terug zoals Next dat doet, in een apart proces.
async function assertSafe(env) {
  const script = `
    const { combinedEnv } = require(${JSON.stringify(nextRequire.resolve('@next/env'))})
      .loadEnvConfig(${JSON.stringify(root)}, false, { info() {}, error() {} })
    process.stdout.write(JSON.stringify(combinedEnv))`
  const seen = JSON.parse(await run(process.execPath, ['-e', script], { env, capture: true }))
  // macOS voegt zelf __CF_USER_TEXT_ENCODING toe; Next zet __NEXT_PROCESSED_ENV.
  const wrong = Object.keys(seen).filter((k) => !k.startsWith('__') && seen[k] !== (env[k] ?? ''))
  if (wrong.length) throw new Error(`Geweigerd: de app zou deze sleutels van buiten krijgen: ${wrong.join(', ')}`)
}

const children = new Set()
function start(command, args, { env, capture = false, quiet = false }) {
  const child = spawn(command, args, {
    cwd: root, env, stdio: ['ignore', capture || quiet ? 'pipe' : 'inherit', quiet ? 'pipe' : 'inherit'],
  })
  children.add(child)
  child.once('exit', () => children.delete(child))
  return child
}

const run = (command, args, options) => new Promise((resolve, reject) => {
  const child = start(command, args, options)
  let out = ''
  child.stdout?.on('data', (chunk) => { out += chunk })
  child.once('error', reject)
  child.once('close', (code) => {
    if (code === 0 || options.mayFail) resolve(options.mayFail ? code : out)
    else reject(new Error(`${args[0]} stopte met code ${code}.`))
  })
})

const nextBin = join(root, 'node_modules/next/dist/bin/next')

// Toont de uitvoer van de build alleen als die mislukt.
async function build(env) {
  // Finder zet soms een .DS_Store in de vorige build, en dan krijgt Next die
  // map niet leeg (ENOTEMPTY). Alleen de cache blijft staan, voor de snelheid.
  const old = join(root, '.next')
  for (const name of existsSync(old) ? readdirSync(old) : []) {
    if (name !== 'cache') rmSync(join(old, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
  const child = start(process.execPath, [nextBin, 'build'], { env, quiet: true })
  let out = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { out += chunk })
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  if (code !== 0) throw new Error(`${out}\nDe app bouwen is mislukt.`)
}

async function startApp(env) {
  if (await fetch(appUrl).then(() => true, () => false)) throw new Error(`Poort ${appPort} is al in gebruik.`)
  const app = start(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(appPort)], { env })
  for (let i = 0; i < 120; i++) {
    if (app.exitCode !== null) throw new Error('De app stopte meteen na het starten.')
    if (await fetch(`${appUrl}/login`).then((r) => r.ok, () => false)) return
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('De app startte niet binnen 30 seconden.')
}

const playwright = (args, env, options = {}) => run(
  process.execPath,
  [join(here, 'node_modules/@playwright/test/cli.js'), 'test', '--config', join(here, 'browser/playwright.config.mjs'), ...args],
  { ...options, mayFail: true, env: { ...env, TESTDB_APP_URL: appUrl } },
)

// Een extra regel die iedereen toelaat, bovenop de echte. Wat de echte regel
// weigert, komt er dan toch door. Weghalen herstelt de database volledig.
const BROKEN = 'testdb_kapotte_regel'
const RULES = [
  { table: 'planning_entries', tag: '@regel-planning' },
  { table: 'pool_cars', tag: '@regel-poolwagens' },
  { table: 'clients', tag: '@regel-klanten' },
]
const repair = () => withDb(async (db) => {
  for (const { table } of RULES) await db.query(`drop policy if exists ${BROKEN} on public.${table}`)
})

function results() {
  const found = []
  const walk = (suite) => {
    for (const s of suite.suites ?? []) walk(s)
    for (const spec of suite.specs ?? []) {
      found.push({ title: spec.title, ok: spec.ok, errors: spec.tests.flatMap((t) => t.results.flatMap((r) => r.errors.map((e) => e.message))) })
    }
  }
  walk(JSON.parse(readFileSync(resultFile, 'utf8')))
  return found
}

async function prove(env) {
  const tagged = async (tag) => {
    rmSync(resultFile, { force: true })
    await playwright(['--grep', `${tag}\\b`, '--reporter', 'json'], { ...env, PLAYWRIGHT_JSON_OUTPUT_NAME: resultFile }, { capture: true })
    const found = results()
    if (found.length !== 1) throw new Error(`${tag} hoort bij precies 1 test, gevonden: ${found.length}.`)
    return found[0]
  }
  let bad = 0
  const report = (ok, text) => { if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FOUT'} ${text}`) }
  for (const { table, tag } of RULES) {
    console.log(`\n${table}`)
    const before = await tagged(tag)
    report(before.ok, `"${before.title}" slaagt met de echte regels`)
    await withDb((db) => db.query(`create policy ${BROKEN} on public.${table} for all to authenticated using (true) with check (true)`))
    try {
      const broken = await tagged(tag)
      // Moet falen op de regel zelf, niet omdat er iets anders misliep.
      report(!broken.ok && broken.errors.some((e) => e.includes('toegangsregel')), 'en faalt met een kapotte regel')
    } finally {
      await repair()
    }
    await refill()
    report((await tagged(tag)).ok, 'en slaagt weer na het herstel')
  }
  return bad ? 1 : 0
}

async function main() {
  const [mode, ...extra] = process.argv.slice(2)
  if (!isRunning()) throw new Error('De testdatabase draait niet. Voer eerst npm run testdb:reset uit.')
  const env = appEnv()
  await assertSafe(env)
  mkdirSync(join(here, 'browser/resultaat'), { recursive: true })
  await repair()
  console.log('App bouwen en nepdata terugzetten…')
  await Promise.all([refill(), build(env)])
  await startApp(env)
  return mode === 'kapot' ? prove(env) : playwright([mode, ...extra].filter(Boolean), env)
}

const stopAll = () => { for (const child of children) child.kill('SIGTERM') }
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopAll(); process.exit(130) })
try {
  process.exitCode = await main()
} catch (e) {
  console.error(`\n${e.message}`)
  process.exitCode = 1
} finally {
  stopAll()
}
