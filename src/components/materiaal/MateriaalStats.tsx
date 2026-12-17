'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, ChevronUp, Download, Loader2 } from 'lucide-react'
import { todayInBrussels } from '@/lib/gear/dates'
import {
  RANGE_PRESETS, WEEKDAYS, allItems, bookedUnits, daysLabel, leastUsed, monthLabel, mostUsed, presetRange, shortages, toCsv,
  type GearStats, type RangePreset, type RankRow, type StatsPerson,
} from '@/lib/gear/stats'
import { ACCENT, Button, ErrorLine, Segmented, Select, inputCls } from './ui'

// /materiaal/statistieken, in de opbouw van de oude planner: vier kaarten,
// één ranglijst van wat er geboekt wordt, per persoon wat ze boekten, en de
// weekdagen en maanden. Erbij: welk model te vaak helemaal weg was.
//
// Alles wordt in de database geteld (gear_stats); deze pagina haalt één
// samenvatting op per keer dat de periode of de categorie verandert.

type RankMode = 'units' | 'items'

const RANK_MODES: { value: RankMode; label: string }[] = [
  { value: 'units', label: 'Wat geboekt wordt' },
  { value: 'items', label: 'Alle items' },
]

function query(params: Record<string, string | null | undefined>) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)
  return q.toString()
}

const fmtDate = (iso: string) => iso.split('-').reverse().join('/')

export default function MateriaalStats() {
  const today = useMemo(() => todayInBrussels(), [])
  const [preset, setPreset] = useState<RangePreset>('all')
  const [custom, setCustom] = useState({ start: `${today.slice(0, 7)}-01`, end: today })
  const [category, setCategory] = useState('')
  const [rankMode, setRankMode] = useState<RankMode>('units')
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([])

  const range = preset === 'custom' ? custom : presetRange(preset, today)
  const customInvalid = preset === 'custom' && (!custom.start || !custom.end || custom.end < custom.start)

  // Wat geladen is, met de vraag erbij: zo weet de pagina zonder extra state
  // of ze nog wacht (de laatste vraag heeft nog geen antwoord).
  const requestKey = customInvalid ? null : query({ start: range.start, end: range.end, category: category || null })
  const [result, setResult] = useState<{ key: string; data?: GearStats; error?: string } | null>(null)
  const data = result?.data ?? null
  const loading = requestKey !== null && result?.key !== requestKey
  const error = result?.key === requestKey ? result?.error ?? null : null

  useEffect(() => {
    if (requestKey === null) return
    const ctrl = new AbortController()
    fetch(`/api/materiaal/stats?${requestKey}`, { signal: ctrl.signal })
      .then(async res => {
        if (!res.ok) throw new Error((await res.text()) || 'Statistieken laden mislukt.')
        const d: GearStats = await res.json()
        setResult({ key: requestKey, data: d })
        // De keuzelijst van categorieën komt uit een ongefilterde lading.
        if (!new URLSearchParams(requestKey).has('category')) {
          const seen = new Map<string, string>()
          for (const r of [...d.items, ...d.kits]) seen.set(r.category_id, r.category)
          setCategories([...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'nl')))
        }
      })
      .catch(e => {
        if (!ctrl.signal.aborted) setResult(r => ({ key: requestKey, data: r?.data, error: e instanceof Error ? e.message : 'Statistieken laden mislukt.' }))
      })
    return () => ctrl.abort()
  }, [requestKey])

  const units = useMemo(() => (data ? bookedUnits(data) : []), [data])
  const items = useMemo(() => (data ? allItems(data) : []), [data])
  const ranking = rankMode === 'units' ? units : items
  const most = mostUsed(units)
  const least = leastUsed(units)
  const short = data ? shortages(data.models) : []

  function downloadCsv() {
    if (!data) return
    const blob = new Blob([toCsv(ranking)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `materiaalgebruik-${data.start}-${data.end}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-4 sm:p-8 max-w-6xl mx-auto">
        {/* Kop */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm text-zinc-500 mr-auto">
            <Link href="/materiaal" className="hover:text-zinc-300">Materiaal</Link>
            <ChevronRight size={14} /><span className="text-zinc-200">Statistieken</span>
            {loading && data && <Loader2 size={13} className="animate-spin text-zinc-500" />}
          </div>
          <Button size="sm" onClick={downloadCsv} disabled={!data || ranking.length === 0}>
            <Download size={13} /> CSV
          </Button>
        </div>

        {/* Periode en categorie */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="w-full lg:w-auto lg:min-w-[38rem] overflow-x-auto">
            <Segmented label="Periode" value={preset} options={RANGE_PRESETS} onChange={setPreset} />
          </div>
          <Select aria-label="Categorie" value={category} onChange={e => setCategory(e.target.value)}
            wrapperClassName="w-full sm:w-56" highlighted={!!category}>
            <option value="">Alle categorieën</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
        {preset === 'custom' && (
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <input type="date" aria-label="Van" value={custom.start} max={custom.end || undefined}
              onChange={e => setCustom(c => ({ ...c, start: e.target.value }))} className={`${inputCls} !w-40`} />
            tot en met
            <input type="date" aria-label="Tot en met" value={custom.end} min={custom.start || undefined}
              onChange={e => setCustom(c => ({ ...c, end: e.target.value }))} className={`${inputCls} !w-40`} />
          </div>
        )}
        <p className="mb-5 text-xs text-zinc-500">
          {data ? <>{fmtDate(data.start)} – {fmtDate(data.end)} · geannuleerde boekingen tellen niet mee</> : ' '}
        </p>

        {customInvalid && <div className="mb-4"><ErrorLine>Kies een begin en een einde; het einde mag niet vóór het begin liggen.</ErrorLine></div>}
        {error && <div className="mb-4"><ErrorLine>{error}</ErrorLine></div>}

        {!data ? (
          loading && <div className="py-16 flex justify-center"><Loader2 size={20} className="animate-spin text-zinc-600" /></div>
        ) : (
          <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
            {/* Vier kaarten, zoals vroeger */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <SummaryCard label="Boekingen" value={data.totals.bookings} sub={`${daysLabel(data.totals.booking_days)} in totaal`} />
              <SummaryCard label="Geboekt door" value={data.totals.people} sub={data.totals.people === 1 ? 'persoon of klant' : 'personen of klanten'} />
              <SummaryCard label="Meest gebruikt" value={most ? daysLabel(most.days) : '—'} sub={most?.name ?? 'Nog niets geboekt'} />
              <SummaryCard label="Minst gebruikt" value={least ? daysLabel(least.days) : '—'} sub={least?.name ?? '—'} />
            </div>

            {/* Tekort: het argument om er één bij te kopen */}
            <Shortages short={short} hasModels={data.models.length > 0} />

            {/* Ranglijst + per persoon */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card title="Materiaalgebruik"
                subtitle={rankMode === 'units'
                  ? 'Kits als geheel en wat los geboekt werd, in dagen'
                  : 'Elk item apart, ook wat via een kit meeging'}
                action={<div className="w-full sm:w-64"><Segmented label="Ranglijst" value={rankMode} options={RANK_MODES} onChange={setRankMode} /></div>}>
                <Ranking rows={ranking} />
              </Card>
              <Card title="Per persoon" subtitle="Dagen met materiaal mee · klik voor wat ze boekten">
                <People people={data.people} />
              </Card>
            </div>

            {/* Weekdagen + maanden */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card title="Populairste dagen" subtitle="Boekingsdagen per dag van de week">
                <Columns values={data.weekdays.map(w => ({ label: WEEKDAYS[w.dow - 1], value: w.booking_days, dim: w.dow >= 6 }))} />
              </Card>
              <Card title="Maandelijkse trend" subtitle="Boekingsdagen per maand">
                <Columns values={data.months.map(m => ({ label: monthLabel(m.month), value: m.booking_days, title: `${m.bookings} boekingen` }))} />
              </Card>
            </div>
            <p className="text-[11px] text-zinc-500">
              Een boekingsdag is één boeking op één dag: een boeking van drie dagen telt drie keer, hoeveel materiaal er ook in zit.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Bouwstenen ──────────────────────────────────────────────────────────────

function SummaryCard({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 px-4 py-3 min-w-0">
      <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 truncate">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-zinc-100 tabular-nums truncate">{value}</p>
      {sub && <p className="text-xs text-zinc-500 truncate" title={sub}>{sub}</p>}
    </div>
  )
}

function Card({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-800 overflow-hidden min-w-0">
      <div className="px-4 py-3 border-b border-zinc-800 flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
          {subtitle && <p className="text-xs text-zinc-500 mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </section>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-zinc-500 py-6 text-center">{children}</p>
}

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
      <div className="h-full rounded-full" style={{ width: `${max > 0 ? (value / max) * 100 : 0}%`, backgroundColor: color }} />
    </div>
  )
}

function Shortages({ short, hasModels }: { short: ReturnType<typeof shortages>; hasModels: boolean }) {
  if (!hasModels) {
    return (
      <p className="text-xs text-zinc-500">
        Tip: vul bij de items het veld <span className="text-zinc-300">Model</span> in (Beheer). Dan zie je hier op hoeveel dagen elk exemplaar van een model weg was — het duidelijkste teken dat er één bij moet.
      </p>
    )
  }
  return (
    <section className="rounded-xl border border-zinc-800 px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2 mb-2">
        <h2 className="text-sm font-semibold text-zinc-100">Te vaak alles weg</h2>
        <p className="text-xs text-zinc-500">Dagen waarop elk exemplaar van een model geboekt was</p>
      </div>
      {short.length === 0 ? (
        <p className="text-sm text-zinc-500">Geen enkel model was helemaal weg in deze periode.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {short.map(m => (
            <li key={m.key} className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-sm"
              title={`${m.units} in dienst · ${daysLabel(m.days)} gebruikt`}>
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: m.color }} />
              <span className="text-zinc-200">{m.model}</span>
              <span className="text-zinc-500 text-xs">{m.units}×</span>
              <span className="font-semibold text-amber-300 tabular-nums">{daysLabel(m.all_taken_days)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Ranking({ rows }: { rows: RankRow[] }) {
  if (rows.length === 0) return <Empty>Nog geen materiaal.</Empty>
  const max = Math.max(...rows.map(r => r.days), 1)
  return (
    <ol className="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
      {rows.map((r, i) => (
        <li key={`${r.kind}:${r.id}`} className={`flex items-center gap-3 ${r.unavailable ? 'opacity-50' : ''}`}>
          <span className="text-[10px] text-zinc-600 tabular-nums w-5 flex-shrink-0 text-right">{i + 1}</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 self-center" style={{ backgroundColor: r.color }} title={r.category} />
                <span className="text-xs text-zinc-200 truncate">{r.name}</span>
                {r.note && <span className="text-[11px] text-zinc-500 truncate">{r.note}</span>}
              </span>
              <span className="text-xs font-semibold text-zinc-200 tabular-nums whitespace-nowrap flex-shrink-0"
                title={`${r.bookings} ${r.bookings === 1 ? 'boeking' : 'boekingen'}`}>
                {daysLabel(r.days)}
              </span>
            </div>
            <Bar value={r.days} max={max} color={r.color} />
          </div>
        </li>
      ))}
    </ol>
  )
}

function People({ people }: { people: StatsPerson[] }) {
  const [open, setOpen] = useState<string | null>(null)
  if (people.length === 0) return <Empty>Niemand boekte in deze periode.</Empty>
  const max = Math.max(...people.map(p => p.days), 1)
  return (
    <ul className="space-y-1.5 max-h-[480px] overflow-y-auto pr-1">
      {people.map(p => {
        const key = `${p.is_client}:${p.name}`
        const isOpen = open === key
        return (
          <li key={key} className="rounded-lg border border-zinc-800/80 overflow-hidden">
            <button onClick={() => setOpen(isOpen ? null : key)} aria-expanded={isOpen}
              className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-zinc-900 transition-colors text-left">
              <span className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 text-[11px] font-bold"
                style={{ background: 'rgba(58,145,63,0.2)', color: ACCENT }}>
                {p.name.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2)}
              </span>
              <span className="flex-1 min-w-0">
                <span className="flex items-baseline justify-between gap-2 mb-1">
                  <span className="text-sm text-zinc-200 truncate">{p.name}{p.is_client && <span className="text-zinc-500 text-xs"> · klant</span>}</span>
                  <span className="text-xs tabular-nums whitespace-nowrap">
                    <span className="font-semibold text-zinc-200">{daysLabel(p.days)}</span>
                    <span className="text-zinc-500"> · {p.bookings} {p.bookings === 1 ? 'boeking' : 'boekingen'}</span>
                  </span>
                </span>
                <Bar value={p.days} max={max} color={ACCENT} />
              </span>
              {isOpen ? <ChevronUp size={13} className="text-zinc-500 flex-shrink-0" /> : <ChevronDown size={13} className="text-zinc-500 flex-shrink-0" />}
            </button>
            {isOpen && (
              <div className="px-3 pb-3 pt-2 border-t border-zinc-800/80 space-y-1.5">
                {p.units.map(u => (
                  <div key={`${u.is_kit}:${u.id}`} className="flex items-center gap-2 text-xs">
                    <span className="flex-1 min-w-0 truncate text-zinc-300">
                      {u.name}{u.is_kit && <span className="text-zinc-500"> · kit</span>}
                    </span>
                    <span className="tabular-nums text-zinc-400 whitespace-nowrap">{daysLabel(u.days)}</span>
                  </div>
                ))}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Staafjes naast elkaar, met het getal erboven. Bij veel maanden: scrollen. */
function Columns({ values }: { values: { label: string; value: number; title?: string; dim?: boolean }[] }) {
  if (values.every(v => v.value === 0)) return <Empty>Nog geen gebruik in deze periode.</Empty>
  const max = Math.max(...values.map(v => v.value), 1)
  return (
    <div className="overflow-x-auto">
      <div className="flex items-end gap-2 h-36" style={{ minWidth: values.length > 12 ? values.length * 40 : undefined }}>
        {values.map(v => (
          <div key={v.label} className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1" title={v.title}>
            <span className="text-[10px] text-zinc-500 tabular-nums">{v.value || ''}</span>
            <div className="w-full rounded-t"
              style={{ height: `${(v.value / max) * 100}%`, minHeight: 2, backgroundColor: v.dim ? '#3f3f46' : ACCENT }} />
            <span className="text-[10px] text-zinc-500 whitespace-nowrap">{v.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
