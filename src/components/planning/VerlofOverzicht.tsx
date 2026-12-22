'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw, Search, X } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { DUTCH_DAYS, DUTCH_MONTHS, type Person } from '@/lib/planning-config'
import type { PlanningPreset } from '@/lib/planning-presets'
import { fetchAllRows } from '@/lib/planning-paginate'
import { statusFilter } from '@/lib/planning-like'
import {
  VERLOF_STATUSSEN, dagNr, dagenLabel, druktePerDag, jaarFilter, maandVenster, maandenVan, overlapt, periodeLabel,
  periodes, piek, reeksen, vanDagNr, verlofDagen,
  type Drukte, type Maand, type Periode, type VerlofDag, type VerlofRij,
} from '@/lib/planning-verlof'
import VerlofTijdlijn, { drukteKleur, periodeTitel } from './VerlofTijdlijn'

// Zo lang mag wat er staat blijven staan als je terugkomt op dit tabblad. Een
// eigen wijziging in de planning haalt sowieso opnieuw op (zie wijzigingen).
const VERS_MS = 60_000

const KLEUR_TERUGVAL: Record<string, string> = { VERLOF: '#be185d', RECUP: '#7c3aed', FEESTDAG: '#52525b' }

function maandNaam(m: Maand) {
  return `${DUTCH_MONTHS[m.month - 1]} ${m.year}`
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
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [zoek, setZoek] = useState('')
  // Ingezoomd op één maand (desktop), en het paneel per dag (gsm).
  const [zoom, setZoom] = useState<number | null>(null)
  const [open, setOpen] = useState<Maand | null>(null)
  const [dagen, setDagen] = useState<VerlofDag[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [herlaad, setHerlaad] = useState(0)
  const geladen = useRef<{ sleutel: string; op: number } | null>(null)

  const maanden = useMemo(() => maandenVan(year), [year])
  const vandaag = (() => { const d = new Date(); return dagNr(d.getFullYear(), d.getMonth() + 1, d.getDate()) })()

  // Eén gefilterde vraag bij het openen of bij een ander jaar. Geen timer.
  useEffect(() => {
    if (!actief) return
    const sleutel = `${year}|${wijzigingen}|${herlaad}`
    if (geladen.current?.sleutel === sleutel && Date.now() - geladen.current.op < VERS_MS) {
      // Kan een afgebroken ophaling van een ander jaar opvolgen.
      setLoading(false)
      return
    }
    let weg = false
    setLoading(true)
    setError(false)
    fetchAllRows<VerlofRij>(() =>
      supabase.from('planning_entries')
        .select('year, month, day, contact_id, value, value_pm')
        .or(jaarFilter(year))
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
        // Niet het vorige jaar laten staan onder nieuwe maandkoppen.
        geladen.current = null
        setDagen([])
        setError(true)
      })
      .finally(() => { if (!weg) setLoading(false) })
    return () => { weg = true }
  }, [actief, year, wijzigingen, herlaad, supabase])

  const kleuren = useMemo(() => Object.fromEntries(VERLOF_STATUSSEN.map(s =>
    [s, presets.find(p => p.name.toUpperCase() === s)?.color ?? KLEUR_TERUGVAL[s]])), [presets])

  const perPersoon = useMemo(() => {
    const groep = new Map<string, VerlofDag[]>()
    for (const d of dagen) {
      const lijst = groep.get(d.contactId)
      if (lijst) lijst.push(d)
      else groep.set(d.contactId, [d])
    }
    return new Map([...groep].map(([id, ds]) => [id, periodes(ds)]))
  }, [dagen])

  // Wie in twee afdelingen staat, komt in de lijst per maand maar één keer.
  const uniek = useMemo(() => [...new Map(people.map(p => [p.id, p])).values()], [people])
  const totaal = useMemo(() => druktePerDag(dagen, new Set(uniek.map(p => p.id))), [dagen, uniek])

  const ditJaar = new Date().getFullYear()
  function stap(delta: number) {
    if (zoom === null) { setYear(y => y + delta); return }
    const i = year * 12 + zoom - 1 + delta
    setYear(Math.floor(i / 12))
    setZoom((i % 12) + 1)
  }

  const knop = 'tap-target w-8 h-8 flex items-center justify-center rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-sh-grey hover:border-zinc-700 transition-colors'

  return (
    <div className="flex flex-col h-full gap-3">
      <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
        <button onClick={() => stap(-1)} aria-label={zoom === null ? 'Vorig jaar' : 'Vorige maand'} className={knop}><ChevronLeft size={15} /></button>
        <span className="min-w-[3rem] text-center text-sm font-medium tabular-nums text-zinc-200">
          {zoom === null ? year : maandNaam({ year, month: zoom })}
        </span>
        <button onClick={() => stap(1)} aria-label={zoom === null ? 'Volgend jaar' : 'Volgende maand'} className={knop}><ChevronRight size={15} /></button>
        {zoom !== null && (
          <button onClick={() => setZoom(null)}
            className="px-3 py-1.5 rounded-lg text-sm font-medium bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-sh-grey hover:border-zinc-700 transition-colors">
            Heel {year}
          </button>
        )}
        {zoom === null && year !== ditJaar && (
          <button onClick={() => setYear(ditJaar)}
            className="px-3 py-1.5 rounded-lg text-sm font-medium bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-sh-grey hover:border-zinc-700 transition-colors">
            Dit jaar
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

      {!error && (
        <div className={`hidden lg:block flex-1 min-h-0 transition-opacity ${loading ? 'opacity-50' : ''}`}>
          <VerlofTijdlijn year={year} zoom={zoom} onZoom={setZoom} people={people} dagen={dagen}
            perPersoon={perPersoon} totaal={totaal} zoek={zoek} kleuren={kleuren} vandaag={vandaag} />
        </div>
      )}

      {/* ── Gsm: per maand wie er weg is ───────────────────────────────── */}
      {!error && (
        <div className={`lg:hidden flex flex-col gap-2 pb-4 transition-opacity ${loading ? 'opacity-50' : ''}`}>
          {maanden.map(m => {
            const { van, tot } = maandVenster(m)
            const d = piek(totaal, van, tot)
            const periodesVan = (p: Person) => (perPersoon.get(p.id) ?? []).filter(per => overlapt(per, van, tot))
            const weg = uniek.filter(p => periodesVan(p).length > 0)
            return (
              <section key={m.month} className="rounded-xl border border-zinc-800 overflow-hidden">
                <button onClick={() => setOpen(m)} disabled={weg.length === 0}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left bg-zinc-900/60">
                  <span className={`text-sm font-medium ${weg.length ? 'text-zinc-200' : 'text-zinc-600'}`}>{maandNaam(m)}</span>
                  {d
                    ? <span className="rounded px-1.5 py-0.5 text-right" style={{ backgroundColor: drukteKleur(d.max, uniek.length) }}><DrukteTekst drukte={d} /></span>
                    : <span className="text-xs text-zinc-600">Niemand weg</span>}
                </button>
                {weg.map(p => (
                  <div key={p.id} className="flex items-center gap-3 px-3 py-1.5 border-t border-zinc-900">
                    <span className="w-32 flex-shrink-0 truncate text-xs text-zinc-300">{p.emp}</span>
                    <span className="flex flex-wrap gap-1">
                      {periodesVan(p).map(per => (
                        <PeriodeBlokje key={`${per.van}${per.helft}`} periode={per} kleur={kleuren[per.status]} vandaag={vandaag} />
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

function DrukteTekst({ drukte }: { drukte: Drukte }) {
  const stukken = reeksen(drukte.dagen).map(dagenLabel)
  return (
    <span className="block text-[11px] tabular-nums text-zinc-400 whitespace-nowrap">
      max. <span className="font-semibold text-zinc-100">{drukte.max}</span> tegelijk · {stukken.slice(0, 2).join(', ')}{stukken.length > 2 && '…'}
    </span>
  )
}

function PeriodeBlokje({ periode, kleur, vandaag }: { periode: Periode; kleur: string; vandaag: number }) {
  return (
    <span title={periodeTitel(periode)}
      className="rounded px-1.5 py-0.5 text-[11px] leading-tight font-medium tabular-nums text-white whitespace-nowrap"
      style={{ backgroundColor: kleur, opacity: periode.tot < vandaag ? 0.4 : 1 }}>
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
