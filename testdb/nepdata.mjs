// Vult de lokale testdatabase met verzonnen mensen, klanten en boekingen.
// Alles is nep: zet hier nooit namen, adressen of nummerplaten van echte
// mensen of klanten in, want de repo is openbaar.
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createClient } from '@supabase/supabase-js'

export const PASSWORD = 'alleen-voor-de-testdatabase'

export const CLIENTS = {
  sporthouse: 'c0000000-0000-4000-8000-000000000001',
  fcVoorbeeld: 'c0000000-0000-4000-8000-000000000002',
  testcup: 'c0000000-0000-4000-8000-000000000003',
  atleet: 'c0000000-0000-4000-8000-000000000004',
  podcast: 'c0000000-0000-4000-8000-000000000005',
}

export const item = (n) => `e0000000-0000-4000-8000-00000000000${n}`
export const car = (n) => `80000000-0000-4000-8000-00000000000${n}`

// contact = de rij in Team en dus in de planning.
export const PEOPLE = {
  admin: {
    id: 'a0000000-0000-4000-8000-000000000001', contact: 'b0000000-0000-4000-8000-000000000001',
    email: 'admin@example.com', name: 'Anna Admin', job: 'Coördinator', access: { access_role: 'admin' },
  },
  medewerker: {
    id: 'a0000000-0000-4000-8000-000000000002', contact: 'b0000000-0000-4000-8000-000000000002',
    email: 'medewerker@example.com', name: 'Mo Medewerker', job: 'Videograaf', access: { access_role: 'medewerker' },
  },
  stagiair: {
    id: 'a0000000-0000-4000-8000-000000000003', contact: 'b0000000-0000-4000-8000-000000000003',
    email: 'stagiair@example.com', name: 'Stan Stagiair', job: 'Stagiair',
    access: { access_role: 'stagiair', clients: [CLIENTS.fcVoorbeeld] }, endsInDays: 90,
  },
  zonderPlanning: {
    id: 'a0000000-0000-4000-8000-000000000004', contact: 'b0000000-0000-4000-8000-000000000004',
    email: 'zonderplanning@example.com', name: 'Zoë Zonderplanning', job: 'Grafisch vormgever',
    access: { access_role: 'medewerker', overrides: { planning: 'geen' } },
  },
}

export function requireLocal(url) {
  const { hostname } = new URL(url)
  if (hostname !== '127.0.0.1') throw new Error(`Geweigerd: ${hostname} is niet deze computer.`)
  return url
}

// De rechten komen uit de code van de app zelf, zodat ze niet uit elkaar
// kunnen lopen. '@/…' is een afspraak van Next die Node niet kent.
async function appCode() {
  const src = join(import.meta.dirname, '../src')
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (!specifier.startsWith('@/')) return next(specifier, context)
      const file = join(src, `${specifier.slice(2)}.ts`)
      if (!existsSync(file)) throw new Error(`${specifier} niet gevonden (testdb/nepdata.mjs)`)
      return { url: pathToFileURL(file).href, format: 'module-typescript', shortCircuit: true }
    },
  })
  try {
    const load = (name) => import(`@/lib/${name}`)
    const { buildAppMetadata } = await load('access-roles')
    const { employmentPatchForAccount } = await load('employment')
    return { buildAppMetadata, employmentPatchForAccount }
  } finally {
    hooks.deregister()
  }
}

const BASIS = 'testdb_basis'

async function publicTables(db) {
  const { rows } = await db.query(`
    select c.relname as name,
           (select string_agg(quote_ident(a.attname), ', ' order by a.attnum) from pg_attribute a
             where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '') as columns
      from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition`)
  return rows
}

async function transaction(db, work) {
  await db.query('begin')
  try {
    await work()
    await db.query('commit')
  } catch (e) {
    await db.query('rollback')
    throw e
  }
}

// Onthoudt wat de migraties zelf in de tabellen zetten.
export async function saveBasis(db) {
  await transaction(db, async () => {
    await db.query(`drop schema if exists ${BASIS} cascade; create schema ${BASIS}`)
    for (const t of await publicTables(db)) {
      await db.query(`create table ${BASIS}."${t.name}" as select ${t.columns} from public."${t.name}"`)
    }
  })
}

async function restoreBasis(db) {
  const { rows } = await db.query(`select to_regnamespace('${BASIS}') is not null as ok`)
  if (!rows[0].ok) throw new Error('Deze testdatabase heeft nog geen basis. Voer eerst npm run testdb:reset uit.')
  const tables = await publicTables(db)
  await transaction(db, async () => {
    // Zonder triggers en verwijzingen, zodat de volgorde niet uitmaakt.
    await db.query(`set local session_replication_role = replica`)
    await db.query(`truncate ${tables.map((t) => `public."${t.name}"`).join(', ')} cascade`)
    for (const t of tables) {
      await db.query(`insert into public."${t.name}" (${t.columns}) overriding system value select ${t.columns} from ${BASIS}."${t.name}"`)
    }
  })
  await db.query('delete from auth.users')
}

// Datum in Brussel, `offset` dagen vanaf vandaag.
export function day(offset = 0) {
  const d = new Date(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' })}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

const insert = async (db, table, rows) => {
  for (const row of rows) {
    const keys = Object.keys(row)
    await db.query(
      `insert into public.${table} (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(row),
    )
  }
}

async function createPeople(db, api, app) {
  const { rows: roles } = await db.query('select * from public.access_roles order by sort_order')
  const contacts = []
  for (const p of Object.values(PEOPLE)) {
    const role = roles.find((r) => r.id === p.access.access_role)
    const expiresAt = p.endsInDays ? day(p.endsInDays) : null
    if (role.requires_end_date && !expiresAt) throw new Error(`${p.name} heeft een einddatum nodig.`)
    const appMetadata = app.buildAppMetadata({}, p.access, roles)
    if (expiresAt) appMetadata.expires_at = expiresAt
    const { error } = await api.auth.admin.createUser({
      id: p.id,
      email: p.email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: p.name },
      app_metadata: appMetadata,
    })
    if (error) throw new Error(`${p.email}: ${error.message}`)
    contacts.push({
      id: p.contact, client_id: CLIENTS.sporthouse, name: p.name, email: p.email, role: p.job,
      ...app.employmentPatchForAccount(null, { requiresEndDate: !!role.requires_end_date, expiresAt }),
    })
  }
  return contacts
}

async function fillTables(db, contacts) {
  const { admin, medewerker, stagiair, zonderPlanning } = PEOPLE

  await insert(db, 'clients', [
    // De app zoekt het eigen team onder deze naam (src/lib/team-client.ts).
    { id: CLIENTS.sporthouse, name: 'Sporthouse', category: 'intern', color: '#3A913F' },
    { id: CLIENTS.fcVoorbeeld, name: 'FC Voorbeeld', category: 'klant', color: '#1d4ed8' },
    { id: CLIENTS.testcup, name: 'Testcup', category: 'klant', color: '#d97706' },
    { id: CLIENTS.atleet, name: 'Tine Testatleet', category: 'atleet', color: '#e11d48' },
    { id: CLIENTS.podcast, name: 'De Nepcast', category: 'podcast', color: '#7c3aed' },
  ])
  // Club Lookup staat standaard bij niemand aan.
  await insert(db, 'client_tools', [{ client_id: CLIENTS.testcup, tool_id: 'club-lookup', enabled: true }])
  await insert(db, 'contacts', contacts)
  // Zonder rooster toont Planning niemand.
  await insert(db, 'planning_config', [{
    key: 'departments',
    value: JSON.stringify([
      { name: 'Team Test', employees: [admin.contact, medewerker.contact, stagiair.contact, zonderPlanning.contact] },
    ]),
  }])

  const { rows: presets } = await db.query('select name, color from public.planning_presets')
  const color = (name) => presets.find((p) => p.name === name).color
  const entries = []
  const plan = (person, offset, value, extra = {}) => {
    const [year, month, d] = day(offset).split('-').map(Number)
    entries.push({
      year, month, day: d, contact_id: person.contact, bg_color: color(value),
      // De app bewaart een status altijd in hoofdletters.
      value: value.toUpperCase(),
      updated_by: admin.email, ...extra,
    })
  }
  for (let i = -3; i <= 10; i++) {
    plan(medewerker, i, i % 2 ? 'FC Voorbeeld' : 'Testcup')
    if (i < 5) plan(stagiair, i, 'FC Voorbeeld')
  }
  plan(admin, 0, 'SHG', { value_pm: 'RECUP', bg_color_pm: color('Recup') })
  plan(admin, 1, 'Verlof')
  plan(zonderPlanning, 0, 'SHG', { note: 'Testnotitie' })
  await insert(db, 'planning_entries', entries)

  const cat = { camera: 'd0000000-0000-4000-8000-000000000001', geluid: 'd0000000-0000-4000-8000-000000000002' }
  const kit = 'f0000000-0000-4000-8000-000000000001'
  await insert(db, 'gear_categories', [
    { id: cat.camera, name: "Camera's", sort_order: 1 },
    { id: cat.geluid, name: 'Geluid', sort_order: 2 },
  ])
  await insert(db, 'gear_items', [
    { id: item(1), category_id: cat.camera, name: 'Testcamera 1', sort_order: 1 },
    { id: item(2), category_id: cat.camera, name: 'Testcamera 2', sort_order: 2 },
    { id: item(3), category_id: cat.camera, name: 'Testlens 50mm', sort_order: 3 },
    { id: item(4), category_id: cat.camera, name: 'Teststatief', sort_order: 4, status: 'defect', status_note: 'Poot los' },
    { id: item(5), category_id: cat.geluid, name: 'Testmicro 1', sort_order: 1 },
    { id: item(6), category_id: cat.geluid, name: 'Testmicro 2', sort_order: 2 },
  ])
  await insert(db, 'gear_kits', [{ id: kit, category_id: cat.camera, name: 'Testkit A' }])
  await insert(db, 'gear_kit_members', [
    { kit_id: kit, item_id: item(2), sort_order: 1, added_by: admin.id, added_by_name: admin.name },
    { kit_id: kit, item_id: item(3), sort_order: 2, added_by: admin.id, added_by_name: admin.name },
  ])
  const booking = (n) => `90000000-0000-4000-8000-00000000000${n}`
  const by = (p) => ({ booked_for_user_id: p.id, person_name: p.name, created_by: p.id, created_by_name: p.name })
  await insert(db, 'gear_bookings', [
    { id: booking(1), start_date: day(0), end_date: day(1), client_id: CLIENTS.fcVoorbeeld, ...by(medewerker) },
    { id: booking(2), start_date: day(3), end_date: day(4), client_id: CLIENTS.testcup, ...by(admin) },
    { id: booking(3), start_date: day(2), end_date: day(2), start_time: '09:00', end_time: '12:00', ...by(stagiair) },
  ])
  await insert(db, 'gear_booking_items', [
    { booking_id: booking(1), item_id: item(1) },
    { booking_id: booking(1), item_id: item(5) },
    { booking_id: booking(2), item_id: item(2), via_kit_id: kit, via_kit_name: 'Testkit A' },
    { booking_id: booking(2), item_id: item(3), via_kit_id: kit, via_kit_name: 'Testkit A' },
    { booking_id: booking(3), item_id: item(6) },
  ])

  await insert(db, 'reel_inspiration', [
    { user_id: medewerker.id, url: 'https://www.instagram.com/reel/nep/', caption: 'Testreel', author: 'nepaccount', status: 'done' },
  ])

  await insert(db, 'pool_cars', [
    { id: car(1), name: 'Testwagen 1', license_plate: 'TEST-001', make_model: 'Voorbeeld Combi', current_km: 12080 },
    { id: car(2), name: 'Testwagen 2', license_plate: 'TEST-002', make_model: 'Voorbeeld Bus', current_km: 45000 },
    { id: car(3), name: 'Testwagen 3', license_plate: 'TEST-003', manual_block: true, manual_block_note: 'In de garage' },
  ])
  const { rows: [t] } = await db.query(
    `select ($1::date + time '09:00') at time zone 'Europe/Brussels' as gisteren_start,
            ($1::date + time '17:00') at time zone 'Europe/Brussels' as gisteren_einde,
            ($2::date + time '09:00') at time zone 'Europe/Brussels' as morgen_start,
            ($2::date + time '17:00') at time zone 'Europe/Brussels' as morgen_einde`,
    [day(-1), day(1)],
  )
  const driver = (p) => ({ user_id: p.id, person_name: p.name, created_by: p.id, created_by_name: p.name })
  await insert(db, 'pool_car_reservations', [
    {
      car_id: car(1), start_at: t.gisteren_start, end_at: t.gisteren_einde, ...driver(medewerker),
      departed_at: t.gisteren_start, departure_km: 12000, arrived_at: t.gisteren_einde, arrival_km: 12080,
    },
    {
      car_id: car(1), start_at: t.morgen_start, end_at: t.morgen_einde, ...driver(medewerker),
      client_id: CLIENTS.fcVoorbeeld, client_name: 'FC Voorbeeld',
    },
    { car_id: car(2), start_at: t.morgen_start, end_at: t.morgen_einde, ...driver(stagiair) },
  ])
}

export async function seed(db, { apiUrl, serviceKey }) {
  const app = await appCode()
  const api = createClient(requireLocal(apiUrl), serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  await restoreBasis(db)
  const contacts = await createPeople(db, api, app)
  await transaction(db, () => fillTables(db, contacts))
}
