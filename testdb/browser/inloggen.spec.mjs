import { createClient } from '@supabase/supabase-js'
import { CLIENTS } from '../nepdata.mjs'
import { expect, PEOPLE, signInOn, test } from './account.mjs'

const NAMES = {
  [CLIENTS.sporthouse]: 'Sporthouse', [CLIENTS.fcVoorbeeld]: 'FC Voorbeeld', [CLIENTS.testcup]: 'Testcup',
  [CLIENTS.atleet]: 'Tine Testatleet', [CLIENTS.podcast]: 'De Nepcast',
}
const ALL = Object.keys(NAMES)
const BASIC = ['/dashboard', '/materiaal', '/poolwagens', '/team', '/preassist', '/mijn-gedacht']
const STAFF = [...BASIC, '/freelancers', '/passwords']

// Precies deze onderdelen en klanten staan in de zijbalk, niet meer en niet minder.
const SEES = {
  admin:          { parts: [...STAFF, '/planning', '/admin'], clients: ALL },
  medewerker:     { parts: [...STAFF, '/planning'], clients: ALL },
  stagiair:       { parts: [...BASIC, '/planning'], clients: [CLIENTS.fcVoorbeeld] },
  zonderPlanning: { parts: STAFF, clients: ALL },
}
// Wie een adres zelf intikt waar hij niet mag, belandt op `lands`, of krijgt
// "Pagina niet gevonden" als er null staat.
const CLOSED = {
  medewerker:     [['/admin', '/dashboard'], ['/poolwagens/beheer', '/poolwagens'], ['/materiaal/beheer', '/materiaal']],
  stagiair:       [['/admin', '/dashboard'], [`/clients/${CLIENTS.testcup}`, null], ['/passwords', '/dashboard']],
  zonderPlanning: [['/planning', '/dashboard'], ['/admin', '/dashboard']],
}

const pathOf = (page) => new URL(page.url()).pathname

test.describe('zonder account', () => {
  for (const path of ['/dashboard', '/planning', '/materiaal', '/poolwagens', '/admin']) {
    test(`${path} gaat naar de loginpagina`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('button', { name: 'Inloggen met Google' })).toBeVisible()
      expect(new URL(page.url()).searchParams.get('next')).toBe(path)
    })
  }

  test('de API geeft niets terug', async ({ request }) => {
    for (const path of ['/api/materiaal/catalog', '/api/planning/config', '/api/admin/users']) {
      expect((await request.get(path)).status(), path).toBe(401)
    }
  })
})

test('inloggen met een code werkt, en een foute code niet', async ({ page }) => {
  // De mail zelf valt buiten de testdatabase: de code komt rechtstreeks uit
  // de lokale login.
  await page.route('**/auth/v1/otp*', (route) => route.fulfill({ json: {} }))
  await page.goto('/login')
  await page.getByRole('button', { name: /Log in met een code/ }).click()
  await page.getByLabel('Je e-mailadres').fill(PEOPLE.stagiair.email)
  await page.getByRole('button', { name: 'Code aanvragen' }).click()

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: PEOPLE.stagiair.email })
  expect(error).toBeNull()
  const code = data.properties.email_otp

  const field = page.getByLabel('Code', { exact: true })
  await field.fill(code === '000000' ? '111111' : '000000')
  await page.getByRole('button', { name: 'Inloggen', exact: true }).click()
  await expect(page.getByText('Deze code klopt niet of is verlopen.')).toBeVisible()

  await field.fill(code)
  await page.getByRole('button', { name: 'Inloggen', exact: true }).click()
  await page.waitForURL('/dashboard')
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
})

test.describe('sessie elders beëindigd', () => {
  test.use({ account: 'medewerker' })

  // Het token in de browser blijft dan nog even geldig. Vroeger stuurden
  // /dashboard en /login je daardoor eindeloos heen en weer.
  test('dan kom je op de loginpagina en blijf je daar', async ({ page, db }) => {
    expect((await db.auth.signOut({ scope: 'local' })).error).toBeNull()
    await page.goto('/dashboard')
    await expect(page.getByRole('button', { name: 'Inloggen met Google' })).toBeVisible()
    await page.waitForTimeout(1500)
    expect(pathOf(page)).toBe('/login')
    await expect(page.getByRole('button', { name: 'Inloggen met Google' })).toBeVisible()
  })

  test('uitloggen op één toestel laat een ander toestel ingelogd', async ({ page, browser, baseURL }) => {
    const other = await browser.newContext({ baseURL })
    try {
      const db = await signInOn(other, PEOPLE.medewerker)
      await page.goto('/dashboard')
      await page.getByRole('button', { name: 'Uitloggen' }).click()
      await page.waitForURL('**/login')
      expect((await db.auth.getUser()).error, 'de andere sessie moet nog bestaan').toBeNull()
      const otherPage = await other.newPage()
      await otherPage.goto('/dashboard')
      await expect(otherPage.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    } finally {
      await other.close()
    }
  })
})

for (const [account, sees] of Object.entries(SEES)) {
  test.describe(account, () => {
    test.use({ account })

    test('ziet precies de eigen onderdelen en klanten, ook tijdens het laden', async ({ page }) => {
      await page.addInitScript(() => {
        window.everInSidebar = new Set()
        new MutationObserver(() => {
          for (const a of document.querySelectorAll('nav a[href^="/"]')) window.everInSidebar.add(a.getAttribute('href'))
        }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] })
      })
      await page.goto('/dashboard')
      const nav = page.getByRole('navigation')
      const expected = [...sees.parts, ...sees.clients.map((c) => `/clients/${c}`)].sort()
      await expect.poll(async () => {
        const links = await nav.getByRole('link').evaluateAll((all) => all.map((a) => a.getAttribute('href')))
        return links.filter((href) => href.startsWith('/')).sort()
      }).toEqual(expected)
      // Ook tijdens het laden mag er nooit iets anders gestaan hebben.
      expect(await page.evaluate(() => [...window.everInSidebar].sort()), 'ooit in de zijbalk').toEqual(expected)
    })

    for (const [path, lands] of CLOSED[account] ?? []) {
      test(`komt niet op ${path}`, async ({ page }) => {
        await page.goto(path)
        if (lands) await expect.poll(() => pathOf(page)).toBe(lands)
        else await expect(page.getByRole('heading', { name: 'Pagina niet gevonden' })).toBeVisible()
      })
    }

    test(account === 'admin' ? 'krijgt de gebruikerslijst' : 'krijgt de gebruikerslijst niet', async ({ context }) => {
      const response = await context.request.get('/api/admin/users')
      expect(response.ok()).toBe(account === 'admin')
      if (account !== 'admin') expect(response.status()).toBe(403)
    })
  })
}

test.describe('stagiair, rechtstreeks in de database', () => {
  test.use({ account: 'stagiair' })
  test('ziet alleen de gekozen klant @regel-klanten', async ({ db }) => {
    const { data, error } = await db.from('clients').select('id')
    expect(error).toBeNull()
    expect(data.map((c) => c.id), 'de toegangsregel mag maar één klant tonen').toEqual([CLIENTS.fcVoorbeeld])
  })
})
