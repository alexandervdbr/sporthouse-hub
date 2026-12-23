'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { AlertCircle, Check, Eye, Loader2, Pencil } from 'lucide-react'
import type { WelcomeContent } from '@/lib/welcome-page'
import WelcomeView, { type ClientSummary } from './WelcomeView'

const WelcomeEditor = dynamic(() => import('./WelcomeEditor'))

const btn = 'flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg border border-zinc-700 text-zinc-200 hover:border-zinc-500 transition-colors disabled:opacity-40'

// Wat een admin op /welcome ziet: de pagina zelf, met een knop om ze aan te
// passen. Wijzigingen staan pas online na Bewaren.
export default function WelcomeAdmin({ initialContent, initialVersion, clients }: {
  initialContent: WelcomeContent
  initialVersion: number
  clients: ClientSummary[]
}) {
  const [saved, setSaved] = useState({ content: initialContent, version: initialVersion })
  const [draft, setDraft] = useState<WelcomeContent | null>(null)
  const [preview, setPreview] = useState(false)
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved.content)

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function start() {
    setDraft(saved.content)
    setPreview(false)
    setJustSaved(false)
    setError(null)
  }

  function cancel() {
    if (dirty && !window.confirm('Je wijzigingen zijn niet bewaard. Toch stoppen?')) return
    setDraft(null)
    setError(null)
  }

  async function save() {
    if (!draft) return
    const untitled = !draft.title.trim() || draft.blocks.some(b =>
      !b.title.trim() || (b.type === 'items' && b.items.some(i => !i.title.trim())))
    if (untitled) {
      setPreview(false)
      setError('Vul overal een titel in, of verwijder het lege onderdeel.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/welcome', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: draft, version: saved.version }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body) {
        setError(body?.error ?? 'Bewaren mislukt. Probeer het opnieuw.')
      } else {
        setSaved(body)
        setDraft(null)
        setJustSaved(true)
      }
    } catch {
      setError('Geen verbinding. Je wijzigingen staan er nog; probeer het opnieuw.')
    }
    setSaving(false)
  }

  return (
    <>
      <div className="sticky top-0 z-20 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur">
        <div className="max-w-4xl mx-auto px-4 sm:px-8 py-3 flex flex-wrap items-center gap-2">
          <p className="flex-1 min-w-[10rem] text-xs text-zinc-500" role="status">
            {justSaved && !draft
              ? <span className="inline-flex items-center gap-1.5 text-green-500"><Check size={13} /> Bewaard en meteen zichtbaar</span>
              : draft
                ? dirty ? 'Niet bewaarde wijzigingen' : 'Nog niets gewijzigd'
                : 'Alleen admins zien deze balk.'}
          </p>
          {draft ? (
            <>
              <button onClick={() => setPreview(p => !p)} disabled={saving} className={btn}>
                {preview ? <><Pencil size={14} /> Verder bewerken</> : <><Eye size={14} /> Voorbeeld</>}
              </button>
              <button onClick={cancel} disabled={saving} className={btn}>Annuleren</button>
              <button onClick={save} disabled={saving || !dirty}
                className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg text-white bg-[#3A913F] hover:bg-[#33803a] transition-colors disabled:opacity-40">
                {saving && <Loader2 size={14} className="animate-spin" />} Bewaren
              </button>
            </>
          ) : (
            <button onClick={start} className={btn}><Pencil size={14} /> Bewerken</button>
          )}
        </div>
        {error && (
          <div role="alert" className="max-w-4xl mx-auto px-4 sm:px-8 pb-3 flex items-start gap-2 text-sm text-red-300">
            <AlertCircle size={14} className="text-red-400 mt-0.5 flex-shrink-0" /> {error}
          </div>
        )}
      </div>

      {draft && !preview
        ? (
          <fieldset disabled={saving} className="min-w-0">
            <WelcomeEditor content={draft} onChange={setDraft} clients={clients} />
          </fieldset>
        )
        : <WelcomeView content={draft ?? saved.content} clients={clients} />}
    </>
  )
}
