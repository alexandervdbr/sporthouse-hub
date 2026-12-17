import { addDays } from './dates'

// Statistieken van de materiaalplanner (/materiaal/statistieken). De
// database telt (gear_stats, 0104); hier alleen wat de pagina erbovenop
// doet: periodes kiezen, bezetting, sorteren, de investeringstips en CSV.

export interface StatsItem {
  id: string
  name: string
  model: string | null
  status: string
  category_id: string
  category: string
  color: string
  kit: { id: string; name: string } | null
  days: number
  bookings: number
  /** Dagen waarop het item via een kit geboekt was. */
  kit_days: number
}

export interface StatsKit {
  id: string
  name: string
  dissolved: boolean
  category_id: string
  category: string
  color: string
  items: number
  days: number
  bookings: number
}

export interface StatsModel {
  key: string
  model: string
  /** Items van dit model die in dienst zijn. */
  units: number
  category_id: string
  category: string
  color: string
  days: number
  /** Dagen waarop elk item van het model geboekt was. */
  all_taken_days: number
  /** Meeste items van dit model tegelijk geboekt. */
  peak: number
  bookings: number
}

export interface StatsPerson {
  name: string
  is_client: boolean
  bookings: number
  /** Dagen waarop die persoon iets geboekt had (0105). */
  days: number
  /** Elk item apart per dag. */
  item_days: number
}

export interface GearStats {
  start: string
  end: string
  days: number
  /** booking_days: elke boeking telt één keer per dag (0105); item_days: elk item apart. */
  totals: { bookings: number; booking_days: number; item_days: number; people: number }
  items: StatsItem[]
  kits: StatsKit[]
  models: StatsModel[]
  people: StatsPerson[]
  months: { month: string; item_days: number; bookings: number; booking_days: number }[]
  weekdays: { dow: number; item_days: number; booking_days: number }[]
}

// ─── Periode ─────────────────────────────────────────────────────────────────

export type RangePreset = '30d' | '3m' | '12m' | 'year' | 'all' | 'custom'

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: '30d',  label: '30 dagen' },
  { value: '3m',   label: '3 maanden' },
  { value: '12m',  label: '12 maanden' },
  { value: 'year', label: 'Dit jaar' },
  { value: 'all',  label: 'Alles' },
  { value: 'custom', label: 'Zelf kiezen' },
]

function monthsBack(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const target = new Date(Date.UTC(y, m - 1 - months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, lastDay))
  return target.toISOString().slice(0, 10)
}

/**
 * Begin en einde van een vaste periode, tot en met vandaag. Statistieken gaan
 * over wat gebruikt is, niet over wat gepland staat. start null = vanaf de
 * eerste boeking (de database vult het in).
 */
export function presetRange(preset: Exclude<RangePreset, 'custom'>, today: string): { start: string | null; end: string } {
  switch (preset) {
    case '30d':  return { start: addDays(today, -29), end: today }
    case '3m':   return { start: addDays(monthsBack(today, 3), 1), end: today }
    case '12m':  return { start: addDays(monthsBack(today, 12), 1), end: today }
    case 'year': return { start: `${today.slice(0, 4)}-01-01`, end: today }
    case 'all':  return { start: null, end: today }
  }
}

// ─── Getallen ────────────────────────────────────────────────────────────────

/** Bezetting: geboekte dagen ÷ dagen in de periode, 0–1. */
export function occupancy(days: number, periodDays: number): number {
  if (periodDays <= 0) return 0
  return Math.min(1, days / periodDays)
}

export function formatPercent(fraction: number): string {
  const pct = fraction * 100
  if (pct > 0 && pct < 1) return '<1%'
  return `${Math.round(pct)}%`
}

export type StatsView = 'items' | 'kits' | 'models'
export type SortKey = 'name' | 'days' | 'bookings' | 'occupancy' | 'all_taken_days'

/** Een rij van de grote tabel, hetzelfde voor items, kits en modellen. */
export interface StatsRow {
  id: string
  name: string
  sub: string | null
  category_id: string
  category: string
  color: string
  days: number
  bookings: number
  all_taken_days: number | null
  muted: boolean
}

export function rowsFor(view: StatsView, data: GearStats): StatsRow[] {
  if (view === 'items') {
    return data.items.map(i => ({
      id: i.id, name: i.name,
      sub: [i.model, i.kit ? `in ${i.kit.name}` : null].filter(Boolean).join(' · ') || null,
      category_id: i.category_id, category: i.category, color: i.color,
      days: i.days, bookings: i.bookings, all_taken_days: null,
      muted: i.status === 'uit_dienst',
    }))
  }
  if (view === 'kits') {
    return data.kits.map(k => ({
      id: k.id, name: k.name,
      sub: `${k.items} ${k.items === 1 ? 'item' : 'items'}${k.dissolved ? ' · opgeheven' : ''}`,
      category_id: k.category_id, category: k.category, color: k.color,
      days: k.days, bookings: k.bookings, all_taken_days: null,
      muted: k.dissolved,
    }))
  }
  return data.models.map(m => ({
    id: m.key, name: m.model,
    sub: `${m.units} in dienst${m.peak > 0 ? ` · max. ${m.peak} tegelijk` : ''}`,
    category_id: m.category_id, category: m.category, color: m.color,
    days: m.days, bookings: m.bookings, all_taken_days: m.all_taken_days,
    muted: m.units === 0,
  }))
}

export function sortRows(rows: StatsRow[], key: SortKey, dir: 'asc' | 'desc'): StatsRow[] {
  const sign = dir === 'asc' ? 1 : -1
  const value = (r: StatsRow): number | string =>
    key === 'name' ? r.name.toLocaleLowerCase('nl')
      : key === 'bookings' ? r.bookings
        : key === 'all_taken_days' ? (r.all_taken_days ?? -1)
          : r.days // dagen en bezetting sorteren hetzelfde
  return [...rows].sort((a, b) => {
    const va = value(a), vb = value(b)
    if (va < vb) return -sign
    if (va > vb) return sign
    return a.name.localeCompare(b.name, 'nl')
  })
}

// ─── Investeringstips ────────────────────────────────────────────────────────

/** Modellen die op minstens één dag helemaal weg waren, meest eerst. */
export function shortages(models: StatsModel[], limit = 5): StatsModel[] {
  return models
    .filter(m => m.units > 0 && m.all_taken_days > 0)
    .sort((a, b) => b.all_taken_days - a.all_taken_days || b.days - a.days || a.model.localeCompare(b.model, 'nl'))
    .slice(0, limit)
}

/**
 * Items in dienst die (bijna) niet gebruikt werden: hooguit `threshold` van
 * de periode bezet. Minst gebruikt eerst. Defecte items tellen niet: die kon
 * niemand boeken.
 */
export function rarelyUsed(items: StatsItem[], periodDays: number, threshold = 0.05): StatsItem[] {
  return items
    .filter(i => i.status !== 'uit_dienst' && i.status !== 'defect' && occupancy(i.days, periodDays) <= threshold)
    .sort((a, b) => a.days - b.days || a.bookings - b.bookings || a.name.localeCompare(b.name, 'nl'))
}

// ─── Labels ──────────────────────────────────────────────────────────────────

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
export const WEEKDAYS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo']

/** '2026-11' → "nov '26" */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-')
  return `${MONTHS[Number(m) - 1] ?? m} '${y.slice(2)}`
}

// ─── CSV ─────────────────────────────────────────────────────────────────────

function csvCell(value: string | number | null): string {
  if (value === null) return ''
  const s = String(value)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * De tabel als CSV voor Excel (puntkomma, zoals Excel in België verwacht;
 * met BOM zodat é en ë goed openen).
 */
export function toCsv(view: StatsView, rows: StatsRow[], periodDays: number): string {
  const header = ['Naam', view === 'items' ? 'Model / kit' : 'Info', 'Categorie', 'Dagen gebruikt', 'Boekingen', 'Bezetting (%)']
  if (view === 'models') header.push('Dagen alles weg')
  const lines = rows.map(r => {
    const cells: (string | number | null)[] = [
      r.name, r.sub, r.category, r.days, r.bookings, Math.round(occupancy(r.days, periodDays) * 100),
    ]
    if (view === 'models') cells.push(r.all_taken_days)
    return cells.map(csvCell).join(';')
  })
  return '﻿' + [header.map(csvCell).join(';'), ...lines].join('\r\n')
}
