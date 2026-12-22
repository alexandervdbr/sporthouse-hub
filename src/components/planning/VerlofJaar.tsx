'use client'

import { useMemo } from 'react'
import { DUTCH_MONTHS, normName, type Person } from '@/lib/planning-config'
import {
  MAAND_KORT, dagenLabel, druktePerDag, maandVenster, maandenVan, overlapt, periodeLabel, piek, reeksen, vanDagNr,
  type Drukte, type Periode, type VerlofDag,
} from '@/lib/planning-verlof'
import { drukteKleur, periodeAchtergrond, periodeTitel } from './VerlofTijdlijn'

const NAAM_BREEDTE = 176
const LEEG_BREEDTE = 44

// Verlof over een maandgrens: van kolom i tot en met j, op een vrije lijn.
interface Over extends Periode { i: number; j: number; lijn: number }

export function PeriodeBlokje({ periode, kleuren, vandaag }: { periode: Periode; kleuren: Record<string, string>; vandaag: number }) {
  return (
    <span title={periodeTitel(periode)}
      className="rounded px-1.5 py-0.5 text-[11px] leading-tight font-medium tabular-nums text-white whitespace-nowrap"
      style={{ background: periodeAchtergrond(periode, kleuren), opacity: periode.tot < vandaag ? 0.6 : 1 }}>
      {periodeLabel(periode)}
    </span>
  )
}

function DrukteCijfer({ drukte }: { drukte: Drukte }) {
  const stukken = reeksen(drukte.dagen).map(dagenLabel)
  return (
    <span className="block truncate text-[11px] tabular-nums text-zinc-400" title={`Hoogstens ${drukte.max} tegelijk weg, op ${stukken.join(', ')}`}>
      <span className="font-semibold text-zinc-100">{drukte.max}</span> · {stukken.slice(0, 2).join(', ')}{stukken.length > 2 && '…'}
    </span>
  )
}

// Het jaar, met de datums voluit. Een maand zonder verlof is een smalle kolom,
// zodat de drukke maanden de plaats krijgen en het jaar op het scherm past.
// Verlof over een maandgrens is één blok over beide kolommen.
export default function VerlofJaar({ year, onZoom, people, dagen, perPersoon, totaal, zoek, kleuren, vandaag }: {
  year: number
  onZoom: (maand: number) => void
  people: Person[]
  dagen: VerlofDag[]
  perPersoon: Map<string, Periode[]>
  totaal: Map<number, number>
  zoek: string
  kleuren: Record<string, string>
  vandaag: number
}) {
  const maanden = useMemo(() => maandenVan(year).map(m => ({ ...m, ...maandVenster(m) })), [year])
  const begin = maanden[0].van
  const einde = maanden[11].tot

  // Per persoon: wat binnen één maand valt, en wat over een grens loopt.
  const rijen = useMemo(() => {
    const m = new Map<string, { perMaand: Periode[][]; over: Over[] }>()
    for (const [id, ps] of perPersoon) {
      const rij = { perMaand: maanden.map(() => [] as Periode[]), over: [] as Over[] }
      for (const p of ps) {
        if (!overlapt(p, begin, einde)) continue
        const i = maanden.findIndex(x => p.van >= x.van && p.tot <= x.tot)
        if (i >= 0) rij.perMaand[i].push(p)
        else {
          const van = Math.max(0, maanden.findIndex(x => p.van >= x.van && p.van <= x.tot))
          const eind = maanden.findIndex(x => p.tot >= x.van && p.tot <= x.tot)
          rij.over.push({ ...p, i: van, j: eind < 0 ? 11 : eind, lijn: 0 })
        }
      }
      // Op de bovenste lijn waar zijn maanden nog vrij zijn, zodat een rij
      // alleen hoger wordt als het echt niet anders kan.
      const bezet = [rij.perMaand.map(x => x.length > 0)]
      for (const o of rij.over) {
        while (bezet[o.lijn]?.slice(o.i, o.j + 1).some(Boolean)) o.lijn++
        bezet[o.lijn] ??= maanden.map(() => false)
        for (let k = o.i; k <= o.j; k++) bezet[o.lijn][k] = true
      }
      m.set(id, rij)
    }
    return m
  }, [perPersoon, maanden, begin, einde])

  // Breedte volgens de drukste persoon in die maand. Over iedereen berekend,
  // niet over de zoekresultaten: anders verspringen de kolommen bij het typen.
  const { kolommen, minBreedte } = useMemo(() => {
    const breedtes = maanden.map((m, i) => {
      let meeste = 0
      let rand = false
      for (const p of people) {
        const rij = rijen.get(p.id)
        if (!rij) continue
        meeste = Math.max(meeste, rij.perMaand[i].length)
        for (const o of rij.over) {
          if (!overlapt(o, m.van, m.tot)) continue
          meeste = Math.max(meeste, 1)
          if (o.van < begin || o.tot > einde) rand = true
        }
      }
      return { px: meeste === 0 ? LEEG_BREEDTE : rand ? 104 : 72, deel: Math.min(meeste, 6) }
    })
    // Een volledig leeg jaar: gewoon twaalf gelijke kolommen.
    const leeg = breedtes.every(b => b.deel === 0)
    return {
      kolommen: leeg
        ? 'repeat(12, minmax(0, 1fr))'
        : breedtes.map(b => b.deel === 0 ? `${b.px}px` : `minmax(${b.px}px, ${b.deel}fr)`).join(' '),
      minBreedte: breedtes.reduce((a, b) => a + b.px, 0),
    }
  }, [maanden, people, rijen, begin, einde])

  const afdelingen = useMemo(() => {
    const m = new Map<string, Person[]>()
    for (const p of people) m.set(p.dept, [...(m.get(p.dept) ?? []), p])
    // Drukte telt altijd de hele afdeling, ook als je op een naam zoekt.
    return [...m].map(([dept, leden]) => {
      const perDag = druktePerDag(dagen, new Set(leden.map(p => p.id)))
      return { dept, leden, drukte: maanden.map(x => piek(perDag, x.van, x.tot)) }
    })
  }, [people, dagen, maanden])

  const q = normName(zoek)
  const zichtbaar = afdelingen
    .map(a => ({ ...a, grootte: a.leden.length, leden: a.leden.filter(p => !q || normName(p.emp).includes(q)) }))
    .filter(a => a.leden.length > 0)

  const groep = useMemo(() => new Set(people.map(p => p.id)).size, [people])
  const hoogste = Math.max(4, piek(totaal, begin, einde)?.max ?? 0)
  const nu = vanDagNr(vandaag)
  const naamStijl = { width: NAAM_BREEDTE }
  const raster = { display: 'grid', gridTemplateColumns: kolommen } as const

  return (
    <div className="h-full overflow-auto rounded-xl border border-zinc-800">
      <div className="relative min-h-full" style={{ minWidth: NAAM_BREEDTE + minBreedte }}>
        {/* Kolomlijnen, één keer achter alle rijen. De huidige maand licht op. */}
        <div className="absolute inset-y-0 right-0 pointer-events-none" style={{ left: NAAM_BREEDTE, ...raster }}>
          {maanden.map(m => (
            <div key={m.month} className={`border-l border-zinc-800 ${year === nu.year && m.month === nu.month ? 'bg-emerald-500/[0.05]' : ''}`} />
          ))}
        </div>

        <div className="sticky top-0 z-20 flex bg-[#161616] border-b border-zinc-700">
          <div style={naamStijl} className="sticky left-0 z-10 bg-[#161616] flex-shrink-0 border-r border-zinc-800 px-3 pb-1.5 flex items-end text-[11px] text-zinc-500">
            Max. tegelijk weg
          </div>
          <div className="flex-1 min-w-0" style={raster}>
            {maanden.map((m, i) => {
              const d = piek(totaal, m.van, m.tot)
              const aantal = m.tot - m.van + 1
              return (
                <button key={m.month} onClick={() => onZoom(m.month)} title={`${DUTCH_MONTHS[i]}: toon per dag`}
                  className="min-w-0 border-l border-zinc-800 text-left flex flex-col hover:bg-white/[0.06] transition-colors">
                  <span className={`px-2 pt-1.5 text-[11px] font-semibold capitalize ${year === nu.year && m.month === nu.month ? 'text-emerald-400' : d ? 'text-zinc-200' : 'text-zinc-500'}`}>
                    {MAAND_KORT[i]}
                  </span>
                  <span className="px-2 h-4 min-w-0 max-w-full">{d && <DrukteCijfer drukte={d} />}</span>
                  <span className="relative block w-full h-7 mt-1">
                    {d && Array.from({ length: aantal }, (_, k) => {
                      const n = totaal.get(m.van + k) ?? 0
                      return n > 0 && (
                        <span key={k} className="absolute bottom-0"
                          style={{ left: `${(k / aantal) * 100}%`, width: `${100 / aantal}%`, height: `${(n / hoogste) * 100}%`, backgroundColor: drukteKleur(n, groep) ?? '#52525b' }} />
                      )
                    })}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {zichtbaar.map(a => (
          <div key={a.dept} className="relative">
            <div className="flex h-6 bg-white/[0.04] border-b border-zinc-800">
              <div style={naamStijl} title={a.dept} className="sticky left-0 z-10 bg-[#1c1c1e] flex-shrink-0 border-r border-zinc-800 px-3 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <span className="truncate">{a.dept}</span>
                <span className="font-normal text-zinc-600">{a.grootte}</span>
              </div>
              <div className="flex-1 min-w-0" style={raster}>
                {a.drukte.map((d, i) => (
                  <div key={i} className="min-w-0 px-2 flex items-center" style={{ backgroundColor: d && d.max > 1 ? drukteKleur(d.max, a.grootte * 2) : undefined }}>
                    {d && d.max > 1 && <DrukteCijfer drukte={d} />}
                  </div>
                ))}
              </div>
            </div>
            {a.leden.map(p => {
              const rij = rijen.get(p.id)
              return (
                <div key={p.id} className="flex min-h-[28px] border-b border-zinc-800/60 hover:bg-white/[0.04]">
                  <div style={naamStijl} title={p.emp} className="sticky left-0 z-10 bg-[#161616] flex-shrink-0 border-r border-zinc-800 px-3 flex items-center text-xs font-medium text-zinc-300">
                    <span className="truncate">{p.emp}</span>
                  </div>
                  <div className="flex-1 min-w-0 py-1 gap-y-1 content-center" style={raster}>
                    {rij?.perMaand.map((ps, i) => ps.length > 0 && (
                      <div key={i} style={{ gridColumn: i + 1, gridRow: 1 }} className="min-w-0 px-1 flex flex-wrap content-center gap-1">
                        {ps.map(per => <PeriodeBlokje key={`${per.van}${per.helft}`} periode={per} kleuren={kleuren} vandaag={vandaag} />)}
                      </div>
                    ))}
                    {rij?.over.map(per => (
                      <OverMaanden key={per.van} periode={per} kleuren={kleuren} voorbij={per.tot < vandaag}
                        uitVorig={per.van < begin} naarVolgend={per.tot > einde} />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        ))}
        {zichtbaar.length === 0 && (
          <p className="relative py-10 text-center text-sm text-zinc-600">{q ? 'Geen naam gevonden.' : 'Er staat niemand in het rooster.'}</p>
        )}
      </div>
    </div>
  )
}

// Over twee maanden ligt het blok precies op de grens ertussen; over meer
// maanden loopt het van de eerste tot in de laatste. Loopt het verlof het jaar
// uit, dan ligt het tegen de rand.
function OverMaanden({ periode: p, kleuren, voorbij, uitVorig, naarVolgend }: {
  periode: Over
  kleuren: Record<string, string>
  voorbij: boolean
  uitVorig: boolean
  naarVolgend: boolean
}) {
  const l = uitVorig ? 0 : 4
  const r = naarVolgend ? 0 : 4
  const plaats = p.i === p.j
    ? { gridColumn: p.i + 1, justifySelf: uitVorig ? 'start' : 'end', width: 100 }
    : p.j === p.i + 1 && !uitVorig && !naarVolgend
    ? { gridColumn: p.i + 1, justifySelf: 'end', width: 100, marginRight: -50 }
    : { gridColumn: `${p.i + 1} / ${p.j + 2}`, marginLeft: uitVorig ? 0 : 22, marginRight: naarVolgend ? 0 : 22 }
  return (
    <span title={periodeTitel(p)}
      className="relative self-center py-0.5 text-center text-[11px] leading-tight font-medium tabular-nums text-white whitespace-nowrap overflow-hidden"
      style={{
        ...plaats, gridRow: p.lijn + 1,
        borderRadius: `${l}px ${r}px ${r}px ${l}px`,
        background: periodeAchtergrond(p, kleuren), opacity: voorbij ? 0.6 : 1,
      }}>
      {periodeLabel(p)}
    </span>
  )
}
