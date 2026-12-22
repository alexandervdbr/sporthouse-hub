// Het tabblad Verlof: wie is er de komende twaalf maanden weg, en wanneer
// zijn dat er veel tegelijk. Alleen lezen — verlof ingeven gebeurt in de
// planning zelf, dit maakt van die losse dagen periodes.

import { splitThuis } from './planning-status'

// Ziek staat er bewust niet bij: dat plan je niet, en het hoort niet in een
// overzicht dat iedereen met de planning ziet.
export const VERLOF_STATUSSEN = ['VERLOF', 'RECUP']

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

export interface Periode {
  status: string
  helft: VerlofHelft
  // Alleen de echt ingevulde dagen: een overbrugd weekend zit er niet in.
  dagen: number[]
  // Loopt door uit de vorige of naar de volgende maand.
  uitVorige: boolean
  naarVolgende: boolean
}

export interface Drukte { max: number; dagen: number[] }

const DAG_MS = 86_400_000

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

function maandVan(nr: number): string {
  return maandSleutel(vanDagNr(nr))
}

export function schuifMaand(m: Maand, delta: number): Maand {
  const i = m.year * 12 + (m.month - 1) + delta
  return { year: Math.floor(i / 12), month: (i % 12) + 1 }
}

export function twaalfMaanden(start: Maand): Maand[] {
  return Array.from({ length: 12 }, (_, i) => schuifMaand(start, i))
}

// Als .or()-filter voor PostgREST: per jaar het stuk dat in beeld is.
export function maandenFilter(maanden: Maand[]): string {
  const perJaar = new Map<number, number[]>()
  for (const m of maanden) perJaar.set(m.year, [...(perJaar.get(m.year) ?? []), m.month])
  return [...perJaar.entries()]
    .map(([y, ms]) => `and(year.eq.${y},month.gte.${Math.min(...ms)},month.lte.${Math.max(...ms)})`)
    .join(',')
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

// De periodes van één persoon, geknipt per maand (sleutel: maandSleutel).
// Een halve dag blijft apart staan, anders verdwijnt de helft in de reeks.
export function periodesPerMaand(dagen: VerlofDag[]): Map<string, Periode[]> {
  const blokken: VerlofDag[][] = []
  for (const d of dagen) {
    const blok = blokken[blokken.length - 1]
    const vorige = blok?.[blok.length - 1]
    if (vorige && vorige.helft === 'dag' && d.helft === 'dag'
      && vorige.status === d.status && sluitAan(vorige.nr, d.nr)) blok.push(d)
    else blokken.push([d])
  }

  const out = new Map<string, Periode[]>()
  for (const blok of blokken) {
    const stukken = new Map<string, number[]>()
    for (const d of blok) {
      const k = maandVan(d.nr)
      stukken.set(k, [...(stukken.get(k) ?? []), d.nr])
    }
    const lijst = [...stukken.entries()]
    lijst.forEach(([k, nrs], i) => {
      const p: Periode = {
        status: blok[0].status, helft: blok[0].helft, dagen: nrs,
        uitVorige: i > 0, naarVolgende: i < lijst.length - 1,
      }
      out.set(k, [...(out.get(k) ?? []), p])
    })
  }
  return out
}

// Hoeveel mensen er per maand hoogstens op hetzelfde moment weg zijn, en op
// welke dagen. Per helft geteld: iemand die 's morgens weg is en iemand die
// 's middags weg is, zijn niet tegelijk weg.
export function druktePerMaand(dagen: VerlofDag[], wie: Set<string>): Map<string, Drukte> {
  const perDag = new Map<number, { vm: Set<string>; nm: Set<string> }>()
  for (const d of dagen) {
    if (!wie.has(d.contactId)) continue
    let t = perDag.get(d.nr)
    if (!t) { t = { vm: new Set(), nm: new Set() }; perDag.set(d.nr, t) }
    if (d.helft !== 'nm') t.vm.add(d.contactId)
    if (d.helft !== 'vm') t.nm.add(d.contactId)
  }
  const out = new Map<string, Drukte>()
  for (const [nr, t] of [...perDag.entries()].sort((a, b) => a[0] - b[0])) {
    const n = Math.max(t.vm.size, t.nm.size)
    const k = maandVan(nr)
    const tot = out.get(k)
    if (!tot || n > tot.max) out.set(k, { max: n, dagen: [nr] })
    else if (n === tot.max) tot.dagen.push(nr)
  }
  return out
}

// "25–29" of "3": dagnummers binnen één maand, de kolom zegt al welke.
export function dagenLabel(nrs: number[]): string {
  const a = vanDagNr(nrs[0]).day
  const b = vanDagNr(nrs[nrs.length - 1]).day
  return a === b ? `${a}` : `${a}–${b}`
}

export function periodeLabel(p: Periode): string {
  const half = p.helft === 'dag' ? '' : ' ½'
  return `${p.uitVorige ? '← ' : ''}${dagenLabel(p.dagen)}${half}${p.naarVolgende ? ' →' : ''}`
}
