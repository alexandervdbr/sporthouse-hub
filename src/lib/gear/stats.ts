import { addDays } from './dates'

// Statistieken van de materiaalplanner (/materiaal/statistieken). De
// database telt (gear_stats, 0104–0106); hier alleen wat de pagina erbovenop
// doet: periodes kiezen, de ranglijst samenstellen, de tekorten en CSV.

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
  /** Dagen en boekingen waarin het item los zat, niet via een kit (0106). */
  loose_days: number
  loose_bookings: number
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
  /** Wat die persoon boekte: kits en losse items, meest eerst (hooguit 15). */
  units: { id: string; name: string; is_kit: boolean; days: number }[]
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

export type RangePreset = 'all' | 'year' | '6m' | 'month' | 'custom'

// Dezelfde keuzes als de oude planner, plus zelf kiezen.
export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: 'all',    label: 'Alles' },
  { value: 'year',   label: 'Dit jaar' },
  { value: '6m',     label: 'Laatste 6 maanden' },
  { value: 'month',  label: 'Deze maand' },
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
    case 'all':   return { start: null, end: today }
    case 'year':  return { start: `${today.slice(0, 4)}-01-01`, end: today }
    case '6m':    return { start: addDays(monthsBack(today, 6), 1), end: today }
    case 'month': return { start: `${today.slice(0, 7)}-01`, end: today }
  }
}

// ─── Ranglijst ───────────────────────────────────────────────────────────────

/** Eén regel van de ranglijst: een kit of een item. */
export interface RankRow {
  id: string
  kind: 'kit' | 'item'
  name: string
  note: string | null
  category: string
  color: string
  days: number
  bookings: number
  /** Kan niet geboekt worden (defect, uit dienst, opgeheven): telt niet als "minst gebruikt". */
  unavailable: boolean
}

const byUse = (a: RankRow, b: RankRow) =>
  b.days - a.days || b.bookings - a.bookings || a.name.localeCompare(b.name, 'nl')

/**
 * Wat mensen echt boeken, zoals de oude planner telde: kits als geheel, en
 * items die los geboekt werden (niet via een kit). Een item dat in een kit
 * zit, staat er alleen bij als het ook eens los mee ging.
 */
export function bookedUnits(data: GearStats): RankRow[] {
  const kits: RankRow[] = data.kits
    .filter(k => !k.dissolved || k.days > 0)
    .map(k => ({
      id: k.id, kind: 'kit', name: k.name,
      note: k.dissolved ? 'kit · opgeheven' : 'kit',
      category: k.category, color: k.color, days: k.days, bookings: k.bookings,
      unavailable: k.dissolved,
    }))
  const loose: RankRow[] = data.items
    .filter(i => i.kit ? i.loose_days > 0 : (i.status !== 'uit_dienst' || i.loose_days > 0))
    .map(i => ({
      id: i.id, kind: 'item', name: i.name,
      note: i.kit ? `los, uit ${i.kit.name}` : i.model,
      category: i.category, color: i.color, days: i.loose_days, bookings: i.loose_bookings,
      unavailable: i.status === 'defect' || i.status === 'uit_dienst',
    }))
  return [...kits, ...loose].sort(byUse)
}

/** Elk item apart, ook wat via een kit mee ging (batterijen, kaarten, …). */
export function allItems(data: GearStats): RankRow[] {
  return data.items
    .filter(i => i.status !== 'uit_dienst' || i.days > 0)
    .map(i => ({
      id: i.id, kind: 'item' as const, name: i.name,
      note: [i.model, i.kit ? `in ${i.kit.name}` : null].filter(Boolean).join(' · ') || null,
      category: i.category, color: i.color, days: i.days, bookings: i.bookings,
      unavailable: i.status === 'defect' || i.status === 'uit_dienst',
    }))
    .sort(byUse)
}

/** Meest gebruikt: de eerste met minstens één dag. */
export function mostUsed(rows: RankRow[]): RankRow | null {
  return [...rows].sort(byUse).find(r => r.days > 0) ?? null
}

/** Minst gebruikt: van wat geboekt kón worden, het minst. */
export function leastUsed(rows: RankRow[]): RankRow | null {
  const bookable = rows.filter(r => !r.unavailable)
  return bookable.sort((a, b) => a.days - b.days || a.bookings - b.bookings || a.name.localeCompare(b.name, 'nl'))[0] ?? null
}

/** Modellen die op minstens één dag helemaal weg waren, meest eerst. */
export function shortages(models: StatsModel[], limit = 5): StatsModel[] {
  return models
    .filter(m => m.units > 0 && m.all_taken_days > 0)
    .sort((a, b) => b.all_taken_days - a.all_taken_days || b.days - a.days || a.model.localeCompare(b.model, 'nl'))
    .slice(0, limit)
}

// ─── Labels ──────────────────────────────────────────────────────────────────

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
export const WEEKDAYS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo']

/** '2026-11' → "nov '26" */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-')
  return `${MONTHS[Number(m) - 1] ?? m} '${y.slice(2)}`
}

export const daysLabel = (n: number) => `${n} ${n === 1 ? 'dag' : 'dagen'}`

// ─── CSV ─────────────────────────────────────────────────────────────────────

function csvCell(value: string | number | null): string {
  if (value === null) return ''
  const s = String(value)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * De ranglijst als CSV voor Excel (puntkomma, zoals Excel in België verwacht;
 * met BOM zodat é en ë goed openen).
 */
export function toCsv(rows: RankRow[]): string {
  const header = ['Naam', 'Info', 'Categorie', 'Dagen', 'Boekingen']
  const lines = rows.map(r => [r.name, r.note, r.category, r.days, r.bookings].map(csvCell).join(';'))
  return '\uFEFF' + [header.map(csvCell).join(';'), ...lines].join('\r\n')
}
