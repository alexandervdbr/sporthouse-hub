import { describe, it, expect } from 'vitest'
import {
  presetRange, occupancy, formatPercent, rowsFor, sortRows, shortages, rarelyUsed, monthLabel, toCsv,
  type GearStats, type StatsItem, type StatsModel,
} from '@/lib/gear/stats'

const item = (over: Partial<StatsItem>): StatsItem => ({
  id: 'i', name: 'Item', model: null, status: 'ok', category_id: 'c', category: 'LENZEN', color: '#000',
  kit: null, days: 0, bookings: 0, kit_days: 0, ...over,
})

const model = (over: Partial<StatsModel>): StatsModel => ({
  key: 'm', model: 'Model', units: 2, category_id: 'c', category: 'LENZEN', color: '#000',
  days: 0, all_taken_days: 0, peak: 0, bookings: 0, ...over,
})

const data = (over: Partial<GearStats>): GearStats => ({
  start: '2026-12-01', end: '2026-12-31', days: 31,
  totals: { bookings: 0, booking_days: 0, item_days: 0, people: 0 },
  items: [], kits: [], models: [], people: [], months: [], weekdays: [], ...over,
})

describe('presetRange', () => {
  it('eindigt vandaag en telt het begin mee', () => {
    expect(presetRange('30d', '2026-12-17')).toEqual({ start: '2026-11-18', end: '2026-12-17' })
    expect(presetRange('year', '2026-12-17')).toEqual({ start: '2026-01-01', end: '2026-12-17' })
    expect(presetRange('all', '2026-12-17')).toEqual({ start: null, end: '2026-12-17' })
  })

  it('maanden terug: dezelfde dag, plus één', () => {
    expect(presetRange('3m', '2026-12-17')).toEqual({ start: '2026-09-18', end: '2026-12-17' })
    expect(presetRange('12m', '2026-12-17')).toEqual({ start: '2025-12-18', end: '2026-12-17' })
  })

  it('31 mei min drie maanden valt niet buiten februari', () => {
    expect(presetRange('3m', '2026-05-31').start).toBe('2026-03-01')
  })
})

describe('occupancy / formatPercent', () => {
  it('dagen gedeeld door de periode, hooguit 100%', () => {
    expect(occupancy(15, 30)).toBe(0.5)
    expect(occupancy(40, 30)).toBe(1)
    expect(occupancy(3, 0)).toBe(0)
  })

  it('een klein beetje is niet 0%', () => {
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(0.004)).toBe('<1%')
    expect(formatPercent(0.456)).toBe('46%')
  })
})

describe('rowsFor / sortRows', () => {
  const d = data({
    items: [
      item({ id: 'a', name: 'Bèta', days: 4, bookings: 1, model: 'Sony 70-200mm', kit: { id: 'k', name: 'FX3 A' } }),
      item({ id: 'b', name: 'alfa', days: 4, bookings: 3 }),
      item({ id: 'c', name: 'Gamma', days: 9, bookings: 2, status: 'uit_dienst' }),
    ],
    models: [model({ key: 'x', model: 'Sony FX3', units: 1, peak: 1, all_taken_days: 3, days: 3 })],
  })

  it('items: model en kit als ondertitel, uit dienst gedempt', () => {
    const rows = rowsFor('items', d)
    expect(rows[0].sub).toBe('Sony 70-200mm · in FX3 A')
    expect(rows[1].sub).toBeNull()
    expect(rows[2].muted).toBe(true)
  })

  it('modellen: in dienst en piek', () => {
    expect(rowsFor('models', d)[0]).toMatchObject({ id: 'x', name: 'Sony FX3', sub: '1 in dienst · max. 1 tegelijk', all_taken_days: 3 })
  })

  it('sorteert op dagen, gelijke stand op naam', () => {
    expect(sortRows(rowsFor('items', d), 'days', 'desc').map(r => r.id)).toEqual(['c', 'b', 'a'])
    expect(sortRows(rowsFor('items', d), 'bookings', 'asc').map(r => r.id)).toEqual(['a', 'c', 'b'])
    expect(sortRows(rowsFor('items', d), 'name', 'asc').map(r => r.id)).toEqual(['b', 'a', 'c'])
  })
})

describe('shortages', () => {
  it('alleen modellen die echt helemaal weg waren, meest eerst', () => {
    const out = shortages([
      model({ key: 'a', model: 'A', all_taken_days: 2 }),
      model({ key: 'b', model: 'B', all_taken_days: 0, days: 20 }),
      model({ key: 'c', model: 'C', all_taken_days: 7 }),
      model({ key: 'd', model: 'D', all_taken_days: 4, units: 0 }),
    ])
    expect(out.map(m => m.key)).toEqual(['c', 'a'])
  })
})

describe('rarelyUsed', () => {
  it('in dienst en hooguit 5% bezet; defect en uit dienst tellen niet', () => {
    const out = rarelyUsed([
      item({ id: 'nooit', days: 0 }),
      item({ id: 'weinig', days: 1, bookings: 1 }),
      item({ id: 'veel', days: 10 }),
      item({ id: 'defect', days: 0, status: 'defect' }),
      item({ id: 'weg', days: 0, status: 'uit_dienst' }),
    ], 30)
    expect(out.map(i => i.id)).toEqual(['nooit', 'weinig'])
  })
})

describe('monthLabel', () => {
  it('korte Nederlandse maand met jaar', () => {
    expect(monthLabel('2026-11')).toBe("nov '26")
    expect(monthLabel('2027-03')).toBe("mrt '27")
  })
})

describe('toCsv', () => {
  it('puntkomma, BOM, aanhalingstekens waar nodig, en "alles weg" alleen bij modellen', () => {
    const d = data({
      days: 10,
      items: [item({ name: 'Lens; "groen"', days: 5, bookings: 2, model: 'Sony' })],
      models: [model({ model: 'Sony', days: 5, bookings: 2, all_taken_days: 1 })],
    })
    const items = toCsv('items', rowsFor('items', d), 10)
    expect(items.startsWith('﻿Naam;Model / kit;Categorie;Dagen gebruikt;Boekingen;Bezetting (%)\r\n')).toBe(true)
    expect(items.endsWith('"Lens; ""groen""";Sony;LENZEN;5;2;50')).toBe(true)
    expect(toCsv('models', rowsFor('models', d), 10).split('\r\n')[1]).toBe('Sony;2 in dienst;LENZEN;5;2;50;1')
  })
})
