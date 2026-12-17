import { describe, it, expect } from 'vitest'
import {
  presetRange, bookedUnits, allItems, mostUsed, leastUsed, shortages, monthLabel, daysLabel, toCsv,
  type GearStats, type StatsItem, type StatsKit, type StatsModel,
} from '@/lib/gear/stats'

const item = (over: Partial<StatsItem>): StatsItem => ({
  id: 'i', name: 'Item', model: null, status: 'ok', category_id: 'c', category: 'LENZEN', color: '#000',
  kit: null, days: 0, bookings: 0, kit_days: 0, loose_days: 0, loose_bookings: 0, ...over,
})

const kit = (over: Partial<StatsKit>): StatsKit => ({
  id: 'k', name: 'Kit', dissolved: false, category_id: 'c', category: 'VIDEO', color: '#000',
  items: 5, days: 0, bookings: 0, ...over,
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
  it('dezelfde keuzes als de oude planner, tot en met vandaag', () => {
    expect(presetRange('all', '2026-12-17')).toEqual({ start: null, end: '2026-12-17' })
    expect(presetRange('year', '2026-12-17')).toEqual({ start: '2026-01-01', end: '2026-12-17' })
    expect(presetRange('6m', '2026-12-17')).toEqual({ start: '2026-06-18', end: '2026-12-17' })
    expect(presetRange('month', '2026-12-17')).toEqual({ start: '2026-12-01', end: '2026-12-17' })
  })

  it('31 augustus min zes maanden valt niet buiten februari', () => {
    expect(presetRange('6m', '2026-08-31').start).toBe('2026-03-01')
  })
})

describe('bookedUnits', () => {
  const fx3 = { id: 'k1', name: 'FX3 A' }
  const d = data({
    kits: [
      kit({ id: 'k1', name: 'FX3 A', days: 14, bookings: 6 }),
      kit({ id: 'k2', name: 'Oud', dissolved: true, days: 0 }),
      kit({ id: 'k3', name: 'Opgeheven maar gebruikt', dissolved: true, days: 2, bookings: 1 }),
    ],
    items: [
      item({ id: 'bat', name: 'Batterij', kit: fx3, days: 14, kit_days: 14 }),
      item({ id: 'lens', name: '70-200', kit: fx3, days: 16, kit_days: 14, loose_days: 3, loose_bookings: 2 }),
      item({ id: 'laowa', name: 'Laowa', model: 'Laowa 10mm', days: 5, loose_days: 5, loose_bookings: 4 }),
      item({ id: 'nooit', name: 'Nooit', days: 0 }),
      item({ id: 'weg', name: 'Uit dienst', status: 'uit_dienst' }),
    ],
  })
  const rows = bookedUnits(d)

  it('kits als geheel, losse items met hun losse dagen; kit-onderdelen alleen als ze los meegingen', () => {
    expect(rows.map(r => [r.id, r.days])).toEqual([['k1', 14], ['laowa', 5], ['lens', 3], ['k3', 2], ['nooit', 0]])
  })

  it('zegt waar een los item vandaan komt', () => {
    expect(rows.find(r => r.id === 'lens')?.note).toBe('los, uit FX3 A')
    expect(rows.find(r => r.id === 'laowa')?.note).toBe('Laowa 10mm')
    expect(rows.find(r => r.id === 'k3')?.note).toBe('kit · opgeheven')
  })

  it('meest en minst gebruikt; wat niet geboekt kon worden telt niet als minst', () => {
    expect(mostUsed(rows)?.id).toBe('k1')
    expect(leastUsed(rows)?.id).toBe('nooit')
    expect(leastUsed(rows.filter(r => r.id !== 'nooit'))?.id).toBe('lens')
  })

  it('niets gebruikt: geen meest gebruikt', () => {
    expect(mostUsed(bookedUnits(data({ items: [item({})] })))).toBeNull()
  })
})

describe('allItems', () => {
  it('elk item met al zijn dagen, ook via een kit', () => {
    const rows = allItems(data({ items: [
      item({ id: 'a', name: 'Batterij', days: 14, kit: { id: 'k', name: 'FX3 A' } }),
      item({ id: 'b', name: 'Lens', days: 3, model: 'Sony' }),
    ] }))
    expect(rows.map(r => [r.id, r.days, r.note])).toEqual([['a', 14, 'in FX3 A'], ['b', 3, 'Sony']])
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

describe('labels', () => {
  it('maand en dagen', () => {
    expect(monthLabel('2026-11')).toBe("nov '26")
    expect(daysLabel(1)).toBe('1 dag')
    expect(daysLabel(3)).toBe('3 dagen')
  })
})

describe('toCsv', () => {
  it('puntkomma, BOM en aanhalingstekens waar nodig', () => {
    const rows = bookedUnits(data({ items: [item({ name: 'Lens; "groen"', model: 'Sony', loose_days: 5, loose_bookings: 2 })] }))
    const csv = toCsv(rows)
    expect(csv.startsWith('﻿Naam;Info;Categorie;Dagen;Boekingen\r\n')).toBe(true)
    expect(csv.endsWith('"Lens; ""groen""";Sony;LENZEN;5;2')).toBe(true)
  })
})
