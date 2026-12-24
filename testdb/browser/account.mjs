// Laat een test inloggen als een van de testaccounts.
import { test as base, expect } from '@playwright/test'
import { createServerClient } from '@supabase/ssr'
import { PASSWORD, PEOPLE, requireLocal } from '../nepdata.mjs'

const url = requireLocal(process.env.NEXT_PUBLIC_SUPABASE_URL)
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

// De app zelf heeft geen login met wachtwoord. Deze sessie komt in dezelfde
// cookies terecht als na een login met Google.
async function signIn(person) {
  const jar = new Map()
  const db = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (all) => { for (const c of all) jar.set(c.name, c.value) },
    },
  })
  const { error } = await db.auth.signInWithPassword({ email: person.email, password: PASSWORD })
  if (error) throw new Error(`${person.email}: ${error.message}`)
  return { db, cookies: [...jar].map(([name, value]) => ({ name, value, domain: '127.0.0.1', path: '/', sameSite: 'Lax' })) }
}

// Een tweede toestel: een eigen sessie in een andere browsercontext.
export async function signInOn(context, person) {
  const { db, cookies } = await signIn(person)
  await context.addCookies(cookies)
  return db
}

export const test = base.extend({
  // Zet met test.use({ account: 'stagiair' }). Zonder: niet ingelogd.
  account: [null, { option: true }],
  session: async ({ account }, provide) => {
    await provide(account ? await signIn(PEOPLE[account]) : null)
  },
  // De database met de rechten van het account, buiten de schermen om.
  db: async ({ session }, provide) => { await provide(session.db) },
  context: async ({ context, session }, provide) => {
    if (session) await context.addCookies(session.cookies)
    await provide(context)
  },
})

// 42501 = geweigerd door de toegangsregels. Een andere fout telt niet.
export function expectRefused({ error }) {
  expect(error?.code ?? 'toegelaten', 'de toegangsregel moet dit weigeren').toBe('42501')
}

export { expect, PEOPLE }
