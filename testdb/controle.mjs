// Logt met elk testaccount in, zoals de browser dat doet, en controleert wat de
// database laat zien en weigert. Verandert niets: elke schrijfpoging hier hoort
// te mislukken.
import { createClient } from '@supabase/supabase-js'
import { CLIENTS, PASSWORD, PEOPLE, day, requireLocal } from './nepdata.mjs'
import { apiKeys, apiUrl } from './stack.mjs'

const all = Object.keys(CLIENTS).length
const EXPECTED = {
  admin:          { clients: all, planning: true,  gear: true, cars: true },
  medewerker:     { clients: all, planning: true,  gear: true, cars: true },
  stagiair:       { clients: 1,   planning: true,  gear: true, cars: true },
  zonderPlanning: { clients: all, planning: false, gear: true, cars: true },
}

const { anonKey } = apiKeys()
const connect = () => createClient(requireLocal(apiUrl), anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
let failed = 0
const check = (label, ok, detail = '') => {
  if (!ok) failed++
  console.log(`  ${ok ? 'ok  ' : 'FOUT'} ${label}${ok ? '' : ` ${detail}`}`)
}

async function rows(db, table, columns = '*') {
  const { data, error } = await db.from(table).select(columns)
  if (error) throw new Error(`${table}: ${error.message}`)
  return data
}

// 42501 = geweigerd door de toegangsregels. Een andere fout telt niet.
async function refused(db, table, row) {
  const { error } = await db.from(table).insert(row)
  return { ok: error?.code === '42501', detail: error ? `${error.code} ${error.message}` : 'toegelaten' }
}

for (const [key, person] of Object.entries(PEOPLE)) {
  console.log(`\n${person.name} (${person.email})`)
  const want = EXPECTED[key]
  const db = connect()
  const { data, error } = await db.auth.signInWithPassword({ email: person.email, password: PASSWORD })
  check('kan inloggen', !error && data.user?.id === person.id, error?.message)
  if (error) continue

  const clients = await rows(db, 'clients', 'id')
  check(`ziet ${want.clients} klant(en)`, clients.length === want.clients, `ziet er ${clients.length}`)
  if (key === 'stagiair') check('en dat is de gekozen klant', clients[0]?.id === CLIENTS.fcVoorbeeld)
  for (const [part, table] of [['planning', 'planning_entries'], ['gear', 'gear_bookings'], ['cars', 'pool_car_reservations']]) {
    const seen = await rows(db, table, 'id')
    check(`${want[part] ? 'ziet' : 'ziet geen'} ${table}`, (seen.length > 0) === want[part], `${seen.length} rijen`)
  }

  if (!want.planning) {
    const [year, month, d] = day(30).split('-').map(Number)
    const r = await refused(db, 'planning_entries', { year, month, day: d, contact_id: person.contact, value: 'SHG' })
    check('mag niet in de planning schrijven', r.ok, r.detail)
  }
  if (key !== 'admin') {
    const r = await refused(db, 'pool_cars', { name: 'Mag niet', license_plate: 'TEST-999' })
    check('mag geen poolwagen toevoegen', r.ok, r.detail)
  }
}

console.log('\nZonder account')
const { error } = await connect().auth.signInWithPassword({ email: PEOPLE.admin.email, password: 'verkeerd' })
check('fout wachtwoord wordt geweigerd', error?.code === 'invalid_credentials', error?.message)
const { data: anonymous } = await connect().from('clients').select('id')
check('ziet geen klanten', !anonymous?.length)

console.log(failed ? `\n${failed} controle(s) mislukt.` : '\nAlles klopt.')
process.exitCode = failed ? 1 : 0
