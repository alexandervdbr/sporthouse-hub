'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { ChevronLeft, ChevronRight, Loader2, Settings, Search, TriangleAlert, X, Users } from 'lucide-react'
import {
  DUTCH_MONTHS, UNASSIGNED_DEPT, normName, type Department, type Person,
} from '@/lib/planning-config'
import {
  addMonths, addWeeks, dateCellKey, getMonthWeeks, getWeekDates, groupDeletes, groupWeekByMonth, weekDayCellKey, weekLabel,
  rowToCell, cellToRowFields,
  type CellData, type PlanningWeekData, type Target, type WeekDay,
} from '@/lib/planning-week'
import { isAdminUser } from '@/lib/auth-permissions'
import { canEditPerson, ownContactIdFor, NO_COLUMN } from '@/lib/planning-access'
import {
  monthCacheKey, readCachedMonth, writeCachedMonth, patchCachedMonth, SELECT_COLS,
  CONFIG_CACHE_KEY, IDENTITY_KEY, IDENTITY_ACCOUNT_KEY, type PlanningRow,
} from '@/lib/planning-cache'
import { fetchAllRows } from '@/lib/planning-paginate'
import type { PlanningPreset } from '@/lib/planning-presets'
import PlanningConfigModal from './PlanningConfigModal'
import NamePicker from './NamePicker'
import MiniCalendarPicker from './MiniCalendarPicker'
import WeekGrid from './WeekGrid'
import MyMonthCalendar from './MyMonthCalendar'
import MyMonthWeeks from './MyMonthWeeks'
import TeamMonthGrid from './TeamMonthGrid'
import MobileTeamDayStepper from './MobileTeamDayStepper'
import PlanningStats from './PlanningStats'
import VerlofOverzicht from './VerlofOverzicht'
import Toast, { type ToastData } from '@/components/materiaal/Toast'

const norm = normName

// Wat /api/team/members teruggeeft. `active` is daar afgeleid uit
// employment_type en active_until — zie src/lib/employment.ts — zodat de
// planning en de Team-pagina niet elk hun eigen definitie krijgen.
interface TeamContact {
  id: string
  name: string
  email: string | null
  employment_type?: string | null
  active_until?: string | null
  active?: boolean
}

type Tab = 'mijn' | 'team' | 'verlof' | 'stats'
type TeamViewMode = 'week' | 'month'

// How often the background poll brings every visible month up to date, and —
// the same number on purpose — how recently a month must have been synced for
// navigating back to it to cost nothing at all.
//
// Measured rather than assumed: Supabase gzips its responses, so a full month
// is about 10 kB on the wire, not the 194 kB of raw JSON. A sync saves most of
// those bytes but costs two requests where a full fetch costs one — and it is
// the number of requests the log quota counts, the one we were furthest over.
// So a month synced within the last interval is served from the cached copy
// and nothing is asked at all.
//
// One number rather than two, because a shorter threshold would buy nothing:
// what's on screen is already allowed to be an interval behind, so re-asking
// sooner than the poll does only adds requests without making anything
// fresher. The live socket is what keeps editing feel immediate; this is the
// ceiling on how stale things may get if that socket dies.
const POLL_INTERVAL = 60000

// Het rooster begint bij een kopie van wat er de vorige keer geladen is.
//
// Anders kan myPerson pas opgelost worden zodra /api/planning/config antwoordt,
// en knipperde "Mijn week" bij elke refresh een laadtoestand — terwijl wie je
// bent al meteen uit localStorage bekend was. De verse ophaling loopt gewoon
// door en corrigeert wat echt veranderd is; er zit alleen geen gat meer in.
//
// Niets geladen en niets in de cache geeft een leeg rooster, en dat is het
// eerlijke antwoord. Hier stond vroeger een hardcoded lijst als terugval, en
// die maakte een storing onzichtbaar: je kreeg een plausibel ogend rooster uit
// 2024 te zien. Zet hier dus niets anders dan een lege lijst neer.
//
// De sleutel zelf staat in planning-cache.ts, bij de andere planning-sleutels
// die bij uitloggen gewist moeten worden.
function loadCachedDepts(): Department[] {
  try {
    const raw = localStorage.getItem(CONFIG_CACHE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch { /* private browsing, or never loaded before on this device */ }
  return []
}

export default function PlanningApp() {
  // Memoized (not recreated every render) — a fresh createClient() call
  // spins up a whole new underlying auth/realtime client, and the live-sync
  // subscription below only ever attaches to whichever instance existed at
  // mount anyway. One stable instance for the component's whole lifetime
  // avoids extra GoTrueClient/RealtimeClient churn in the background.
  const [supabase] = useState(() => createClient())

  const [tab, setTab] = useState<Tab>('mijn')

  // Statistieken blijft gemonteerd zodra hij één keer open is geweest.
  //
  // Hij stond als `{tab === 'stats' && <PlanningStats/>}`, en dat betekende:
  // elke keer heen en weer klikken tussen Team en Statistieken sloopte het
  // component en bouwde het opnieuw op — met een volledige jaar-fetch erachter.
  // Niet één zware query maar een goedkope die zich herhaalt, en dat is precies
  // wat in oktober drie vaten liet overlopen (zie CLAUDE.md).
  //
  // Niet gewoon altijd monteren: dan haalt ook iemand die het tabblad nooit
  // opent elke keer een jaar planning op. Vandaar deze vlag — nul verzoeken tot
  // de eerste klik, daarna nul verzoeken bij elke volgende.
  const [statsOoitOpen, setStatsOoitOpen] = useState(false)
  // Zelfde aanpak voor Verlof.
  const [verlofOoitOpen, setVerlofOoitOpen] = useState(false)
  // Telt op bij elke gelukte eigen wijziging, zodat Verlof weet dat zijn
  // cijfers verouderd zijn zonder bij elke tabwissel opnieuw op te halen.
  const [wijzigingen, setWijzigingen] = useState(0)
  const kiesTab = useCallback((t: Tab) => {
    setTab(t)
    if (t === 'verlof') setVerlofOoitOpen(true)
    if (t === 'stats') setStatsOoitOpen(true)
  }, [])

  useEffect(() => {
    try {
      const stored = localStorage.getItem('planning-active-tab')
      if (stored === 'mijn' || stored === 'team' || stored === 'verlof' || stored === 'stats') kiesTab(stored)
    } catch { /* private browsing */ }
  }, [kiesTab])
  useEffect(() => {
    try { localStorage.setItem('planning-active-tab', tab) } catch { /* private browsing */ }
  }, [tab])
  // "Mijn" is always the month view now — a people × 7-day grid reduced to
  // a whole month wouldn't fit Team at that density (the original
  // too-dense problem this redesign exists to fix), so Team's month view
  // is a separate, deliberately compact overview rather than the primary
  // editing surface — the week view stays that. Desktop only — mobile's
  // Team tab is its own list-based surface entirely (MobileTeamDayStepper),
  // not a shrunk version of either of these grids; see the mobile design
  // note further down for why.
  const [teamViewMode, setTeamViewMode] = useState<TeamViewMode>('week')
  useEffect(() => {
    try {
      const stored = localStorage.getItem('planning-team-view-mode')
      if (stored === 'week' || stored === 'month') setTeamViewMode(stored)
    } catch { /* private browsing */ }
  }, [])
  useEffect(() => {
    try { localStorage.setItem('planning-team-view-mode', teamViewMode) } catch { /* private browsing */ }
  }, [teamViewMode])

  // Mobile's Team tab always needs a week's worth of data regardless of the
  // desktop toggle's stored preference — MobileTeamDayStepper pages through
  // a week internally even though it only shows one day at a time.
  const [isMobileViewport, setIsMobileViewport] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)')
    setIsMobileViewport(mq.matches)
    const onChange = () => setIsMobileViewport(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const [weekAnchor, setWeekAnchor] = useState(() => new Date())
  const week = useMemo(() => getWeekDates(weekAnchor), [weekAnchor])
  const isCurrentWeek = week.some(w => w.isToday)
  const anchorYear = weekAnchor.getFullYear()
  const anchorMonth = weekAnchor.getMonth() + 1
  const isCurrentMonth = anchorYear === new Date().getFullYear() && anchorMonth === new Date().getMonth() + 1
  const usingWeekNav = tab === 'team' && (teamViewMode === 'week' || isMobileViewport)
  const periodLabel = usingWeekNav ? weekLabel(week) : `${DUTCH_MONTHS[anchorMonth - 1]} ${anchorYear}`

  const [activeDepts, setActiveDepts] = useState<Department[]>(() => loadCachedDepts())
  const [configLoaded, setConfigLoaded] = useState(false)
  // Kon het echte rooster niet gelezen worden, dan is wat hier op het scherm
  // staat de lokale kopie of de hardcoded fallback — niet de waarheid. Alles
  // wat de config zou wegschrijven staat dan stil, want anders overschrijft
  // één mislukte GET het echte rooster met een verouderde kopie uit de code.
  const [configFailed, setConfigFailed] = useState(false)
  // Of de server zelf een rooster teruggaf. Tot dan staat er een kopie uit de
  // browser op het scherm, en die mag nooit vanzelf teruggeschreven worden:
  // na het verlies van de database (28 oktober 2026) deed de "Nieuw"-heling
  // hieronder precies dat, en zette zo 35 id's van niet meer bestaande
  // contacten terug in de database. Zelf opslaan in de configuratie kan wel.
  const [serverHasConfig, setServerHasConfig] = useState(false)
  const [presets, setPresets] = useState<PlanningPreset[]>([])
  const [showConfig, setShowConfig] = useState(false)

  // Mensen die niet meer meedraaien (bv. oud-stagiairs) worden gearchiveerd,
  // niet verwijderd — anders verdwijnen ze ook uit weken/maanden waarin ze
  // wél echt gewerkt hebben. Standaard verborgen uit Team, terug op te
  // vragen via de toggle naast de zoekbalk.
  const [archived, setArchived] = useState<string[]>([])
  // Bewust uit het rooster gehaald: de automatische aanvulling slaat hen over.
  const [excluded, setExcluded] = useState<string[]>([])
  // Of archief én uitsluitlijst allebei binnen zijn — zie hun laad-effect.
  const [listsLoaded, setListsLoaded] = useState(false)
  const [listsFailed, setListsFailed] = useState(false)
  const [showArchived, setShowArchived] = useState(false)

  const [data, setData] = useState<PlanningWeekData>({})
  const [loading, setLoading] = useState(true)

  const [userEmail, setUserEmail] = useState<string | undefined>()
  const [myName, setMyName] = useState('')
  // Standaard uit tot de login bekend is: anders mocht iedereen heel even
  // alles bewerken terwijl de rechten nog onderweg waren.
  const [canEditAll, setCanEditAll] = useState(false)
  const [myColumn, setMyColumn] = useState<string | null>(null)
  const [isBeheer, setIsBeheer] = useState(false)
  const [mySections, setMySections] = useState<string[]>([])
  const [authChecked, setAuthChecked] = useState(false)

  // Een sleutel (`afdeling|naam`), niet een kale naam — zie personKey. Twee
  // mensen met dezelfde voornaam in verschillende afdelingen zijn twee
  // mensen, en op de naam alleen kon de tweede zichzelf niet kiezen.
  const [myIdentity, setMyIdentity] = useState<string | null>(null)
  const [showNamePicker, setShowNamePicker] = useState(false)
  const [identityLoaded, setIdentityLoaded] = useState(false)

  const [teamSearch, setTeamSearch] = useState('')

  // ── Load departments config ─────────────────────────────────────────────
  // Een lege config (status 200, body `null`) is een geldig antwoord: dan
  // staat er echt nog niets opgeslagen en mag de fallback het vertrekpunt
  // zijn. Een fout is dat niet, en wordt sinds deze wijziging ook als fout
  // teruggegeven in plaats van als lege config.
  useEffect(() => {
    fetch('/api/planning/config')
      .then(r => {
        if (!r.ok) throw new Error(`config ${r.status}`)
        return r.json()
      })
      .then((cfg: Department[] | null) => {
        if (Array.isArray(cfg) && cfg.length > 0) {
          setActiveDepts(cfg)
          setServerHasConfig(true)
          try { localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(cfg)) } catch { /* private browsing */ }
        }
      })
      .catch(() => setConfigFailed(true))
      .finally(() => setConfigLoaded(true))
  }, [])

  // useCallback omdat de drie zelfherstellende effecten hieronder hem in hun
  // dependencies hebben: zonder stabiele identiteit zouden die op elke render
  // opnieuw lopen.
  const handleSaveConfig = useCallback(async (newDepts: Department[]) => {
    if (configFailed) {
      throw new Error('Het rooster kon niet geladen worden, dus opslaan staat uit. Herlaad de pagina.')
    }
    const res = await fetch('/api/planning/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newDepts),
    })
    // Mislukt opslaan is een fout, geen stilte. Hiervoor keerde dit gewoon
    // terug, sloot de configuratie alsof alles bewaard was, en was al het
    // sleepwerk van de beheerder weg. De lokale staat blijft ongemoeid, zodat
    // het scherm niet ergens anders staat dan de database.
    if (!res.ok) {
      const tekst = await res.text().catch(() => '')
      throw new Error(tekst || `Opslaan mislukt (${res.status}).`)
    }
    setActiveDepts(newDepts)
    setServerHasConfig(true)
    try { localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(newDepts)) } catch { /* private browsing */ }
  }, [configFailed])

  // ── Team contacts — the real, actually-maintained source of "who works
  // here" (see /team). New hires land in a "Nieuw" bucket automatically so
  // they get a planning spot without anyone remembering a separate step;
  // admins move them into the right department afterwards. Matched on
  // contact id, so a rename in Team shows up here automatically.
  const [teamContacts, setTeamContacts] = useState<TeamContact[]>([])
  const [teamContactsLoaded, setTeamContactsLoaded] = useState(false)
  useEffect(() => {
    fetch('/api/team/members')
      .then(r => r.json())
      .then((d: TeamContact[] | null) => { if (Array.isArray(d)) setTeamContacts(d) })
      .catch(() => {})
      .finally(() => setTeamContactsLoaded(true))
  }, [])

  // Real name for whoever last touched a cell (see updated_by) — keyed by
  // normalized email so DayEditor's trace line reads "Robin B." instead of a
  // raw address. Same source of truth as the identity email-match below.
  const emailToName = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of teamContacts) if (c.email) m.set(c.email.trim().toLowerCase(), c.name)
    return m
  }, [teamContacts])

  // All three self-healing/reconciliation effects below write to the same
  // config, so they share one lock — set synchronously before the async
  // save starts, checked by every effect (including ones declared after
  // this render's effects have already run), so two of them can never both
  // compute "what needs fixing" against the same pre-save state and each
  // save their own half of the fix (that double-save race is exactly what
  // produced the very duplicates the effects below now clean up).
  const configWriteRef = useRef(false)

  // 1) Dezelfde persoon twee keer in één afdeling. Kon ontstaan door de
  // dubbele-schrijf-race hierboven, voordat deze lock bestond.
  //
  // Per afdeling en niet over het hele rooster: iemand mag bewust in twee
  // afdelingen staan. Binnen één afdeling is het altijd een duplicaat, want
  // het is letterlijk hetzelfde id.
  useEffect(() => {
    if (!isBeheer || configFailed || !serverHasConfig || activeDepts.length === 0 || configWriteRef.current) return
    let changed = false
    const next = activeDepts.map(d => {
      const seen = new Set<string>()
      const employees = d.employees.filter(id => {
        if (seen.has(id)) { changed = true; return false }
        seen.add(id)
        return true
      })
      return { ...d, employees }
    })
    if (!changed) return
    configWriteRef.current = true
    handleSaveConfig(next)
      // Achtergrondherstel: mislukt het, dan probeert de volgende lading opnieuw.
      .catch(e => console.error('Rooster bijwerken mislukt:', e))
      .finally(() => { configWriteRef.current = false })
  }, [isBeheer, configFailed, serverHasConfig, activeDepts, handleSaveConfig])

  // 2) Nieuwe Team-contacten komen vanzelf in een bakje "Nieuw" terecht, zodat
  // een nieuwe collega een plek in de planning heeft zonder dat iemand aan een
  // aparte stap moet denken. Een beheerder sleept hem daarna naar de juiste
  // afdeling.
  //
  // Vergelijken op id, dus geen naamsvergelijking meer die ernaast kan zitten.
  // De hele hernoemingsmachinerie die hier ooit naast stond is daarmee weg.
  //
  // Niet voor wie gearchiveerd is of bewust uit het rooster gehaald werd: die
  // stonden anders bij de volgende lading gewoon terug in "Nieuw".
  useEffect(() => {
    if (!isBeheer || configFailed || !serverHasConfig || !listsLoaded || teamContacts.length === 0 || activeDepts.length === 0 || configWriteRef.current) return
    const known = new Set(activeDepts.flatMap(d => d.employees))
    const skip = new Set([...archived, ...excluded])
    const missing = teamContacts.filter(c =>
      // Wie niet meer meedraait hoort hier niet opnieuw binnengehaald te
      // worden; anders duikt een vertrokken stagiair elke keer weer op.
      c.active !== false && !known.has(c.id) && !skip.has(c.id)
    )
    if (missing.length === 0) return
    const next = activeDepts.map(d => ({ ...d, employees: [...d.employees] }))
    let bucket = next.find(d => d.name === UNASSIGNED_DEPT)
    if (!bucket) { bucket = { name: UNASSIGNED_DEPT, employees: [] }; next.push(bucket) }
    bucket.employees.push(...missing.map(c => c.id))
    configWriteRef.current = true
    handleSaveConfig(next)
      // Achtergrondherstel: mislukt het, dan probeert de volgende lading opnieuw.
      .catch(e => console.error('Rooster bijwerken mislukt:', e))
      .finally(() => { configWriteRef.current = false })
  }, [isBeheer, configFailed, serverHasConfig, listsLoaded, archived, excluded, teamContacts, activeDepts, handleSaveConfig])

  // ── Load presets ─────────────────────────────────────────────────────────
  // Ook opnieuw op te vragen: de Presets-tab in de configuratiemodal schrijft
  // meteen weg en hield zijn eigen lijst bij, maar vertelde het hier nooit —
  // een nieuwe of hernoemde status stond pas in het raster na een refresh.
  const loadPresets = useCallback(() => {
    fetch('/api/planning/presets')
      .then(r => r.json())
      .then(p => { if (Array.isArray(p)) setPresets(p) })
      .catch(() => {})
  }, [])

  useEffect(() => { loadPresets() }, [loadPresets])

  // ── Load archived and excluded people ────────────────────────────────────
  // Samen, en pas "geladen" als allebei gelukt zijn: de automatische
  // aanvulling hieronder wacht hierop. Liep die vóór deze lijsten binnen
  // waren, dan zette hij wie bewust uit het rooster gehaald was gewoon terug.
  useEffect(() => {
    const lijst = (url: string) => fetch(url).then(r => {
      if (!r.ok) throw new Error(`${url} ${r.status}`)
      return r.json() as Promise<string[]>
    })
    Promise.all([lijst('/api/planning/archived'), lijst('/api/planning/excluded')])
      .then(([a, x]) => {
        if (Array.isArray(a)) setArchived(a)
        if (Array.isArray(x)) setExcluded(x)
        setListsLoaded(true)
      })
      .catch(e => {
        console.error('Planninglijsten ophalen mislukt:', e)
        setListsFailed(true)
      })
  }, [])

  // Pas na een gelukte opslag op het scherm: hiervoor sprong de schakelaar
  // meteen om, ook als de server het weigerde.
  async function handleSaveExcluded(next: string[]) {
    const res = await fetch('/api/planning/excluded', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    })
    if (!res.ok) {
      const tekst = await res.text().catch(() => '')
      throw new Error(tekst || `Opslaan mislukt (${res.status}).`)
    }
    setExcluded(next)
  }

  async function handleSaveArchived(next: string[]) {
    const res = await fetch('/api/planning/archived', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    })
    if (!res.ok) {
      const tekst = await res.text().catch(() => '')
      throw new Error(tekst || `Archiveren mislukt (${res.status}).`)
    }
    setArchived(next)
  }

  // Namen van Team-contacten die niet meer meedraaien: een stagiair voorbij
  // zijn einddatum, of een student die op non-actief staat.
  const inactiveContactIds = useMemo(() => {
    const set = new Set<string>()
    for (const c of teamContacts) if (c.active === false) set.add(c.id)
    return set
  }, [teamContacts])

  // Gearchiveerd is de handmatige lijst plus iedereen die volgens Team niet
  // meer meedraait. Die twee naast elkaar en niet in plaats van elkaar: de
  // handmatige lijst blijft nodig voor iemand die wél in dienst is maar niet
  // in het rooster hoort.
  //
  // Archiveren en niet verwijderen, want dat is precies het verschil: zijn
  // ingevulde dagen blijven bereikbaar, hij staat alleen niet meer tussen de
  // actieve ploeg.
  const isArchived = useCallback(
    (p: { id: string }) => archived.includes(p.id) || inactiveContactIds.has(p.id),
    [archived, inactiveContactIds]
  )

  // ── Load permissions ─────────────────────────────────────────────────────
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) { setAuthChecked(true); return }
      setUserEmail(user.email ?? undefined)
      setMyName(user.user_metadata?.full_name ?? user.user_metadata?.name ?? '')
      const permsObj = user.app_metadata?.permissions ?? null
      const sections: string[] = permsObj?.sections ?? []
      setMySections(sections)
      const admin = isAdminUser(user)
      setIsBeheer(admin)
      if (admin || permsObj === null || sections.includes('planning_volledig')) {
        setCanEditAll(true)
      } else {
        setCanEditAll(false)
        setMyColumn(permsObj.planning_column ?? null)
      }
      setAuthChecked(true)
    })
  }, [])

  const canSeeStats = isBeheer || mySections.includes('planning_statistieken')

  // A restored 'stats' tab (see the localStorage restore above) needs to be
  // corrected once permissions actually resolve, in case that permission
  // was since revoked, or this device's stored preference belongs to
  // someone else — otherwise the content pane would just sit empty (its
  // own tab button also gone, since that's gated the same way).
  useEffect(() => {
    if (authChecked && tab === 'stats' && !canSeeStats) setTab('mijn')
  }, [authChecked, tab, canSeeStats])

  // Het Team-contact van wie hier ingelogd is. Zonder toegewezen kolom is dat
  // de enige rij die je mag bewerken — zie src/lib/planning-access.ts, en
  // planning_can_write() in migratie 0090 voor dezelfde regel in de database.
  const ownContactId = useMemo(
    () => ownContactIdFor(userEmail, teamContacts),
    [userEmail, teamContacts]
  )

  const canEditCol = useCallback(
    (p: Person): boolean => canEditPerson({ editAll: canEditAll, column: myColumn, ownContactId }, p),
    [canEditAll, myColumn, ownContactId]
  )

  // ── Identity: "who am I in this roster" ─────────────────────────────────
  // Het rooster houdt alleen contact-id's bij; de naam komt hier pas uit
  // Team. Dat is het hele punt van deze opzet — er bestaat geen tweede kopie
  // van een naam die kan gaan afwijken.
  //
  // Een id waar geen contact (meer) bij hoort valt weg. Dat kan alleen als
  // iemand uit Team verwijderd is, en de database weigert dat zolang hij
  // planning heeft staan (zie migratie 0053).
  const contactsById = useMemo(() => {
    const m = new Map<string, TeamContact>()
    for (const c of teamContacts) m.set(c.id, c)
    return m
  }, [teamContacts])

  // Naam bij een contact-id, ook voor wie niet (meer) in het rooster staat.
  // De statistieken hebben die nodig: hun dagen komen wel uit de database maar
  // hadden geen rij om in te staan.
  const nameForContact = useCallback(
    (id: string) => contactsById.get(id)?.name ?? null,
    [contactsById]
  )

  const everyEmployee = useMemo<Person[]>(
    () => activeDepts.flatMap(d =>
      d.employees
        .map(id => {
          const c = contactsById.get(id)
          return c ? { id, dept: d.name, emp: c.name } : null
        })
        .filter((p): p is Person => p !== null)
    ),
    [activeDepts, contactsById]
  )

  // Archived people are excluded from anything that offers a fresh choice
  // (name picker, first-name guessing) but everyEmployee itself stays the
  // full list — someone whose own identity got archived should still be
  // able to see their own past entries.
  const activeEveryEmployee = useMemo(
    () => everyEmployee.filter(p => !isArchived(p)),
    [everyEmployee, isArchived]
  )

  const pickableDepts = useMemo(
    () => activeDepts
      .map(d => ({
        name: d.name,
        people: everyEmployee.filter(p => p.dept === d.name && !isArchived(p)),
      }))
      .filter(d => d.people.length > 0),
    [activeDepts, everyEmployee, isArchived]
  )

  // Meteen uit localStorage, zodat "Mijn maand" niet op elke refresh kort
  // leeg staat. Of die keuze wel bij dít account hoort, wordt hieronder
  // nagekeken zodra de login bekend is.
  useEffect(() => {
    try {
      const stored = localStorage.getItem(IDENTITY_KEY)
      if (stored) setMyIdentity(stored)
    } catch { /* private browsing */ }
    setIdentityLoaded(true)
  }, [])

  const rememberIdentity = useCallback((name: string, account: string | undefined) => {
    try {
      localStorage.setItem(IDENTITY_KEY, name)
      localStorage.setItem(IDENTITY_ACCOUNT_KEY, (account ?? '').trim().toLowerCase())
    } catch { /* private browsing */ }
  }, [])

  const forgetIdentity = useCallback(() => {
    try {
      localStorage.removeItem(IDENTITY_KEY)
      localStorage.removeItem(IDENTITY_ACCOUNT_KEY)
    } catch { /* private browsing */ }
  }, [])

  useEffect(() => {
    if (myColumn && myColumn !== NO_COLUMN) setMyIdentity(myColumn)
  }, [myColumn])

  // Real identity, derived from the login itself instead of a guessed/typed
  // name: match the logged-in account's email against a Team contact's
  // email (the same contacts /team already maintains). Runs once everything
  // it depends on has actually settled (auth, Team contacts, and the real
  // department config, not just the hardcoded fallback) so it doesn't fire
  // prematurely against incomplete data. Only ever fills in a still-empty
  // identity — never overrides a manual pick (see NamePicker below), and
  // never touches a permission-locked column.
  //
  // Plus: een opgeslagen keuze hoort bij het account dat hem maakte. Op een
  // gedeelde laptop zag wie daarna inlogde de "Mijn maand" van de vorige
  // persoon staan, en kon die ook bewerken — de keuze werd immers nooit
  // tegen het ingelogde account gehouden. Hoort hij bij iemand anders, dan
  // valt hij weg en begint de e-mailmatch hieronder gewoon opnieuw.
  const [emailMatchAttempted, setEmailMatchAttempted] = useState(false)
  useEffect(() => {
    if (!authChecked || !teamContactsLoaded || !configLoaded) return

    const wanted = userEmail?.trim().toLowerCase() ?? ''
    const match = wanted
      ? teamContacts.find(c => c.email && c.email.trim().toLowerCase() === wanted) ?? null
      : null
    // Het contact ís de identiteit: geen naamvergelijking meer nodig, alleen
    // de vraag of hij ook in het rooster staat.
    const matchInRoster = match && activeEveryEmployee.some(p => p.id === match.id)
      ? match.id
      : null

    // Een permissie-kolom komt van het account zelf, dus die kan nooit van
    // iemand anders zijn en wordt hier niet aangeraakt.
    if (!myColumn && myIdentity) {
      let owner: string | null = null
      try { owner = localStorage.getItem(IDENTITY_ACCOUNT_KEY) } catch { /* private browsing */ }

      if (owner !== null && owner !== wanted) {
        // Bekend, en van iemand anders.
        setMyIdentity(null)
        forgetIdentity()
        setEmailMatchAttempted(true)
        return
      }
      if (owner === null) {
        // Opgeslagen vóór deze sleutel bestond: van wie weten we niet. Wijst
        // de login naar een andere naam, dan is dat het betrouwbaardere
        // antwoord; anders nemen we aan dat hij van dit account is.
        if (matchInRoster && matchInRoster !== myIdentity) {
          setMyIdentity(matchInRoster)
          rememberIdentity(matchInRoster, userEmail)
        } else {
          rememberIdentity(myIdentity, userEmail)
        }
        setEmailMatchAttempted(true)
        return
      }
    }

    if (myIdentity || myColumn) { setEmailMatchAttempted(true); return }
    if (matchInRoster) {
      setMyIdentity(matchInRoster)
      rememberIdentity(matchInRoster, userEmail)
    }
    setEmailMatchAttempted(true)
  }, [authChecked, teamContactsLoaded, configLoaded, userEmail, teamContacts, myIdentity, myColumn, activeEveryEmployee, rememberIdentity, forgetIdentity])

  // Als sleutel, zodat de voorselectie in de naamkiezer bij één specifieke
  // rij hoort. Blijft bewust alleen gokken als er precies één kandidaat is.
  const nameGuess = useMemo(() => {
    if (!myName) return null
    const myFirst = norm(myName).split(' ')[0]
    if (!myFirst) return null
    const candidates = activeEveryEmployee.filter(p => norm(p.emp).split(' ')[0] === myFirst)
    return candidates.length === 1 ? candidates[0].id : null
  }, [myName, activeEveryEmployee])

  // Ask once, only after we've actually checked localStorage, attempted the
  // email match above, and loaded the roster — otherwise this would flash
  // on every load before either has had a chance to apply.
  useEffect(() => {
    if (identityLoaded && emailMatchAttempted && activeEveryEmployee.length > 0 && !myIdentity && !myColumn) setShowNamePicker(true)
  }, [identityLoaded, emailMatchAttempted, activeEveryEmployee, myIdentity, myColumn])

  function confirmIdentity(contactId: string) {
    setMyIdentity(contactId)
    rememberIdentity(contactId, userEmail)
    setShowNamePicker(false)
  }

  const myPerson = useMemo(() => {
    if (!myIdentity) return null
    // Een opgeslagen keuze van vóór deze wijziging is een naam of een
    // `afdeling|naam`-sleutel. Die blijft werken tot hij één keer opnieuw
    // gekozen wordt; daarna staat er een contact-id.
    const byId = everyEmployee.find(p => p.id === myIdentity)
    if (byId) return byId
    const naam = myIdentity.includes('|') ? myIdentity.slice(myIdentity.indexOf('|') + 1) : myIdentity
    return everyEmployee.find(p => normName(p.emp) === normName(naam)) ?? null
  }, [everyEmployee, myIdentity])

  // Wijst het ingelogde account zelf naar deze persoon?
  //
  // Zo ja, dan is "Niet jij?" een vraag met een antwoord: jawel. Sinds de
  // planning aan contact-id's hangt komt die koppeling van het e-mailadres op
  // het Team-contact, niet meer van een naam die toevallig leek te passen —
  // en dan is er niets meer om te verwarren. De link blijft wél staan voor wie
  // níet via zijn account gevonden is: wie geen Team-contact heeft, wie er wel
  // een heeft maar niet in het rooster staat, of wie ooit met de hand een naam
  // gekozen heeft. Voor hen is het de enige weg terug.
  const identiteitUitAccount = useMemo(() => {
    const wanted = userEmail?.trim().toLowerCase()
    if (!wanted || !myIdentity) return false
    const match = teamContacts.find(c => c.email && c.email.trim().toLowerCase() === wanted)
    return !!match && match.id === myIdentity
  }, [userEmail, teamContacts, myIdentity])

  // "Mijn maand" renders full calendar weeks (see getMonthWeeks), so the
  // first/last week can spill into the neighboring month — those overflow
  // days need their data loaded too, not just the target month's own days.
  //
  // Memoized because its identity, not its contents, is what the load
  // callback and the load effect below compare on. getMonthWeeks(...).flat()
  // builds a new array on every render, so without this the effect saw a
  // changed dependency each time the component rendered at all — including
  // renders its own fetch had just caused.
  const daysToLoad = useMemo(
    () => (usingWeekNav ? week : getMonthWeeks(anchorYear, anchorMonth).flat()),
    [usingWeekNav, week, anchorYear, anchorMonth]
  )

  // Bumped whenever the tab regains visibility (see the realtime effect
  // further down) purely to force the load effect to re-run — an independent
  // safety net so coming back to the tab always refetches, regardless of
  // whether the realtime socket caught everything meanwhile.
  const [refreshTick, setRefreshTick] = useState(0)

  // Extracted out of the effect below so the same fetch can also be run
  // silently by the background-poll and network-restored safety nets
  // further down, without duplicating the query/merge logic. `loadCallId`
  // supersedes React's usual per-effect cancellation flag — any caller
  // (navigation, poll, or reconnect) can trigger a load, so "am I still
  // the most recent one" needs to be tracked globally, not per-effect.
  const loadCallIdRef = useRef(0)

  // What each loaded month holds: every cell key in it, and the newest
  // timestamp among its rows. Both the background poll and the cache sync
  // compare against this instead of fetching the month again.
  //
  // Keys rather than a bare count, because a count alone can't tell an
  // insert from a swap. Emptying one cell and filling another leaves the
  // total unchanged, and the old check read that as "nothing happened".
  const periodStateRef = useRef(new Map<string, { keys: Set<string>; lastSeen: string }>())

  const groupKey = (g: { year: number; month: number }) => monthCacheKey(g.year, g.month)

  const rowKey = (r: PlanningRow) => dateCellKey(r.year, r.month, r.day, r.contact_id)

  const newestOf = (rows: PlanningRow[], floor: string) =>
    rows.reduce<string>((max, r) => (r.updated_at && r.updated_at > max ? r.updated_at : max), floor)

  // Which whole months the visible period touches. Deliberately whole months
  // and not just the visible days: a week needs roughly a quarter of a
  // month's rows, so walking four weeks forward used to cost four fetches
  // where one now covers all of them and every later visit is free.
  const monthsToLoad = useMemo(() => {
    const seen = new Map<string, { year: number; month: number }>()
    for (const g of groupWeekByMonth(daysToLoad)) {
      seen.set(`${g.year}-${g.month}`, { year: g.year, month: g.month })
    }
    return [...seen.values()]
  }, [daysToLoad])

  const fetchMonth = useCallback((g: { year: number; month: number }) =>
    fetchAllRows<PlanningRow>(() =>
      supabase.from('planning_entries').select(SELECT_COLS)
        .eq('year', g.year).eq('month', g.month)
        .order('id', { ascending: true })
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [])

  // Bring one already-loaded month up to date without fetching it again.
  //
  // Two small questions: which rows changed since we last looked, and how
  // many rows does the month hold now. Together they are exact, which a
  // count on its own is not.
  //
  // The reasoning: every insert carries a fresh updated_at (the database sets
  // it, see migration 0050), so an insert always comes back in the changed
  // rows. That makes the row count we *should* see computable — what we had,
  // plus the changed rows whose cell we didn't know yet. If the real count is
  // lower, rows were deleted, and a deletion can't be fetched because it no
  // longer exists. Only then is a full re-fetch needed.
  //
  // So an edit or an addition costs a few hundred bytes. A deletion costs one
  // re-fetch. Before this, any change in the count at all forced that
  // re-fetch, including a plain addition.
  // When each month was last synced in this session — see POLL_INTERVAL.
  const lastSyncedRef = useRef(new Map<string, number>())

  const syncMonth = useCallback(async (g: { year: number; month: number }, callId: number): Promise<boolean> => {
    const known = periodStateRef.current.get(groupKey(g))
    if (!known) return false

    const [changed, counted] = await Promise.all([
      fetchAllRows<PlanningRow>(() =>
        supabase.from('planning_entries').select(SELECT_COLS)
          .eq('year', g.year).eq('month', g.month)
          .gt('updated_at', known.lastSeen)
          .order('id', { ascending: true })
      ),
      supabase.from('planning_entries').select('year', { count: 'exact', head: true })
        .eq('year', g.year).eq('month', g.month),
    ])
    if (callId !== loadCallIdRef.current) return true // superseded; nothing to do

    const added = changed.filter(r => !known.keys.has(rowKey(r)))
    const expected = known.keys.size + added.length
    if ((counted.count ?? expected) !== expected) return false // rows were deleted

    lastSyncedRef.current.set(groupKey(g), Date.now())
    if (changed.length === 0) return true

    setData(prev => {
      const next = { ...prev }
      for (const r of changed) next[rowKey(r)] = rowToCell(r)
      return next
    })

    const keys = new Set(known.keys)
    for (const r of added) keys.add(rowKey(r))
    const lastSeen = newestOf(changed, known.lastSeen)
    periodStateRef.current.set(groupKey(g), { keys, lastSeen })

    // The cached copy has to move with it, or the next page load would paint
    // from a month that is now known to be out of date.
    const cached = readCachedMonth(g.year, g.month)
    if (cached) {
      const byKey = new Map(cached.rows.map(r => [rowKey(r), r]))
      for (const r of changed) byKey.set(rowKey(r), r)
      writeCachedMonth(g.year, g.month, [...byKey.values()], lastSeen)
    }
    return true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const syncMonthRef = useRef(syncMonth)
  useEffect(() => { syncMonthRef.current = syncMonth }, [syncMonth])

  const adoptMonth = useCallback((g: { year: number; month: number }, rows: PlanningRow[]) => {
    periodStateRef.current.set(groupKey(g), {
      keys: new Set(rows.map(rowKey)),
      lastSeen: newestOf(rows, '1970-01-01T00:00:00Z'),
    })
  }, [])

  // Live events arrive outside the load/sync path, so they have to keep the
  // same bookkeeping in step — only for a month we actually track; anything
  // else gets its key set built from scratch when you navigate there.
  const rememberKey = useCallback((year: number, month: number, key: string) => {
    const known = periodStateRef.current.get(monthCacheKey(year, month))
    if (known) known.keys.add(key)
  }, [])

  const forgetKey = useCallback((year: number, month: number, key: string) => {
    const known = periodStateRef.current.get(monthCacheKey(year, month))
    if (known) known.keys.delete(key)
  }, [])

  const loadPeriodData = useCallback(async (opts?: { silent?: boolean; skipCache?: boolean }): Promise<void> => {
    const callId = ++loadCallIdRef.current
    const months = monthsToLoad

    // Paint from the cached copy first, if every visible month has one. A
    // partial hit isn't worth splitting the path for — it only happens on
    // the week that straddles two months — so that falls through to the
    // full fetch below.
    if (!opts?.skipCache) {
      const cached = months.map(g => readCachedMonth(g.year, g.month))
      if (cached.every(c => c !== null)) {
        const map: PlanningWeekData = {}
        cached.forEach((c, i) => {
          for (const r of c!.rows) map[rowKey(r)] = rowToCell(r)
          periodStateRef.current.set(groupKey(months[i]), {
            keys: new Set(c!.rows.map(rowKey)),
            lastSeen: c!.lastSeen,
          })
        })
        setData(map)
        setLoading(false)

        // Now catch up on whatever changed while this copy sat in the
        // browser — unless it was already synced moments ago, in which case
        // nothing leaves the browser at all. A month that can't be synced
        // incrementally (rows were deleted) is re-fetched in full, silently;
        // what's on screen is already a reasonable answer in the meantime.
        const stale = months.filter(g =>
          Date.now() - (lastSyncedRef.current.get(groupKey(g)) ?? 0) > POLL_INTERVAL)
        if (stale.length === 0) return
        const synced = await Promise.all(stale.map(g => syncMonthRef.current(g, callId)))
        if (callId !== loadCallIdRef.current) return
        if (synced.every(Boolean)) return
        return loadPeriodDataRef.current({ silent: true, skipCache: true })
      }
    }

    if (!opts?.silent) setLoading(true)
    let results: PlanningRow[][]
    try {
      results = await Promise.all(months.map(fetchMonth))
    } catch (err) {
      // Een mislukte ophaling mag het draaiende icoontje niet laten staan;
      // de volgende poll of zichtbaarheidswissel probeert het opnieuw.
      if (callId === loadCallIdRef.current) setLoading(false)
      console.error('Planning ophalen mislukt:', err)
      return
    }
    if (callId !== loadCallIdRef.current) return // superseded by a newer load

    const map: PlanningWeekData = {}
    results.forEach((rows, i) => {
      for (const r of rows) map[rowKey(r)] = rowToCell(r)
      adoptMonth(months[i], rows)
      lastSyncedRef.current.set(groupKey(months[i]), Date.now())
      writeCachedMonth(months[i].year, months[i].month, rows, newestOf(rows, '1970-01-01T00:00:00Z'))
    })
    setData(map)
    // Ook bij een stille ophaling: die kan een zichtbare hebben ingehaald
    // (een poll of live-wijziging tijdens de eerste lading). De ingehaalde
    // ruimt zijn eigen icoontje niet op — hij stopt bij "superseded" — dus
    // deed niemand het, en bleef het icoontje naast de maand draaien terwijl
    // de gegevens er allang stonden.
    setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthsToLoad])

  // The cheap version of the above, for the background safety net.
  //
  // Re-fetching the visible month every twenty seconds per open tab is how a
  // 5 GB monthly allowance went in a few weeks — about 2 MB an hour each, and
  // three requests a minute on top. (Measured on the wire: Supabase gzips, so
  // a month is roughly 10 kB a time, not the 194 kB of raw JSON it looks like
  // locally.) syncMonth asks two much smaller questions instead, and only
  // falls back to a re-fetch when rows were actually deleted.
  const pollForChanges = useCallback(async (): Promise<void> => {
    const callId = ++loadCallIdRef.current
    for (const g of monthsToLoad) {
      if (!periodStateRef.current.get(groupKey(g))) {
        return loadPeriodDataRef.current({ silent: true })
      }
      const ok = await syncMonthRef.current(g, callId)
      if (callId !== loadCallIdRef.current) return
      if (!ok) return loadPeriodDataRef.current({ silent: true, skipCache: true })
    }
    // Zelfde reden als onderaan loadPeriodData: deze poll kan de eerste,
    // zichtbare lading hebben ingehaald.
    setLoading(false)
  }, [monthsToLoad])

  // Kept in a ref so the polling effect below (registered once, empty deps
  // — it shouldn't tear down and recreate its interval on every render)
  // always calls the version bound to the currently visible period.
  const loadPeriodDataRef = useRef(loadPeriodData)
  useEffect(() => { loadPeriodDataRef.current = loadPeriodData }, [loadPeriodData])

  const pollForChangesRef = useRef(pollForChanges)
  useEffect(() => { pollForChangesRef.current = pollForChanges }, [pollForChanges])

  // Clearing a selection is one request per month and person (see
  // writeEntries), but every deleted row still reaches every open tab as its
  // own realtime event. Without coalescing, emptying
  // forty cells with ten people watching would fire four hundred polls in a
  // couple of seconds — each small, but it's the number of requests that the
  // log quota counts, and that's the one we're furthest over.
  //
  // One poll answers all of them: it compares the row count, finds it no
  // longer matches, and reloads the period once.
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const schedulePoll = useCallback(() => {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current)
    pollTimerRef.current = setTimeout(() => {
      pollTimerRef.current = null
      pollForChangesRef.current()
    }, 1500)
  }, [])

  const schedulePollRef = useRef(schedulePoll)
  useEffect(() => { schedulePollRef.current = schedulePoll }, [schedulePoll])

  useEffect(() => () => { if (pollTimerRef.current) clearTimeout(pollTimerRef.current) }, [])

  // ── Load the visible period's data (a week, or a whole month) ───────────
  useEffect(() => {
    loadPeriodData()
    // refreshTick has no real value of its own — bumping it is just a way to
    // force this effect to re-run (a fresh refetch) when the tab regains
    // visibility, as a safety net independent of whether the realtime
    // socket below actually caught everything while backgrounded.
  }, [loadPeriodData, refreshTick])

  // No matter how solid the realtime socket is, a tab left open (or a laptop
  // asleep with the tab still frontmost) has no browser-level signal this app
  // can react to — that's a real limit, not something fixable here. This
  // silent poll puts a ceiling on how stale things are ever allowed to get:
  // worst case, what's on screen catches up within one interval even if the
  // socket died in a way nothing else caught.
  //
  // Two things keep it from being expensive. It only runs while the page is
  // actually visible — a backgrounded tab needs fresh data when you come back
  // to it, and coming back already triggers a full reload on its own. And it
  // asks pollForChanges rather than reloading the period, which is the
  // difference between about 2 kB and about 10 kB a time.
  //
  // A minute rather than twenty seconds: this is the backstop behind realtime,
  // not the thing keeping the screen live.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      pollForChangesRef.current()
    }, POLL_INTERVAL)
    return () => clearInterval(id)
  }, [])

  // ── Live updates — other people's edits land here as they happen, not
  // just after navigating away and back. Merges straight into `data`
  // regardless of the currently visible period; anything outside it just
  // sits unused until you scroll there, and gets replaced by the load
  // effect above on the next real navigation anyway.
  //
  // Realtime's per-row authorization is tied to the access token active at
  // subscribe time — on a tab left open long enough for that token to
  // rotate (every ~1h), the socket can keep showing "connected" while
  // quietly no longer passing RLS for new events unless it's told about
  // the refreshed token. Set immediately from whatever session already
  // exists (not just on future auth *changes* — a page loaded with an
  // already-restored session never fires SIGNED_IN/TOKEN_REFRESHED on its
  // own) and kept current after that.
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      supabase.realtime.setAuth(session?.access_token ?? null)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      supabase.realtime.setAuth(session?.access_token ?? null)
    })
    return () => sub.subscription.unsubscribe()
  }, [supabase])

  // Confirmed live: the socket can simply disappear with no error the app
  // ever sees — browsers throttle or fully suspend background tabs' timers
  // and heartbeats, which can kill a long-lived WebSocket without firing a
  // close event to react to. Two safety nets instead of trusting the
  // socket to recover on its own: (1) an explicit error/timeout/close
  // status triggers a delayed resubscribe, and (2) regaining tab
  // visibility always forces a clean resubscribe *and* bumps refreshTick
  // (a fresh refetch of whatever's on screen) — so just switching back to
  // the tab is enough to catch up, regardless of whether the socket
  // quietly died while backgrounded.
  useEffect(() => {
    let cancelled = false
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    // The channel this effect currently considers "live" — deliberately
    // separate from the local `thisChannel` captured inside connect()'s
    // closure below. removeChannel()/unsubscribe() fires that same
    // channel's own status callback with CLOSED synchronously as part of
    // its normal cleanup — confirmed live, this produced an infinite
    // self-triggering reconnect loop (thousands of "CLOSED" logs in a
    // tight cycle) before this identity check existed, because that
    // self-inflicted CLOSED was indistinguishable from a real dropped
    // connection. Once `current` no longer points at a given channel, its
    // callback is from a superseded attempt and gets ignored entirely.
    let current: ReturnType<typeof supabase.channel> | null = null
    let backoff = 2000
    const MAX_BACKOFF = 30000

    function connect() {
      const thisChannel = supabase
        .channel(`planning-entries-live-${Date.now()}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'planning_entries' },
          payload => {
            if (payload.eventType === 'DELETE') {
              const old = payload.old as Partial<PlanningRow>

              // Postgres only puts the primary key in a DELETE's old row
              // unless the table is set to full replica identity — and this
              // one's identity is the year/month/day/contact_id combination,
              // not that id. Measured against the live database: what arrives
              // here is `{ id: … }` and nothing else, which names no cell at
              // all.
              //
              // Migration 0045 sets that identity, but it depends on having
              // been applied — and on Realtime having picked it up. Rather
              // than trust a database setting this code can't see, an
              // unusable payload falls through to a poll: that compares the
              // row count, finds one missing, and reloads. One small request,
              // only when something is actually deleted.
              if (old.year === undefined || old.contact_id === undefined) {
                schedulePollRef.current()
                return
              }

              const key = dateCellKey(old.year!, old.month!, old.day!, old.contact_id!)
              setData(prev => {
                const next = { ...prev }
                delete next[key]
                return next
              })
              // The bookkeeping syncMonth compares against has to follow,
              // or the next sync would count a row that is gone and fall
              // back to re-fetching the whole month for nothing.
              forgetKey(old.year!, old.month!, key)
              return
            }
            const row = payload.new as PlanningRow
            const key = dateCellKey(row.year, row.month, row.day, row.contact_id)
            setData(prev => ({ ...prev, [key]: rowToCell(row) }))
            rememberKey(row.year, row.month, key)
          }
        )
        .subscribe((status, err) => {
          if (thisChannel !== current) return // superseded — ignore
          if (status === 'SUBSCRIBED') {
            backoff = 2000
            return
          }
          // Previously silent — a dropped/failed connection here looked
          // identical to "no one else has edited anything yet" from the
          // UI's perspective. Exponential backoff (capped at 30s) instead
          // of a fixed 2s retry — a real network/connectivity outage
          // shouldn't turn into a tight hammering loop while it's down.
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            console.error('Planning live-sync kanaal:', status, err ?? '')
            if (!cancelled) {
              reconnectTimer = setTimeout(() => {
                backoff = Math.min(backoff * 2, MAX_BACKOFF)
                reconnect()
              }, backoff)
            }
          }
        })
      current = thisChannel
    }

    function reconnect() {
      const old = current
      current = null // so the old channel's own cleanup-triggered CLOSED is ignored above
      if (old) supabase.removeChannel(old)
      connect()
    }

    connect()

    // Shared by tab-refocus AND network-restored — a laptop waking from
    // sleep with the tab still frontmost the whole time fires 'online',
    // not visibilitychange, since the tab was never actually hidden; a
    // dropped wifi/network change is a distinct failure mode from a
    // throttled background tab and needs its own trigger.
    function handleReconnectSignal() {
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
      backoff = 2000
      reconnect()
      setRefreshTick(t => t + 1)
    }
    function handleVisibility() {
      if (document.visibilityState === 'visible') handleReconnectSignal()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('online', handleReconnectSignal)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('online', handleReconnectSignal)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      const old = current
      current = null
      if (old) supabase.removeChannel(old)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Apply / clear, with local undo (Ctrl+Z) ─────────────────────────────
  // The stack lives only in this component's memory — reset on reload, never
  // shared — so undo can only ever reach changes the current user just made
  // in this session, never anyone else's edits or anything from before.
  const undoStackRef = useRef<{ wd: WeekDay; contactId: string; before: CellData | null }[][]>([])

  type WriteEntry = { wd: WeekDay; contactId: string; cell: CellData | null }

  // Een melding onderaan als opslaan mislukt. Hiervoor ging een mislukte
  // schrijfactie volledig stil: het scherm en de kopie in de browser toonden
  // de wijziging, de database had ze niet, en een minuut later verdween ze
  // bij de volgende sync — zonder dat iemand wist waarom.
  const [toast, setToast] = useState<ToastData | null>(null)
  const toastIdRef = useRef(0)
  const closeToast = useCallback(() => setToast(null), [])

  // Het scherm, de boekhouding van de sync en de kopie in de browser in één
  // keer naar `entries` zetten. Gebruikt voor de wijziging zelf, en voor het
  // terugzetten als de database ze weigert.
  function applyLocal(entries: WriteEntry[]) {
    setData(prev => {
      const next = { ...prev }
      for (const e of entries) {
        const key = weekDayCellKey(e.wd, e.contactId)
        if (e.cell) next[key] = e.cell
        else delete next[key]
      }
      return next
    })
    // Straight away, not waiting for our own change to come back over the
    // socket. A sync landing in that gap would see a row count that doesn't
    // match its bookkeeping and re-fetch the whole month for nothing.
    for (const e of entries) {
      const key = weekDayCellKey(e.wd, e.contactId)
      if (e.cell) rememberKey(e.wd.year, e.wd.month, key)
      else forgetKey(e.wd.year, e.wd.month, key)
    }

    // En de kopie in de browser mee. Die bleef hier achter, waardoor een
    // gewiste cel terugkwam zodra de pagina opnieuw uit die kopie tekende —
    // tot de sync merkte dat het aantal niet klopte en alles ophaalde. Zie
    // patchCachedMonth voor waarom lastSeen daarbij blijft staan.
    const perMonth = new Map<string, { year: number; month: number; upserts: PlanningRow[]; deleteKeys: string[] }>()
    for (const e of entries) {
      const mk = monthCacheKey(e.wd.year, e.wd.month)
      const bucket = perMonth.get(mk)
        ?? { year: e.wd.year, month: e.wd.month, upserts: [], deleteKeys: [] }
      if (e.cell) {
        bucket.upserts.push({
          year: e.wd.year, month: e.wd.month, day: e.wd.day, contact_id: e.contactId,
          ...cellToRowFields(e.cell),
          updated_by: e.cell.updatedBy ?? null,
          updated_at: e.cell.updatedAt ?? null,
        })
      } else {
        bucket.deleteKeys.push(weekDayCellKey(e.wd, e.contactId))
      }
      perMonth.set(mk, bucket)
    }
    for (const b of perMonth.values()) {
      patchCachedMonth(b.year, b.month, { upserts: b.upserts, deleteKeys: b.deleteKeys })
    }
  }

  // Schrijft de wijziging weg en zegt of de database ze helemaal aannam.
  // Lukt dat niet, dan gaat alles terug naar hoe het was, wordt de periode
  // opnieuw opgehaald en krijgt de gebruiker een melding.
  async function writeEntries(entries: WriteEntry[]): Promise<boolean> {
    const before: WriteEntry[] = entries.map(e => ({
      ...e, cell: data[weekDayCellKey(e.wd, e.contactId)] ?? null,
    }))

    // Wie iets schrijft, heeft het als laatste aangeraakt. De database zet
    // updated_at zelf; die kennen we hier nog niet.
    const stamped: WriteEntry[] = entries.map(e => e.cell
      ? { ...e, cell: { ...e.cell, updatedBy: userEmail ?? null, updatedAt: null } }
      : e)
    applyLocal(stamped)

    const toUpsert = stamped.filter(e => e.cell)
    // Alleen cellen die er echt staan. Een lege cel "wissen" raakt geen rij,
    // en dan zou de telling hieronder ten onrechte een weigering melden.
    const toDelete = stamped.filter((e, i) => !e.cell && before[i].cell)
    const errors: string[] = []

    if (toUpsert.length > 0) {
      const rows = toUpsert.map(e => ({
        year: e.wd.year, month: e.wd.month, day: e.wd.day, contact_id: e.contactId,
        ...cellToRowFields(e.cell!),
        // updated_at wordt bewust niet meegestuurd: een trigger op de tabel
        // zet hem met de klok van de database. De planning zoekt op die
        // tijdstempel om alleen wijzigingen op te halen, en een browserklok
        // die achterloopt zou wijzigingen onzichtbaar maken.
        updated_by: userEmail,
      }))
      const { error } = await supabase.from('planning_entries').upsert(rows, { onConflict: 'year,month,day,contact_id' })
      if (error) errors.push(error.message)
    }

    if (toDelete.length > 0) {
      // Eén verzoek per maand en persoon in plaats van één per cel.
      //
      // Met de telling erbij, want een wisactie die de database weigert (RLS)
      // geeft geen fout: hij raakt gewoon nul rijen.
      const groups = groupDeletes(toDelete.map(e => ({
        year: e.wd.year, month: e.wd.month, day: e.wd.day, contactId: e.contactId,
      })))
      const results = await Promise.all(groups.map(g =>
        supabase.from('planning_entries').delete({ count: 'exact' })
          .eq('year', g.year).eq('month', g.month).eq('contact_id', g.contactId)
          .in('day', g.days)
      ))
      results.forEach((r, i) => {
        if (r.error) errors.push(r.error.message)
        else if ((r.count ?? 0) < groups[i].days.length) errors.push('niet alle dagen konden gewist worden')
      })
    }

    if (errors.length === 0) { setWijzigingen(n => n + 1); return true }

    console.error('Planning opslaan mislukt:', errors)
    applyLocal(before)
    // De waarheid uit de database, voor het geval een deel wel gelukt is.
    loadPeriodDataRef.current({ silent: true, skipCache: true })
    setToast({
      id: ++toastIdRef.current,
      tone: 'warn',
      message: 'Niet opgeslagen — je wijziging is teruggezet. Probeer opnieuw; blijft het mislukken, herlaad dan de pagina.',
      ms: 10000,
    })
    return false
  }

  function pushUndo(targets: Target[]) {
    const entry = targets.map(t => ({ ...t, before: data[weekDayCellKey(t.wd, t.contactId)] ?? null }))
    undoStackRef.current.push(entry)
    if (undoStackRef.current.length > 50) undoStackRef.current.shift()
    return entry
  }

  // Wat niet opgeslagen werd, valt niet ongedaan te maken.
  function dropUndo(entry: unknown) {
    const i = undoStackRef.current.indexOf(entry as (typeof undoStackRef.current)[number])
    if (i >= 0) undoStackRef.current.splice(i, 1)
  }

  async function applyToTargets(targets: Target[], cell: CellData) {
    const entry = pushUndo(targets)
    if (!await writeEntries(targets.map(t => ({ ...t, cell })))) dropUndo(entry)
  }

  async function clearTargets(targets: Target[]) {
    const entry = pushUndo(targets)
    if (!await writeEntries(targets.map(t => ({ ...t, cell: null })))) dropUndo(entry)
  }

  async function handleUndo() {
    const entry = undoStackRef.current.pop()
    if (!entry) return
    const ok = await writeEntries(entry.map(e => ({ wd: e.wd, contactId: e.contactId, cell: e.before })))
    // Mislukt: dan staat de stap er nog, en kan je het nog eens proberen.
    if (!ok) undoStackRef.current.push(entry)
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const isUndo = (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z'
      if (!isUndo) return
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      // Niet achter een open dialoog: daar zie je niet wat er teruggezet wordt.
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      handleUndo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function goToToday() { setWeekAnchor(new Date()) }
  function goPrev() { setWeekAnchor(a => usingWeekNav ? addWeeks(a, -1) : addMonths(a, -1)) }
  function goNext() { setWeekAnchor(a => usingWeekNav ? addWeeks(a, 1) : addMonths(a, 1)) }
  const isCurrentPeriod = usingWeekNav ? isCurrentWeek : isCurrentMonth

  // Wie heeft er in de zichtbare periode daadwerkelijk iets ingevuld staan?
  // Afgeleid uit `data`, dat voor die periode toch al geladen is — dus dit
  // kost geen enkel extra verzoek.
  //
  // De sleutels zijn `jaar-maand-dag|afdeling|naam`, dus alles achter de
  // eerste pipe is de persoon. Op de eerste pipe splitsen en niet met split(),
  // want een afdelingsnaam mag er zelf een bevatten.
  const plannedInPeriod = useMemo(() => {
    const set = new Set<string>()
    const days = new Set(daysToLoad.map(wd => `${wd.year}-${wd.month}-${wd.day}`))
    for (const key of Object.keys(data)) {
      const i = key.indexOf('|')
      if (i < 0) continue
      if (!days.has(key.slice(0, i))) continue
      set.add(key.slice(i + 1))
    }
    return set
  }, [data, daysToLoad])

  // Een gearchiveerde collega verschijnt vanzelf in de maanden waarin hij
  // echt gewerkt heeft. Kijk je naar september, dan zie je september zoals het
  // was — zonder dat je eerst aan "Toon inactieve leden" moet denken.
  //
  // Vooruit kijken blijft schoon: wie gestopt is heeft geen toekomstige dagen,
  // dus die duikt daar niet op.
  const teamPool: Person[] = useMemo(() =>
    showArchived
      ? everyEmployee
      : everyEmployee.filter(p => !isArchived(p) || plannedInPeriod.has(p.id)),
    [everyEmployee, showArchived, isArchived, plannedInPeriod]
  )

  // Apart van teamPool, want het mobiele scherm heeft zijn eigen zoekveld en
  // moet dit filter dus niet erbij krijgen.
  const visibleTeam: Person[] = useMemo(() => {
    if (!teamSearch.trim()) return teamPool
    const q = norm(teamSearch)
    return teamPool.filter(p => norm(p.emp).includes(q))
  }, [teamPool, teamSearch])

  const archivedCount = everyEmployee.length - activeEveryEmployee.length

  return (
    <div className="flex flex-col h-full gap-3">
      {/* Period navigation — shared by Mijn/Team; Verlof and Statistieken have
          their own controls (a report over a chosen period, not "the
          currently visible week/month"), so this stays hidden there. */}
      <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
        {tab !== 'stats' && tab !== 'verlof' && (
          <>
            <button onClick={goPrev} aria-label={usingWeekNav ? 'Vorige week' : 'Vorige maand'}
              className="tap-target w-8 h-8 flex items-center justify-center rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-sh-grey hover:border-zinc-700 transition-colors">
              <ChevronLeft size={15} />
            </button>
            <MiniCalendarPicker anchor={weekAnchor} onSelect={setWeekAnchor} label={periodLabel} />
            <button onClick={goNext} aria-label={usingWeekNav ? 'Volgende week' : 'Volgende maand'}
              className="tap-target w-8 h-8 flex items-center justify-center rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-sh-grey hover:border-zinc-700 transition-colors">
              <ChevronRight size={15} />
            </button>
            {!isCurrentPeriod && (
              <button onClick={goToToday}
                className="px-3 py-1.5 rounded-lg text-sm font-medium bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-sh-grey hover:border-zinc-700 transition-colors">
                Vandaag
              </button>
            )}
            {loading && <Loader2 size={13} className="animate-spin text-zinc-600" />}
          </>
        )}

        <div className="ml-auto flex items-center gap-2">
          {tab === 'team' && (
            <div className="hidden lg:flex items-center gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-800">
              {(['week', 'month'] as TeamViewMode[]).map(v => (
                <button
                  key={v}
                  onClick={() => setTeamViewMode(v)}
                  className="px-2.5 py-1 rounded-md text-xs font-medium transition-colors"
                  style={teamViewMode === v ? { backgroundColor: '#3A913F', color: '#fff' } : { color: '#a1a1aa' }}
                >
                  {v === 'week' ? 'Week' : 'Maand'}
                </button>
              ))}
            </div>
          )}

          {/* Uit tot het rooster en de lijsten (archief, uitgesloten) binnen
              zijn, en uit als dat mislukt. De modal neemt bij het openen over
              wat er dan is: te vroeg is dat leeg of een oude kopie uit de
              browser, en opslaan zou het echte rooster daarmee overschrijven. */}
          {isBeheer && (
            <button onClick={() => setShowConfig(true)}
              disabled={configFailed || !configLoaded || !listsLoaded}
              className="tap-target w-8 h-8 flex items-center justify-center rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-zinc-400 disabled:hover:border-zinc-800"
              title={configFailed ? 'Rooster kon niet geladen worden — configuratie tijdelijk niet beschikbaar'
                : listsFailed ? 'Archief kon niet geladen worden — herlaad de pagina om de configuratie te openen'
                : !configLoaded || !listsLoaded ? 'Planning configuratie wordt geladen…'
                : 'Planning configuratie'}>
              <Settings size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Eerlijk zijn over waar je naar kijkt: zonder echt rooster zijn de
          namen en afdelingen hieronder een verouderde kopie uit de code, en
          dat is van buiten niet te zien. De planning zelf (de cellen) komt
          wel gewoon uit de database en blijft bruikbaar. */}
      {configFailed && (
        <div className="flex items-start gap-2 flex-shrink-0 rounded-xl border border-amber-900/40 bg-amber-950/20 px-3 py-2">
          <TriangleAlert size={13} className="mt-0.5 flex-shrink-0 text-amber-500" />
          <p className="text-xs text-amber-400">
            De namen- en afdelingenlijst kon niet geladen worden. De planning
            zelf is wel actueel, maar er staat niemand in het rooster. Herlaad
            de pagina; blijft dit staan, meld het dan even.
          </p>
        </div>
      )}

      {/* Wel geladen, maar er staat niets in. Vroeger sprong hier een
          hardcoded rooster uit 2024 voor in de plaats, wat eruitzag alsof
          alles in orde was. Nu zegt het scherm gewoon wat er aan de hand is. */}
      {configLoaded && !configFailed && activeDepts.length === 0 && (
        <div className="flex items-start gap-2 flex-shrink-0 rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2">
          <TriangleAlert size={13} className="mt-0.5 flex-shrink-0 text-zinc-500" />
          <p className="text-xs text-zinc-400">
            Er staat nog geen rooster ingesteld.{' '}
            {isBeheer
              ? 'Voeg afdelingen en medewerkers toe via het tandwiel hierboven.'
              : 'Vraag een beheerder om de afdelingen in te stellen.'}
          </p>
        </div>
      )}

      {/* Tabs — Statistieken alleen zichtbaar met de planning_statistieken
          permissie (of voor beheerders) — geen aparte plek onder Beheer,
          gewoon een normale tab die je per persoon kan toekennen. */}
      <div className="flex items-center gap-1 border-b border-zinc-800 flex-shrink-0">
        {(canSeeStats ? (['mijn', 'team', 'verlof', 'stats'] as Tab[]) : (['mijn', 'team', 'verlof'] as Tab[])).map(t => (
          <button
            key={t}
            onClick={() => kiesTab(t)}
            className={`px-2.5 sm:px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t ? 'text-sh-grey' : 'text-zinc-500 hover:text-zinc-300 border-transparent'
            }`}
            style={tab === t ? { borderColor: '#3A913F' } : undefined}
          >
            {t === 'mijn' ? 'Mijn maand' : t === 'team' ? 'Team' : t === 'verlof'
              // Op gsm zonder achtervoegsel: anders passen de tabs niet naast elkaar.
              ? <>Verlof<span className="hidden sm:inline"> (Lange Termijn)</span></>
              : 'Statistieken'}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
        {tab === 'mijn' && (
          myPerson ? (
            <>
              {!identiteitUitAccount && (
                <div className="flex justify-end pb-1.5">
                  <button onClick={() => setShowNamePicker(true)} className="text-[11px] text-zinc-600 hover:text-zinc-300 underline">
                    Niet jij? Wissel van naam
                  </button>
                </div>
              )}
              <div className="hidden lg:block h-full">
                <MyMonthWeeks
                  year={anchorYear}
                  month={anchorMonth}
                  person={myPerson}
                  data={data}
                  readOnly={!canEditCol(myPerson)}
                  presets={presets}
                  onApply={applyToTargets}
                  onClear={clearTargets}
                  emailToName={emailToName}
                />
              </div>
              <div className="lg:hidden">
                <MyMonthCalendar
                  year={anchorYear}
                  month={anchorMonth}
                  person={myPerson}
                  data={data}
                  readOnly={!canEditCol(myPerson)}
                  presets={presets}
                  onApply={applyToTargets}
                  onClear={clearTargets}
                  emailToName={emailToName}
                />
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-sm text-zinc-500">
              {/* Gated on emailMatchAttempted, not just identityLoaded — that
                  only means "checked localStorage", which resolves almost
                  instantly on every refresh, well before the real department
                  config has replaced the hardcoded fallback list. Without
                  this, a returning person whose identity lives only in the
                  synced config (not the fallback) would flash this message
                  for a moment on every reload before myPerson resolves. */}
              {identityLoaded && emailMatchAttempted ? 'Nog geen naam gekozen.' : 'Laden…'}
              {identityLoaded && emailMatchAttempted && (
                <button onClick={() => setShowNamePicker(true)} className="block mx-auto mt-2 text-xs text-zinc-400 hover:text-zinc-200 underline">
                  Kies wie je bent
                </button>
              )}
            </div>
          )
        )}

        {tab === 'team' && (
          <>
            <div className="hidden lg:flex flex-col gap-3 h-full">
              <div className="flex items-center gap-2 flex-shrink-0">
                <div className="relative max-w-xs flex-1">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                  <input
                    type="text"
                    value={teamSearch}
                    onChange={e => setTeamSearch(e.target.value)}
                    placeholder="Zoek een naam…"
                    className="w-full pl-8 pr-7 py-2 bg-zinc-900 border border-zinc-800 rounded-lg text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors"
                  />
                  {teamSearch && (
                    <button onClick={() => setTeamSearch('')} aria-label="Zoekopdracht wissen"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300">
                      <X size={13} />
                    </button>
                  )}
                </div>
                {archivedCount > 0 && (
                  <button
                    onClick={() => setShowArchived(v => !v)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors"
                    style={showArchived
                      ? { backgroundColor: 'rgba(58,145,63,0.12)', borderColor: '#3A913F', color: '#6ee7a0' }
                      : { backgroundColor: 'transparent', borderColor: '#27272a', color: '#71717a' }}
                  >
                    <Users size={12} />
                    {showArchived ? 'Verberg inactieve leden' : `Toon inactieve leden (${archivedCount})`}
                  </button>
                )}
              </div>
              <div className="flex-1 min-h-0">
                {teamViewMode === 'week' ? (
                  <WeekGrid
                    week={week}
                    people={visibleTeam}
                    data={data}
                    canEditCol={canEditCol}
                    presets={presets}
                    onApply={applyToTargets}
                    onClear={clearTargets}
                    groupHeaders
                    showNameColumn
                    variant="compact"
                    personSubtitle={p => p.dept}
                    prefsKey={myIdentity ?? undefined}
                    forceExpandSections={!!teamSearch.trim()}
                    emailToName={emailToName}
                  />
                ) : (
                  <TeamMonthGrid
                    year={anchorYear}
                    month={anchorMonth}
                    people={visibleTeam}
                    data={data}
                    canEditCol={canEditCol}
                    presets={presets}
                    onApply={applyToTargets}
                    onClear={clearTargets}
                    prefsKey={myIdentity ?? undefined}
                    forceExpandSections={!!teamSearch.trim()}
                    emailToName={emailToName}
                  />
                )}
              </div>
            </div>

            {/* Mobile is its own list-based surface, not a shrunk desktop
                grid — real scheduling apps (7shifts, Deputy, When I Work)
                deliberately never put the full team grid on a phone; they
                page through days with a date strip and keep bulk editing
                on web/desktop. MobileTeamDayStepper owns its own date-strip
                navigation and a per-person week drill-down internally. */}
            <div className="lg:hidden h-full">
              <MobileTeamDayStepper
                week={week}
                people={teamPool}
                data={data}
                canEditCol={canEditCol}
                presets={presets}
                onApply={applyToTargets}
                onClear={clearTargets}
                onNeedAdjacentWeek={dir => setWeekAnchor(a => addWeeks(a, dir))}
                emailToName={emailToName}
              />
            </div>
          </>
        )}

        {verlofOoitOpen && (
          <div className={tab === 'verlof' ? 'h-full' : 'hidden'}>
            <VerlofOverzicht
              supabase={supabase}
              people={activeEveryEmployee}
              presets={presets}
              actief={tab === 'verlof'}
              wijzigingen={wijzigingen}
            />
          </div>
        )}

        {/* Verborgen in plaats van weg: zie statsOoitOpen hierboven. */}
        {canSeeStats && statsOoitOpen && (
          <div className={tab === 'stats' ? 'h-full' : 'hidden'}>
            <PlanningStats
              people={everyEmployee}
              archived={archived}
              presets={presets}
              nameFor={nameForContact}
            />
          </div>
        )}
      </div>

      {showNamePicker && (
        <NamePicker
          depts={pickableDepts}
          guess={nameGuess}
          onPick={confirmIdentity}
          onCancel={() => setShowNamePicker(false)}
          canCancel={!!myIdentity}
        />
      )}

      {showConfig && (
        <PlanningConfigModal
          departments={activeDepts}
          onSave={handleSaveConfig}
          archived={archived}
          onSaveArchived={handleSaveArchived}
          excluded={excluded}
          onSaveExcluded={handleSaveExcluded}
          teamContacts={teamContacts}
          onClose={() => { setShowConfig(false); loadPresets() }}
          isBeheer={isBeheer}
        />
      )}

      {toast && <Toast toast={toast} onClose={closeToast} />}
    </div>
  )
}
