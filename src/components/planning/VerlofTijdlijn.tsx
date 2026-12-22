'use client'

import { useMemo } from 'react'
import { DUTCH_DAYS, DUTCH_MONTHS, normName, type Person } from '@/lib/planning-config'
import {
  MAAND_KORT, dagNr, druktePerDag, maandVenster, maandenVan, overlapt, periodeLabel, piek, vanDagNr,
  type Periode, type VerlofDag,
} from '@/lib/planning-verlof'

const NAAM_BREEDTE = 176
const HELFT_TEKST = { dag: '', vm: ' (voormiddag)', nm: ' (namiddag)' } as const

function datum(nr: number) {
  const d = vanDagNr(nr)
  return `${DUTCH_DAYS[d.weekdag].slice(0, 2).toLowerCase()} ${d.day} ${DUTCH_MONTHS[d.month - 1].toLowerCase()}`
}

export function periodeTitel(p: Periode): string {
  const naam = p.status[0] + p.status.slice(1).toLowerCase()
  const wanneer = p.van === p.tot ? datum(p.van) : `${datum(p.van)} t.e.m. ${datum(p.tot)}`
  return `${naam}: ${wanneer}${HELFT_TEKST[p.helft]}`
}

// Pas kleur vanaf twee mensen, en feller naarmate een groter deel van de
// groep weg is: twee van de drie is erger dan twee van de vijfentwintig.
export function drukteKleur(max: number, groep: number): string | undefined {
  if (max < 2 || groep === 0) return undefined
  return `rgba(245,158,11,${(0.15 + Math.min(1, max / groep) * 0.65).toFixed(2)})`
}

// Eén doorlopende tijdas, voor een heel jaar of voor één maand. Elke periode
// is één balk op haar echte plaats, dus wie tegelijk weg is staat recht onder
// elkaar, en verlof over een maandgrens loopt gewoon door.
export default function VerlofTijdlijn({ year, zoom, onZoom, people, dagen, perPersoon, totaal, zoek, kleuren, vandaag }: {
  year: number
  // De maand (1-12) waarop ingezoomd is, of null voor het hele jaar.
  zoom: number | null
  onZoom: (maand: number) => void
  people: Person[]
  dagen: VerlofDag[]
  perPersoon: Map<string, Periode[]>
  totaal: Map<number, number>
  zoek: string
  kleuren: Record<string, string>
  vandaag: number
}) {
  const { van, tot } = zoom === null
    ? { van: dagNr(year, 1, 1), tot: dagNr(year, 12, 31) }
    : maandVenster({ year, month: zoom })
  const aantal = tot - van + 1
  const pct = (n: number) => `${(n / aantal) * 100}%`
  const plaats = (a: number, b: number) => ({ left: pct(a - van), width: pct(b - a + 1) })

  const afdelingen = useMemo(() => {
    const m = new Map<string, Person[]>()
    for (const p of people) m.set(p.dept, [...(m.get(p.dept) ?? []), p])
    // Drukte telt altijd de hele afdeling, ook als je op een naam zoekt.
    return [...m].map(([dept, leden]) => ({
      dept, leden, drukte: druktePerDag(dagen, new Set(leden.map(p => p.id))),
    }))
  }, [people, dagen])

  const q = normName(zoek)
  const zichtbaar = afdelingen
    .map(a => ({ ...a, grootte: a.leden.length, leden: a.leden.filter(p => !q || normName(p.emp).includes(q)) }))
    .filter(a => a.leden.length > 0)

  const groep = useMemo(() => new Set(people.map(p => p.id)).size, [people])
  const maanden = maandenVan(year).map(m => ({ ...m, ...maandVenster(m) }))
  const alleDagen = Array.from({ length: aantal }, (_, i) => van + i)
  const hoogste = Math.max(4, piek(totaal, van, tot)?.max ?? 0)
  const vandaagZichtbaar = vandaag >= van && vandaag <= tot
  const weekend = (nr: number) => { const w = vanDagNr(nr).weekdag; return w === 0 || w === 6 }
  const naamStijl = { width: NAAM_BREEDTE }

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden rounded-xl border border-zinc-800">
      <div className="relative min-h-full">
        {/* Rasterlijnen, weekends en vandaag: één keer achter alle rijen. */}
        <div className="absolute inset-y-0 right-0 pointer-events-none" style={{ left: NAAM_BREEDTE }}>
          {zoom === null
            ? maanden.map(m => <div key={m.month} className="absolute inset-y-0 border-l border-zinc-800" style={{ left: pct(m.van - van) }} />)
            : alleDagen.map(nr => (
              <div key={nr} className={`absolute inset-y-0 border-l border-zinc-800/60 ${weekend(nr) ? 'bg-white/[0.04]' : ''}`} style={plaats(nr, nr)} />
            ))}
          {vandaagZichtbaar && (zoom === null
            ? <div className="absolute inset-y-0 w-px bg-emerald-500/70" style={{ left: pct(vandaag - van + 0.5) }} />
            : <div className="absolute inset-y-0 bg-emerald-500/10" style={plaats(vandaag, vandaag)} />)}
        </div>

        {/* ── Kop: maanden of dagen, met de drukte eronder ─────────────── */}
        <div className="sticky top-0 z-20 flex bg-[#161616] border-b border-zinc-700">
          <div style={naamStijl} className="flex-shrink-0 border-r border-zinc-800 px-3 pb-1.5 flex items-end text-[11px] text-zinc-500">
            Tegelijk weg
          </div>
          <div className="relative flex-1 h-[84px]">
            {zoom === null ? maanden.map(m => {
              const d = piek(totaal, m.van, m.tot)
              return (
                <button key={m.month} onClick={() => onZoom(m.month)} style={plaats(m.van, m.tot)}
                  title={`${DUTCH_MONTHS[m.month - 1]}: toon per dag`}
                  className="absolute inset-y-0 border-l border-zinc-800 px-1.5 pt-1.5 flex items-start justify-between gap-1 text-left hover:bg-white/[0.06] transition-colors">
                  <span className="text-[11px] font-semibold text-zinc-300 capitalize">{MAAND_KORT[m.month - 1]}</span>
                  {d && <span className="text-[11px] font-semibold tabular-nums text-amber-400" title={`Hoogstens ${d.max} tegelijk weg`}>{d.max}</span>}
                </button>
              )
            }) : alleDagen.map(nr => {
              const d = vanDagNr(nr)
              const n = totaal.get(nr) ?? 0
              return (
                <div key={nr} style={plaats(nr, nr)} title={`${datum(nr)}: ${n} weg`}
                  className={`absolute inset-y-0 border-l border-zinc-800 pt-1 text-center ${weekend(nr) ? 'bg-white/[0.04]' : ''}`}>
                  <span className="block text-[9px] leading-tight text-zinc-500">{DUTCH_DAYS[d.weekdag].slice(0, 2).toLowerCase()}</span>
                  <span className={`block text-[11px] leading-tight font-semibold tabular-nums ${nr === vandaag ? 'text-emerald-400' : 'text-zinc-300'}`}>{d.day}</span>
                </div>
              )
            })}
            {/* De druktegrafiek: één staafje per dag. */}
            <div className="absolute inset-x-0 bottom-0 h-[46px] pointer-events-none">
              {alleDagen.map(nr => {
                const n = totaal.get(nr) ?? 0
                if (n === 0) return null
                return (
                  <div key={nr} style={{ ...plaats(nr, nr), height: `${(n / hoogste) * 100}%`, backgroundColor: drukteKleur(n, groep) ?? '#52525b' }}
                    className={`absolute bottom-0 text-center text-[10px] font-semibold tabular-nums text-zinc-100 ${zoom === null ? '' : 'border-x border-[#161616]'}`}>
                    {zoom !== null && <span className="absolute inset-x-0 bottom-0.5">{n}</span>}
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {zichtbaar.map(a => (
          <div key={a.dept} className="relative">
            <div className="flex h-6 bg-white/[0.04] border-b border-zinc-800">
              <div style={naamStijl} title={a.dept} className="flex-shrink-0 border-r border-zinc-800 px-3 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <span className="truncate">{a.dept}</span>
                <span className="font-normal text-zinc-600">{a.grootte}</span>
              </div>
              <div className="relative flex-1">
                {alleDagen.map(nr => {
                  const n = a.drukte.get(nr) ?? 0
                  if (n < 2) return null
                  return (
                    <div key={nr} style={{ ...plaats(nr, nr), backgroundColor: drukteKleur(n, a.grootte) }} title={`${datum(nr)}: ${n} van ${a.grootte} weg`}
                      className="absolute inset-y-0 flex items-center justify-center text-[10px] font-semibold tabular-nums text-zinc-100">
                      {zoom !== null && n}
                    </div>
                  )
                })}
              </div>
            </div>
            {a.leden.map(p => (
              <div key={p.id} className="flex h-7 border-b border-zinc-800/60 hover:bg-white/[0.04]">
                <div style={naamStijl} title={p.emp} className="flex-shrink-0 border-r border-zinc-800 px-3 leading-7 text-xs font-medium text-zinc-300 truncate">
                  {p.emp}
                </div>
                <div className="relative flex-1 overflow-hidden">
                  {(perPersoon.get(p.id) ?? []).filter(per => overlapt(per, van, tot)).map(per => (
                    <Balk key={`${per.van}${per.helft}`} periode={per} van={van} tot={tot} plaats={plaats}
                      kleur={kleuren[per.status]} voorbij={per.tot < vandaag} metTekst={zoom !== null} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ))}
        {zichtbaar.length === 0 && (
          <p className="relative py-10 text-center text-sm text-zinc-600">{q ? 'Geen naam gevonden.' : 'Er staat niemand in het rooster.'}</p>
        )}
      </div>
    </div>
  )
}

// Loopt de periode verder dan wat in beeld is, dan loopt de balk tot tegen de
// rand, zonder afgeronde hoek. Een halve dag is een halve balk: boven is de
// voormiddag, onder de namiddag.
function Balk({ periode: p, van, tot, plaats, kleur, voorbij, metTekst }: {
  periode: Periode
  van: number
  tot: number
  plaats: (a: number, b: number) => { left: string; width: string }
  kleur: string
  voorbij: boolean
  metTekst: boolean
}) {
  const a = Math.max(p.van, van)
  const b = Math.min(p.tot, tot)
  const links = a === p.van ? 3 : 0
  const rechts = b === p.tot ? 3 : 0
  const overGrens = p.van < van || p.tot > tot
  const past = b - a + 1 >= (overGrens ? 3 : 2)
  return (
    <div title={periodeTitel(p)}
      className="absolute flex items-center justify-center overflow-hidden text-[10px] font-semibold tabular-nums text-white whitespace-nowrap"
      style={{
        ...plaats(a, b), minWidth: 3, backgroundColor: kleur, opacity: voorbij ? 0.45 : 1,
        top: p.helft === 'nm' ? 14 : 5, bottom: p.helft === 'vm' ? 14 : 5,
        borderRadius: `${links}px ${rechts}px ${rechts}px ${links}px`,
      }}>
      {metTekst && past && periodeLabel(p)}
    </div>
  )
}
