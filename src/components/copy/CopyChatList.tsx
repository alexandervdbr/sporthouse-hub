'use client'

import { useState } from 'react'
import { Loader2, PenSquare, Pencil, Trash2, X } from 'lucide-react'

export interface CopyChat {
  id: string
  title: string
  copy_type_name: string | null
  updated_at: string
}

interface Props {
  chats: CopyChat[]
  activeId: string | null
  disabled: boolean
  /** Gesprekken die nu hernoemd of verwijderd worden. */
  busyIds: ReadonlySet<string>
  open: boolean
  onClose: () => void
  onNew: () => void
  onSelect: (chat: CopyChat) => void
  onRename: (chat: CopyChat, title: string) => void
  onDelete: (chat: CopyChat) => void
}

function formatRelative(dateStr: string) {
  const date = new Date(dateStr)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(dateStr).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days <= 0) return 'Vandaag'
  if (days === 1) return 'Gisteren'
  if (days < 7) return `${days} dagen geleden`
  return date.toLocaleDateString('nl-BE', { day: 'numeric', month: 'short' })
}

export default function CopyChatList({ chats, activeId, disabled, busyIds, open, onClose, onNew, onSelect, onRename, onDelete }: Props) {
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null)

  function saveRename(chat: CopyChat) {
    const title = renaming?.value.trim()
    setRenaming(null)
    if (title && title !== chat.title) onRename(chat, title)
  }

  return (
    <>
      {open && <div onClick={onClose} aria-hidden className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden" />}
      <div
        className={`flex-shrink-0 flex flex-col h-full min-h-0 z-50 fixed inset-y-0 left-0 w-[260px] transition-transform duration-200 ease-out
          ${open ? 'translate-x-0' : '-translate-x-full invisible lg:visible'} lg:static lg:translate-x-0 lg:w-[220px]`}
        style={{ borderRight: '1px solid rgba(255,255,255,0.06)', background: '#111111' }}
      >
        <div className="flex-shrink-0 p-3 flex items-center gap-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <button
            onClick={onNew}
            disabled={disabled}
            className="flex-1 flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800/60 transition-colors disabled:opacity-40"
          >
            <PenSquare size={12} />
            Nieuwe brief
          </button>
          <button onClick={onClose} aria-label="Sluiten" className="lg:hidden p-1.5 rounded-lg text-zinc-500 hover:text-zinc-300 transition-colors">
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-1.5">
          {chats.length === 0 && <p className="text-xs text-zinc-600 text-center mt-6 px-3">Nog geen gesprekken</p>}
          {chats.map(chat => {
            const active = chat.id === activeId
            const busy = busyIds.has(chat.id)
            return (
              <div key={chat.id} className={`group relative flex items-center transition-colors ${active ? 'bg-white/5' : 'hover:bg-white/[0.03]'}`}>
                {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 rounded-full" style={{ backgroundColor: '#3A913F' }} />}
                {renaming?.id === chat.id ? (
                  <input
                    autoFocus
                    aria-label="Naam van het gesprek"
                    value={renaming.value}
                    onChange={e => setRenaming({ id: chat.id, value: e.target.value })}
                    onBlur={() => saveRename(chat)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                    className="flex-1 min-w-0 mx-2 my-2.5 bg-zinc-800 border border-zinc-600 rounded px-1.5 py-0.5 text-xs text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                ) : (
                  <>
                    <button onClick={() => onSelect(chat)} disabled={disabled || busy} className="flex-1 min-w-0 text-left px-3 py-2.5 disabled:cursor-not-allowed">
                      <span className={`block text-xs truncate ${active ? 'text-zinc-200' : 'text-zinc-400'}`}>{chat.title}</span>
                      <span className="block text-[10px] text-zinc-600 mt-0.5">{formatRelative(chat.updated_at)}</span>
                    </button>
                    {busy ? (
                      <Loader2 size={11} role="img" aria-label="Bezig" className="flex-shrink-0 mr-3 animate-spin text-zinc-300" />
                    ) : (
                      <div className="flex-shrink-0 flex items-center pr-1.5 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100 transition-opacity">
                        <button onClick={() => setRenaming({ id: chat.id, value: chat.title })} aria-label="Hernoemen" title="Hernoemen" className="p-1.5 text-zinc-600 hover:text-zinc-300 transition-colors">
                          <Pencil size={11} />
                        </button>
                        <button onClick={() => onDelete(chat)} disabled={disabled} aria-label="Verwijderen" title="Verwijderen" className="p-1.5 text-zinc-600 hover:text-red-400 transition-colors">
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}
