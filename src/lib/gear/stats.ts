import { addDays } from './dates'

// Statistieken van de materiaalplanner (/materiaal/statistieken). De
// database telt (gear_stats, 0104–0107); hier alleen wat de pagina erbovenop
// doet: periodes kiezen, bezetting, sorteren, de lijsten per vraag
// (bijkopen, wegdoen, …) en CSV.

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
  /** Laatste geboekte dag tot het einde van de periode (ook van ervoor); null = nooit. */
  last_used: string | null
  /** Sinds wanneer het item in de catalogus staat. */
  since: string
  /** Keren dat het in de periode defect of beperkt werd gemeld (vanuit ok). */
  breaks: number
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
  /** Dagen met nog maar één exemplaar vrij (alleen bij minstens twee in dienst). */
  near_days: number
  /** Meeste items van dit model tegelijk geboekt. */
  peak: number
  bookings: number
  /** Defect- of beperktmeldingen van items van dit model in de periode. */
  breaks: number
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

export interface StatsTotals {
  bookings: number
  /** Elke boeking telt één keer per dag (0105). */
  booking_days: number
  /** Elk item apart per dag. */
  item_days: number
  people: number
  /** Dagen waarop minstens één model met minstens twee in dienst helemaal weg was (0107). */
  short_days: number
}

/** Twee dingen (kit, of model / los item) die vaak samen geboekt worden. */
export interface StatsPair {
  a: string
  a_kind: 'kit' | 'item'
  a_bookings: number
  b: string
  b_kind: 'kit' | 'item'
  b_bookings: number
  together: number
}

/** Een kitonderdeel dat bij het boeken van de kit soms thuisblijft. */
export interface StatsKitGap {
  kit_id: string
  kit: string
  item_id: string
  item: string
  kit_bookings: number
  left_out: number
}

/** Boekingen die in de periode beginnen; geannuleerde apart. */
export interface StatsBehaviour {
  bookings: number
  /** Mediaan van het aantal dagen tussen ingeven en de begindatum (achteraf = 0). */
  lead_median: number | null
  /** Op de dag zelf of de dag ervoor ingegeven. */
  last_minute: number
  /** Ingegeven na de begindatum. */
  after_the_fact: number
  /** Minstens een week op voorhand. */
  ahead: number
  avg_length: number | null
  cancelled: number
  /** Geannuleerd op de dag ervoor of later. */
  cancelled_late: number
}

export interface GearStats {
  start: string
  end: string
  days: number
  /** Eerste boeking ooit (niet geannuleerd); null als er nog geen is. */
  first_booking: string | null
  totals: StatsTotals
  /** Dezelfde totalen voor de even lange periode ervoor; null bij "Alles" en in het zijpaneel. */
  previous: (StatsTotals & { start: string; end: string }) | null
  items: StatsItem[]
  kits: StatsKit[]
  models: StatsModel[]
  people: StatsPerson[]
  pairs: StatsPair[]
  kit_gaps: StatsKitGap[]
  behaviour: StatsBehaviour | null
  clients: { id: string; name: string; bookings: number; booking_days: number }[]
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

// ─── Vergelijking met de vorige periode ──────────────────────────────────────

/** Verschil met de vorige periode; null als er niets te vergelijken valt. */
export function trend(current: number, previous: number | null | undefined): { delta: number; pct: number | null } | null {
  if (previous === null || previous === undefined) return null
  return { delta: current - previous, pct: previous === 0 ? null : (current - previous) / previous }
}

/**
 * De vorige periode, alleen als de planner toen al gebruikt werd: een
 * vergelijking met een periode van vóór de eerste boeking zegt niets.
 */
export function comparablePrevious(data: GearStats): GearStats['previous'] {
  const p = data.previous
  if (!p || !data.first_booking || p.start < data.first_booking) return null
  return p
}

// ─── Bijkopen? ───────────────────────────────────────────────────────────────

/**
 * Modellen waarvan er minstens twee in dienst zijn en die helemaal weg waren
 * of op hun laatste exemplaar zaten: meest "alles weg" eerst. Wat er maar één
 * keer is, is altijd "alles weg" zodra het geboekt is; dat zegt niets.
 */
export function buyCandidates(models: StatsModel[]): StatsModel[] {
  return models
    .filter(m => m.units >= 2 && (m.all_taken_days > 0 || m.near_days > 0))
    .sort((a, b) => b.all_taken_days - a.all_taken_days || b.near_days - a.near_days || a.model.localeCompare(b.model, 'nl'))
}

/** Items die in de periode defect of beperkt gemeld werden, vaakst eerst. */
export function fragileItems(items: StatsItem[]): StatsItem[] {
  return items
    .filter(i => i.breaks > 0)
    .sort((a, b) => b.breaks - a.breaks || a.name.localeCompare(b.name, 'nl'))
}

// ─── Wegdoen? ────────────────────────────────────────────────────────────────

export interface UnusedItem { item: StatsItem; never: boolean }

/**
 * Items in dienst die in de hele periode niet geboekt werden: eerst wat nog
 * nooit geboekt werd, dan wat het langst geleden was. Defect telt niet: dat
 * kon niemand boeken.
 */
export function unusedItems(items: StatsItem[]): UnusedItem[] {
  return items
    .filter(i => i.days === 0 && i.status !== 'uit_dienst' && i.status !== 'defect')
    .map(i => ({ item: i, never: i.last_used === null }))
    .sort((a, b) => Number(b.never) - Number(a.never)
      || (a.item.last_used ?? '').localeCompare(b.item.last_used ?? '')
      || a.item.name.localeCompare(b.item.name, 'nl'))
}

/** Modellen met meer exemplaren dan er ooit tegelijk nodig waren: meeste overschot eerst. */
export function spareModels(models: StatsModel[]): StatsModel[] {
  return models
    .filter(m => m.units >= 2 && m.peak < m.units)
    .sort((a, b) => (b.units - b.peak) - (a.units - a.peak) || a.model.localeCompare(b.model, 'nl'))
}

/** Kitonderdelen die soms thuisbleven, bij minstens twee kitboekingen; vaakst (in verhouding) eerst. */
export function skippedKitParts(gaps: StatsKitGap[], minBookings = 2): StatsKitGap[] {
  return gaps
    .filter(g => g.kit_bookings >= minBookings && g.left_out > 0)
    .sort((a, b) => b.left_out / b.kit_bookings - a.left_out / a.kit_bookings || b.left_out - a.left_out
      || a.kit.localeCompare(b.kit, 'nl') || a.item.localeCompare(b.item, 'nl'))
}

// ─── Samen geboekt ───────────────────────────────────────────────────────────

/** Hoe vaak het minst geboekte van de twee samen met het andere ging, 0–1. */
export function pairShare(p: StatsPair): number {
  const base = Math.min(p.a_bookings, p.b_bookings)
  return base > 0 ? Math.min(1, p.together / base) : 0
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
