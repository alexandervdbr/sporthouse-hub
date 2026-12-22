import { describe, it, expect } from 'vitest'
import {
  dagNr, vanDagNr, verlofDagen, periodesPerMaand, periodeLabel, druktePerMaand,
  twaalfMaanden, schuifMaand, maandenFilter, dagenLabel, reeksen, type VerlofRij,
} from '@/lib/planning-verlof'

const rij = (year: number, month: number, day: number, extra: Partial<VerlofRij> = {}): VerlofRij =>
  ({ year, month, day, contact_id: 'a', value: 'VERLOF', value_pm: null, ...extra })
const reeks = (y: number, m: number, van: number, tot: number, extra: Partial<VerlofRij> = {}) =>
  Array.from({ length: tot - van + 1 }, (_, i) => rij(y, m, van + i, extra))
const labels = (rows: VerlofRij[]) => Object.fromEntries(
  [...periodesPerMaand(verlofDagen(rows))].map(([k, ps]) => [k, ps.map(periodeLabel)]))

describe('verlofDagen', () => {
  it('neemt verlof en recup, hoofdletterongevoelig, en niets anders', () => {
    const uit = verlofDagen([rij(2027, 1, 4), rij(2027, 1, 5, { value: 'Recup' }), rij(2027, 1, 6, { value: 'ZIEK' }), rij(2027, 1, 7, { value: 'PS' })])
    expect(uit.map(d => d.status)).toEqual(['VERLOF', 'RECUP'])
  })

  it('herkent welke helft iemand weg is', () => {
    const uit = verlofDagen([
      rij(2027, 1, 4, { value_pm: 'PS' }),
      rij(2027, 1, 5, { value: 'PS', value_pm: 'VERLOF' }),
      rij(2027, 1, 6, { value_pm: 'RECUP' }),
    ])
    expect(uit.map(d => d.helft)).toEqual(['vm', 'nm', 'dag'])
  })
})

describe('periodesPerMaand', () => {
  it('maakt één periode van opeenvolgende dagen', () => {
    expect(labels(reeks(2027, 1, 25, 29))).toEqual({ '2027-1': ['25–29'] })
  })

  it('overbrugt een weekend, maar geen gewone werkdag', () => {
    // 5 februari 2027 is een vrijdag.
    expect(labels([rij(2027, 2, 5), rij(2027, 2, 8), rij(2027, 2, 10)])).toEqual({ '2027-2': ['5–8', '10'] })
  })

  it('knipt op de maandgrens en over de jaarwissel', () => {
    expect(labels([...reeks(2026, 12, 28, 31), rij(2027, 1, 1)])).toEqual({ '2026-12': ['28–31 →'], '2027-1': ['← 1'] })
  })

  it('houdt halve dagen en andere statussen apart', () => {
    expect(labels([rij(2027, 1, 4), rij(2027, 1, 5, { value_pm: 'PS' }), rij(2027, 1, 6, { value: 'RECUP' })]))
      .toEqual({ '2027-1': ['4', '5 ½', '6'] })
  })
})

describe('druktePerMaand', () => {
  it('geeft het hoogste aantal tegelijk en op welke dagen', () => {
    const dagen = verlofDagen([...reeks(2027, 2, 1, 5), ...reeks(2027, 2, 3, 4, { contact_id: 'b' }), rij(2027, 2, 3, { contact_id: 'c' })])
    const uit = druktePerMaand(dagen, new Set(['a', 'b'])).get('2027-2')!
    expect(uit.max).toBe(2)
    expect(reeksen(uit.dagen).map(dagenLabel)).toEqual(['3–4'])
  })

  it('telt voormiddag en namiddag niet als tegelijk', () => {
    const dagen = verlofDagen([
      rij(2027, 2, 3, { value_pm: 'PS' }),
      rij(2027, 2, 3, { contact_id: 'b', value: 'PS', value_pm: 'VERLOF' }),
    ])
    expect(druktePerMaand(dagen, new Set(['a', 'b'])).get('2027-2')!.max).toBe(1)
  })
})

describe('maanden', () => {
  it('schuift over de jaargrens, in beide richtingen', () => {
    expect(schuifMaand({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 })
    expect(schuifMaand({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 })
  })

  it('filtert per jaar op het stuk in beeld', () => {
    expect(maandenFilter(twaalfMaanden({ year: 2026, month: 12 })))
      .toBe('and(year.eq.2026,month.gte.12,month.lte.12),and(year.eq.2027,month.gte.1,month.lte.11)')
  })

  it('rekent dagnummers heen en terug', () => {
    expect(vanDagNr(dagNr(2027, 3, 28))).toEqual({ year: 2027, month: 3, day: 28, weekdag: 0 })
  })
})
