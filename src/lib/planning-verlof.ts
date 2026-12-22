// Het tabblad Verlof: wie is er dit jaar weg, en wanneer zijn dat er
// veel tegelijk. Alleen lezen — verlof ingeven gebeurt in de
// planning zelf, dit maakt van die losse dagen periodes.

import { splitThuis } from './planning-status'

// Ziek staat er bewust niet bij: dat plan je niet, en het hoort niet in een
// overzicht dat iedereen met de planning ziet.
export const VERLOF_STATUSSEN = ['VERLOF', 'RECUP', 'FEESTDAG']

export interface Maand { year: number; month: number }

export interface VerlofRij {
  year: number
  month: number
  day: number
  contact_id: string
  value: string
  value_pm: string | null
}

export type VerlofHelft = 'dag' | 'vm' | 'nm'

export interface VerlofDag {
  contactId: string
  // Doorlopend dagnummer, los van tijdzones en zomertijd. Zie dagNr.
  nr: number
  status: string
  helft: VerlofHelft
}

// Eén aaneengesloten stuk verlof, van de eerste tot en met de laatste dag. Mag
// over een maand- of jaargrens lopen: het is één periode, dus één balk.
export interface Periode {
  helft: VerlofHelft
  van: number
  tot: number
  stukken: Stuk[]
}

// Opeenvolgende dagen van dezelfde soort binnen een periode.
export interface Stuk { status: string; van: number; tot: number }

export interface Drukte { max: number; dagen: number[] }

const DAG_MS = 86_400_000
export const MAAND_KORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']

export function dagNr(year: number, month: number, day: number): number {
  return Math.round(Date.UTC(year, month - 1, day) / DAG_MS)
}

export function vanDagNr(nr: number): { year: number; month: number; day: number; weekdag: number } {
  const d = new Date(nr * DAG_MS)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekdag: d.getUTCDay() }
}

export function maandSleutel(m: Maand): string {
  return `${m.year}-${m.month}`
}

export function maandVenster(m: Maand): { van: number; tot: number } {
  const na = m.month === 12 ? dagNr(m.year + 1, 1, 1) : dagNr(m.year, m.month + 1, 1)
  return { van: dagNr(m.year, m.month, 1), tot: na - 1 }
}

// Het jaar plus de maand ervoor en erna, als .or()-filter: zo weten we of
// verlof rond nieuwjaar doorloopt.
export function jaarFilter(year: number): string {
  return `year.eq.${year},and(year.eq.${year - 1},month.eq.12),and(year.eq.${year + 1},month.eq.1)`
}

export function maandenVan(year: number): Maand[] {
  return Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1 }))
}

// Eén dag per rij. Verlof in de voormiddag en recup in de namiddag is samen
// een hele dag weg, en staat er onder de eerste van de twee.
export function verlofDagen(rows: VerlofRij[]): VerlofDag[] {
  const statusVan = (v: string | null) => {
    const s = splitThuis((v ?? '').trim()).base.toUpperCase()
    return VERLOF_STATUSSEN.includes(s) ? s : null
  }
  const out: VerlofDag[] = []
  for (const r of rows) {
    const vm = statusVan(r.value)
    const nm = r.value_pm?.trim() ? statusVan(r.value_pm) : vm
    const status = vm ?? nm
    if (!status) continue
    out.push({
      contactId: r.contact_id,
      nr: dagNr(r.year, r.month, r.day),
      status,
      helft: vm && nm ? 'dag' : vm ? 'vm' : 'nm',
    })
  }
  return out.sort((a, b) => a.nr - b.nr)
}

// Sluiten twee dagen op elkaar aan? Ook als er enkel een weekend tussen zit:
// de ene collega vult dat in, de andere niet, en het is hetzelfde verlof.
function sluitAan(a: number, b: number): boolean {
  for (let nr = a + 1; nr < b; nr++) {
    const { weekdag } = vanDagNr(nr)
    if (weekdag !== 0 && weekdag !== 6) return false
  }
  return true
}

// Gesorteerde dagnummers als reeksen.
export function reeksen(nrs: number[]): number[][] {
  const out: number[][] = []
  for (const nr of nrs) {
    const laatste = out[out.length - 1]
    if (laatste && sluitAan(laatste[laatste.length - 1], nr)) laatste.push(nr)
    else out.push([nr])
  }
  return out
}

// De periodes van één persoon: alles wat aansluit is één periode, ook als het
// deels verlof en deels recup is. De vraag is wanneer iemand weg is; welke
// soort het was blijft per stuk bewaard. Een halve dag blijft apart staan,
// want dan is iemand niet de hele dag weg.
export function periodes(dagen: VerlofDag[]): Periode[] {
  const out: Periode[] = []
  for (const d of dagen) {
    const p = out[out.length - 1]
    if (!p || p.helft !== 'dag' || d.helft !== 'dag' || !sluitAan(p.tot, d.nr)) {
      out.push({ helft: d.helft, van: d.nr, tot: d.nr, stukken: [{ status: d.status, van: d.nr, tot: d.nr }] })
      continue
    }
    const stuk = p.stukken[p.stukken.length - 1]
    p.tot = d.nr
    if (stuk.status === d.status) stuk.tot = d.nr
    else p.stukken.push({ status: d.status, van: d.nr, tot: d.nr })
  }
  return out
}

export function overlapt(p: Periode, van: number, tot: number): boolean {
  return p.van <= tot && p.tot >= van
}

// Hoeveel mensen er per dag tegelijk weg zijn. Per helft geteld: iemand die
// 's morgens weg is en iemand die 's middags weg is, zijn niet tegelijk weg.
export function druktePerDag(dagen: VerlofDag[], wie: Set<string>): Map<number, number> {
  const perDag = new Map<number, { vm: Set<string>; nm: Set<string> }>()
  for (const d of dagen) {
    if (!wie.has(d.contactId)) continue
    let t = perDag.get(d.nr)
    if (!t) { t = { vm: new Set(), nm: new Set() }; perDag.set(d.nr, t) }
    if (d.helft !== 'nm') t.vm.add(d.contactId)
    if (d.helft !== 'vm') t.nm.add(d.contactId)
  }
  return new Map([...perDag].map(([nr, t]) => [nr, Math.max(t.vm.size, t.nm.size)]))
}

// De drukste dagen tussen twee dagnummers, of null als er niemand weg is.
export function piek(perDag: Map<number, number>, van: number, tot: number): Drukte | null {
  let uit: Drukte | null = null
  for (let nr = van; nr <= tot; nr++) {
    const n = perDag.get(nr) ?? 0
    if (n === 0) continue
    if (!uit || n > uit.max) uit = { max: n, dagen: [nr] }
    else if (n === uit.max) uit.dagen.push(nr)
  }
  return uit
}

// "25–29" of "3": dagnummers binnen één maand, de kolom zegt al welke.
export function dagenLabel(nrs: number[]): string {
  const a = vanDagNr(nrs[0]).day
  const b = vanDagNr(nrs[nrs.length - 1]).day
  return a === b ? `${a}` : `${a}–${b}`
}

// "25–29", of "26 nov – 1 dec" als de periode over een maandgrens loopt.
export function periodeLabel(p: { van: number; tot: number; helft?: VerlofHelft }): string {
  const a = vanDagNr(p.van)
  const b = vanDagNr(p.tot)
  if (a.month === b.month && a.year === b.year) {
    return dagenLabel([p.van, p.tot]) + (!p.helft || p.helft === 'dag' ? '' : ' ½')
  }
  const kort = (d: { day: number; month: number }) => `${d.day} ${MAAND_KORT[d.month - 1]}`
  return `${kort(a)} – ${kort(b)}`
}
