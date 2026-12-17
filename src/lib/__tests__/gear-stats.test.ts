import { describe, it, expect } from 'vitest'
import {
  presetRange, occupancy, formatPercent, rowsFor, sortRows, monthLabel, toCsv,
  trend, comparablePrevious, buyCandidates, fragileItems, unusedItems, spareModels, skippedKitParts, pairShare,
  type GearStats, type StatsItem, type StatsModel, type StatsPair,
} from '@/lib/gear/stats'

const item = (over: Partial<StatsItem>): StatsItem => ({
  id: 'i', name: 'Item', model: null, status: 'ok', category_id: 'c', category: 'LENZEN', color: '#000',
  kit: null, days: 0, bookings: 0, kit_days: 0, last_used: null, since: '2026-01-01', breaks: 0, ...over,
})

const model = (over: Partial<StatsModel>): StatsModel => ({
  key: 'm', model: 'Model', units: 2, category_id: 'c', category: 'LENZEN', color: '#000',
  days: 0, all_taken_days: 0, near_days: 0, peak: 0, bookings: 0, breaks: 0, ...over,
})

const data = (over: Partial<GearStats>): GearStats => ({
  start: '2026-12-01', end: '2026-12-31', days: 31, first_booking: null,
  totals: { bookings: 0, booking_days: 0, item_days: 0, people: 0, short_days: 0 }, previous: null,
  items: [], kits: [], models: [], people: [], pairs: [], kit_gaps: [], behaviour: null, clients: [],
  months: [], weekdays: [], ...over,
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

describe('trend', () => {
  it('verschil en procent; geen procent vanaf nul, niets zonder vorige periode', () => {
    expect(trend(12, 8)).toEqual({ delta: 4, pct: 0.5 })
    expect(trend(3, 0)).toEqual({ delta: 3, pct: null })
    expect(trend(3, null)).toBeNull()
  })
})

describe('buyCandidates', () => {
  it('alles weg of bijna, alles weg eerst; alleen modellen met minstens twee in dienst', () => {
    const out = buyCandidates([
      model({ key: 'a', model: 'A', all_taken_days: 2 }),
      model({ key: 'b', model: 'B', near_days: 9 }),
      model({ key: 'c', model: 'C', all_taken_days: 7, near_days: 1 }),
      model({ key: 'd', model: 'D', all_taken_days: 4, units: 0 }),
      model({ key: 'e', model: 'E', days: 20 }),
      model({ key: 'f', model: 'F', units: 1, all_taken_days: 30 }),
    ])
    expect(out.map(m => m.key)).toEqual(['c', 'a', 'b'])
  })
})

describe('fragileItems', () => {
  it('alleen met meldingen, vaakst eerst', () => {
    expect(fragileItems([item({ id: 'a', breaks: 1 }), item({ id: 'b' }), item({ id: 'c', breaks: 3 })]).map(i => i.id)).toEqual(['c', 'a'])
  })
})

describe('unusedItems', () => {
  it('niet geboekt in de periode: nooit eerst, dan langst geleden; defect en uit dienst niet', () => {
    const out = unusedItems([
      item({ id: 'recent', last_used: '2026-11-20' }),
      item({ id: 'nooit' }),
      item({ id: 'lang', last_used: '2026-08-01' }),
      item({ id: 'gebruikt', days: 2, last_used: '2026-12-10' }),
      item({ id: 'defect', status: 'defect' }),
      item({ id: 'weg', status: 'uit_dienst' }),
    ])
    expect(out.map(x => [x.item.id, x.never])).toEqual([['nooit', true], ['lang', false], ['recent', false]])
  })
})

describe('comparablePrevious', () => {
  const prev = { start: '2026-11-01', end: '2026-11-30', bookings: 0, booking_days: 0, item_days: 0, people: 0, short_days: 0 }
  it('alleen als de planner in de vorige periode al gebruikt werd', () => {
    expect(comparablePrevious(data({ previous: prev, first_booking: '2026-11-15' }))).toBeNull()
    expect(comparablePrevious(data({ previous: prev, first_booking: '2026-10-01' }))).toBe(prev)
    expect(comparablePrevious(data({ previous: prev, first_booking: null }))).toBeNull()
  })
})

describe('spareModels', () => {
  it('meer in huis dan ooit tegelijk nodig, grootste overschot eerst', () => {
    const out = spareModels([
      model({ key: 'a', model: 'A', units: 4, peak: 2 }),
      model({ key: 'b', model: 'B', units: 2, peak: 2 }),
      model({ key: 'c', model: 'C', units: 3, peak: 0 }),
      model({ key: 'd', model: 'D', units: 1, peak: 0 }),
    ])
    expect(out.map(m => m.key)).toEqual(['c', 'a'])
  })
})

describe('skippedKitParts', () => {
  it('minstens twee kitboekingen, in verhouding vaakst thuisgelaten eerst', () => {
    const g = (kit_bookings: number, left_out: number) => ({ kit_id: 'k', kit: 'K', item_id: `${kit_bookings}/${left_out}`, item: 'I', kit_bookings, left_out })
    expect(skippedKitParts([g(1, 1), g(4, 1), g(10, 4), g(2, 2), g(5, 0)]).map(x => x.item_id)).toEqual(['2/2', '10/4', '4/1'])
  })
})

describe('pairShare', () => {
  it('ten opzichte van het minst geboekte van de twee', () => {
    const p: StatsPair = { a: 'A', a_kind: 'kit', a_bookings: 20, b: 'B', b_kind: 'item', b_bookings: 10, together: 9 }
    expect(pairShare(p)).toBe(0.9)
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
