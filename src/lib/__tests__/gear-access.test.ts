import { describe, it, expect } from 'vitest'
import { gearAccess } from '@/lib/gear/access'
import { dbErrorStatus, dbErrorText } from '@/lib/gear/db-errors'

const withSections = (sections: string[]) => ({ app_metadata: { permissions: { sections } } })

describe('gearAccess', () => {
  it('niet ingelogd mag niets', () => {
    expect(gearAccess(null)).toEqual({ view: false, book: false, manageCatalog: false, reorderCategories: false, stats: false })
  })

  it('volgt de niveaus van de module Materiaal', () => {
    expect(gearAccess(withSections(['materiaal']))).toEqual(
      { view: true, book: false, manageCatalog: false, reorderCategories: false, stats: false })
    expect(gearAccess(withSections(['materiaal', 'materiaal_reserveren']))).toEqual(
      { view: true, book: true, manageCatalog: false, reorderCategories: false, stats: false })
    expect(gearAccess(withSections(['materiaal', 'materiaal_reserveren', 'reservering_verwijderen', 'materiaal_toevoegen']))).toEqual(
      { view: true, book: true, manageCatalog: true, reorderCategories: false, stats: false })
  })

  it('een account zonder ingestelde rechten mag alles, zoals pré-assist', () => {
    expect(gearAccess({ app_metadata: {} }).manageCatalog).toBe(true)
  })

  it('beheer mag alles', () => {
    expect(gearAccess(withSections(['beheer']))).toEqual({ view: true, book: true, manageCatalog: true, reorderCategories: true, stats: true })
  })

  it('categorieën herschikken: alleen platformbeheerders (beheer), niet het niveau Beheren', () => {
    expect(gearAccess(withSections(['materiaal', 'materiaal_reserveren', 'reservering_verwijderen', 'materiaal_toevoegen'])).reorderCategories).toBe(false)
    expect(gearAccess(withSections(['beheer'])).reorderCategories).toBe(true)
    expect(gearAccess({ app_metadata: {} }).reorderCategories).toBe(false)
  })

  it('statistieken: het niveau Beheren (stats_materiaal), niet Reserveren', () => {
    expect(gearAccess(withSections(['materiaal', 'materiaal_reserveren'])).stats).toBe(false)
    expect(gearAccess(withSections(['materiaal', 'materiaal_reserveren', 'reservering_verwijderen', 'materiaal_toevoegen', 'materiaal_verwijderen', 'stats_materiaal', 'materiaal_extern'])).stats).toBe(true)
  })

  it('een freelancer-account mag niets, ook zonder rechten-object', () => {
    expect(gearAccess({ app_metadata: { freelancer: true } })).toEqual(
      { view: false, book: false, manageCatalog: false, reorderCategories: false, stats: false })
  })
})

describe('dbErrorStatus / dbErrorText', () => {
  it('geeft de meldingen van onze eigen functies ongewijzigd door', () => {
    const err = { code: '23P01', message: 'Al geboekt: FX3 A (13/11–15/11, Bram)' }
    expect(dbErrorStatus(err)).toBe(409)
    expect(dbErrorText(err)).toBe('Al geboekt: FX3 A (13/11–15/11, Bram)')
  })

  it('vertaalt Engelse Postgres-meldingen', () => {
    const dup = { code: '23505', message: 'duplicate key value violates unique constraint "gear_units_name_key"' }
    expect(dbErrorStatus(dup)).toBe(409)
    expect(dbErrorText(dup)).toBe('Dit bestaat al. Kies een andere naam.')
    expect(dbErrorText({ code: '42501', message: 'new row violates row-level security policy' }))
      .toBe('Je hebt hier geen rechten voor.')
  })

  it('valt terug op 500 en een algemene melding', () => {
    expect(dbErrorStatus({ code: 'XX000', message: '' })).toBe(500)
    expect(dbErrorText({})).toBe('Er ging iets mis bij het opslaan.')
  })

  it('zet niet-gevonden en ongeldige invoer op de juiste status', () => {
    expect(dbErrorStatus({ code: 'P0002' })).toBe(404)
    expect(dbErrorStatus({ code: '22023' })).toBe(400)
    expect(dbErrorStatus({ code: '23514' })).toBe(400)
  })

  it('maakt van "geen rij" bij .single() een nette 404', () => {
    const err = { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }
    expect(dbErrorStatus(err)).toBe(404)
    expect(dbErrorText(err)).toBe('Niet gevonden.')
  })
})
