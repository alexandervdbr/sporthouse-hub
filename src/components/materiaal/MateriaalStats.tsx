'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowDown, ArrowUp, ChevronRight, Download, Loader2, Search, X } from 'lucide-react'
import { todayInBrussels } from '@/lib/gear/dates'
import {
  RANGE_PRESETS, WEEKDAYS, formatPercent, monthLabel, occupancy, presetRange, rarelyUsed, rowsFor, shortages, sortRows, toCsv,
  type GearStats, type RangePreset, type SortKey, type StatsRow, type StatsView,
} from '@/lib/gear/stats'
import { ACCENT, Button, ErrorLine, IconButton, Segmented, Select, inputCls } from './ui'

// /materiaal/statistieken: wat het meest gebruikt wordt, wat te vaak
// helemaal weg is, en wat stof vergaart — om te beslissen wat er bij moet.
// Alles wordt in de database geteld (gear_stats); deze pagina haalt één
// samenvatting op per keer dat de periode of de categorie verandert.

const VIEWS: { value: StatsView; label: string }[] = [
  { value: 'items', label: 'Items' },
  { value: 'kits', label: 'Kits' },
  { value: 'models', label: 'Modellen' },
]

type Selection = { view: StatsView; row: StatsRow } | null

/** De tabel toont eerst zoveel rijen; "Toon meer" laadt er telkens zoveel bij. */
const FIRST_ROWS = 10
const MORE_ROWS = 25

function query(params: Record<string, string | null | undefined>) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)
  return q.toString()
}

async function loadStats(params: Record<string, string | null | undefined>, signal: AbortSignal): Promise<GearStats> {
  const res = await fetch(`/api/materiaal/stats?${query(params)}`, { signal })
  if (!res.ok) throw new Error((await res.text()) || 'Statistieken laden mislukt.')
  return res.json()
}

const fmtDate = (iso: string) => iso.split('-').reverse().join('/')
const daysLabel = (n: number) => `${n} ${n === 1 ? 'dag' : 'dagen'}`

export default function MateriaalStats() {
  const today = useMemo(() => todayInBrussels(), [])
  const [preset, setPreset] = useState<RangePreset>('3m')
  const [custom, setCustom] = useState(() => presetRange('3m', today) as { start: string; end: string })
  const [category, setCategory] = useState('')
  const [view, setView] = useState<StatsView>('items')
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'days', dir: 'desc' })
  const [search, setSearch] = useState('')
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([])
  const [selected, setSelected] = useState<Selection>(null)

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
    loadStats(Object.fromEntries(new URLSearchParams(requestKey)), ctrl.signal)
      .then(d => {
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

  // Hoeveel rijen open staan, voor deze weergave, zoekopdracht en periode;
  // verandert een van die drie, dan begint het weer bij FIRST_ROWS.
  const listKey = `${view}|${search}|${requestKey}`
  const [shownRows, setShownRows] = useState({ key: '', count: FIRST_ROWS })
  const visibleCount = shownRows.key === listKey ? shownRows.count : FIRST_ROWS

  const rows = useMemo(() => {
    if (!data) return []
    const q = search.trim().toLocaleLowerCase('nl')
    const all = rowsFor(view, data)
    const filtered = q ? all.filter(r => `${r.name} ${r.sub ?? ''}`.toLocaleLowerCase('nl').includes(q)) : all
    return sortRows(filtered, sort.key, sort.dir)
  }, [data, view, search, sort])

  function choosePreset(v: RangePreset) {
    if (v === 'custom') setCustom({ start: range.start ?? data?.start ?? today, end: range.end })
    setPreset(v)
  }

  function changeView(v: StatsView) {
    setView(v)
    if (sort.key === 'all_taken_days' && v !== 'models') setSort({ key: 'days', dir: 'desc' })
  }

  function toggleSort(key: SortKey) {
    setSort(s => s.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'name' ? 'asc' : 'desc' })
  }

  function downloadCsv() {
    if (!data) return
    const blob = new Blob([toCsv(view, rows, data.days)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `materiaal-${view}-${data.start}-${data.end}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const short = data ? shortages(data.models) : []
  const rare = data ? rarelyUsed(data.items, data.days) : []
  const top = data?.items.find(i => i.days > 0) ?? null

  return (
    <div className="h-full overflow-y-auto">
      <div className={`p-4 sm:p-8 max-w-6xl mx-auto ${selected ? 'lg:pr-[460px] lg:max-w-none' : ''}`}>
        {/* Kop */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm text-zinc-500 mr-auto">
            <Link href="/materiaal" className="hover:text-zinc-300">Materiaal</Link>
            <ChevronRight size={14} /><span className="text-zinc-200">Statistieken</span>
            {loading && data && <Loader2 size={13} className="animate-spin text-zinc-500" />}
          </div>
          <Button size="sm" onClick={downloadCsv} disabled={!data || rows.length === 0}>
            <Download size={13} /> CSV
          </Button>
        </div>

        {/* Periode en categorie */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {/* Telefoon: een keuzelijst; zes knoppen naast elkaar passen er niet. */}
          <Select aria-label="Periode" value={preset} onChange={e => choosePreset(e.target.value as RangePreset)} wrapperClassName="w-full sm:hidden">
            {RANGE_PRESETS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
          <div className="hidden sm:block w-full md:w-auto md:min-w-[34rem]">
            <Segmented label="Periode" value={preset} options={RANGE_PRESETS} onChange={choosePreset} />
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
          {data ? <>{fmtDate(data.start)} – {fmtDate(data.end)} · {data.days} {data.days === 1 ? 'dag' : 'dagen'}</> : ' '}
          {data && <> · geannuleerde boekingen tellen niet mee</>}
        </p>

        {customInvalid && <div className="mb-4"><ErrorLine>Kies een begin en een einde; het einde mag niet vóór het begin liggen.</ErrorLine></div>}
        {error && <div className="mb-4"><ErrorLine>{error}</ErrorLine></div>}

        {!data ? (
          loading && <div className="py-16 flex justify-center"><Loader2 size={20} className="animate-spin text-zinc-600" /></div>
        ) : (
          <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`}>
            {/* Kerncijfers */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi label="Boekingen" value={data.totals.bookings} />
              <Kpi label="Itemdagen" value={data.totals.item_days} hint="Elk item apart: een kit van 12 items één dag = 12" />
              <Kpi label="Geboekt door" value={data.totals.people} hint={data.totals.people === 1 ? 'persoon of klant' : 'personen of klanten'} />
              <Kpi label="Meest gebruikt" value={top ? `${top.days} d` : '—'} hint={top?.name ?? 'Nog niets geboekt'} />
            </div>

            {/* Investeringstips */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Card title="Te vaak alles weg" subtitle="Dagen waarop elk exemplaar van een model geboekt was">
                {short.length === 0 ? (
                  <Empty>
                    {data.models.length === 0
                      ? <>Vul bij de items het veld <span className="text-zinc-300">Model</span> in (Beheer); dan zie je hier welk model tekortschiet.</>
                      : 'Geen enkel model was helemaal weg in deze periode.'}
                  </Empty>
                ) : (
                  <ul className="space-y-2">
                    {short.map(m => (
                      <li key={m.key}>
                        <button onClick={() => { changeView('models'); setSelected({ view: 'models', row: rowsFor('models', data).find(r => r.id === m.key)! }) }}
                          className="w-full flex items-center gap-3 text-left group">
                          <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: m.color }} />
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm text-zinc-200 truncate group-hover:underline">{m.model}</span>
                            <span className="block text-[11px] text-zinc-500">{m.units} in dienst · {m.days} dagen gebruikt</span>
                          </span>
                          <span className="text-sm font-semibold text-amber-300 tabular-nums whitespace-nowrap">{m.all_taken_days} {m.all_taken_days === 1 ? 'dag' : 'dagen'}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card title="Weinig gebruikt" subtitle="In dienst en hooguit 5% van de periode geboekt">
                {rare.length === 0 ? (
                  <Empty>Al het materiaal in dienst werd regelmatig gebruikt.</Empty>
                ) : (
                  <RareList items={rare} onOpen={id => {
                    changeView('items')
                    const row = rowsFor('items', data).find(r => r.id === id)
                    if (row) setSelected({ view: 'items', row })
                  }} />
                )}
              </Card>
            </div>

            {/* Grote tabel */}
            <div className="rounded-xl border border-zinc-800 overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-zinc-800">
                <div className="w-full sm:w-72"><Segmented label="Weergave" value={view} options={VIEWS} onChange={changeView} /></div>
                <div className="relative flex-1 min-w-[12rem]">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                  <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Zoeken…" aria-label="Zoeken"
                    className={`${inputCls} pl-9 pr-9`} />
                  {search && (
                    <span className="absolute right-0.5 top-1/2 -translate-y-1/2"><IconButton label="Zoekopdracht wissen" onClick={() => setSearch('')}><X size={12} /></IconButton></span>
                  )}
                </div>
                {/* Telefoon: geen kolomkoppen om op te klikken, dus sorteren hier. */}
                <Select aria-label="Sorteren" value={sort.key} wrapperClassName="w-full sm:hidden"
                  onChange={e => { const key = e.target.value as SortKey; setSort({ key, dir: key === 'name' ? 'asc' : 'desc' }) }}>
                  <option value="days">Meeste dagen</option>
                  <option value="bookings">Meeste boekingen</option>
                  {view === 'models' && <option value="all_taken_days">Vaakst alles weg</option>}
                  <option value="name">Naam</option>
                </Select>
              </div>
              {view === 'models' && data.models.length === 0 ? (
                <div className="p-6"><Empty>Nog geen items met een model. Vul het veld Model in bij de items in Beheer om ze per model te groeperen.</Empty></div>
              ) : rows.length === 0 ? (
                <div className="p-6"><Empty>Niets gevonden.</Empty></div>
              ) : (
                <>
                {/* Telefoon: elke rij als blok, de cijfers op een eigen regel. */}
                <ul className="sm:hidden">
                  {rows.slice(0, visibleCount).map(r => {
                    const occ = occupancy(r.days, data.days)
                    return (
                      <li key={r.id} className={`border-b border-zinc-800/60 last:border-0 ${r.muted ? 'opacity-50' : ''}`}>
                        <button onClick={() => setSelected({ view, row: r })} className="w-full text-left px-4 py-3 active:bg-zinc-900">
                          <span className="flex items-start gap-2">
                            <span className="mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: r.color }} />
                            <span className="flex-1 min-w-0">
                              <span className="block text-sm text-zinc-200 break-words">{r.name}</span>
                              {r.sub && <span className="block text-[11px] text-zinc-500 truncate">{r.sub}</span>}
                            </span>
                            <span className="text-sm font-semibold text-zinc-100 tabular-nums whitespace-nowrap">{daysLabel(r.days)}</span>
                          </span>
                          <span className="mt-2 ml-3.5 flex items-center gap-3">
                            <span className="flex-1 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                              <span className="block h-full rounded-full" style={{ width: `${occ * 100}%`, backgroundColor: ACCENT }} />
                            </span>
                            <span className="text-[11px] text-zinc-500 tabular-nums whitespace-nowrap">
                              {formatPercent(occ)} · {r.bookings} {r.bookings === 1 ? 'boeking' : 'boekingen'}
                              {view === 'models' && !!r.all_taken_days && <span className="text-amber-300"> · {r.all_taken_days} alles weg</span>}
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-[11px] uppercase tracking-wider text-zinc-500 border-b border-zinc-800">
                        <SortHead label="Naam" k="name" sort={sort} onSort={toggleSort} align="left" />
                        <SortHead label="Dagen" k="days" sort={sort} onSort={toggleSort} />
                        <SortHead label="Bezetting" k="occupancy" sort={sort} onSort={toggleSort} align="left" className="min-w-[9rem]" />
                        <SortHead label="Boekingen" k="bookings" sort={sort} onSort={toggleSort} />
                        {view === 'models' && <SortHead label="Alles weg" k="all_taken_days" sort={sort} onSort={toggleSort} title="Dagen waarop elk exemplaar geboekt was" />}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, visibleCount).map(r => {
                        const occ = occupancy(r.days, data.days)
                        const active = selected?.view === view && selected.row.id === r.id
                        return (
                          <tr key={r.id} onClick={() => setSelected({ view, row: r })}
                            className={`border-b border-zinc-800/60 last:border-0 cursor-pointer transition-colors ${active ? 'bg-zinc-800/70' : 'hover:bg-zinc-900'} ${r.muted ? 'opacity-50' : ''}`}>
                            <td className="px-4 py-2.5 max-w-0 w-[45%]">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: r.color }} title={r.category} />
                                <span className="min-w-0">
                                  <span className="block text-zinc-200 truncate">{r.name}</span>
                                  {r.sub && <span className="block text-[11px] text-zinc-500 truncate">{r.sub}</span>}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-zinc-200">{r.days}</td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                                  <div className="h-full rounded-full" style={{ width: `${occ * 100}%`, backgroundColor: ACCENT }} />
                                </div>
                                <span className="w-9 text-right text-xs tabular-nums text-zinc-400">{formatPercent(occ)}</span>
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-zinc-400">{r.bookings}</td>
                            {view === 'models' && (
                              <td className={`px-4 py-2.5 text-right tabular-nums ${r.all_taken_days ? 'text-amber-300 font-semibold' : 'text-zinc-500'}`}>{r.all_taken_days ?? 0}</td>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                </>
              )}
              {(rows.length > visibleCount || visibleCount > FIRST_ROWS) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 border-t border-zinc-800 text-xs">
                  <span className="text-zinc-500 mr-auto">{Math.min(visibleCount, rows.length)} van {rows.length}</span>
                  {rows.length > visibleCount ? (
                    <>
                      <button onClick={() => setShownRows({ key: listKey, count: visibleCount + MORE_ROWS })}
                        className="font-medium text-zinc-300 hover:text-white">
                        Toon {Math.min(MORE_ROWS, rows.length - visibleCount)} meer
                      </button>
                      {rows.length - visibleCount > MORE_ROWS && (
                        <button onClick={() => setShownRows({ key: listKey, count: rows.length })}
                          className="font-medium text-zinc-400 hover:text-zinc-200">
                          Toon alle {rows.length}
                        </button>
                      )}
                    </>
                  ) : (
                    <button onClick={() => setShownRows({ key: listKey, count: FIRST_ROWS })}
                      className="font-medium text-zinc-400 hover:text-zinc-200">
                      Minder tonen
                    </button>
                  )}
                </div>
              )}
              {view === 'items' && (
                <p className="px-4 py-2.5 border-t border-zinc-800 text-[11px] text-zinc-500">
                  Een kit boeken telt ook voor elk item erin. Items uit dienst staan er alleen bij als ze in deze periode geboekt waren.
                </p>
              )}
            </div>

            {/* Personen, maanden, weekdagen */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <Card title="Per persoon" subtitle="Dagen met materiaal mee, en aantal boekingen">
                <PeopleList people={data.people} />
              </Card>
              <Card title="Per maand" subtitle="Boekingsdagen: elke boeking telt één keer per dag">
                <Columns values={data.months.map(m => ({ label: monthLabel(m.month), value: m.booking_days, title: `${m.bookings} boekingen` }))} />
              </Card>
              <Card title="Per weekdag" subtitle="Boekingsdagen: elke boeking telt één keer per dag">
                <Columns values={data.weekdays.map(w => ({ label: WEEKDAYS[w.dow - 1], value: w.booking_days, dim: w.dow >= 6 }))} />
              </Card>
            </div>
          </div>
        )}
      </div>

      {selected && data && (
        <DetailPanel selection={selected} data={data} range={range} category={category} onClose={() => setSelected(null)} />
      )}
    </div>
  )
}

// ─── Bouwstenen ──────────────────────────────────────────────────────────────

function Kpi({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 px-4 py-3 min-w-0">
      <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 truncate">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-zinc-100 tabular-nums">{value}</p>
      {hint && <p className="text-xs text-zinc-500 truncate" title={hint}>{hint}</p>}
    </div>
  )
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-800 p-4 min-w-0">
      <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
      {subtitle && <p className="text-xs text-zinc-500 mt-0.5 mb-3">{subtitle}</p>}
      {children}
    </section>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-zinc-500 py-2">{children}</p>
}

function SortHead({ label, k, sort, onSort, align = 'right', className = '', title }: {
  label: string; k: SortKey; sort: { key: SortKey; dir: 'asc' | 'desc' }; onSort: (k: SortKey) => void
  align?: 'left' | 'right'; className?: string; title?: string
}) {
  const active = sort.key === k
  return (
    <th className={`px-4 py-2 font-medium ${align === 'right' ? 'text-right' : 'text-left'} ${className}`}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => onSort(k)} title={title}
        className={`inline-flex items-center gap-1 uppercase tracking-wider hover:text-zinc-300 ${active ? 'text-zinc-200' : ''}`}>
        {label}
        {active && (sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </button>
    </th>
  )
}

function RareList({ items, onOpen }: { items: GearStats['items']; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, 6)
  return (
    <>
      <ul className="space-y-1.5">
        {shown.map(i => (
          <li key={i.id}>
            <button onClick={() => onOpen(i.id)} className="w-full flex items-center gap-3 text-left group">
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: i.color }} />
              <span className="flex-1 min-w-0 text-sm text-zinc-300 truncate group-hover:underline">{i.name}</span>
              <span className={`text-xs tabular-nums whitespace-nowrap ${i.days === 0 ? 'text-zinc-500' : 'text-zinc-400'}`}>
                {i.days === 0 ? 'nooit' : `${i.days} ${i.days === 1 ? 'dag' : 'dagen'}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {items.length > 6 && (
        <button onClick={() => setAll(a => !a)} className="mt-2 text-xs font-medium text-zinc-400 hover:text-zinc-200">
          {all ? 'Minder tonen' : `Alle ${items.length} tonen`}
        </button>
      )}
    </>
  )
}

function PeopleList({ people }: { people: GearStats['people'] }) {
  const [all, setAll] = useState(false)
  if (people.length === 0) return <Empty>Niemand boekte in deze periode.</Empty>
  const max = Math.max(...people.map(p => p.days), 1)
  const shown = all ? people : people.slice(0, 8)
  return (
    <>
      <ul className="space-y-2">
        {shown.map(p => (
          <li key={`${p.is_client}:${p.name}`} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-zinc-300 truncate">{p.name}{p.is_client && <span className="text-zinc-500"> · klant</span>}</span>
              <span className="text-zinc-400 tabular-nums whitespace-nowrap" title={`${p.item_days} itemdagen`}>
                {p.days} {p.days === 1 ? 'dag' : 'dagen'}<span className="text-zinc-600"> · {p.bookings} {p.bookings === 1 ? 'boeking' : 'boekingen'}</span>
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div className="h-full rounded-full" style={{ width: `${(p.days / max) * 100}%`, backgroundColor: ACCENT }} />
            </div>
          </li>
        ))}
      </ul>
      {people.length > 8 && (
        <button onClick={() => setAll(a => !a)} className="mt-2 text-xs font-medium text-zinc-400 hover:text-zinc-200">
          {all ? 'Minder tonen' : `Alle ${people.length} tonen`}
        </button>
      )}
    </>
  )
}

/** Staafjes naast elkaar, met het getal erboven. Bij veel maanden: scrollen. */
function Columns({ values }: { values: { label: string; value: number; title?: string; dim?: boolean }[] }) {
  if (values.every(v => v.value === 0)) return <Empty>Nog geen gebruik in deze periode.</Empty>
  const max = Math.max(...values.map(v => v.value), 1)
  return (
    <div className="overflow-x-auto">
      <div className="flex items-end gap-1.5 h-36" style={{ minWidth: values.length > 12 ? values.length * 34 : undefined }}>
        {values.map(v => (
          <div key={v.label} className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1" title={v.title}>
            <span className="text-[10px] text-zinc-500 tabular-nums">{v.value || ''}</span>
            <div className="w-full max-w-8 rounded-t"
              style={{ height: `${(v.value / max) * 100}%`, minHeight: 2, backgroundColor: v.dim ? '#3f3f46' : ACCENT }} />
            <span className="text-[10px] text-zinc-500 whitespace-nowrap">{v.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Zijpaneel ───────────────────────────────────────────────────────────────

function DetailPanel({ selection, data, range, category, onClose }: {
  selection: NonNullable<Selection>
  data: GearStats
  range: { start: string | null; end: string }
  category: string
  onClose: () => void
}) {
  const { view, row } = selection
  // Welke boekingsregels: het item zelf, alles via de kit, of de items van het model.
  const itemIds = view === 'items' ? [row.id]
    : view === 'models' ? data.items.filter(i => i.model?.trim().toLowerCase() === row.id).map(i => i.id)
      : null
  const noItems = itemIds?.length === 0
  const requestKey = noItems ? null : query({
    start: range.start ?? data.start, end: range.end, category: category || null,
    items: itemIds?.join(',') ?? null, kit: view === 'kits' ? row.id : null,
  })
  const [result, setResult] = useState<{ key: string; data?: GearStats; error?: string } | null>(null)
  const detail = result?.key === requestKey ? result?.data ?? null : null
  const error = noItems ? 'Geen items gevonden voor dit model.' : result?.key === requestKey ? result?.error ?? null : null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (requestKey === null) return
    const ctrl = new AbortController()
    loadStats(Object.fromEntries(new URLSearchParams(requestKey)), ctrl.signal)
      .then(d => setResult({ key: requestKey, data: d }))
      .catch(e => { if (!ctrl.signal.aborted) setResult({ key: requestKey, error: e instanceof Error ? e.message : 'Laden mislukt.' }) })
    return () => ctrl.abort()
  }, [requestKey])

  const kind = { items: 'Item', kits: 'Kit', models: 'Model' }[view]
  const occ = occupancy(row.days, data.days)
  const href = view === 'items' ? `/materiaal/item/${row.id}` : view === 'kits' ? `/materiaal/kit/${row.id}` : null

  return (
    <aside role="dialog" aria-label={`${kind} ${row.name}`}
      className="fixed z-50 inset-0 lg:inset-y-0 lg:left-auto lg:right-0 lg:w-[440px] flex flex-col bg-zinc-900 lg:border-l border-zinc-800 shadow-2xl"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
      <div className="flex items-start gap-3 px-5 py-4 border-b border-zinc-800">
        <div className="flex-1 min-w-0">
          <p className="text-[10px] uppercase tracking-widest text-zinc-500">{kind} · {row.category}</p>
          <h2 className="text-sm font-semibold text-zinc-100 truncate" title={row.name}>{row.name}</h2>
          {row.sub && <p className="text-xs text-zinc-500 truncate">{row.sub}</p>}
        </div>
        <IconButton label="Sluiten" onClick={onClose}><X size={16} /></IconButton>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        <div className="grid grid-cols-3 gap-2">
          <MiniKpi label="Dagen" value={row.days} />
          <MiniKpi label="Bezetting" value={formatPercent(occ)} />
          <MiniKpi label="Boekingen" value={row.bookings} />
          {view === 'models' && <MiniKpi label="Alles weg" value={`${row.all_taken_days ?? 0} d`} warn={!!row.all_taken_days} />}
        </div>
        {view === 'models' && (
          <p className="text-xs text-zinc-500">
            &ldquo;Alles weg&rdquo; telt de dagen waarop elk exemplaar in dienst geboekt was. Wie op zo&rsquo;n dag ook iets nodig had, moest uitwijken of huren.
          </p>
        )}

        {error && <ErrorLine>{error}</ErrorLine>}
        {!detail && !error && <div className="py-6 flex justify-center"><Loader2 size={18} className="animate-spin text-zinc-600" /></div>}
        {detail && (
          <>
            <section>
              <h3 className="text-xs font-semibold text-zinc-300 mb-2">Per maand <span className="font-normal text-zinc-500">· boekingsdagen</span></h3>
              <Columns values={detail.months.map(m => ({ label: monthLabel(m.month), value: m.booking_days, title: `${m.bookings} boekingen` }))} />
            </section>
            <section>
              <h3 className="text-xs font-semibold text-zinc-300 mb-2">Geboekt door</h3>
              <PeopleList people={detail.people} />
            </section>
          </>
        )}

        {href && (
          <Link href={href} className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-zinc-200">
            Openen in de catalogus <ChevronRight size={12} />
          </Link>
        )}
      </div>
    </aside>
  )
}

function MiniKpi({ label, value, warn }: { label: string; value: ReactNode; warn?: boolean }) {
  return (
    <div className="rounded-lg border border-zinc-800 px-3 py-2">
      <p className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</p>
      <p className={`text-lg font-semibold tabular-nums ${warn ? 'text-amber-300' : 'text-zinc-100'}`}>{value}</p>
    </div>
  )
}
