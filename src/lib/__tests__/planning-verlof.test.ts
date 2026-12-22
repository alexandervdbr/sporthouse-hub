import { describe, it, expect } from 'vitest'
import {
  dagNr, vanDagNr, verlofDagen, periodes, periodeLabel, druktePerDag, piek, maandVenster,
  dagenLabel, reeksen, type VerlofRij,
} from '@/lib/planning-verlof'

const rij = (year: number, month: number, day: number, extra: Partial<VerlofRij> = {}): VerlofRij =>
  ({ year, month, day, contact_id: 'a', value: 'VERLOF', value_pm: null, ...extra })
const reeks = (y: number, m: number, van: number, tot: number, extra: Partial<VerlofRij> = {}) =>
  Array.from({ length: tot - van + 1 }, (_, i) => rij(y, m, van + i, extra))
const labels = (rows: VerlofRij[]) => periodes(verlofDagen(rows)).map(periodeLabel)

describe('verlofDagen', () => {
  it('neemt verlof, recup en feestdag, hoofdletterongevoelig, en niets anders', () => {
    const uit = verlofDagen([rij(2027, 1, 4), rij(2027, 1, 5, { value: 'Recup' }), rij(2027, 1, 6, { value: 'ZIEK' }), rij(2027, 1, 7, { value: 'PS' }), rij(2027, 1, 8, { value: 'Feestdag' })])
    expect(uit.map(d => d.status)).toEqual(['VERLOF', 'RECUP', 'FEESTDAG'])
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

describe('periodes', () => {
  it('maakt één periode van opeenvolgende dagen', () => {
    expect(labels(reeks(2027, 1, 25, 29))).toEqual(['25–29'])
  })

  it('overbrugt een weekend, maar geen gewone werkdag', () => {
    // 5 februari 2027 is een vrijdag.
    expect(labels([rij(2027, 2, 5), rij(2027, 2, 8), rij(2027, 2, 10)])).toEqual(['5–8', '10'])
  })

  it('loopt door over een maand- en jaargrens', () => {
    expect(labels([...reeks(2026, 11, 26, 30), rij(2026, 12, 1)])).toEqual(['26 nov – 1 dec'])
    expect(labels([...reeks(2026, 12, 28, 31), rij(2027, 1, 1)])).toEqual(['28 dec – 1 jan'])
  })

  it('neemt verschillende soorten samen als ze aansluiten, en onthoudt welke', () => {
    const uit = periodes(verlofDagen([
      rij(2026, 12, 23, { value: 'RECUP' }), rij(2026, 12, 24, { value: 'RECUP' }),
      rij(2026, 12, 25), rij(2026, 12, 27, { value: 'RECUP' }), rij(2026, 12, 29),
    ]))
    expect(uit.map(periodeLabel)).toEqual(['23–27', '29'])
    expect(uit[0].stukken.map(s => `${s.status} ${periodeLabel(s)}`)).toEqual(['RECUP 23–24', 'VERLOF 25', 'RECUP 27'])
  })

  it('laat een feestdag midden in verlof de periode niet breken', () => {
    expect(labels([rij(2026, 12, 24), rij(2026, 12, 25, { value: 'FEESTDAG' }), rij(2026, 12, 28)])).toEqual(['24–28'])
  })

  it('houdt halve dagen apart', () => {
    expect(labels([rij(2027, 1, 4), rij(2027, 1, 5, { value_pm: 'PS' }), rij(2027, 1, 6, { value: 'RECUP' })]))
      .toEqual(['4', '5 ½', '6'])
  })
})

describe('drukte', () => {
  const feb = maandVenster({ year: 2027, month: 2 })

  it('geeft het hoogste aantal tegelijk en op welke dagen', () => {
    const dagen = verlofDagen([...reeks(2027, 2, 1, 5), ...reeks(2027, 2, 3, 4, { contact_id: 'b' }), rij(2027, 2, 3, { contact_id: 'c' })])
    const uit = piek(druktePerDag(dagen, new Set(['a', 'b'])), feb.van, feb.tot)!
    expect(uit.max).toBe(2)
    expect(reeksen(uit.dagen).map(dagenLabel)).toEqual(['3–4'])
  })

  it('telt voormiddag en namiddag niet als tegelijk', () => {
    const dagen = verlofDagen([
      rij(2027, 2, 3, { value_pm: 'PS' }),
      rij(2027, 2, 3, { contact_id: 'b', value: 'PS', value_pm: 'VERLOF' }),
    ])
    expect(piek(druktePerDag(dagen, new Set(['a', 'b'])), feb.van, feb.tot)!.max).toBe(1)
  })

  it('kijkt niet buiten het venster', () => {
    expect(piek(druktePerDag(verlofDagen([rij(2027, 3, 1)]), new Set(['a'])), feb.van, feb.tot)).toBeNull()
  })
})

describe('dagNr', () => {
  it('rekent dagnummers heen en terug', () => {
    expect(vanDagNr(dagNr(2027, 3, 28))).toEqual({ year: 2027, month: 3, day: 28, weekdag: 0 })
  })
})
