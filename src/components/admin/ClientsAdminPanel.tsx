'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { Building2, Plus, Search, Pencil, Trash2, Loader2, X, Check, AlertTriangle, Upload } from 'lucide-react'
import { getLogo } from '@/lib/logos'
import ClientToolToggles from '@/components/clients/ClientToolToggles'
import type { ToolClient } from '@/lib/client-tools'

interface AdminClient {
  id: string
  name: string
  category: string
  color: string | null
  logo_url: string | null
  description: string | null
  created_at: string
}

const CATEGORIES: { value: string; label: string }[] = [
  { value: 'klant',  label: 'Klant' },
  { value: 'atleet', label: 'Atleet' },
  { value: 'podcast', label: 'Podcast' },
  { value: 'intern', label: 'Intern' },
]

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map(c => [c.value, c.label]))

const COLOR_PALETTE = [
  '#3b82f6', '#3A913F', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#f59e0b', '#14b8a6', '#71717a',
]

interface FormState {
  name: string
  category: string
  color: string
  logo_url: string
  description: string
}

const EMPTY_FORM: FormState = { name: '', category: 'klant', color: COLOR_PALETTE[0], logo_url: '', description: '' }

// Verkleint een logo in de browser tot max. 256 px aan de langste kant. Een
// logo staat nergens groter dan een paar tientallen pixels, dus een origineel
// van een paar MB zou bij elke paginalading voor niets meegaan.
async function shrinkLogo(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  // WebP waar de browser het kan maken; Safari geeft dan stil een PNG terug,
  // en dat neemt de server ook aan.
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Kon de afbeelding niet verwerken.'))), 'image/webp', 0.9))
}

function LogoField({ name, value, onChange }: { name: string; value: string; onChange: (url: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Zonder geüpload logo valt getLogo terug op de vaste lijst in de code.
  const preview = getLogo(name, value || null)

  async function handleFile(file: File | undefined) {
    if (!file) return
    setBusy(true); setError(null)
    try {
      const blob = await shrinkLogo(file)
      const body = new FormData()
      body.append('logo', blob, 'logo')
      const res = await fetch('/api/admin/clients/logo', { method: 'POST', body })
      if (!res.ok) throw new Error(await res.text())
      onChange((await res.json()).url)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Uploaden mislukt.')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div>
      <label className="block text-xs text-zinc-500 mb-1">Logo</label>
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center overflow-hidden flex-shrink-0">
          {preview
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={preview} alt="" className="w-full h-full object-cover" />
            : <Building2 size={16} className="text-zinc-600" />}
        </div>
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-600 disabled:opacity-50 transition-colors">
            {busy ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
            {value ? 'Ander logo' : 'Logo uploaden'}
          </button>
          {value && (
            <button type="button" onClick={() => onChange('')} disabled={busy}
              className="text-xs text-zinc-500 hover:text-red-400 transition-colors">
              Verwijderen
            </button>
          )}
        </div>
        <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
          onChange={e => handleFile(e.target.files?.[0])} />
      </div>
      <p className="text-[10px] text-zinc-600 mt-1.5">
        {value
          ? 'Geüpload logo. Wordt pas bewaard als je de klant opslaat.'
          : preview ? 'Standaardlogo uit de vaste lijst. Upload er een om het te vervangen.' : 'PNG, JPG of WebP. Wordt automatisch verkleind.'}
      </p>
      {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
    </div>
  )
}

function ClientFormModal({ initial, onClose, onSaved }: {
  initial: AdminClient | null
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState<FormState>(
    initial
      ? {
          name: initial.name,
          category: initial.category,
          color: initial.color ?? COLOR_PALETTE[0],
          logo_url: initial.logo_url ?? '',
          description: initial.description ?? '',
        }
      : EMPTY_FORM
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) { setError('Naam is verplicht.'); return }
    setSaving(true)
    setError(null)
    const url = initial ? `/api/admin/clients/${initial.id}` : '/api/admin/clients'
    const method = initial ? 'PATCH' : 'POST'
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    })
    if (!res.ok) {
      setError(await res.text())
      setSaving(false)
      return
    }
    onSaved()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <form
        className="relative w-full max-w-md max-h-[92vh] bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl flex flex-col"
        onClick={e => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className="flex items-center justify-between px-6 pt-6 pb-1 flex-shrink-0">
          <h3 className="text-sm font-semibold text-zinc-100">
            {initial ? 'Klant bewerken' : 'Nieuwe klant'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Sluiten">
            <X size={14} className="text-zinc-600 hover:text-zinc-400" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-6 py-1 space-y-4">

        {error && <p className="text-xs text-red-400">{error}</p>}

        <div>
          <label className="block text-xs text-zinc-500 mb-1">Naam *</label>
          <input
            type="text"
            value={form.name}
            onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
            placeholder="Sporthouse"
            className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors"
          />
        </div>

        <div>
          <label className="block text-xs text-zinc-500 mb-1">Categorie</label>
          <select
            value={form.category}
            onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
            className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 focus:outline-none focus:border-zinc-600 transition-colors"
          >
            {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>

        <div>
          <label className="block text-xs text-zinc-500 mb-1.5">Kleur</label>
          <div className="flex flex-wrap gap-2">
            {COLOR_PALETTE.map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setForm(f => ({ ...f, color: c }))}
                aria-label={`Kleur ${c}${form.color === c ? ' (geselecteerd)' : ''}`}
                className="w-7 h-7 rounded-full flex items-center justify-center transition-transform"
                style={{ backgroundColor: c, transform: form.color === c ? 'scale(1.15)' : 'scale(1)' }}
              >
                {form.color === c && <Check size={13} className="text-white" />}
              </button>
            ))}
          </div>
        </div>

        <LogoField name={form.name} value={form.logo_url} onChange={url => setForm(f => ({ ...f, logo_url: url }))} />

        <div>
          <label className="block text-xs text-zinc-500 mb-1">Beschrijving</label>
          <textarea
            value={form.description}
            onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
            rows={2}
            className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors resize-none"
          />
        </div>

        {initial ? (
          <div className="pt-1">
            <label className="block text-xs text-zinc-500 mb-0.5">Tools</label>
            <p className="text-[11px] text-zinc-600 mb-2">Een schakelaar wordt meteen opgeslagen, los van de knop hieronder.</p>
            <ClientToolToggles
              clientId={initial.id}
              client={{ name: initial.name, category: initial.category as ToolClient['category'] }}
            />
          </div>
        ) : (
          <p className="text-[11px] text-zinc-600">Tools kies je nadat de klant is aangemaakt. Tot dan krijgt hij de standaardtools.</p>
        )}

        </div>

        <div className="flex gap-2 px-6 pb-6 pt-4 flex-shrink-0">
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors disabled:opacity-60"
            style={{ backgroundColor: '#3A913F' }}
          >
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            {initial ? 'Opslaan' : 'Aanmaken'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200 bg-zinc-800 border border-zinc-700 rounded-lg transition-colors"
          >
            Annuleren
          </button>
        </div>
      </form>
    </div>
  )
}

function DeleteClientModal({ client, onClose, onDeleted }: {
  client: AdminClient
  onClose: () => void
  onDeleted: () => void
}) {
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const matches = confirmText === client.name

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleDelete() {
    if (!matches) return
    setDeleting(true)
    setError(null)
    const res = await fetch(`/api/admin/clients/${client.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmName: confirmText }),
    })
    if (!res.ok) {
      setError(await res.text())
      setDeleting(false)
      return
    }
    onDeleted()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-md bg-zinc-900 border border-red-900/40 rounded-xl shadow-2xl p-6 space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-red-950/50 border border-red-900/50 flex items-center justify-center flex-shrink-0">
            <AlertTriangle size={16} className="text-red-400" />
          </div>
          <h3 className="text-sm font-semibold text-zinc-100">Klant definitief verwijderen</h3>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed">
          Dit verwijdert <b className="text-zinc-200">{client.name}</b> en alles wat eraan gekoppeld is —
          documenten, bestanden, vergaderingen, chatgeschiedenis, favorieten en meer — permanent en zonder
          herstelmogelijkheid.
        </p>

        <div>
          <label className="block text-xs text-zinc-500 mb-1">
            Typ <b className="text-zinc-300">{client.name}</b> om te bevestigen
          </label>
          <input
            type="text"
            value={confirmText}
            onChange={e => setConfirmText(e.target.value)}
            autoFocus
            className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 focus:outline-none focus:border-red-700 transition-colors"
          />
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button
            onClick={handleDelete}
            disabled={!matches || deleting}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed bg-red-600 hover:bg-red-500"
          >
            {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            Definitief verwijderen
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200 bg-zinc-800 border border-zinc-700 rounded-lg transition-colors"
          >
            Annuleren
          </button>
        </div>
      </div>
    </div>
  )
}

export default function ClientsAdminPanel() {
  const [clients, setClients] = useState<AdminClient[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<AdminClient | null>(null)
  const [deleting, setDeleting] = useState<AdminClient | null>(null)

  async function load() {
    setLoading(true)
    setLoadError(false)
    try {
      const res = await fetch('/api/admin/clients')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setClients(await res.json())
    } catch (err) {
      console.error('Klanten laden mislukt:', err)
      setLoadError(true)
    }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return clients.filter(c => c.name.toLowerCase().includes(q) || CATEGORY_LABEL[c.category]?.toLowerCase().includes(q))
  }, [clients, search])

  return (
    <div className="flex h-full min-h-0">
      <div className="flex-1 min-w-0 flex flex-col p-4 sm:p-6 overflow-hidden">

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5 flex-shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <Building2 size={15} className="text-zinc-500 flex-shrink-0" />
              <h1 className="text-lg font-semibold text-zinc-100 truncate">Klantenbeheer</h1>
            </div>
            <p className="text-sm text-zinc-500">{clients.length} {clients.length === 1 ? 'klant' : 'klanten'}</p>
          </div>
          <button onClick={() => { setEditing(null); setShowForm(true) }}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors flex-shrink-0"
            style={{ backgroundColor: '#3A913F' }}>
            <Plus size={14} />
            Nieuwe klant
          </button>
        </div>

        {/* Search */}
        <div className="relative mb-4 flex-shrink-0">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
          <input type="text" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Zoek op naam of categorie…"
            className="w-full pl-8 pr-8 py-2 bg-zinc-900 border border-zinc-800 rounded-lg text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700 transition-colors" />
          {search && (
            <button onClick={() => setSearch('')} aria-label="Zoekopdracht wissen" className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"><X size={12} /></button>
          )}
        </div>

        {/* List */}
        <div className="border border-zinc-800 rounded-xl flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 size={20} className="animate-spin text-zinc-600" />
            </div>
          ) : loadError ? (
            <div className="py-16 text-center flex flex-col items-center gap-2">
              <p className="text-sm text-zinc-500">Klanten laden mislukt.</p>
              <button onClick={load} className="text-xs font-medium text-blue-400 hover:text-blue-300">Opnieuw proberen</button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-sm text-zinc-500">
                {search ? `Geen klanten gevonden voor "${search}".` : 'Nog geen klanten toegevoegd.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800">
              {filtered.map(client => (
                <div key={client.id} className="flex items-center gap-3 px-4 py-3 group hover:bg-zinc-900/50 transition-colors">
                  <div className="w-8 h-8 rounded-lg flex-shrink-0" style={{ backgroundColor: client.color ?? '#3b82f6' }} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-zinc-200 truncate">{client.name}</p>
                    <p className="text-xs text-zinc-600">{CATEGORY_LABEL[client.category] ?? client.category}</p>
                  </div>
                  <div className="flex items-center gap-1 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => { setEditing(client); setShowForm(true) }}
                      aria-label="Bewerken"
                      className="tap-target p-1.5 text-zinc-600 hover:text-zinc-300 hover:bg-zinc-800 rounded-md transition-colors"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      onClick={() => setDeleting(client)}
                      aria-label="Verwijderen"
                      className="tap-target p-1.5 text-zinc-600 hover:text-red-400 hover:bg-zinc-800 rounded-md transition-colors"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showForm && (
        <ClientFormModal
          initial={editing}
          onClose={() => setShowForm(false)}
          onSaved={load}
        />
      )}

      {deleting && (
        <DeleteClientModal
          client={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={load}
        />
      )}
    </div>
  )
}
