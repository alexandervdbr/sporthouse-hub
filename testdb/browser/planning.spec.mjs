import { day } from '../nepdata.mjs'
import { expect, expectRefused, PEOPLE, test } from './account.mjs'

// Maandag = 0, zoals de kolommen in het weekraster.
const today = (new Date(`${day(0)}T12:00:00Z`).getUTCDay() + 6) % 7

async function openTeam(page, weeksAhead = 0) {
  await page.goto('/planning')
  await page.getByRole('button', { name: 'Team', exact: true }).click()
  await expect(page.getByTitle(PEOPLE.stagiair.name)).toBeVisible()
  for (let i = 0; i < weeksAhead; i++) await page.getByRole('button', { name: 'Volgende week' }).click()
}

async function cell(page, person, column) {
  const names = await page.locator('[title]:has(+ [data-row][data-col="0"])').evaluateAll((all) => all.map((e) => e.title))
  expect(names).toContain(person.name)
  return page.locator(`[data-row="${names.indexOf(person.name)}"][data-col="${column}"]`)
}

const parts = (offset) => {
  const [year, month, d] = day(offset).split('-').map(Number)
  return { year, month, day: d }
}

test.describe('medewerker', () => {
  test.use({ account: 'medewerker' })

  test('ziet de planning van het team', async ({ page }) => {
    await openTeam(page)
    await expect(await cell(page, PEOPLE.medewerker, today)).toContainText('TESTCUP')
    await expect(await cell(page, PEOPLE.stagiair, today)).toContainText('FC VOORBEELD')
    await expect(await cell(page, PEOPLE.zonderPlanning, today)).toContainText('Testnotitie')
  })

  test('zet een dag in de planning, wijzigt hem en wist hem', async ({ page, db }) => {
    const saved = async () => {
      const { data, error } = await db.from('planning_entries').select('value, note')
        .match({ ...parts(21), contact_id: PEOPLE.medewerker.contact })
      expect(error).toBeNull()
      return data
    }
    await openTeam(page, 3)
    const target = await cell(page, PEOPLE.medewerker, today)
    const editor = page.getByRole('dialog')

    await target.click()
    await editor.getByRole('button', { name: 'Testcup', exact: true }).click()
    await editor.getByPlaceholder(/^bv\. F1/).fill('Uit de browsertest')
    await editor.getByRole('button', { name: 'Opslaan' }).click()
    await expect(editor).toBeHidden()
    await expect.poll(saved).toEqual([{ value: 'TESTCUP', note: 'Uit de browsertest' }])

    // Na herladen komt het uit de database, niet uit het scherm.
    await openTeam(page, 3)
    await expect(target).toContainText('Uit de browsertest')
    await target.click()
    await editor.getByRole('button', { name: 'FC Voorbeeld', exact: true }).click()
    await editor.getByRole('button', { name: 'Opslaan' }).click()
    await expect.poll(saved).toEqual([{ value: 'FC VOORBEELD', note: 'Uit de browsertest' }])
    await expect(target).toContainText('FC VOORBEELD')

    await target.click()
    await editor.getByRole('button', { name: 'Wissen' }).click()
    await expect.poll(saved).toEqual([])
  })

  test('mag het rooster zelf niet aanpassen', async ({ page }) => {
    await openTeam(page)
    await expect(page.getByTitle('Planning configuratie')).toHaveCount(0)
    const response = await page.request.put('/api/planning/config', { data: [{ name: 'Mag niet', employees: [] }] })
    expect(response.status()).toBe(403)
  })
})

test.describe('zonder planningsrecht', () => {
  test.use({ account: 'zonderPlanning' })

  test('leest en schrijft niets in de planning @regel-planning', async ({ db }) => {
    const seen = await db.from('planning_entries').select('id')
    expect(seen.error).toBeNull()
    expect(seen.data, 'de toegangsregel moet de planning verbergen').toEqual([])
    expectRefused(await db.from('planning_entries')
      .insert({ ...parts(40), contact_id: PEOPLE.zonderPlanning.contact, value: 'SHG' }))
  })

  test('krijgt het rooster niet van de server', async ({ context }) => {
    expect((await context.request.get('/api/planning/config')).status()).toBe(403)
  })
})

// Het configuratievenster neemt over wat er op dat moment geladen is, en
// opslaan overschrijft het echte rooster. Te vroeg openen wist het dus.
test.describe('beheerder', () => {
  test.use({ account: 'admin' })

  const configButton = (page) => page.getByTitle('Planning configuratie')

  for (const part of ['config', 'archived', 'excluded']) {
    test(`kan de configuratie pas openen als "${part}" geladen is`, async ({ page }) => {
      let release
      const gate = new Promise((resolve) => { release = resolve })
      await page.route(`**/api/planning/${part}`, async (route) => { await gate; await route.continue() })

      await page.goto('/planning')
      await expect(configButton(page)).toBeVisible()
      await expect(configButton(page)).toBeDisabled()

      release()
      await expect(configButton(page)).toBeEnabled()
      await configButton(page).click()
      const dialog = page.getByRole('dialog', { name: 'Planning configuratie' })
      await expect(dialog.getByText('Team Test')).toBeVisible()
      await expect(dialog.getByText(PEOPLE.stagiair.name)).toBeVisible()
    })

    test(`kan de configuratie niet openen als "${part}" niet geladen kon worden`, async ({ page }) => {
      await page.route(`**/api/planning/${part}`, (route) => route.fulfill({ status: 500, body: 'Nagebootste fout' }))
      await page.goto('/planning')
      await expect(page.getByTitle(/kon niet geladen worden/)).toBeDisabled()
    })
  }
})
