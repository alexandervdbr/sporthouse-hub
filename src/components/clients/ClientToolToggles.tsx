'use client'

// Schakelaars om per klant tools aan of uit te zetten. Gedeeld door de
// toolpagina van de klant ("Tools beheren") en Beheer → Klanten. Elke klik
// wordt meteen opgeslagen. Zie src/lib/client-tools.ts.

import { useEffect, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { MANAGEABLE_TOOLS, isDefaultOn, type ToolClient, type ToolOverrides } from '@/lib/client-tools'

export default function ClientToolToggles({ clientId, client, initialOverrides, onChanged }: {
  clientId: string
  client: ToolClient
  // Zonder: de schakelaars halen de huidige instellingen zelf op.
  initialOverrides?: ToolOverrides
  onChanged?: () => void
}) {
  const [overrides, setOverrides] = useState<ToolOverrides | null>(initialOverrides ?? null)
  const [busy, setBusy] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (initialOverrides) return
    let cancelled = false
    fetch(`/api/admin/clients/${clientId}/tools`)
      .then(async res => {
        if (!res.ok) throw new Error(await res.text())
        return res.json() as Promise<ToolOverrides>
      })
      .then(data => { if (!cancelled) setOverrides(data) })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : 'Laden mislukt.') })
    return () => { cancelled = true }
  }, [clientId, initialOverrides])

  async function toggle(toolId: string, enabled: boolean) {
    setBusy(toolId)
    setError(null)
    const res = await fetch(`/api/admin/clients/${clientId}/tools`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: toolId, enabled }),
    })
    setBusy(null)
    if (!res.ok) {
      setError(await res.text() || 'Opslaan mislukt.')
      return
    }
    setOverrides(o => ({ ...(o ?? {}), [toolId]: enabled }))
    setSaved(toolId)
    setTimeout(() => setSaved(s => (s === toolId ? null : s)), 1500)
    onChanged?.()
  }

  if (!overrides) {
    return error
      ? <p className="text-xs text-red-400">{error}</p>
      : <div className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 size={12} className="animate-spin" /> Tools laden…</div>
  }

  return (
    <div className="space-y-1.5">
      {error && <p className="text-xs text-red-400 mb-2">{error}</p>}
      {MANAGEABLE_TOOLS.map(tool => {
        const byDefault = isDefaultOn(tool, client)
        const on = overrides[tool.id] ?? byDefault
        const Icon = tool.icon
        return (
          <div
            key={tool.id}
            className="flex items-center gap-3 px-3 py-2 rounded-lg bg-zinc-800/50 border border-zinc-800"
          >
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: `${tool.color}20`, border: `1px solid ${tool.color}30`, opacity: on ? 1 : 0.5 }}
            >
              <Icon size={13} style={{ color: tool.color }} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className={`text-sm truncate ${on ? 'text-zinc-100' : 'text-zinc-500'}`}>{tool.label}</p>
                {saved === tool.id && <Check size={12} className="text-green-500 flex-shrink-0" />}
              </div>
              <p className="text-[11px] text-zinc-600 truncate">
                {tool.id in overrides
                  ? (overrides[tool.id] === byDefault ? 'Ingesteld (= standaard)' : 'Ingesteld voor deze klant')
                  : `Standaard ${byDefault ? 'aan' : 'uit'}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggle(tool.id, !on)}
              disabled={busy !== null}
              role="switch"
              aria-checked={on}
              aria-label={`${tool.label} ${on ? 'uitzetten' : 'aanzetten'}`}
              className={`relative w-10 h-5 rounded-full transition-colors flex-shrink-0 disabled:opacity-50 ${on ? 'bg-[#3A913F]' : 'bg-zinc-700'}`}
            >
              {busy === tool.id
                ? <Loader2 size={10} className="absolute top-[5px] left-[15px] animate-spin text-white" />
                : <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />}
            </button>
          </div>
        )
      })}
    </div>
  )
}
