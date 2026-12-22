'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw, Search, X } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { DUTCH_DAYS, DUTCH_MONTHS, normName, type Person } from '@/lib/planning-config'
import type { PlanningPreset } from '@/lib/planning-presets'
import { fetchAllRows } from '@/lib/planning-paginate'
import { statusFilter } from '@/lib/planning-like'
import {
  VERLOF_STATUSSEN, dagNr, dagenLabel, druktePerMaand, maandSleutel, maandenFilter, periodeLabel,
  periodesPerMaand, reeksen, schuifMaand, twaalfMaanden, vanDagNr, verlofDagen,
  type Drukte, type Maand, type Periode, type VerlofDag, type VerlofRij,
} from '@/lib/planning-verlof'

// Zo lang mag wat er staat blijven staan als je terugkomt op dit tabblad. Een
// eigen wijziging in de planning haalt sowieso opnieuw op (zie wijzigingen).
const VERS_MS = 60_000

const KLEUR_TERUGVAL: Record<string, string> = { VERLOF: '#be185d', RECUP: '#7c3aed' }
const HELFT_TEKST = { dag: '', vm: ' (voormiddag)', nm: ' (namiddag)' } as const

function dezeMaand(): Maand {
  const d = new Date()
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

function maandNaam(m: Maand) {
  return `${DUTCH_MONTHS[m.month - 1]} ${m.year}`
}

function datum(nr: number) {
  const d = vanDagNr(nr)
  return `${DUTCH_DAYS[d.weekdag].slice(0, 2).toLowerCase()} ${d.day} ${DUTCH_MONTHS[d.month - 1].toLowerCase()}`
}

// Pas kleur vanaf twee mensen, en feller naarmate een groter deel van de
// groep weg is: twee van de drie is erger dan twee van de vijfentwintig.
function drukteKleur(max: number, groep: number): string | undefined {
  if (max < 2 || groep === 0) return undefined
  return `rgba(245,158,11,${(0.08 + Math.min(1, max / groep) * 0.42).toFixed(2)})`
}

export default function VerlofOverzicht({ supabase, people, presets, actief, wijzigingen }: {
  supabase: SupabaseClient
  // Wie nu meedraait, in roostervolgorde.
  people: Person[]
  presets: PlanningPreset[]
  // Het tabblad blijft gemonteerd; alleen als het open staat halen we op.
  actief: boolean
  // Telt op bij elke eigen wijziging in de planning.
  wijzigingen: number
}) {
  const [start, setStart] = useState<Maand>(dezeMaand)
  const [zoek, setZoek] = useState('')
  const [open, setOpen] = useState<Maand | null>(null)
  const [dagen, setDagen] = useState<VerlofDag[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [herlaad, setHerlaad] = useState(0)
  const geladen = useRef<{ sleutel: string; op: number } | null>(null)

  const maanden = useMemo(() => twaalfMaanden(start), [start])
  const vandaag = (() => { const d = new Date(); return dagNr(d.getFullYear(), d.getMonth() + 1, d.getDate()) })()

  // Eén gefilterde vraag bij het openen of verschuiven. Geen timer.
  useEffect(() => {
    if (!actief) return
    const sleutel = `${maandSleutel(maanden[0])}|${wijzigingen}|${herlaad}`
    if (geladen.current?.sleutel === sleutel && Date.now() - geladen.current.op < VERS_MS) {
      // Kan een afgebroken ophaling van een andere maand opvolgen.
      setLoading(false)
      return
    }
    let weg = false
    setLoading(true)
    setError(false)
    fetchAllRows<VerlofRij>(() =>
      supabase.from('planning_entries')
        .select('year, month, day, contact_id, value, value_pm')
        .or(maandenFilter(maanden))
        .or(`${statusFilter('value', VERLOF_STATUSSEN)},${statusFilter('value_pm', VERLOF_STATUSSEN)}`)
        .order('id', { ascending: true })
    )
      .then(rows => {
        if (weg) return
        geladen.current = { sleutel, op: Date.now() }
        setDagen(verlofDagen(rows))
      })
      .catch(e => {
        if (weg) return
        console.error('Verlofoverzicht ophalen mislukt:', e)
        // Niet het vorige venster laten staan onder nieuwe maandkoppen.
        geladen.current = null
        setDagen([])
        setError(true)
      })
      .finally(() => { if (!weg) setLoading(false) })
    return () => { weg = true }
  }, [actief, maanden, wijzigingen, herlaad, supabase])

  const kleuren = useMemo(() => Object.fromEntries(VERLOF_STATUSSEN.map(s =>
    [s, presets.find(p => p.name.toUpperCase() === s)?.color ?? KLEUR_TERUGVAL[s]])), [presets])

  const perPersoon = useMemo(() => {
    const groep = new Map<string, VerlofDag[]>()
    for (const d of dagen) {
      const lijst = groep.get(d.contactId)
      if (lijst) lijst.push(d)
      else groep.set(d.contactId, [d])
    }
    return new Map([...groep].map(([id, ds]) => [id, periodesPerMaand(ds)]))
  }, [dagen])

  // Drukte telt altijd de hele groep, ook als je op een naam zoekt.
  const alleIds = useMemo(() => new Set(people.map(p => p.id)), [people])
  const totaal = useMemo(() => druktePerMaand(dagen, alleIds), [dagen, alleIds])
  const afdelingen = useMemo(() => {
    const m = new Map<string, Person[]>()
    for (const p of people) m.set(p.dept, [...(m.get(p.dept) ?? []), p])
    return [...m].map(([dept, leden]) => ({
      dept, leden, drukte: druktePerMaand(dagen, new Set(leden.map(p => p.id))),
    }))
  }, [people, dagen])

  const q = normName(zoek)
  const zichtbaar = afdelingen
    .map(a => ({ ...a, leden: a.leden.filter(p => !q || normName(p.emp).includes(q)), grootte: a.leden.length }))
    .filter(a => a.leden.length > 0)

  // Wie in twee afdelingen staat, komt in de lijst per maand maar één keer.
  const uniek = useMemo(() => [...new Map(people.map(p => [p.id, p])).values()], [people])
  const nu = dezeMaand()
  const isNu = maandSleutel(start) === maandSleutel(nu)
  const periodesVan = (p: Person, m: Maand) => perPersoon.get(p.id)?.get(maandSleutel(m)) ?? []

  const knop = 'tap-target w-8 h-8 flex items-center justify-center rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-sh-grey hover:border-zinc-700 transition-colors'

  return (
    <div className="flex flex-col h-full gap-3">
      <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
        <button onClick={() => setStart(s => schuifMaand(s, -1))} aria-label="Maand terug" className={knop}><ChevronLeft size={15} /></button>
        <span className="text-sm font-medium text-zinc-200">{maandNaam(maanden[0])} – {maandNaam(maanden[11])}</span>
        <button onClick={() => setStart(s => schuifMaand(s, 1))} aria-label="Maand vooruit" className={knop}><ChevronRight size={15} /></button>
        {!isNu && (
          <button onClick={() => setStart(dezeMaand())}
            className="px-3 py-1.5 rounded-lg text-sm font-medium bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-sh-grey hover:border-zinc-700 transition-colors">
            Vandaag
          </button>
        )}
        <div className="relative hidden lg:block w-56">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
          <input type="text" value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek een naam…"
            className="w-full pl-8 pr-7 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors" />
          {zoek && (
            <button onClick={() => setZoek('')} aria-label="Zoekopdracht wissen"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"><X size={13} /></button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-3">
          {VERLOF_STATUSSEN.map(s => (
            <span key={s} className="flex items-center gap-1.5 text-xs text-zinc-500">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: kleuren[s] }} />
              {s[0] + s.slice(1).toLowerCase()}
            </span>
          ))}
          <button onClick={() => setHerlaad(n => n + 1)} disabled={loading} title="Opnieuw ophalen" aria-label="Opnieuw ophalen"
            className={`${knop} disabled:opacity-50`}>
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {error && <p className="text-xs text-red-400">Kon het verlof niet laden. Probeer het opnieuw met de knop rechtsboven.</p>}

      {/* ── Desktop: iedereen × twaalf maanden ─────────────────────────── */}
      {!error && (
        <div className={`hidden lg:block flex-1 min-h-0 overflow-auto rounded-xl border border-zinc-800 transition-opacity ${loading ? 'opacity-50' : ''}`}>
          <div className="grid" style={{ gridTemplateColumns: '160px repeat(12, minmax(88px, 1fr))', minWidth: 'max-content' }}>
            <div className="sticky top-0 left-0 z-30 bg-[#161616] border-b border-r border-zinc-800 px-3 py-2 flex items-end text-[11px] text-zinc-500">
              Max. tegelijk weg
            </div>
            {maanden.map(m => {
              const d = totaal.get(maandSleutel(m))
              const kleur = drukteKleur(d?.max ?? 0, alleIds.size)
              return (
                <button key={maandSleutel(m)} onClick={() => setOpen(m)} title={`${maandNaam(m)}: toon per dag`}
                  className="sticky top-0 z-20 bg-[#161616] border-b border-r border-zinc-800 text-left hover:brightness-125 transition">
                  <span className="block h-full px-2 py-1.5" style={{ backgroundColor: kleur }}>
                    <span className="block text-[11px] font-semibold text-zinc-300">
                      {DUTCH_MONTHS[m.month - 1]}
                      {m.month === 1 && <span className="ml-1 font-normal text-zinc-500">{m.year}</span>}
                    </span>
                    <DrukteTekst drukte={d} />
                  </span>
                </button>
              )
            })}

            {zichtbaar.map(a => (
              <Fragment key={a.dept}>
                <div className="sticky left-0 z-10 bg-[#1c1c1e] border-b border-r border-zinc-800 px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-zinc-500 truncate" title={a.dept}>
                  {a.dept} <span className="font-normal text-zinc-600">({a.grootte})</span>
                </div>
                {maanden.map(m => {
                  const d = a.drukte.get(maandSleutel(m))
                  return (
                    <div key={maandSleutel(m)} className="bg-zinc-900/60 border-b border-r border-zinc-800">
                      <div className="h-full px-2 py-0.5" style={{ backgroundColor: drukteKleur(d?.max ?? 0, a.grootte) }}>
                        {d && d.max > 1 && <DrukteTekst drukte={d} />}
                      </div>
                    </div>
                  )
                })}
                {a.leden.map(p => (
                  <div key={p.id} className="contents group">
                    <div title={p.emp} className="sticky left-0 z-10 bg-[#161616] group-hover:bg-zinc-800 border-b border-r border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 truncate">
                      {p.emp}
                    </div>
                    {maanden.map(m => (
                      <div key={maandSleutel(m)} className="border-b border-r border-zinc-800/60 group-hover:bg-white/[0.03] px-1 py-1 flex flex-wrap content-center gap-1 min-h-[28px]">
                        {periodesVan(p, m).map(per => (
                          <PeriodeBlokje key={per.dagen[0]} periode={per} kleur={kleuren[per.status]} vandaag={vandaag} />
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </Fragment>
            ))}
          </div>
          {zichtbaar.length === 0 && (
            <p className="py-10 text-center text-sm text-zinc-600">{q ? 'Geen naam gevonden.' : 'Er staat niemand in het rooster.'}</p>
          )}
        </div>
      )}

      {/* ── Gsm: per maand wie er weg is ───────────────────────────────── */}
      {!error && (
        <div className={`lg:hidden flex flex-col gap-2 pb-4 transition-opacity ${loading ? 'opacity-50' : ''}`}>
          {maanden.map(m => {
            const d = totaal.get(maandSleutel(m))
            const weg = uniek.filter(p => periodesVan(p, m).length > 0)
            return (
              <section key={maandSleutel(m)} className="rounded-xl border border-zinc-800 overflow-hidden">
                <button onClick={() => setOpen(m)} disabled={weg.length === 0}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left bg-zinc-900/60">
                  <span className={`text-sm font-medium ${weg.length ? 'text-zinc-200' : 'text-zinc-600'}`}>{maandNaam(m)}</span>
                  {d
                    ? <span className="rounded px-1.5 py-0.5 text-right" style={{ backgroundColor: drukteKleur(d.max, alleIds.size) }}><DrukteTekst drukte={d} voluit /></span>
                    : <span className="text-xs text-zinc-600">Niemand weg</span>}
                </button>
                {weg.map(p => (
                  <div key={p.id} className="flex items-center gap-3 px-3 py-1.5 border-t border-zinc-900">
                    <span className="w-32 flex-shrink-0 truncate text-xs text-zinc-300">{p.emp}</span>
                    <span className="flex flex-wrap gap-1">
                      {periodesVan(p, m).map(per => (
                        <PeriodeBlokje key={per.dagen[0]} periode={per} kleur={kleuren[per.status]} vandaag={vandaag} />
                      ))}
                    </span>
                  </div>
                ))}
              </section>
            )
          })}
        </div>
      )}

      {open && (
        <MaandPaneel maand={open} dagen={dagen} people={uniek} kleuren={kleuren} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}

function DrukteTekst({ drukte, voluit }: { drukte: Drukte | undefined; voluit?: boolean }) {
  if (!drukte) return <span className="block text-[11px] text-zinc-700">–</span>
  const stukken = reeksen(drukte.dagen).map(dagenLabel)
  const kort = stukken.slice(0, 2).join(', ') + (stukken.length > 2 ? '…' : '')
  return (
    <span className="block text-[11px] tabular-nums text-zinc-400 whitespace-nowrap"
      title={`Hoogstens ${drukte.max} tegelijk weg, op ${stukken.join(', ')}`}>
      {voluit && 'max. '}<span className="font-semibold text-zinc-100">{drukte.max}</span>{voluit && ' tegelijk'} · {kort}
    </span>
  )
}

function PeriodeBlokje({ periode, kleur, vandaag }: { periode: Periode; kleur: string; vandaag: number }) {
  const eerste = periode.dagen[0]
  const laatste = periode.dagen[periode.dagen.length - 1]
  const naam = periode.status[0] + periode.status.slice(1).toLowerCase()
  const wanneer = eerste === laatste ? datum(eerste) : `${datum(eerste)} t.e.m. ${datum(laatste)}`
  return (
    <span title={`${naam}: ${wanneer}${HELFT_TEKST[periode.helft]}`}
      className="rounded px-1.5 py-0.5 text-[11px] leading-tight font-medium tabular-nums text-white whitespace-nowrap"
      style={{ backgroundColor: kleur, opacity: laatste < vandaag ? 0.4 : 1 }}>
      {periodeLabel(periode)}
    </span>
  )
}

// Eén maand, dag per dag: wie is er dan weg. Alleen dagen waarop er iemand
// weg is.
function MaandPaneel({ maand, dagen, people, kleuren, onClose }: {
  maand: Maand
  dagen: VerlofDag[]
  people: Person[]
  kleuren: Record<string, string>
  onClose: () => void
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const wie = new Map(people.map(p => [p.id, p]))
  const perDag = new Map<number, { persoon: Person; dag: VerlofDag }[]>()
  for (const dag of dagen) {
    const d = vanDagNr(dag.nr)
    const persoon = wie.get(dag.contactId)
    if (!persoon || d.year !== maand.year || d.month !== maand.month) continue
    perDag.set(dag.nr, [...(perDag.get(dag.nr) ?? []), { persoon, dag }])
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={`Verlof in ${maandNaam(maand)}`} className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" />
      <div onClick={e => e.stopPropagation()} className="relative h-full w-full sm:max-w-md bg-zinc-950 sm:border-l border-zinc-800 shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between flex-shrink-0">
          <h2 className="text-base font-semibold text-zinc-100">{maandNaam(maand)}</h2>
          <button onClick={onClose} aria-label="Sluiten" className="tap-target text-zinc-600 hover:text-zinc-300 transition-colors"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-2">
          {perDag.size === 0 && <p className="py-10 text-center text-sm text-zinc-600">Niemand weg deze maand.</p>}
          {[...perDag].map(([nr, lijst]) => {
            const d = vanDagNr(nr)
            return (
              <div key={nr} className="flex items-start gap-3 py-2 border-b border-zinc-900 last:border-0 text-xs">
                <span className="w-12 flex-shrink-0 tabular-nums text-zinc-500 pt-0.5">{DUTCH_DAYS[d.weekdag].slice(0, 2).toLowerCase()} {d.day}</span>
                <span className="w-5 flex-shrink-0 text-center font-semibold tabular-nums text-zinc-100 pt-0.5">{lijst.length}</span>
                <span className="flex flex-wrap gap-x-3 gap-y-1 min-w-0">
                  {lijst.map(({ persoon, dag }) => (
                    <span key={persoon.id} className="flex items-center gap-1.5 text-zinc-300">
                      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: kleuren[dag.status] }} />
                      {persoon.emp}
                      {dag.helft !== 'dag' && <span className="text-[10px] text-zinc-500">½ {dag.helft.toUpperCase()}</span>}
                    </span>
                  ))}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
