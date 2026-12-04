'use client'

import { useState, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { generatePassword } from '@/lib/password-generator'
import type { LoginMethod } from '@/lib/credential-import'
import ImportModal from '@/components/passwords/ImportModal'
import CategoriesModal from '@/components/passwords/CategoriesModal'
import { groupByCategory, sortCategories, UNCATEGORIZED_LABEL, type CredentialCategory } from '@/lib/credential-categories'
import { Plus, Eye, EyeOff, Copy, Check, Pencil, Trash2, X, ExternalLink, Search, Lock, WandSparkles, Upload, Tags, ListChecks, FolderInput, ChevronRight } from 'lucide-react'

interface Credential {
  id: string
  platform: string
  url: string | null
  username: string
  // null bij een Google-login (migratie 0088).
  password: string | null
  notes: string | null
  login_method: LoginMethod
  // null = "Zonder categorie" (migratie 0089).
  category_id: string | null
  created_at: string
}

interface FormState {
  platform: string
  url: string
  username: string
  password: string
  notes: string
  login_method: LoginMethod
  // '' = zonder categorie
  category_id: string
}

const EMPTY_FORM: FormState = { platform: '', url: '', username: '', password: '', notes: '', login_method: 'password', category_id: '' }

// Het zichtbaar gemaakte wachtwoord op een kaart verbergt zichzelf weer.
const REVEAL_MS = 30_000

// ─── Copy button ──────────────────────────────────────────────────────────────

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <button
      onClick={handleCopy}
      className="tap-target p-1.5 rounded transition-colors text-zinc-500 hover:text-zinc-300"
      title={label}
      aria-label={label}
    >
      {copied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
    </button>
  )
}

// ─── Credential card ──────────────────────────────────────────────────────────

function CredentialCard({
  cred,
  onEdit,
  onDelete,
  selecting = false,
  selected = false,
  onToggleSelect,
}: {
  cred: Credential
  onEdit?: (c: Credential) => void
  onDelete?: (id: string) => void
  selecting?: boolean
  selected?: boolean
  onToggleSelect?: () => void
}) {
  const [showPassword, setShowPassword] = useState(false)
  const initials = cred.platform.slice(0, 2).toUpperCase()
  const viaGoogle = cred.login_method === 'google'

  useEffect(() => {
    if (!showPassword) return
    const t = setTimeout(() => setShowPassword(false), REVEAL_MS)
    return () => clearTimeout(t)
  }, [showPassword])

  return (
    <div
      className="relative rounded-2xl p-5 flex flex-col gap-4 group"
      style={{
        background: 'rgba(22,22,22,0.98)',
        border: selected ? '1px solid #3A913F' : '1px solid rgba(255,255,255,0.09)',
      }}
    >
      {/* Selecteermodus: de hele kaart is één knop, zodat je niet per ongeluk
          een wachtwoord kopieert of opent terwijl je aan het aanvinken bent. */}
      {selecting && (
        <button
          type="button"
          onClick={onToggleSelect}
          aria-pressed={selected}
          aria-label={`${cred.platform} ${selected ? 'deselecteren' : 'selecteren'}`}
          className="absolute inset-0 z-10 rounded-2xl flex items-start justify-end p-3"
          style={{ background: selected ? 'rgba(58,145,63,0.08)' : 'transparent' }}
        >
          <span
            className="w-5 h-5 rounded-md flex items-center justify-center"
            style={selected
              ? { background: '#3A913F', border: '1px solid #3A913F' }
              : { background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(255,255,255,0.25)' }}
          >
            {selected && <Check size={13} className="text-white" />}
          </span>
        </button>
      )}

      {/* Top shine */}
      <div
        className="absolute top-0 left-[10%] right-[10%] h-px pointer-events-none"
        style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.06), transparent)' }}
      />

      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-xs font-bold text-zinc-300"
            style={{ background: 'rgba(58,145,63,0.15)', border: '1px solid rgba(58,145,63,0.25)' }}
          >
            {initials}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-100 truncate">{cred.platform}</p>
            {cred.url && (
              <a
                href={cred.url.startsWith('http') ? cred.url : `https://${cred.url}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300 transition-colors truncate"
              >
                {cred.url.replace(/^https?:\/\//, '')}
                <ExternalLink size={10} className="flex-shrink-0" />
              </a>
            )}
          </div>
        </div>

        {/* Actions */}
        {!selecting && (onEdit || onDelete) && (
          <div className="flex items-center gap-1 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex-shrink-0">
            {onEdit && (
              <button
                onClick={() => onEdit(cred)}
                aria-label={`${cred.platform} bewerken`}
                title="Bewerken"
                className="tap-target p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-all"
              >
                <Pencil size={13} />
              </button>
            )}
            {onDelete && (
              <button
                onClick={() => onDelete(cred.id)}
                aria-label={`${cred.platform} verwijderen`}
                title="Verwijderen"
                className="tap-target p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-950/30 transition-all"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Fields */}
      <div className="space-y-2.5">
        {/* Username */}
        <div
          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
          style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
        >
          <div className="min-w-0">
            <p className="text-[10px] text-zinc-600 uppercase tracking-widest mb-0.5">{viaGoogle ? 'Google-account' : 'Gebruikersnaam'}</p>
            <p className="text-sm text-zinc-300 truncate">{cred.username}</p>
          </div>
          <CopyButton value={cred.username} label={viaGoogle ? 'Google-account kopiëren' : 'Gebruikersnaam kopiëren'} />
        </div>

        {/* Password — of hoe je anders aanmeldt */}
        {viaGoogle ? (
          <div
            className="flex items-center gap-2 px-3 py-2 rounded-lg"
            style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
          >
            <div className="min-w-0">
              <p className="text-[10px] text-zinc-600 uppercase tracking-widest mb-0.5">Aanmelden</p>
              <p className="text-sm text-zinc-300">Inloggen met Google</p>
            </div>
          </div>
        ) : (
        <div
          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
          style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
        >
          <div className="min-w-0">
            <p className="text-[10px] text-zinc-600 uppercase tracking-widest mb-0.5">Wachtwoord</p>
            <p className="text-sm text-zinc-300 font-mono truncate">
              {showPassword ? cred.password : '••••••••••••'}
            </p>
          </div>
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => setShowPassword(p => !p)}
              aria-label={showPassword ? 'Wachtwoord verbergen' : 'Wachtwoord tonen'}
              title={showPassword ? 'Verbergen' : 'Tonen'}
              className="tap-target p-1.5 rounded transition-colors text-zinc-500 hover:text-zinc-300"
            >
              {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
            <CopyButton value={cred.password ?? ''} label="Wachtwoord kopiëren" />
          </div>
        </div>
        )}

        {/* Notes */}
        {cred.notes && (
          <p className="text-xs text-zinc-500 leading-relaxed px-1">{cred.notes}</p>
        )}
      </div>
    </div>
  )
}

// ─── Modal ────────────────────────────────────────────────────────────────────

function Modal({
  title,
  form,
  categories,
  saving,
  error,
  onClose,
  onChange,
  onSave,
}: {
  title: string
  form: FormState
  categories: CredentialCategory[]
  saving: boolean
  error: string | null
  onClose: () => void
  onChange: (f: FormState) => void
  onSave: () => void
}) {
  const inputClass = "w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
  const labelClass = "block text-xs text-zinc-500 mb-1.5"
  const [showPw, setShowPw] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={ref}
        className="relative w-full max-w-md max-h-[92vh] rounded-2xl shadow-2xl flex flex-col"
        style={{ background: '#1a1a1a', border: '1px solid rgba(255,255,255,0.12)' }}
      >
        <div className="flex items-center justify-between px-6 pt-6 pb-2 flex-shrink-0">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <button onClick={onClose} aria-label="Sluiten" title="Sluiten" className="text-zinc-500 hover:text-zinc-200 transition-colors">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-6 space-y-4">
          <div>
            <label className={labelClass}>Platform *</label>
            <input className={inputClass} placeholder="bv. Instagram, Facebook, Google…"
              value={form.platform} onChange={e => onChange({ ...form, platform: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} htmlFor="cred-category">Categorie</label>
            <select id="cred-category" className={inputClass}
              value={form.category_id} onChange={e => onChange({ ...form, category_id: e.target.value })}>
              <option value="">{UNCATEGORIZED_LABEL}</option>
              {sortCategories(categories).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass}>URL</label>
            <input className={inputClass} placeholder="bv. instagram.com"
              value={form.url} onChange={e => onChange({ ...form, url: e.target.value })} />
          </div>
          <div>
            <span className={labelClass}>Aanmelden met</span>
            <div role="radiogroup" aria-label="Aanmelden met" className="flex gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-700">
              {([['password', 'Wachtwoord'], ['google', 'Google']] as [LoginMethod, string][]).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={form.login_method === value}
                  onClick={() => onChange({ ...form, login_method: value })}
                  className={'flex-1 px-3 py-1.5 rounded-md text-sm transition-colors ' +
                    (form.login_method === value ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200')}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className={labelClass}>{form.login_method === 'google' ? 'Google-account *' : 'Gebruikersnaam / e-mail *'}</label>
            <input className={inputClass}
              placeholder={form.login_method === 'google' ? 'naam@sporthouse.be' : 'gebruikersnaam of e-mailadres'}
              value={form.username} onChange={e => onChange({ ...form, username: e.target.value })} />
          </div>
          {form.login_method === 'password' && (
          <div>
            <label className={labelClass}>Wachtwoord *</label>
            <div className="relative">
              <input
                className={inputClass + ' pr-16 font-mono'}
                type={showPw ? 'text' : 'password'}
                placeholder="wachtwoord"
                value={form.password}
                onChange={e => onChange({ ...form, password: e.target.value })}
              />
              <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2.5">
                {/* Toont het resultaat meteen: wie genereert, wil zien wat er staat. */}
                <button
                  type="button"
                  onClick={() => { onChange({ ...form, password: generatePassword() }); setShowPw(true) }}
                  aria-label="Sterk wachtwoord genereren"
                  title="Sterk wachtwoord genereren"
                  className="text-zinc-500 hover:text-zinc-300 transition-colors"
                >
                  <WandSparkles size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowPw(p => !p)}
                  aria-label={showPw ? 'Wachtwoord verbergen' : 'Wachtwoord tonen'}
                  title={showPw ? 'Verbergen' : 'Tonen'}
                  className="text-zinc-500 hover:text-zinc-300 transition-colors"
                >
                  {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
          </div>
          )}
          <div>
            <label className={labelClass}>Notities</label>
            <textarea className={inputClass + ' resize-none'} rows={2} placeholder="Optionele notitie…"
              value={form.notes} onChange={e => onChange({ ...form, notes: e.target.value })} />
          </div>
        </div>

        {error && (
          <p role="alert" className="px-6 pt-4 text-sm text-red-400 flex-shrink-0">{error}</p>
        )}

        <div className="flex justify-end gap-2 px-6 pt-4 pb-6 flex-shrink-0">
          <button onClick={onClose}
            className="px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200 transition-colors">
            Annuleren
          </button>
          <button
            onClick={onSave}
            disabled={saving || !form.platform || !form.username || (form.login_method === 'password' && !form.password)}
            className="px-4 py-2 text-sm font-medium rounded-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ background: '#3A913F', color: '#fff' }}
          >
            {saving ? 'Opslaan…' : 'Opslaan'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Ingeklapte categorieën ─────────────────────────────────────────────────

// Welke categorieën iemand dichtgeklapt heeft, is een persoonlijke voorkeur:
// die staat in de browser (per gebruiker), niet in de database. Geen extra
// verzoek, niemand anders ziet het. Op een ander toestel begint alles open.
function collapsedKey(userId: string) {
  return `wachtwoorden:ingeklapt:${userId}`
}

function readCollapsed(userId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(collapsedKey(userId))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeCollapsed(userId: string, collapsed: Set<string>) {
  try {
    window.localStorage.setItem(collapsedKey(userId), JSON.stringify([...collapsed]))
  } catch {
    // Privévenster of geblokkeerde opslag: dan onthouden we het gewoon niet.
  }
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function PasswordsPage({ canAdd, canDelete, canImport, userId }: { canAdd: boolean; canDelete: boolean; canImport: boolean; userId: string }) {
  const supabase = createClient()
  const [credentials, setCredentials] = useState<Credential[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Credential | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [categories, setCategories] = useState<CredentialCategory[]>([])
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  // Meerdere logins tegelijk naar een categorie verplaatsen.
  const [selecting, setSelecting] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [moveTarget, setMoveTarget] = useState('')
  const [moving, setMoving] = useState(false)
  const [moveError, setMoveError] = useState<string | null>(null)
  // Server-render: geen window → leeg. De lijst zelf verschijnt pas na het
  // laden in de browser, dus dit geeft geen verschil bij hydratie.
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    typeof window === 'undefined' ? new Set() : readCollapsed(userId))

  function toggleCollapsed(key: string) {
    setCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      writeCollapsed(userId, next)
      return next
    })
  }

  useEffect(() => {
    if (!deleteId) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDeleteId(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteId])

  useEffect(() => { load(); loadCategories() }, [])

  // Categorienamen zijn niet geheim; gewoon via de tabel (RLS, migratie 0089).
  async function loadCategories() {
    const { data, error } = await supabase.from('credential_categories').select('id, name, sort_order')
    if (error) console.error('Kon categorieën niet laden:', error)
    setCategories((data as CredentialCategory[] | null) ?? [])
  }

  function stopSelecting() {
    setSelecting(false)
    setSelectedIds(new Set())
    setMoveError(null)
  }

  function toggleSelected(ids: string[], on: boolean) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  async function moveSelected() {
    setMoving(true)
    setMoveError(null)
    const { error } = await supabase.rpc('set_credentials_category', {
      p_ids: [...selectedIds],
      p_category_id: moveTarget || null,
    })
    setMoving(false)
    if (error) {
      console.error('Verplaatsen mislukt:', error)
      setMoveError('Verplaatsen mislukt. Probeer opnieuw.')
      return
    }
    stopSelecting()
    load()
  }

  // get_credentials() (see migration 0025) already returns only what this
  // user is allowed to see — decrypted server-side via pgcrypto, filtered
  // server-side via user_has_credential_access() — nothing to filter here.
  async function load() {
    setLoading(true)
    const { data, error } = await supabase.rpc('get_credentials')
    if (error) console.error('Kon wachtwoorden niet laden:', error)
    setLoadError(!!error)
    setCredentials((data ?? []).sort((a: Credential, b: Credential) => a.platform.localeCompare(b.platform)))
    setLoading(false)
  }

  function openAdd() {
    setEditing(null)
    setForm(EMPTY_FORM)
    setSaveError(null)
    setModalOpen(true)
  }

  function openEdit(cred: Credential) {
    setEditing(cred)
    setSaveError(null)
    setForm({
      platform: cred.platform, url: cred.url ?? '', username: cred.username, password: cred.password ?? '',
      notes: cred.notes ?? '', login_method: cred.login_method ?? 'password', category_id: cred.category_id ?? '',
    })
    setModalOpen(true)
  }

  async function handleSave() {
    setSaving(true)
    setSaveError(null)
    const { error } = await supabase.rpc('upsert_credential', {
      p_id: editing?.id ?? null,
      p_platform: form.platform.trim(),
      p_url: form.url.trim() || null,
      p_username: form.username.trim(),
      p_password: form.login_method === 'password' ? form.password : null,
      p_notes: form.notes.trim() || null,
      p_login_method: form.login_method,
      p_category_id: form.category_id || null,
    })
    setSaving(false)
    // Bij een fout blijft de modal open, zodat de ingevulde gegevens (en een
    // net gegenereerd wachtwoord) niet verloren gaan.
    if (error) {
      console.error('Kon wachtwoord niet opslaan:', error)
      setSaveError('Opslaan mislukt. Probeer opnieuw.')
      return
    }
    setModalOpen(false)
    load()
  }

  async function handleDelete(id: string) {
    const { error } = await supabase.rpc('delete_credential', { p_id: id })
    if (error) {
      console.error('Kon wachtwoord niet verwijderen:', error)
      alert('Verwijderen mislukt. Probeer opnieuw.')
    }
    setDeleteId(null)
    load()
  }

  const categoryName = new Map(categories.map(c => [c.id, c.name]))
  const query = search.trim().toLowerCase()
  const filtered = credentials.filter(c =>
    [c.platform, c.username, c.url, c.notes, c.category_id ? categoryName.get(c.category_id) : null]
      .some(field => field?.toLowerCase().includes(query))
  )
  const groups = groupByCategory(filtered, categories)
  const counts: Record<string, number> = {}
  for (const c of credentials) if (c.category_id) counts[c.category_id] = (counts[c.category_id] ?? 0) + 1

  return (
    <div className="p-4 sm:p-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 mb-1">
            <Lock size={18} className="text-zinc-400 flex-shrink-0" />
            <h1 className="text-2xl font-bold tracking-tight text-white truncate"
              style={{ fontFamily: 'var(--font-kurdis)' }}>
              Wachtwoorden
            </h1>
          </div>
          <p className="text-sm text-zinc-500">Gedeelde logins voor het team</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
          <button
            onClick={() => setCategoriesOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-zinc-300 bg-zinc-800 hover:bg-zinc-700 transition-colors"
          >
            <Tags size={15} />
            Categorieën
          </button>
          {canAdd && (
            <>
              <button
                onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
                aria-pressed={selecting}
                className={'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ' +
                  (selecting ? 'bg-zinc-200 text-zinc-900' : 'text-zinc-300 bg-zinc-800 hover:bg-zinc-700')}
              >
                <ListChecks size={15} />
                {selecting ? 'Stoppen met selecteren' : 'Selecteren'}
              </button>
              {canImport && (
                <button
                  onClick={() => setImportOpen(true)}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-zinc-300 bg-zinc-800 hover:bg-zinc-700 transition-colors"
                >
                  <Upload size={15} />
                  Importeren
                </button>
              )}
              <button
                onClick={openAdd}
                className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all"
                style={{ background: '#3A913F', color: '#fff' }}
              >
                <Plus size={15} />
                Toevoegen
              </button>
            </>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-6">
        <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input
          type="text"
          placeholder="Zoeken op platform, gebruikersnaam, URL, notitie of categorie…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full pl-9 pr-4 py-2.5 rounded-xl text-sm text-zinc-300 placeholder-zinc-600 focus:outline-none transition-colors"
          style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
        />
      </div>

      {/* Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-20 text-zinc-600 text-sm">Laden…</div>
      ) : loadError ? (
        <div role="alert" className="flex flex-col items-center justify-center py-20 text-center">
          <Lock size={28} className="text-zinc-700 mb-3" />
          <p className="text-sm text-zinc-400 mb-3">Kon wachtwoorden niet laden.</p>
          <button onClick={load}
            className="px-4 py-2 text-sm rounded-lg text-zinc-200 bg-zinc-800 hover:bg-zinc-700 transition-colors">
            Opnieuw proberen
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Lock size={28} className="text-zinc-700 mb-3" />
          <p className="text-sm text-zinc-500">
            {search ? 'Geen resultaten gevonden.' : 'Nog geen wachtwoorden toegevoegd.'}
          </p>
        </div>
      ) : (
        // Altijd gegroepeerd per categorie, met een klein tussentiteltje.
        <div className="space-y-6">
          {groups.map(group => {
            const ids = group.items.map(c => c.id)
            const allSelected = ids.every(id => selectedIds.has(id))
            const key = group.id ?? 'none'
            // Tijdens zoeken staat alles open, anders zie je treffers niet.
            const isCollapsed = !query && collapsed.has(key)
            return (
              <section key={key} aria-label={group.name}>
                <div className={'flex items-center justify-between gap-3' + (isCollapsed ? '' : ' mb-3')}>
                  <h2>
                    <button
                      type="button"
                      onClick={() => toggleCollapsed(key)}
                      aria-expanded={!isCollapsed}
                      aria-controls={`groep-${key}`}
                      disabled={!!query}
                      className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500 uppercase tracking-widest hover:text-zinc-300 disabled:hover:text-zinc-500 transition-colors"
                    >
                      <ChevronRight size={13} className={'transition-transform ' + (isCollapsed ? '' : 'rotate-90')} />
                      {group.name} <span className="text-zinc-700 font-normal">{group.items.length}</span>
                    </button>
                  </h2>
                  {selecting && !isCollapsed && (
                    <button onClick={() => toggleSelected(ids, !allSelected)}
                      className="text-xs text-zinc-500 hover:text-zinc-200 transition-colors">
                      {allSelected ? 'Niets selecteren' : 'Alles selecteren'}
                    </button>
                  )}
                </div>
                <div id={`groep-${key}`} hidden={isCollapsed} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {!isCollapsed && group.items.map(cred => (
                    <CredentialCard
                      key={cred.id}
                      cred={cred}
                      onEdit={canAdd ? openEdit : undefined}
                      onDelete={canDelete ? setDeleteId : undefined}
                      selecting={selecting}
                      selected={selectedIds.has(cred.id)}
                      onToggleSelect={() => toggleSelected([cred.id], !selectedIds.has(cred.id))}
                    />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {/* Verplaatsbalk */}
      {selecting && (
        <div className="sticky bottom-4 z-20 mt-6">
          <div className="flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 shadow-2xl"
            style={{ background: '#1f1f1f', border: '1px solid rgba(255,255,255,0.12)' }}>
            <span className="text-sm text-zinc-300">
              {selectedIds.size === 0 ? 'Tik op kaarten om ze te selecteren' : `${selectedIds.size} geselecteerd`}
            </span>
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <label className="flex items-center gap-2 text-sm text-zinc-400">
                <FolderInput size={15} />
                <span className="sr-only sm:not-sr-only">Verplaats naar</span>
                <select
                  value={moveTarget}
                  onChange={e => setMoveTarget(e.target.value)}
                  className="bg-zinc-900 border border-zinc-700 rounded-md px-2 py-1.5 text-sm text-zinc-200 focus:outline-none focus:border-zinc-500"
                >
                  <option value="">{UNCATEGORIZED_LABEL}</option>
                  {sortCategories(categories).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <button
                onClick={moveSelected}
                disabled={moving || selectedIds.size === 0}
                className="px-4 py-1.5 text-sm font-medium rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: '#3A913F', color: '#fff' }}
              >
                {moving ? 'Verplaatsen…' : 'Verplaatsen'}
              </button>
              <button onClick={stopSelecting} className="px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 transition-colors">
                Annuleren
              </button>
            </div>
            {moveError && <p role="alert" className="w-full text-sm text-red-400">{moveError}</p>}
          </div>
        </div>
      )}

      {categoriesOpen && (
        <CategoriesModal
          categories={categories}
          counts={counts}
          onClose={() => setCategoriesOpen(false)}
          onChanged={async () => { await loadCategories(); load() }}
        />
      )}

      {/* Add/Edit modal */}
      {modalOpen && (
        <Modal
          title={editing ? 'Wachtwoord bewerken' : 'Wachtwoord toevoegen'}
          form={form}
          categories={categories}
          saving={saving}
          error={saveError}
          onClose={() => setModalOpen(false)}
          onChange={setForm}
          onSave={handleSave}
        />
      )}

      {importOpen && (
        <ImportModal
          existing={credentials}
          categories={categories}
          onClose={() => setImportOpen(false)}
          onImported={load}
        />
      )}

      {/* Delete confirm */}
      {deleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDeleteId(null)} />
          <div className="relative rounded-2xl p-6 shadow-2xl max-w-sm w-full"
            style={{ background: '#1a1a1a', border: '1px solid rgba(255,255,255,0.12)' }}>
            <h2 className="text-base font-semibold text-white mb-2">Verwijderen?</h2>
            <p className="text-sm text-zinc-400 mb-6">Dit wachtwoord wordt permanent verwijderd.</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleteId(null)}
                className="px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200 transition-colors">
                Annuleren
              </button>
              <button onClick={() => handleDelete(deleteId)}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors">
                Verwijderen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
