import { CLIENTS } from '../nepdata.mjs'
import { expect, PEOPLE, test } from './account.mjs'

// Acties die iets bewaren, verwijderen of kopiëren: je ziet meteen dat ze
// bezig zijn, een tweede klik doet niets, en een fout geeft een melding.
// De antwoorden van de server zijn hier nagebootst.

// Beantwoordt lezen met `rows` en houdt al het andere tegen tot `release`.
// `answer` is het antwoord daarop; `requests` telt hoe vaak het gevraagd is.
async function hold(page, url, { rows, method, answer }) {
  const held = { requests: 0 }
  const gate = new Promise((resolve) => { held.release = resolve })
  await page.route(url, async (route) => {
    const asked = route.request().method()
    if (asked === 'GET' && rows) return route.fulfill({ json: rows })
    if (asked !== method) return route.fallback()
    held.requests++
    await gate
    await route.fulfill(answer)
  })
  return held
}

// Vangt alert() en confirm() op en klikt op OK.
function dialogs(page) {
  const messages = []
  page.on('dialog', async (dialog) => { messages.push(dialog.message()); await dialog.accept() })
  return messages
}

// Vervangt het klembord; `works` bepaalt of kopiëren lukt.
const clipboard = (page, works) => page.addInitScript((ok) => {
  window.copied = []
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (text) => { if (!ok) throw new Error('geweigerd'); window.copied.push(text) } },
  })
}, works)

const busyIn = (within) => within.getByLabel('Bezig', { exact: true })
const FAILS = { status: 500, body: 'nagebootste fout' }

test.describe('Copy Generator', () => {
  test.use({ account: 'admin' })
  const chat = { id: '11111111-0000-4000-8000-000000000001', title: 'Testgesprek', copy_type_name: null, updated_at: '2026-01-05T10:00:00Z' }
  const row = (page) => page.locator('div.group', { hasText: /gesprek/i }).filter({ hasText: 'jan' })

  test('een gesprek verwijderen toont dat het bezig is', async ({ page }) => {
    dialogs(page)
    const held = await hold(page, '**/rest/v1/copy_chats*', { rows: [chat], method: 'DELETE', answer: { json: [{ id: chat.id }] } })
    await page.goto(`/clients/${CLIENTS.testcup}/copy`)
    await row(page).hover()
    await row(page).getByLabel('Verwijderen').click()
    await expect(busyIn(row(page))).toBeVisible({ timeout: 2_000 })
    await expect(row(page).getByLabel('Verwijderen')).toHaveCount(0)
    held.release()
    await expect(page.getByText('Testgesprek')).toHaveCount(0)
    expect(held.requests).toBe(1)
  })

  test('een gesprek hernoemen toont meteen de nieuwe naam, en de oude als het mislukt', async ({ page }) => {
    const messages = dialogs(page)
    const held = await hold(page, '**/rest/v1/copy_chats*', { rows: [chat], method: 'PATCH', answer: { status: 500, json: { message: 'nagebootste fout' } } })
    await page.goto(`/clients/${CLIENTS.testcup}/copy`)
    await row(page).hover()
    await row(page).getByLabel('Hernoemen').click()
    await page.getByLabel('Naam van het gesprek').fill('Nieuw gesprek')
    await page.getByLabel('Naam van het gesprek').press('Enter')
    await expect(page.getByText('Nieuw gesprek')).toBeVisible({ timeout: 2_000 })
    await expect(busyIn(row(page))).toBeVisible()
    held.release()
    await expect(page.getByText('Testgesprek')).toBeVisible()
    expect(messages).toEqual(['De naam kon niet bewaard worden.'])
  })

  const LISTS = [
    ['een stijlvoorbeeld', /Stijlvoorbeelden/, 'Voorbeeld verwijderen', '**/rest/v1/copy_examples*', '**/rest/v1/copy_examples*',
      { id: '11111111-0000-4000-8000-000000000002', content: 'Testtekst', platform: null, copy_type_name: null, created_at: '2026-01-05T10:00:00Z' }],
    ['vaste feedback', /^Feedback/, 'Feedback verwijderen', '**/rest/v1/copy_feedback*', '**/api/copy/feedback*',
      { id: '11111111-0000-4000-8000-000000000003', feedback: 'Testtekst', example: null, created_by: null, created_at: '2026-01-05T10:00:00Z' }],
  ]
  for (const [what, tab, label, readUrl, deleteUrl, item] of LISTS) {
    test(`${what} verwijderen toont dat het bezig is, en een tweede klik doet niets`, async ({ page }) => {
      await page.route(readUrl, (route) => (route.request().method() === 'GET' ? route.fulfill({ json: [item] }) : route.fallback()))
      const held = await hold(page, deleteUrl, { method: 'DELETE', answer: { json: [{ id: item.id }] } })
      await page.goto(`/clients/${CLIENTS.testcup}/copy`)
      await page.getByRole('button', { name: tab }).click()
      const button = page.getByLabel(label)
      await button.click()
      await expect(busyIn(button)).toBeVisible({ timeout: 2_000 })
      await expect(button).toBeDisabled()
      await button.click({ force: true })
      held.release()
      await expect(page.getByText('Testtekst')).toHaveCount(0)
      expect(held.requests).toBe(1)
    })
  }
})

test.describe('Beheer', () => {
  test.use({ account: 'admin' })

  test('een rol verwijderen toont dat het bezig is, en meldt het als het mislukt', async ({ page }) => {
    const role = { id: 'testrol', label: 'Testrol', color: '#3A913F', levels: {}, sort_order: 1, user_count: 0, client_scope: 'all', requires_end_date: false }
    const held = await hold(page, '**/api/admin/roles**', { rows: [role], method: 'DELETE', answer: FAILS })
    await page.goto('/admin?tab=roles')
    await page.getByRole('button', { name: 'Rollen' }).click()
    await page.getByTitle('Rol verwijderen').click()
    await page.getByRole('button', { name: 'Verwijder', exact: true }).click()
    const busy = page.getByRole('button', { name: 'Verwijderen…' })
    await expect(busy).toBeDisabled({ timeout: 2_000 })
    await busy.click({ force: true })
    held.release()
    await expect(page.getByText('nagebootste fout')).toBeVisible()
    await expect(page.getByTitle('Rol verwijderen')).toBeEnabled()
    expect(held.requests).toBe(1)
  })
})

test.describe('Bestanden', () => {
  test.use({ account: 'admin' })

  test('een map hernoemen toont meteen de nieuwe naam, en de oude als het mislukt', async ({ page }) => {
    const folder = { id: '11111111-0000-4000-8000-000000000004', name: 'Oude map', parent_id: null, client_id: CLIENTS.testcup, created_at: '2026-01-05T10:00:00Z' }
    await page.route('**/api/files?*', (route) => route.fulfill({ json: [] }))
    const held = await hold(page, /\/api\/folders/, { rows: [folder], method: 'PATCH', answer: FAILS })
    await page.goto(`/clients/${CLIENTS.testcup}/files`)
    const card = page.locator('[data-folder-card]')
    await card.hover()
    await card.getByLabel('Meer opties').click()
    await card.getByRole('button', { name: 'Hernoemen' }).click()
    await card.getByRole('textbox').fill('Nieuwe map')
    await card.getByRole('textbox').press('Enter')
    await expect(card).toContainText('Nieuwe map', { timeout: 2_000 })
    held.release()
    await expect(page.getByText('nagebootste fout')).toBeVisible()
    await expect(card).toContainText('Oude map')
  })
})

test.describe('Club Lookup', () => {
  test.use({ account: 'medewerker' })
  const club = {
    id: '11111111-0000-4000-8000-000000000005', full_name: 'Koninklijke Testclub', short_name: 'Testclub', competition: 'Testliga',
    level: '1', country: 'BE', sofascore_id: null, needs_name: false, updated_at: '2026-01-05T10:00:00Z',
  }
  async function openClub(page) {
    await page.route('**/api/club-lookup/clubs?*', (route) => route.fulfill({ json: [club] }))
    await page.route('**/api/club-lookup/competitions?*', (route) => route.fulfill({ json: [] }))
    await page.goto(`/clients/${CLIENTS.testcup}/club-lookup`)
    await page.locator('div.cursor-pointer', { hasText: club.full_name }).click()
  }

  for (const [name, text] of [['Interne naam', club.short_name], ['Volledige naam', club.full_name]]) {
    test(`${name} kopiëren toont "Gekopieerd"`, async ({ page }) => {
      await clipboard(page, true)
      await openClub(page)
      const button = page.getByRole('button', { name: new RegExp(`^${name}`) })
      // Het openen van de club kopieert zelf ook al de interne naam.
      await expect(button).toContainText('klik')
      await button.click()
      await expect(button).toContainText('Gekopieerd', { timeout: 1_400 })
      expect(await page.evaluate(() => window.copied.at(-1))).toBe(text)
    })
  }

  test('lukt kopiëren niet, dan krijg je een melding en geen "Gekopieerd"', async ({ page }) => {
    await clipboard(page, false)
    const messages = dialogs(page)
    await openClub(page)
    await expect.poll(() => messages).toEqual(['Kopiëren mislukt. Probeer opnieuw.'])
    await expect(page.getByText(/gekopieerd/i)).toHaveCount(0)
  })
})

test.describe('Planningslinks', () => {
  test.use({ account: 'admin' })
  const link = { token: 'nep-token', contact_id: PEOPLE.stagiair.contact, created_by: null, created_at: '2026-01-05T10:00:00Z', revoked_at: null, last_seen_at: null }
  async function openConfig(page) {
    await page.goto('/planning')
    // Pas openen als het rooster er staat: het venster neemt over wat er dan is.
    await page.getByRole('button', { name: 'Team', exact: true }).click()
    await expect(page.getByTitle(PEOPLE.stagiair.name)).toBeVisible()
    await page.getByTitle('Planning configuratie').click()
    const row = page.getByRole('dialog').locator('div.group.px-2[draggable]', { hasText: PEOPLE.stagiair.name })
    await row.hover()
    return row
  }
  const MAKE = /Persoonlijke planningslink maken/

  test('een link maken mislukt met een melding', async ({ page }) => {
    const messages = dialogs(page)
    const held = await hold(page, '**/api/planning/links*', { rows: [], method: 'POST', answer: FAILS })
    held.release()
    const row = await openConfig(page)
    await row.getByTitle(MAKE).click()
    await expect.poll(() => messages).toEqual(['De link kon niet gemaakt worden. Probeer opnieuw.'])
    await expect(row.getByTitle(MAKE)).toBeEnabled()
  })

  test('een link die gemaakt maar niet gekopieerd is, zegt dat', async ({ page }) => {
    await clipboard(page, false)
    const messages = dialogs(page)
    const held = await hold(page, '**/api/planning/links*', { rows: [], method: 'POST', answer: { status: 201, json: link } })
    held.release()
    const row = await openConfig(page)
    await row.getByTitle(MAKE).click()
    await expect.poll(() => messages).toEqual(['De link is gemaakt, maar niet gekopieerd. Klik nog eens op het icoon om hem te kopiëren.'])
    await expect(row.getByTitle('Link kopiëren')).toBeVisible()
  })

  test('mislukt intrekken, dan blijft de link in de lijst en krijg je een melding', async ({ page }) => {
    const messages = dialogs(page)
    const held = await hold(page, '**/api/planning/links*', { rows: [link], method: 'DELETE', answer: FAILS })
    held.release()
    const row = await openConfig(page)
    await row.getByTitle('Link intrekken').click()
    await expect.poll(() => messages.at(-1)).toBe('Intrekken mislukt. De link werkt mogelijk nog. Probeer opnieuw.')
    await expect(row.getByTitle('Link intrekken')).toBeEnabled()
  })
})

test.describe('Mijn gedacht', () => {
  test.use({ account: 'medewerker' })

  test('weigert de server een notitie, dan krijg je een melding en kan je opnieuw proberen', async ({ page }) => {
    const messages = dialogs(page)
    const held = await hold(page, '**/api/reels/*', { method: 'PATCH', answer: FAILS })
    held.release()
    await page.goto('/mijn-gedacht')
    await page.getByRole('button', { name: 'Alles bekijken' }).click()
    await page.getByText('Testreel').click()
    const note = page.getByPlaceholder('Voeg een notitie toe…')
    for (const time of [1, 2]) {
      await note.fill('Testnotitie')
      await note.blur()
      await expect.poll(() => messages).toHaveLength(time)
      expect(messages.at(-1)).toBe('Opslaan mislukt. Probeer opnieuw.')
    }
    // De tekst zelf gaat niet verloren.
    await expect(note).toHaveValue('Testnotitie')
    expect(held.requests).toBe(2)
  })
})
