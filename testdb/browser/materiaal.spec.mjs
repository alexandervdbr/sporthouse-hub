import { CLIENTS, day, item } from '../nepdata.mjs'
import { expect, expectRefused, PEOPLE, test } from './account.mjs'

async function openForm(page, date, search) {
  await page.goto('/materiaal')
  await page.getByRole('button', { name: 'Boeken', exact: true }).click()
  const form = page.getByRole('dialog')
  await form.locator('input[type=date]').nth(0).fill(date)
  await form.locator('input[type=date]').nth(1).fill(date)
  await form.getByLabel('Kit of materiaal zoeken').fill(search)
  return form
}

test.describe('medewerker', () => {
  test.use({ account: 'medewerker' })

  test('ziet het materiaal en de boekingen', async ({ page }) => {
    await page.goto('/materiaal')
    for (const name of ['Testcamera 1', 'Testkit A', 'Testmicro 2']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
    }
    await expect(page.getByRole('button', { name: /Mo · FC Voorbeeld/ }).first()).toBeVisible()
  })

  test('boekt, wijzigt en annuleert', async ({ page, db }) => {
    const saved = async () => {
      const { data, error } = await db.from('gear_bookings')
        .select('person_name, client_id, note, cancelled_at, gear_booking_items(item_id)').eq('start_date', day(14))
      expect(error).toBeNull()
      return data.map((b) => ({ ...b, cancelled_at: !!b.cancelled_at, gear_booking_items: b.gear_booking_items.length }))
    }
    const form = await openForm(page, day(14), 'Testmicro 2')
    await form.getByRole('button', { name: /^Testmicro 2/ }).click()
    await form.getByLabel('Klant (optioneel)').selectOption('Testcup')
    await form.getByRole('button', { name: 'Boeken', exact: true }).click()
    await expect(form).toBeHidden()
    const booked = { person_name: PEOPLE.medewerker.name, client_id: CLIENTS.testcup, note: null, cancelled_at: false }
    await expect.poll(saved).toMatchObject([{ ...booked, gear_booking_items: 1 }])

    await page.goto('/materiaal')
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Volgende week' }).click()
    await page.getByRole('button', { name: /Mo · Testcup/ }).click()
    await form.getByRole('button', { name: 'Wijzigen' }).click()
    await form.getByLabel('Notitie (optioneel)').fill('Uit de browsertest')
    await form.getByRole('button', { name: 'Opslaan' }).click()
    await expect(form).toBeHidden()
    await expect.poll(saved).toMatchObject([{ ...booked, note: 'Uit de browsertest' }])

    await page.getByRole('button', { name: /Mo · Testcup/ }).click()
    await form.getByRole('button', { name: 'Boeking annuleren' }).click()
    await form.getByRole('button', { name: 'Ja, annuleren' }).click()
    await expect(form).toBeHidden()
    await expect(page.getByRole('button', { name: /Mo · Testcup/ })).toHaveCount(0)
    expect((await saved()).filter((b) => !b.cancelled_at)).toEqual([])
  })

  test('kan niet boeken wat al weg is', async ({ page }) => {
    const form = await openForm(page, day(0), 'Testcamera 1')
    await form.getByRole('button', { name: /^Testcamera 1/ }).click()
    await expect(form.getByText(/^Al weg/)).toBeVisible()
    await expect(form.getByRole('button', { name: 'Boeken', exact: true })).toBeDisabled()

    // Ook niet buiten het scherm om.
    const response = await page.request.post('/api/materiaal/bookings', {
      data: { start_date: day(0), end_date: day(0), item_ids: [item(1)], kit_ids: [], excluded_item_ids: [], user_id: PEOPLE.medewerker.id },
    })
    expect(response.status(), await response.text()).toBe(409)
  })

  test('mag geen materiaal toevoegen of wijzigen', async ({ page, db }) => {
    await page.goto('/materiaal')
    await expect(page.getByRole('button', { name: 'Boeken', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Beheer' })).toHaveCount(0)
    const { data } = await db.from('gear_items').select('category_id').eq('id', item(1)).single()
    const response = await page.request.post('/api/materiaal/items', { data: { category_id: data.category_id, name: 'Mag niet' } })
    expect(response.status()).toBe(403)
    expectRefused(await db.from('gear_items').insert({ category_id: data.category_id, name: 'Mag niet' }))
    // Een geweigerde wijziging geeft geen fout, maar raakt niets.
    const changed = await db.from('gear_items').update({ name: 'Mag niet' }).eq('id', item(1)).select('id')
    expect(changed.data).toEqual([])
  })
})

test.describe('admin', () => {
  test.use({ account: 'admin' })

  test('voegt materiaal toe', async ({ page }) => {
    await page.goto('/materiaal/beheer')
    await expect(page.getByText('Testcamera 1').first()).toBeVisible()
    const { categories } = await (await page.request.get('/api/materiaal/catalog')).json()
    const response = await page.request.post('/api/materiaal/items', { data: { category_id: categories[0].id, name: 'Testdrone' } })
    expect(response.ok(), await response.text()).toBe(true)
    await page.goto('/materiaal')
    await expect(page.getByRole('button', { name: 'Testdrone', exact: true })).toBeVisible()
  })
})
