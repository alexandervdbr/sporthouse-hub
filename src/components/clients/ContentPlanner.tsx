'use client'

import { useState, useEffect, Fragment } from 'react'
import { Plus, Trash2, Send, Copy, Check, Loader2, UserPlus, X, AlertCircle } from 'lucide-react'
import { AsanaEmailLine, useAsanaStatus } from './AsanaEmailLine'
import { mergePlannerPushed, plannerDone, plannerUnsent } from '@/lib/asana-push-state'
import { usePlannerRows } from './usePlannerRows'
import type { PlannerRow as Row } from '@/lib/planner-rows'

interface Member {
  id: string
  contact_name: string
  contact_email: string
  roles: ('pm' | 'designer')[]
}

interface TeamContact {
  id: string
  name: string
  role: string | null
  email: string | null
}

interface TaskResult {
  ok: boolean
  error?: string
}

interface RowResult {
  rowTitle: string
  pm: TaskResult
  designer: TaskResult
}

function fmtDateShort(d: string) {
  if (!d) return '??/??'
  const [, m, day] = d.split('-')
  return `${day}/${m}`
}

function getDayName(dateStr: string) {
  const days = ['ZONDAG', 'MAANDAG', 'DINSDAG', 'WOENSDAG', 'DONDERDAG', 'VRIJDAG', 'ZATERDAG']
  const d = new Date(dateStr)
  return `${days[d.getDay()]} ${fmtDateShort(dateStr)}`
}

function getWeekRange(rows: Row[]) {
  const dates = rows.filter(r => r.date).map(r => r.date).sort()
  if (!dates.length) return ''
  const first = new Date(dates[0])
  const day = first.getDay()
  const diffToMon = day === 0 ? -6 : 1 - day
  const mon = new Date(first)
  mon.setDate(first.getDate() + diffToMon)
  const sun = new Date(mon)
  sun.setDate(mon.getDate() + 6)
  const fmt = (d: Date) =>
    `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
  return `${fmt(mon)} – ${fmt(sun)}`
}

export default function ContentPlanner({
  clientId,
  clientName,
  isAdmin,
}: {
  clientId: string
  clientName: string
  isAdmin: boolean
}) {
  const [activeTab, setActiveTab] = useState<'planning' | 'whatsapp' | 'stats' | 'config'>('planning')
  const planner = usePlannerRows(clientId)
  const { rows, setDefaultDesigner } = planner
  const [members, setMembers] = useState<Member[]>([])
  // Welk adres elk lid in Asana heeft en of het gevonden wordt — alleen in de config-tab
  const asana = useAsanaStatus(members.map(m => m.contact_email), activeTab === 'config' && isAdmin)
  const [config, setConfig] = useState<{ asana_project_gid: string; asana_extra_project_gids: { gid: string; label: string }[]; active_pm_email: string | null } | null>(null)
  const [savingActivePm, setSavingActivePm] = useState(false)
  const [extraProjects, setExtraProjects] = useState<{ gid: string; label: string }[]>([])
  const [newProjectGid, setNewProjectGid] = useState('')
  const [newProjectLabel, setNewProjectLabel] = useState('')
  const [savingExtra, setSavingExtra] = useState(false)
  const [removingExtraIndex, setRemovingExtraIndex] = useState<number | null>(null)
  const [loadingData, setLoadingData] = useState(true)

  const [pushing, setPushing] = useState(false)
  const [pushResults, setPushResults] = useState<RowResult[] | null>(null)
  const [pushError, setPushError] = useState<string | null>(null)

  const [waCopied, setWaCopied] = useState(false)

  const [teamContacts, setTeamContacts] = useState<TeamContact[]>([])
  const [selectedEmail, setSelectedEmail] = useState('')
  const [selectedRole, setSelectedRole] = useState<'pm' | 'designer'>('designer')
  const [addingMember, setAddingMember] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [asanaGidInput, setAsanaGidInput] = useState('')
  const [savingGid, setSavingGid] = useState(false)
  const [configError, setConfigError] = useState('')
  const [savedGid, setSavedGid] = useState(false)
  const [asanaProjects, setAsanaProjects] = useState<{ gid: string; name: string }[]>([])
  const [loadingProjects, setLoadingProjects] = useState(false)
  const [newProjectSelectedGid, setNewProjectSelectedGid] = useState('')

  // Stats state
  const [statsPeriod, setStatsPeriod] = useState<'1m' | 'prev' | '3m' | '1y'>('3m')
  const [statsData, setStatsData] = useState<{
    totalPosts: number
    avgPerWeek: number
    topDesigner: string
    perWeek: { week: string; count: number }[]
    perDesigner: { name: string; count: number }[]
  } | null>(null)
  const [loadingStats, setLoadingStats] = useState(false)

  // Fetch members + config
  useEffect(() => {
    async function load() {
      setLoadingData(true)
      try {
        const [mRes, cRes] = await Promise.all([
          fetch(`/api/content-planner/members?clientId=${clientId}`),
          fetch(`/api/content-planner/config?clientId=${clientId}`),
        ])
        if (mRes.ok) {
          const loaded: Member[] = await mRes.json()
          setMembers(loaded)
          // De eerste rijen bestaan al voor het team geladen is. Geef lege rijen
          // alsnog de standaarddesigner, net als elke rij die je toevoegt.
          const first = loaded.find(m => m.roles.includes('designer'))?.contact_name
          if (first) setDefaultDesigner(first)
        }
        if (cRes.ok) {
          const cfg = await cRes.json()
          setConfig(cfg)
          setAsanaGidInput(cfg?.asana_project_gid ?? '')
          setExtraProjects(cfg?.asana_extra_project_gids ?? [])
        }
      } finally {
        setLoadingData(false)
      }
    }
    load()
  }, [clientId, setDefaultDesigner])

  // Fetch team contacts for config tab
  useEffect(() => {
    if (!isAdmin) return
    fetch('/api/team/members')
      .then(r => r.json())
      .then(setTeamContacts)
      .catch(() => {})
  }, [isAdmin])

  // Fetch stats when stats tab opens or period changes
  useEffect(() => {
    if (activeTab !== 'stats') return
    setLoadingStats(true)
    fetch(`/api/content-planner/stats?clientId=${clientId}&period=${statsPeriod}`)
      .then(r => r.json())
      .then(setStatsData)
      .catch(() => {})
      .finally(() => setLoadingStats(false))
  }, [activeTab, statsPeriod, clientId])

  // Fetch Asana projects when config tab opens
  useEffect(() => {
    if (activeTab !== 'config' || !isAdmin || asanaProjects.length > 0) return
    setLoadingProjects(true)
    fetch('/api/content-planner/asana-projects')
      .then(r => r.json())
      .then(data => { if (Array.isArray(data)) setAsanaProjects(data) })
      .catch(() => {})
      .finally(() => setLoadingProjects(false))
  }, [activeTab, isAdmin, asanaProjects.length])

  // Derived
  const designers = members.filter(m => m.roles.includes('designer'))
  const sortedRows = [...rows].sort((a, b) => {
    if (!a.date && !b.date) return 0
    if (!a.date) return 1
    if (!b.date) return -1
    return a.date.localeCompare(b.date)
  })
  const filledRows = rows.filter(r => r.title.trim())
  const pushableRows = rows.filter(r => r.title.trim() && r.date && !plannerDone(r.pushed))
  // Zonder designer mislukt de creatietaak altijd, dus dat moet vóór de push.
  const withoutDesigner = pushableRows.filter(r => !designers.some(d => d.contact_name === r.designer))
  const pushedCount = rows.filter(r => plannerDone(r.pushed)).length
  const memberEmails = new Set(members.map(m => m.contact_email))
  const availableContacts = teamContacts.filter(c => c.email && !memberEmails.has(c.email))
  const canPush =
    !!config?.asana_project_gid &&
    members.some(m => m.roles.includes('pm')) &&
    pushableRows.length > 0 &&
    withoutDesigner.length === 0

  function deleteRow(id: string) {
    planner.remove([id])
  }

  function clearPlanning() {
    if (!confirm('De hele planning wissen? Ze verdwijnt ook bij je collega\'s.')) return
    planner.remove(rows.map(r => r.id))
    setPushResults(null)
    setPushError(null)
  }

  // WhatsApp
  function buildWAText() {
    const filled = sortedRows.filter(r => r.date && r.title.trim())
    if (!filled.length) return ''
    const week = getWeekRange(filled)
    let txt = `📅 PLANNING ${clientName} — week van ${week}\n`
    const grouped: Record<string, string[]> = {}
    filled.forEach(r => {
      if (!grouped[r.date]) grouped[r.date] = []
      grouped[r.date].push(r.title.trim())
    })
    Object.keys(grouped).sort().forEach(date => {
      txt += `\n${getDayName(date)}\n`
      grouped[date].forEach(title => { txt += `${title}\n` })
    })
    txt += `\n✅ Totaal: ${filled.length} posts`
    return txt
  }

  async function copyWA() {
    const txt = buildWAText()
    if (!txt) return
    await navigator.clipboard.writeText(txt)
    setWaCopied(true)
    setTimeout(() => setWaCopied(false), 2000)
  }

  // Asana push
  async function handlePush() {
    if (!canPush) return
    setPushing(true)
    setPushResults(null)
    setPushError(null)
    try {
      // Eerst bewaren: zo weten we ook wat een collega intussen al verstuurde.
      if (!(await planner.flush())) {
        setPushError('Je planning kon niet bewaard worden, dus er is niets verstuurd. Probeer het opnieuw.')
        return
      }
      await planner.refresh()
      const sent = planner.latest().filter(r => r.title.trim() && r.date && !plannerDone(r.pushed))
      if (sent.length === 0) {
        setPushError('Alles staat al in Asana.')
        return
      }
      const res = await fetch('/api/content-planner/asana-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          rows: sent.map(r => ({
            id: r.id,
            date: r.date,
            title: r.title,
            designer: r.designer,
            notes: r.notes,
            pushed: r.pushed,
          })),
        }),
      })
      const data = await res.json()
      if (!res.ok || data.error) {
        setPushError(data.error ?? 'Er is iets misgelopen.')
      } else {
        const results = data.results as RowResult[]
        const byId = new Map(sent.map((r, i) => [r.id, results[i]]))
        planner.markPushed(r => {
          const result = byId.get(r.id)
          return result ? { ...r, pushed: mergePlannerPushed(r.pushed, result) } : r
        })
        setPushResults(results)
      }
    } catch {
      setPushError('Verbindingsfout. Kijk in Asana na of er al taken zijn aangemaakt voor je opnieuw pusht.')
    } finally {
      setPushing(false)
    }
  }

  // Wist alleen wat volledig in Asana staat; mislukte en nieuwe posts blijven.
  function handleReset() {
    if (!confirm('De posts die in Asana staan uit de planning wissen, ook bij je collega\'s? Wat nog niet verstuurd is, blijft staan.')) return
    const keep = new Set(plannerUnsent(rows).map(r => r.id))
    planner.remove(rows.filter(r => !keep.has(r.id)).map(r => r.id))
    setPushResults(null)
    setPushError(null)
  }

  // Elke wijziging in Config loopt hierlangs: alleen bij een geslaagd antwoord
  // past het scherm zich aan.
  async function sendConfigChange(url: string, method: string, body?: unknown): Promise<Response | null> {
    setConfigError('')
    try {
      const res = await fetch(url, {
        method,
        ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      })
      if (res.ok) return res
    } catch { /* zelfde melding als een geweigerd verzoek */ }
    setConfigError('Bewaren mislukt. Er is niets gewijzigd.')
    return null
  }

  // Config: members
  async function handleAddMember() {
    if (!selectedEmail) return
    const contact = teamContacts.find(c => c.email === selectedEmail)
    if (!contact?.email) return
    setAddingMember(true)
    try {
      const res = await sendConfigChange('/api/content-planner/members', 'POST', {
        clientId,
        contact_name: contact.name,
        contact_email: contact.email,
        roles: [selectedRole],
      })
      if (res) {
        const newMember = await res.json()
        setMembers(prev => [...prev, newMember])
        setSelectedEmail('')
      }
    } finally {
      setAddingMember(false)
    }
  }

  async function handleRemoveMember(id: string) {
    setRemovingId(id)
    try {
      if (!(await sendConfigChange(`/api/content-planner/members?id=${id}`, 'DELETE'))) return
      setMembers(prev => prev.filter(m => m.id !== id))
    } finally {
      setRemovingId(null)
    }
  }

  // Toggle a single role on/off for an existing member — this is what lets
  // someone be both PM and Designer, instead of only ever one or the other.
  // Refuses to remove someone's last remaining role rather than leaving
  // them with none.
  async function handleToggleRole(member: Member, role: 'pm' | 'designer') {
    const hasRole = member.roles.includes(role)
    if (hasRole && member.roles.length === 1) return
    const newRoles = hasRole ? member.roles.filter(r => r !== role) : [...member.roles, role]

    setTogglingId(member.id)
    try {
      const res = await sendConfigChange('/api/content-planner/members', 'PATCH', { id: member.id, roles: newRoles })
      if (res) {
        const updated = await res.json()
        setMembers(prev => prev.map(m => m.id === member.id ? updated : m))
      }
    } finally {
      setTogglingId(null)
    }
  }

  // Config: actieve PM instellen
  async function handleActivePm(email: string) {
    setSavingActivePm(true)
    try {
      const newEmail = config?.active_pm_email === email ? null : email
      const res = await sendConfigChange('/api/content-planner/config', 'PUT', {
        clientId,
        asana_project_gid: config?.asana_project_gid ?? asanaGidInput.trim(),
        asana_extra_project_gids: extraProjects,
        active_pm_email: newEmail,
      })
      if (!res) return
      setConfig(prev => prev ? { ...prev, active_pm_email: newEmail } : prev)
    } finally {
      setSavingActivePm(false)
    }
  }

  // Config: Asana GID
  async function handleSaveGid() {
    setSavingGid(true)
    try {
      const res = await sendConfigChange('/api/content-planner/config', 'PUT', {
        clientId,
        asana_project_gid: asanaGidInput.trim(),
        asana_extra_project_gids: extraProjects,
        active_pm_email: config?.active_pm_email ?? null,
      })
      if (!res) return
      setConfig(prev => prev ? { ...prev, asana_project_gid: asanaGidInput.trim(), asana_extra_project_gids: extraProjects } : prev)
      setSavedGid(true)
      setTimeout(() => setSavedGid(false), 2200)
    } finally {
      setSavingGid(false)
    }
  }

  async function saveExtraProjects(updated: { gid: string; label: string }[]): Promise<boolean> {
    const res = await sendConfigChange('/api/content-planner/config', 'PUT', {
      clientId,
      asana_project_gid: config?.asana_project_gid ?? asanaGidInput.trim(),
      asana_extra_project_gids: updated,
      active_pm_email: config?.active_pm_email ?? null,
    })
    return res !== null
  }

  async function handleAddExtraProject() {
    const gid = newProjectSelectedGid || newProjectGid.trim()
    if (!gid) return
    const matchedProject = asanaProjects.find(p => p.gid === gid)
    const entry = {
      gid,
      label: newProjectLabel.trim() || matchedProject?.name || '',
    }
    const updated = [...extraProjects, entry]
    setSavingExtra(true)
    try {
      if (!(await saveExtraProjects(updated))) return
      setExtraProjects(updated)
      setNewProjectGid('')
      setNewProjectLabel('')
      setNewProjectSelectedGid('')
    } finally {
      setSavingExtra(false)
    }
  }

  async function handleRemoveExtraProject(index: number) {
    setRemovingExtraIndex(index)
    try {
      const updated = extraProjects.filter((_, i) => i !== index)
      if (!(await saveExtraProjects(updated))) return
      setExtraProjects(updated)
    } finally {
      setRemovingExtraIndex(null)
    }
  }

  if (loadingData) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={20} className="animate-spin text-zinc-600" />
      </div>
    )
  }

  const tabs: { key: 'planning' | 'whatsapp' | 'stats' | 'config'; label: string }[] = [
    { key: 'planning', label: 'Planning' },
    { key: 'whatsapp', label: 'WhatsApp' },
    { key: 'stats', label: 'Stats' },
    ...(isAdmin ? [{ key: 'config' as const, label: 'Config' }] : []),
  ]

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-4 sm:p-8 max-w-4xl mx-auto">

        {/* The page header above already carries the title, so only the
            live count belongs here. */}
        <p className="text-sm text-zinc-500 mb-4">
          {filledRows.length} {filledRows.length === 1 ? 'post' : 'posts'} ingevuld
        </p>

        {/* Tabs */}
        <div className="flex gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-xl w-full sm:w-fit overflow-x-auto mb-6">
          {tabs.map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all flex-shrink-0 whitespace-nowrap ${
                activeTab === tab.key
                  ? 'bg-white text-zinc-900'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* ── Planning ── */}
        {activeTab === 'planning' && (
          <>
            {planner.status === 'loading' ? (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-500">
                <Loader2 size={14} className="animate-spin" /> Planning laden…
              </div>
            ) : planner.status === 'failed' ? (
              <p className="py-16 text-center text-sm text-red-400">
                De planning kon niet geladen worden.{' '}
                <button onClick={planner.reload} className="underline hover:text-red-300">Opnieuw proberen</button>
              </p>
            ) : pushResults ? (
              <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6">
                <h3 className="text-sm font-semibold text-white mb-4">
                  {pushResults.every(r => r.pm.ok && r.designer.ok)
                    ? '✅ Taken aangemaakt in Asana'
                    : '⚠️ Resultaat — sommige taken zijn niet aangemaakt'}
                </h3>
                <div className="space-y-2 mb-6">
                  {pushResults.map((r, i) => (
                    <div key={i} className="flex items-start gap-3 text-sm">
                      <div
                        className={`w-2 h-2 rounded-full flex-shrink-0 mt-1.5 ${
                          r.pm.ok && r.designer.ok ? 'bg-green-500' : 'bg-red-500'
                        }`}
                      />
                      <span className="text-zinc-300 flex-1">{r.rowTitle}</span>
                      {(!r.pm.ok || !r.designer.ok) && (
                        <span className="text-red-400 text-xs">
                          {[r.pm.error, r.designer.error].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={handleReset}
                    className="px-4 py-2 bg-white text-zinc-900 rounded-lg text-sm font-medium hover:bg-zinc-100 transition-colors"
                  >
                    Verstuurde posts wissen
                  </button>
                  <button
                    onClick={() => { setPushResults(null); setPushError(null) }}
                    className="px-4 py-2 rounded-lg text-sm font-medium text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                  >
                    Behouden
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Config warnings (admin only) */}
                {isAdmin && (!config?.asana_project_gid || !members.some(m => m.roles.includes('pm'))) && (
                  <div className="flex items-start gap-2 px-4 py-3 mb-4 bg-amber-500/10 border border-amber-500/20 rounded-lg text-sm text-amber-400">
                    <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
                    <span>
                      {!config?.asana_project_gid && !members.some(m => m.roles.includes('pm'))
                        ? 'Stel eerst een PM en een Asana Project GID in via het Config-tabblad.'
                        : !config?.asana_project_gid
                        ? 'Stel het Asana Project GID in via het Config-tabblad.'
                        : 'Voeg een PM toe via het Config-tabblad.'}
                    </span>
                  </div>
                )}

                {!loadingData && withoutDesigner.length > 0 && (
                  <div className="flex items-start gap-2 px-4 py-3 mb-4 bg-amber-500/10 border border-amber-500/20 rounded-lg text-sm text-amber-400">
                    <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
                    <span>
                      {designers.length === 0
                        ? 'Voeg een designer toe via het Config-tabblad voor je naar Asana pusht.'
                        : `Kies nog een designer voor: ${withoutDesigner.map(r => r.title.trim()).join(', ')}.`}
                    </span>
                  </div>
                )}

                {planner.saveError && (
                  <div className="flex items-start gap-2 px-4 py-3 mb-4 bg-red-500/10 border border-red-500/20 rounded-lg text-sm text-red-400">
                    <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
                    <span>
                      Je laatste wijzigingen zijn niet bewaard.{' '}
                      <button onClick={() => planner.flush()} className="underline hover:text-red-300">Opnieuw proberen</button>
                    </span>
                  </div>
                )}

                {pushError && (
                  <div className="flex items-start gap-2 px-4 py-3 mb-4 bg-red-500/10 border border-red-500/20 rounded-lg text-sm text-red-400">
                    <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
                    <span>{pushError}</span>
                  </div>
                )}

                {/* ── Mobile: one card per post ──
                    This is a data-entry grid, so scrolling it sideways means
                    losing sight of the field you're filling in. Below sm each
                    row becomes a labelled card instead. */}
                <div className="sm:hidden space-y-2.5 mb-4">
                  {sortedRows.map((row, i) => (
                    <div key={row.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-zinc-500">Post {i + 1}</span>
                        <button
                          onClick={() => deleteRow(row.id)}
                          aria-label={`Post ${i + 1} verwijderen`}
                          className="w-8 h-8 -mr-1 rounded flex items-center justify-center text-zinc-600 hover:text-red-400 transition-colors"
                        >
                          <X size={14} />
                        </button>
                      </div>

                      <div>
                        <label className="block text-[10px] uppercase tracking-wide text-zinc-600 mb-1">Datum</label>
                        <input
                          type="date"
                          value={row.date}
                          onChange={e => planner.update(row.id, 'date', e.target.value)}
                          className="w-full bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-zinc-200 text-sm px-2.5 py-2 outline-none focus:border-zinc-600 [color-scheme:dark]"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] uppercase tracking-wide text-zinc-600 mb-1">Titel / insteek</label>
                        <input
                          type="text"
                          value={row.title}
                          onChange={e => planner.update(row.id, 'title', e.target.value)}
                          placeholder="Schrijf de titel / insteek…"
                          className="w-full bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-zinc-200 text-sm px-2.5 py-2 outline-none focus:border-zinc-600 placeholder:text-zinc-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] uppercase tracking-wide text-zinc-600 mb-1">Designer</label>
                        <select
                          value={row.designer}
                          onChange={e => planner.update(row.id, 'designer', e.target.value)}
                          className="w-full bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-zinc-200 text-sm px-2.5 py-2 outline-none focus:border-zinc-600"
                        >
                          <option value="">—</option>
                          {designers.map(d => (
                            <option key={d.id} value={d.contact_name}>{d.contact_name}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] uppercase tracking-wide text-zinc-600 mb-1">Notities</label>
                        <textarea
                          value={row.notes}
                          onChange={e => planner.update(row.id, 'notes', e.target.value)}
                          placeholder="Extra info, links, opmerkingen…"
                          rows={2}
                          className="w-full bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-sm text-zinc-300 placeholder:text-zinc-600 px-2.5 py-2 outline-none focus:border-zinc-600 resize-none"
                        />
                      </div>
                    </div>
                  ))}

                  <div className="flex flex-wrap gap-4 px-1">
                    <button onClick={() => planner.add(1)} className="flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-300 transition-colors">
                      <Plus size={14} /> Rij toevoegen
                    </button>
                    <button onClick={() => planner.add(5)} className="flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-300 transition-colors">
                      <Plus size={14} /> 5 rijen
                    </button>
                  </div>
                </div>

                {/* Table — sm and up */}
                <div className="hidden sm:block bg-zinc-900 border border-zinc-800 rounded-xl mb-4 scroll-x">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-zinc-800">
                        <th className="w-8 px-3 py-2.5 text-left text-xs font-medium text-zinc-600 uppercase tracking-wide">#</th>
                        <th className="px-3 py-2.5 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide" style={{ minWidth: 130 }}>Datum</th>
                        <th className="px-3 py-2.5 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Titel / insteek</th>
                        <th className="px-3 py-2.5 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide" style={{ minWidth: 120 }}>Designer</th>
                        <th className="px-3 py-2.5 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Notities</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedRows.map((row, i) => (
                        <Fragment key={row.id}>
                          <tr className="group border-b border-zinc-800/40 hover:bg-zinc-800/20 transition-colors">
                            <td className="px-3 py-1 text-xs text-zinc-600 text-center">{i + 1}</td>
                            <td className="px-1">
                              <input
                                type="date"
                                value={row.date}
                                onChange={e => planner.update(row.id, 'date', e.target.value)}
                                className="w-full bg-transparent text-zinc-200 text-sm px-2 py-2 outline-none focus:bg-zinc-800/50 rounded transition-colors [color-scheme:dark]"
                              />
                            </td>
                            <td className="px-1">
                              <input
                                type="text"
                                value={row.title}
                                onChange={e => planner.update(row.id, 'title', e.target.value)}
                                placeholder="Schrijf de titel / insteek…"
                                className="w-full bg-transparent text-zinc-200 text-sm px-2 py-2 outline-none focus:bg-zinc-800/50 rounded transition-colors placeholder:text-zinc-500"
                              />
                            </td>
                            <td className="px-1">
                              <select
                                value={row.designer}
                                onChange={e => planner.update(row.id, 'designer', e.target.value)}
                                className="w-full bg-transparent text-zinc-200 text-sm px-2 py-2 outline-none focus:bg-zinc-800/50 rounded transition-colors appearance-none cursor-pointer"
                              >
                                <option value="">—</option>
                                {designers.map(d => (
                                  <option key={d.id} value={d.contact_name}>
                                    {d.contact_name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-1 text-center">
                              <button
                                onClick={() => planner.toggleNotes(row.id)}
                                title="Notities"
                                className={`w-6 h-6 rounded flex items-center justify-center text-xs transition-colors mx-auto ${
                                  row.notes
                                    ? 'text-blue-400'
                                    : row.notesOpen
                                    ? 'bg-zinc-700 text-zinc-300'
                                    : 'text-zinc-600 hover:text-zinc-400'
                                }`}
                              >
                                {row.notesOpen ? '▾' : '+'}
                              </button>
                            </td>
                            <td className="px-1 text-center">
                              <button
                                onClick={() => deleteRow(row.id)}
                                className="w-6 h-6 rounded flex items-center justify-center text-zinc-700 hover:text-red-400 hover:bg-red-400/10 transition-colors opacity-0 group-hover:opacity-100 mx-auto"
                              >
                                <X size={13} />
                              </button>
                            </td>
                          </tr>
                          {row.notesOpen && (
                            <tr className="border-b border-zinc-800/40">
                              <td colSpan={6} className="px-4 pb-3 pt-1">
                                <textarea
                                  value={row.notes}
                                  onChange={e => planner.update(row.id, 'notes', e.target.value)}
                                  placeholder="Extra info, links, opmerkingen…"
                                  rows={2}
                                  className="w-full bg-zinc-800/50 border border-zinc-700/50 rounded-lg text-sm text-zinc-300 placeholder:text-zinc-600 px-3 py-2 outline-none focus:border-zinc-600 resize-none transition-colors"
                                />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                  <div className="px-4 py-2.5 border-t border-zinc-800 flex gap-4">
                    <button
                      onClick={() => planner.add(1)}
                      className="flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-300 transition-colors"
                    >
                      <Plus size={14} /> Rij toevoegen
                    </button>
                    <button
                      onClick={() => planner.add(5)}
                      className="flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-300 transition-colors"
                    >
                      <Plus size={14} /> 5 rijen
                    </button>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={handlePush}
                    disabled={!canPush || pushing}
                    className="flex items-center gap-2 px-4 py-2 bg-white text-zinc-900 rounded-lg text-sm font-semibold hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    {pushing ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    {pushing ? 'Bezig…' : 'Push naar Asana'}
                  </button>
                  <button
                    onClick={clearPlanning}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-red-400 hover:bg-red-400/10 transition-colors"
                  >
                    <Trash2 size={14} /> Planning wissen
                  </button>
                  {pushedCount > 0 && (
                    <span className="text-xs text-zinc-500">
                      {pushedCount} {pushedCount === 1 ? 'post staat' : 'posts staan'} al in Asana en {pushedCount === 1 ? 'wordt' : 'worden'} overgeslagen
                    </span>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {/* ── WhatsApp ── */}
        {activeTab === 'whatsapp' && (
          <div>
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 mb-4 font-mono text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap min-h-36">
              {buildWAText() || (
                <span className="text-zinc-600">Vul eerst posts in op de Planning tab.</span>
              )}
            </div>
            <button
              onClick={copyWA}
              disabled={!buildWAText()}
              className="flex items-center gap-2 px-4 py-2 bg-white text-zinc-900 rounded-lg text-sm font-semibold hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {waCopied ? <Check size={14} /> : <Copy size={14} />}
              {waCopied ? 'Gekopieerd!' : 'Kopieer tekst'}
            </button>
          </div>
        )}

        {/* ── Stats ── */}
        {activeTab === 'stats' && (
          <div>
            {/* Periode selector */}
            <div className="flex gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-xl w-full sm:w-fit overflow-x-auto mb-6">
              {([
                { key: '1m', label: 'Deze maand' },
                { key: 'prev', label: 'Vorige maand' },
                { key: '3m', label: 'Laatste 3 maanden' },
                { key: '1y', label: 'Dit jaar' },
              ] as const).map(p => (
                <button
                  key={p.key}
                  onClick={() => setStatsPeriod(p.key)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
                    statsPeriod === p.key
                      ? 'bg-white text-zinc-900'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {loadingStats ? (
              <div className="flex items-center justify-center h-40">
                <Loader2 size={18} className="animate-spin text-zinc-600" />
              </div>
            ) : !statsData || statsData.totalPosts === 0 ? (
              <div className="bg-zinc-900 border border-zinc-800 rounded-xl px-6 py-10 text-center">
                <p className="text-sm text-zinc-500">Nog geen pushes gelogd voor deze periode.</p>
                <p className="text-xs text-zinc-600 mt-1">Stats worden bijgehouden vanaf de eerste succesvolle Asana push.</p>
              </div>
            ) : (
              <div className="space-y-6">

                {/* Kerncijfers */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {[
                    { label: 'Posts totaal', value: String(statsData.totalPosts) },
                    { label: 'Gemiddeld / week', value: String(statsData.avgPerWeek) },
                    { label: 'Meest actieve designer', value: statsData.topDesigner },
                  ].map(stat => (
                    <div key={stat.label} className="bg-zinc-900 border border-zinc-800 rounded-xl px-5 py-4">
                      <p className="text-xs text-zinc-500 mb-1">{stat.label}</p>
                      <p className="text-lg font-semibold text-white truncate">{stat.value}</p>
                    </div>
                  ))}
                </div>

                {/* Posts per week */}
                {statsData.perWeek.length > 0 && (
                  <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
                    <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-4">Posts per week</h3>
                    <div className="space-y-2">
                      {(() => {
                        const max = Math.max(...statsData.perWeek.map(w => w.count), 1)
                        return statsData.perWeek.map(({ week, count }) => (
                          <div key={week} className="flex items-center gap-3">
                            <span className="text-xs text-zinc-500 w-16 flex-shrink-0 font-mono">{week}</span>
                            <div className="flex-1 bg-zinc-800 rounded-full h-2 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-white transition-all"
                                style={{ width: `${(count / max) * 100}%` }}
                              />
                            </div>
                            <span className="text-xs text-zinc-300 w-6 text-right flex-shrink-0">{count}</span>
                          </div>
                        ))
                      })()}
                    </div>
                  </div>
                )}

                {/* Verdeling per designer */}
                {statsData.perDesigner.length > 0 && (
                  <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
                    <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-4">Verdeling per designer</h3>
                    <div className="space-y-3">
                      {(() => {
                        const total = statsData.perDesigner.reduce((s, d) => s + d.count, 0)
                        return statsData.perDesigner.map(({ name, count }) => (
                          <div key={name} className="flex items-center gap-3">
                            <div className="w-6 h-6 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-[10px] font-semibold text-zinc-300 flex-shrink-0">
                              {name.split(' ').map((w: string) => w[0]).join('').toUpperCase().slice(0, 2)}
                            </div>
                            <span className="text-sm text-zinc-300 flex-1 min-w-0 truncate">{name}</span>
                            <div className="w-24 bg-zinc-800 rounded-full h-1.5 overflow-hidden flex-shrink-0">
                              <div
                                className="h-full rounded-full bg-white"
                                style={{ width: `${(count / total) * 100}%` }}
                              />
                            </div>
                            <span className="text-xs text-zinc-400 w-16 text-right flex-shrink-0">
                              {count} ({Math.round((count / total) * 100)}%)
                            </span>
                          </div>
                        ))
                      })()}
                    </div>
                  </div>
                )}

              </div>
            )}
          </div>
        )}

        {/* ── Config (admin only) ── */}
        {activeTab === 'config' && isAdmin && (
          <div className="space-y-8">
            {configError && <p className="text-sm text-red-400">{configError}</p>}

            {/* Team members */}
            <div>
              <h3 className="text-sm font-semibold text-zinc-300 mb-1">Teamleden voor dit project</h3>
              <p className="text-xs text-zinc-500 mb-3">
                Enkel deze personen verschijnen als keuze in de dropdown en worden gekoppeld aan Asana-taken.
              </p>
              <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden mb-3">
                {members.length === 0 ? (
                  <p className="px-4 py-4 text-sm text-zinc-600">Nog geen teamleden toegevoegd.</p>
                ) : (
                  <div className="divide-y divide-zinc-800">
                    {members.map(m => (
                      <div key={m.id} className="flex items-center justify-between gap-2 px-3 sm:px-4 py-3">
                        {/* min-w-0 + truncate: without it the full address
                            ("naam@sporthousegroup.com") sets the row's width and
                            drags the whole page sideways on a phone. */}
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-7 h-7 flex-shrink-0 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-xs font-semibold text-zinc-300">
                            {m.contact_name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm text-zinc-200 truncate">{m.contact_name}</p>
                            <p className="text-xs text-zinc-500 truncate">{m.contact_email}</p>
                            <AsanaEmailLine email={m.contact_email} status={asana.status[m.contact_email]} onSaved={asana.reload} />
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {m.roles.includes('pm') && (
                            config?.active_pm_email === m.contact_email ? (
                              <button
                                onClick={() => handleActivePm(m.contact_email)}
                                disabled={savingActivePm}
                                className="text-xs px-2 py-0.5 rounded-full bg-green-500/15 text-green-400 border border-green-500/20 hover:bg-red-500/15 hover:text-red-400 hover:border-red-500/20 transition-colors"
                              >
                                {savingActivePm ? <Loader2 size={10} className="animate-spin inline" /> : 'Actief'}
                              </button>
                            ) : (
                              <button
                                onClick={() => handleActivePm(m.contact_email)}
                                disabled={savingActivePm}
                                className="text-xs px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-500 border border-zinc-700 hover:bg-blue-500/15 hover:text-blue-400 hover:border-blue-500/20 transition-colors"
                              >
                                {savingActivePm ? <Loader2 size={10} className="animate-spin inline" /> : 'Activeer'}
                              </button>
                            )
                          )}
                          {/* Both toggleable independently, so someone can
                              hold PM and Designer at once. Turning off a
                              member's last remaining role would leave them
                              with none, so the handler refuses that. */}
                          <button
                            onClick={() => handleToggleRole(m, 'pm')}
                            disabled={togglingId === m.id}
                            title={m.roles.includes('pm') ? 'PM-rol verwijderen' : 'PM-rol toevoegen'}
                            className={`text-xs px-2 py-0.5 rounded-full border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                              m.roles.includes('pm')
                                ? 'bg-blue-500/15 text-blue-400 border-blue-500/20 hover:bg-blue-500/25'
                                : 'bg-zinc-900 text-zinc-600 border-zinc-800 hover:text-zinc-400 hover:border-zinc-700'
                            }`}
                          >
                            PM
                          </button>
                          <button
                            onClick={() => handleToggleRole(m, 'designer')}
                            disabled={togglingId === m.id}
                            title={m.roles.includes('designer') ? 'Designer-rol verwijderen' : 'Designer-rol toevoegen'}
                            className={`text-xs px-2 py-0.5 rounded-full border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                              m.roles.includes('designer')
                                ? 'bg-zinc-800 text-zinc-300 border-zinc-700 hover:bg-zinc-700'
                                : 'bg-zinc-900 text-zinc-600 border-zinc-800 hover:text-zinc-400 hover:border-zinc-700'
                            }`}
                          >
                            Designer
                          </button>
                          <button
                            onClick={() => handleRemoveMember(m.id)}
                            disabled={removingId === m.id}
                            className="text-zinc-600 hover:text-red-400 transition-colors"
                          >
                            {removingId === m.id ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <X size={13} />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add member */}
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={selectedEmail}
                  onChange={e => setSelectedEmail(e.target.value)}
                  className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 text-zinc-200 text-sm px-3 py-2 rounded-lg outline-none focus:border-zinc-500 appearance-none"
                >
                  <option value="">Kies een teamlid…</option>
                  {availableContacts.map(c => (
                    <option key={c.id} value={c.email ?? ''}>
                      {c.name}{c.role ? ` — ${c.role}` : ''}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedRole}
                  onChange={e => setSelectedRole(e.target.value as 'pm' | 'designer')}
                  className="bg-zinc-900 border border-zinc-700 text-zinc-200 text-sm px-3 py-2 rounded-lg outline-none focus:border-zinc-500 appearance-none"
                >
                  <option value="designer">Designer</option>
                  <option value="pm">PM</option>
                </select>
                <button
                  onClick={handleAddMember}
                  disabled={!selectedEmail || addingMember}
                  className="flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 rounded-lg text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {addingMember ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <UserPlus size={13} />
                  )}
                  Toevoegen
                </button>
              </div>
            </div>

            {/* Asana Hoofdproject */}
            <div>
              <h3 className="text-sm font-semibold text-zinc-300 mb-1">Asana Hoofdproject</h3>
              <p className="text-xs text-zinc-500 mb-3">
                Alle taken worden altijd aan dit project toegevoegd.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {loadingProjects ? (
                  <div className="flex-1 min-w-0 flex items-center gap-2 px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg text-sm text-zinc-500">
                    <Loader2 size={13} className="animate-spin" /> Projecten ophalen…
                  </div>
                ) : asanaProjects.length > 0 ? (
                  <select
                    value={asanaGidInput}
                    onChange={e => setAsanaGidInput(e.target.value)}
                    className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 text-zinc-200 text-sm px-3 py-2 rounded-lg outline-none focus:border-zinc-500 appearance-none"
                  >
                    <option value="">Kies een project…</option>
                    {asanaProjects.map(p => (
                      <option key={p.gid} value={p.gid}>{p.name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={asanaGidInput}
                    onChange={e => setAsanaGidInput(e.target.value)}
                    placeholder="bv. 1234567890123456"
                    className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 text-zinc-200 text-sm px-3 py-2 rounded-lg outline-none focus:border-zinc-500 placeholder:text-zinc-600"
                  />
                )}
                <button
                  onClick={handleSaveGid}
                  disabled={savingGid || !asanaGidInput.trim()}
                  className="flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 rounded-lg text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors min-w-[88px] flex-shrink-0 justify-center"
                >
                  {savingGid ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : savedGid ? (
                    <Check size={13} />
                  ) : null}
                  {savedGid ? 'Opgeslagen' : 'Opslaan'}
                </button>
              </div>
            </div>

            {/* Extra Asana projecten */}
            <div>
              <h3 className="text-sm font-semibold text-zinc-300 mb-1">Extra Asana-projecten</h3>
              <p className="text-xs text-zinc-500 mb-3">
                Taken worden toegevoegd aan het hoofdproject én aan elk extra project hieronder.
              </p>

              {extraProjects.length > 0 && (
                <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden mb-3">
                  <div className="divide-y divide-zinc-800">
                    {extraProjects.map((p, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 px-3 sm:px-4 py-3">
                        <div className="min-w-0 flex-1">
                          {p.label && <p className="text-sm text-zinc-200 truncate">{p.label}</p>}
                          <p className={`font-mono text-xs truncate ${p.label ? 'text-zinc-500' : 'text-zinc-300'}`}>{p.gid}</p>
                        </div>
                        <button
                          onClick={() => handleRemoveExtraProject(i)}
                          disabled={removingExtraIndex === i}
                          aria-label="Project verwijderen"
                          className="w-8 h-8 flex-shrink-0 flex items-center justify-center text-zinc-600 hover:text-red-400 transition-colors"
                        >
                          {removingExtraIndex === i ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <X size={13} />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                {asanaProjects.length > 0 ? (
                  <select
                    value={newProjectSelectedGid}
                    onChange={e => setNewProjectSelectedGid(e.target.value)}
                    className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 text-zinc-200 text-sm px-3 py-2 rounded-lg outline-none focus:border-zinc-500 appearance-none"
                  >
                    <option value="">Kies een project…</option>
                    {asanaProjects
                      .filter(p => p.gid !== asanaGidInput && !extraProjects.some(e => e.gid === p.gid))
                      .map(p => (
                        <option key={p.gid} value={p.gid}>{p.name}</option>
                      ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={newProjectGid}
                    onChange={e => setNewProjectGid(e.target.value)}
                    placeholder="Project GID"
                    className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 text-zinc-200 text-sm px-3 py-2 rounded-lg outline-none focus:border-zinc-500 placeholder:text-zinc-600"
                  />
                )}
                <button
                  onClick={handleAddExtraProject}
                  disabled={(!newProjectSelectedGid && !newProjectGid.trim()) || savingExtra}
                  className="flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 rounded-lg text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {savingExtra ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  Toevoegen
                </button>
              </div>
            </div>

          </div>
        )}
      </div>
    </div>
  )
}
