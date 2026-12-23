'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { plannerPushedAfterEdit } from '@/lib/asana-push-state'
import { isEmptyRow, mergeRows, rowsToImport, type PlannerEdits, type PlannerField, type PlannerRow, type SharedRow } from '@/lib/planner-rows'

const SAVE_DELAY = 800
const REFRESH_AFTER = 15_000
const START_ROWS = 6

export function emptyRow(designer = ''): PlannerRow {
  return { id: crypto.randomUUID(), date: '', title: '', designer, notes: '', notesOpen: false }
}

function localDate() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * De planning van een klant, gedeeld met collega's.
 *
 * Bewaart kort na het typen en haalt de laatste stand op bij het openen, bij
 * elke bewaring en als je terugkomt naar het tabblad. Bewust geen timer.
 */
export function usePlannerRows(clientId: string) {
  const storageKey = `cp_rows_${clientId}`
  const [rows, setRows] = useState<PlannerRow[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [saveError, setSaveError] = useState(false)

  // De laatste stand, ook voor wat tussen twee renders gebeurt.
  const now = useRef({
    rows: [] as PlannerRow[],
    designer: '',
    shared: false,
    ready: false,
    known: new Set<string>(),
    edits: {} as PlannerEdits,
    deleted: new Set<string>(),
    seq: 0,
    fetchedAt: 0,
    failed: false,
    onImported: null as (() => void) | null,
  })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saving = useRef<Promise<boolean> | null>(null)

  const show = useCallback((next: PlannerRow[]) => {
    const n = now.current
    n.rows = next
    setRows(next)
    if (n.ready && !n.shared) {
      try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch {}
    }
  }, [storageKey])

  const applyServer = useCallback((server: SharedRow[], sentEdits: PlannerEdits = {}) => {
    const n = now.current
    const { rows: merged, revived } = mergeRows(n.rows, server, {
      edits: n.edits,
      deleted: n.deleted,
      known: n.known,
      touched: new Set([...Object.keys(sentEdits), ...Object.keys(n.edits)]),
    })
    n.known = new Set(server.map(r => r.id))
    n.fetchedAt = Date.now()
    // Niet meer bekend bij de server: gaat als nieuwe post opnieuw mee.
    for (const id of revived) n.edits[id] = { ...n.edits[id] }
    show(merged)
    return revived.length > 0
  }, [show])

  const hasPending = () => Object.keys(now.current.edits).length > 0 || now.current.deleted.size > 0

  // Bewaart wat openstaat. Geeft terug of alles bewaard is.
  const flush = useCallback(async (keepalive = false): Promise<boolean> => {
    const n = now.current
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (!n.shared) return true
    while (saving.current) await saving.current
    if (!hasPending()) return true

    const run = async (): Promise<boolean> => {
      const { edits, deleted } = n
      n.edits = {}
      n.deleted = new Set()
      n.seq++
      const created = n.rows.filter(r => edits[r.id] && !n.known.has(r.id) && !isEmptyRow(r))
      const changed = Object.fromEntries(Object.entries(edits).filter(([id]) => n.known.has(id)))
      try {
        const res = await fetch('/api/content-planner/rows', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          keepalive,
          body: JSON.stringify({
            clientId,
            created: created.map(r => ({ id: r.id, date: r.date, title: r.title, designer: r.designer, notes: r.notes, pushed: r.pushed })),
            edits: changed,
            deleted: [...deleted],
          }),
        })
        if (!res.ok) throw new Error()
        const data: { rows: SharedRow[] } = await res.json()
        const again = applyServer(data.rows, changed)
        n.onImported?.()
        n.onImported = null
        n.failed = false
        setSaveError(false)
        // Een collega verwijderde een post waar jij in typte: opnieuw bewaren.
        if (again) timer.current = setTimeout(() => retry.current(), SAVE_DELAY)
        return true
      } catch {
        // Terug in de wachtrij; wat er intussen getypt is, gaat voor.
        for (const [id, edit] of Object.entries(edits)) n.edits[id] = { ...edit, ...n.edits[id] }
        deleted.forEach(id => n.deleted.add(id))
        n.failed = true
        setSaveError(true)
        return false
      }
    }
    saving.current = run()
    const ok = await saving.current
    saving.current = null
    return ok
  }, [clientId, applyServer])

  const retry = useRef<() => void>(() => {})
  useEffect(() => { retry.current = () => { void flush() } }, [flush])

  const schedule = useCallback(() => {
    if (!now.current.shared) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => retry.current(), SAVE_DELAY)
  }, [])

  const load = useCallback(async (isCurrent: () => boolean = () => true) => {
    const n = now.current
    const seq = n.seq
    try {
      const res = await fetch(`/api/content-planner/rows?clientId=${clientId}`)
      if (!res.ok) throw new Error()
      const data: { shared: boolean; rows: SharedRow[] } = await res.json()
      if (!isCurrent()) return
      if (n.ready) {
        // Intussen bewaard: dat antwoord is nieuwer dan dit.
        if (n.shared && seq === n.seq && !saving.current && applyServer(data.rows)) schedule()
        return
      }

      let saved: unknown = null
      try { saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') } catch {}
      n.shared = data.shared
      n.ready = true
      const pad = (list: PlannerRow[]) =>
        [...list, ...Array.from({ length: Math.max(0, START_ROWS - list.length) }, () => emptyRow(n.designer))]

      if (!data.shared) {
        show(Array.isArray(saved) && saved.length > 0 ? saved as PlannerRow[] : pad([]))
      } else {
        n.known = new Set(data.rows.map(r => r.id))
        n.fetchedAt = Date.now()
        // De planning die nog in deze browser stond, verhuist één keer mee. De
        // oude blijft als reservekopie staan.
        const imported = rowsToImport(saved, data.rows, localDate()).map(r => ({ ...emptyRow(), ...r }))
        const archive = () => {
          try {
            const old = localStorage.getItem(storageKey)
            if (old) localStorage.setItem(`cp_rows_backup_${clientId}`, old)
            localStorage.removeItem(storageKey)
          } catch {}
        }
        for (const r of imported) n.edits[r.id] = {}
        show(pad([...data.rows.map(r => ({ ...r, notesOpen: false })), ...imported]))
        if (imported.length > 0) { n.onImported = archive; schedule() } else if (saved) archive()
      }
      setStatus('ready')
    } catch {
      if (isCurrent() && !n.ready) setStatus('failed')
    }
  }, [clientId, storageKey, applyServer, schedule, show])

  useEffect(() => {
    let current = true
    void load(() => current)
    return () => { current = false }
  }, [load])

  useEffect(() => {
    const n = now.current
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void flush(true)
      else if (n.ready && n.shared && Date.now() - n.fetchedAt > REFRESH_AFTER) void load()
    }
    // Lukte het bewaren net niet, waarschuw dan; anders gaat het nog snel mee.
    const onLeave = (e: BeforeUnloadEvent) => {
      if (n.failed && hasPending()) e.preventDefault()
      else void flush(true)
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('beforeunload', onLeave)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('beforeunload', onLeave)
      void flush(true)
    }
  }, [flush, load])

  const update = useCallback((id: string, field: PlannerField, value: string) => {
    const n = now.current
    n.edits[id] = { ...n.edits[id], [field]: value }
    show(n.rows.map(r => (r.id === id ? { ...r, [field]: value, pushed: plannerPushedAfterEdit(r.pushed, field) } : r)))
    schedule()
  }, [show, schedule])

  const toggleNotes = useCallback((id: string) => {
    show(now.current.rows.map(r => (r.id === id ? { ...r, notesOpen: !r.notesOpen } : r)))
  }, [show])

  const add = useCallback((count: number) => {
    show([...now.current.rows, ...Array.from({ length: count }, () => emptyRow(now.current.designer))])
  }, [show])

  /** Verwijdert posts, voor iedereen. Blijft er niets over, dan komen er lege rijen. */
  const remove = useCallback((ids: string[]) => {
    const n = now.current
    const gone = new Set(ids)
    for (const id of ids) {
      delete n.edits[id]
      // Ook als de server ze nog niet bevestigde: ze kan net onderweg zijn.
      n.deleted.add(id)
    }
    const left = n.rows.filter(r => !gone.has(r.id))
    show(left.length > 0 || ids.length === 1 ? left : Array.from({ length: START_ROWS }, () => emptyRow(n.designer)))
    schedule()
  }, [show, schedule])

  /** Lege rijen krijgen alsnog de standaarddesigner zodra het team geladen is. */
  const setDefaultDesigner = useCallback((designer: string) => {
    const n = now.current
    n.designer = designer
    if (n.rows.some(r => !r.designer && isEmptyRow(r))) {
      show(n.rows.map(r => (r.designer || !isEmptyRow(r) || n.known.has(r.id) ? r : { ...r, designer })))
    }
  }, [show])

  /** De laatste stand, ook vlak na een `flush`. */
  const latest = useCallback(() => now.current.rows, [])
  /** Wat na een push in Asana staat; de server heeft dat zelf al bewaard. */
  const markPushed = useCallback((mark: (r: PlannerRow) => PlannerRow) => { show(now.current.rows.map(mark)) }, [show])
  /** Haalt op wat collega's intussen wijzigden. */
  const refresh = useCallback(() => load(), [load])
  const reload = useCallback(() => { setStatus('loading'); void load() }, [load])

  return { rows, status, saveError, update, toggleNotes, add, remove, setDefaultDesigner, flush, refresh, latest, markPushed, reload }
}
