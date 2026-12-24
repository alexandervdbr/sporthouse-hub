import { car, day } from '../nepdata.mjs'
import { expect, expectRefused, PEOPLE, test } from './account.mjs'

// De velden hebben een los label ernaast, dus zoeken op de tekst erboven.
const field = (form, label) => form.locator('div:has(> label)').filter({ has: form.page().getByText(label, { exact: true }) }).locator('input, select').first()

test.describe('medewerker', () => {
  test.use({ account: 'medewerker' })

  test('ziet de wagens en de ritten', async ({ page }) => {
    await page.goto('/poolwagens')
    const now = page.getByRole('region', { name: 'Nu', exact: true })
    for (const n of [1, 2, 3]) await expect(now.getByRole('heading', { name: `Testwagen ${n}` })).toBeVisible()
    await expect(now.getByText('Geblokkeerd: In de garage')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Mijn ritten' }).getByRole('button', { name: /Testwagen 1/ })).toBeVisible()
  })

  test('reserveert, wijzigt en annuleert', async ({ page, db }) => {
    const saved = async () => {
      const { data, error } = await db.from('pool_car_reservations').select('car_id, person_name, note, cancelled_at')
        .gte('start_at', `${day(14)}T00:00:00Z`).lt('start_at', `${day(15)}T00:00:00Z`).is('cancelled_at', null)
      expect(error).toBeNull()
      return data
    }
    await page.goto('/poolwagens')
    await page.getByRole('button', { name: 'Reserveren' }).first().click()
    const form = page.getByRole('dialog')
    await field(form, 'Vertrek').fill(`${day(14)}T10:00`)
    await field(form, 'Verwachte terugkomst').fill(`${day(14)}T12:00`)
    // Een geblokkeerde wagen staat in de lijst, maar is niet te kiezen.
    await expect(form.locator('option', { hasText: 'Testwagen 3' })).toBeDisabled()
    await field(form, 'Wagen').selectOption(car(2))
    await form.getByRole('button', { name: 'Reserveren' }).click()
    await expect(form).toBeHidden()
    await expect.poll(saved).toMatchObject([{ car_id: car(2), person_name: PEOPLE.medewerker.name }])

    const planning = page.getByRole('region', { name: 'Planning' })
    for (let i = 0; i < 2; i++) await planning.getByRole('button', { name: 'Volgende' }).click()
    const bar = planning.getByRole('button', { name: /10:00–12:00 · Mo/ })
    await bar.click()
    await form.getByRole('button', { name: 'Wijzigen' }).click()
    await field(form, 'Notitie (optioneel)').fill('Uit de browsertest')
    await form.getByRole('button', { name: 'Opslaan' }).click()
    await expect(form).toBeHidden()
    await expect.poll(saved).toMatchObject([{ car_id: car(2), note: 'Uit de browsertest' }])

    page.once('dialog', (d) => d.accept())
    await bar.click()
    await form.getByRole('button', { name: 'Annuleren' }).click()
    await expect(bar).toHaveCount(0)
    expect(await saved()).toEqual([])
  })

  test('kan geen bezette wagen reserveren', async ({ page }) => {
    const response = await page.request.post('/api/poolwagens/reservations', {
      data: { car_id: car(2), start: `${day(1)}T10:00`, end: `${day(1)}T11:00` },
    })
    expect(response.status(), await response.text()).toBe(409)
  })

  test('mag geen wagens beheren @regel-poolwagens', async ({ page, db }) => {
    await page.goto('/poolwagens')
    await expect(page.getByRole('link', { name: 'Historiek' })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Beheer' })).toHaveCount(0)
    const response = await page.request.post('/api/poolwagens/cars', { data: { name: 'Mag niet', license_plate: 'TEST-998' } })
    expect(response.status()).toBe(403)
    expectRefused(await db.from('pool_cars').insert({ name: 'Mag niet', license_plate: 'TEST-999' }))
  })
})

test.describe('admin', () => {
  test.use({ account: 'admin' })

  test('voegt een wagen toe', async ({ page }) => {
    await page.goto('/poolwagens/beheer')
    await page.getByRole('button', { name: 'Wagen toevoegen' }).click()
    await page.getByPlaceholder('bv. Bestelwagen groot').fill('Testwagen 9')
    await page.getByPlaceholder('1-ABC-234').fill('TEST-009')
    await page.getByRole('button', { name: 'Toevoegen', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Wagens', exact: true }).getByText('Testwagen 9')).toBeVisible()
    await page.goto('/poolwagens')
    await expect(page.getByRole('heading', { name: 'Testwagen 9' })).toBeVisible()
  })
})
