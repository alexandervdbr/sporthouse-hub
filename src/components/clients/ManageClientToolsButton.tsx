'use client'

// "Tools beheren" op de toolpagina van een klant — alleen voor admins.

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Settings2, X } from 'lucide-react'
import ClientToolToggles from '@/components/clients/ClientToolToggles'
import type { ToolClient, ToolOverrides } from '@/lib/client-tools'

export default function ManageClientToolsButton({ clientId, client, overrides }: {
  clientId: string
  client: ToolClient
  overrides: ToolOverrides
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-zinc-300 hover:text-white bg-zinc-800/70 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors flex-shrink-0"
      >
        <Settings2 size={13} /> Tools beheren
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
          <div
            className="relative w-full max-w-md max-h-[92vh] bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between px-6 pt-6 pb-3 flex-shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Tools voor {client.name}</h3>
                <p className="text-xs text-zinc-500 mt-0.5">Wijzigingen worden meteen opgeslagen.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Sluiten">
                <X size={14} className="text-zinc-600 hover:text-zinc-400" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 px-6 pb-6">
              <ClientToolToggles
                clientId={clientId}
                client={client}
                initialOverrides={overrides}
                onChanged={() => router.refresh()}
              />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
