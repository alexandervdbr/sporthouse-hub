import { CLIENTS } from '../nepdata.mjs'
import { expect, test } from './account.mjs'

// Elke klik moet meteen iets tonen, ook als de server traag antwoordt. Daarom
// houden deze tests het antwoord tegen tot er gekeken is.

// Houdt de volgende paginawissel tegen. Het vooraf laden van links loopt door.
async function holdNavigation(page) {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  await page.route((url) => url.searchParams.has('_rsc'), async (route) => {
    const headers = route.request().headers()
    if (!headers['next-router-prefetch'] && !headers['next-router-segment-prefetch']) await gate
    await route.continue().catch(() => {})
  })
  return release
}

const spinner = (within) => within.getByLabel('Laden', { exact: true })

test.describe('medewerker', () => {
  test.use({ account: 'medewerker' })

  // [waar, startpagina, de link, waar je uitkomt]
  const LINKS = [
    ['een onderdeel in de zijbalk', '/dashboard', (page) => page.locator('nav a[href="/team"]'), '/team'],
    ['een klant in de zijbalk', '/dashboard', (page) => page.locator(`nav a[href="/clients/${CLIENTS.testcup}"]`), `/clients/${CLIENTS.testcup}`],
    ['een klanttegel op het dashboard', '/dashboard', (page) => page.locator(`main a[href="/clients/${CLIENTS.testcup}"]`).first(), `/clients/${CLIENTS.testcup}`],
    ['een tooltegel van een klant', `/clients/${CLIENTS.testcup}`, (page) => page.locator('main a[data-tour="tool-files"]'), `/clients/${CLIENTS.testcup}/files`],
    ['de klantnaam bovenaan', `/clients/${CLIENTS.testcup}/files`, (page) => page.locator(`main a[href="/clients/${CLIENTS.testcup}"]`), `/clients/${CLIENTS.testcup}`],
    ['een tab van Poolwagens', '/poolwagens', (page) => page.locator('main nav a[href="/poolwagens/historiek"]'), '/poolwagens/historiek'],
  ]
  for (const [where, from, find, to] of LINKS) {
    test(`${where} toont meteen dat hij laadt`, async ({ page }) => {
      await page.goto(from)
      const link = find(page)
      await expect(link).toBeVisible()
      await expect(spinner(link)).toHaveCount(0)
      const release = await holdNavigation(page)
      await link.click()
      await expect(spinner(link)).toBeVisible({ timeout: 2_000 })
      release()
      await page.waitForURL(to)
      await expect(spinner(page.locator('a'))).toHaveCount(0)
    })
  }

  test('een zoekresultaat toont dat het laadt, en het venster sluit pas op de nieuwe pagina', async ({ page }) => {
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'Zoeken' }).click()
    const field = page.getByPlaceholder('Zoek klanten, bestanden, documenten…')
    await field.fill('Testcup')
    const result = page.getByRole('listitem').getByRole('button', { name: /Testcup/ }).first()
    await expect(result).toBeVisible()
    const release = await holdNavigation(page)
    await result.click()
    await expect(spinner(result)).toBeVisible({ timeout: 2_000 })
    release()
    await page.waitForURL(`/clients/${CLIENTS.testcup}`)
    await expect(field).toBeHidden()
  })

  // Het antwoord op uitloggen is hier nagebootst: echt uitloggen sluit alle
  // sessies van dit account, ook die van tests die tegelijk lopen.
  test('uitloggen toont meteen dat het bezig is, en een tweede klik doet niets', async ({ page }) => {
    let release, requests = 0
    const gate = new Promise((resolve) => { release = resolve })
    await page.route('**/auth/v1/logout*', async (route) => {
      requests++
      await gate
      await route.fulfill({ status: 204 })
    })
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'Uitloggen' }).click()
    const busy = page.getByRole('button', { name: 'Uitloggen…' })
    await expect(busy).toBeDisabled({ timeout: 2_000 })
    await busy.click({ force: true })
    release()
    await page.waitForURL('/login')
    expect(requests).toBe(1)
  })

  test('mislukt uitloggen, dan krijg je dat te zien en kan je opnieuw proberen', async ({ page }) => {
    await page.route('**/auth/v1/logout*', (route) => route.fulfill({ status: 500, json: { message: 'nagebootste fout' } }))
    const messages = []
    page.on('dialog', async (dialog) => { messages.push(dialog.message()); await dialog.accept() })
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'Uitloggen' }).click()
    await expect.poll(() => messages).toEqual(['Uitloggen mislukt. Controleer je verbinding en probeer opnieuw.'])
    await expect(page.getByRole('button', { name: 'Uitloggen', exact: true })).toBeEnabled()
    expect(new URL(page.url()).pathname).toBe('/dashboard')
  })
})
