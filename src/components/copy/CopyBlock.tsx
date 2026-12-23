'use client'

import { useState } from 'react'
import { Check, Copy, MessageSquarePlus } from 'lucide-react'
import CopyFeedbackForm from './CopyFeedbackForm'

interface Props {
  content: string
  clientName: string
  /** Ontbreekt als de gebruiker geen vaste feedback mag geven. */
  onFeedback?: (feedback: string, example: string) => Promise<string | null>
}

export default function CopyBlock({ content, clientName, onFeedback }: Props) {
  const [copied, setCopied] = useState(false)
  const [giving, setGiving] = useState(false)
  const [remembered, setRemembered] = useState(false)

  function copy() {
    navigator.clipboard.writeText(content)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const titelMatch = content.match(/\*\*TITEL:\*\*\s*(.+)/i)
  const captionMatch = content.match(/\*\*CAPTION:\*\*\s*([\s\S]+)/i)

  return (
    <div className="group bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden hover:border-zinc-700 transition-colors">
      {titelMatch && captionMatch ? (
        <div>
          <div className="px-4 py-3 border-b border-zinc-800" style={{ background: 'rgba(58,145,63,0.06)' }}>
            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-1">Titel</p>
            <p className="text-sm font-semibold text-zinc-100 leading-snug">{titelMatch[1].trim()}</p>
          </div>
          <div className="px-4 pt-3">
            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-1">Caption</p>
            <p className="text-sm text-sh-grey leading-relaxed whitespace-pre-wrap">{captionMatch[1].trim()}</p>
          </div>
        </div>
      ) : (
        <p className="px-4 pt-4 text-sm text-sh-grey leading-relaxed whitespace-pre-wrap">{content}</p>
      )}

      <div className="flex items-center gap-1 px-2.5 py-2">
        <button onClick={copy} className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors">
          {copied ? <Check size={12} style={{ color: '#3A913F' }} /> : <Copy size={12} />}
          {copied ? 'Gekopieerd' : 'Kopieer'}
        </button>
        {onFeedback && (
          <button
            onClick={() => { setGiving(g => !g); setRemembered(false) }}
            aria-expanded={giving}
            className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            {remembered ? <Check size={12} style={{ color: '#3A913F' }} /> : <MessageSquarePlus size={12} />}
            {remembered ? 'Onthouden' : 'Feedback'}
          </button>
        )}
      </div>

      {giving && onFeedback && (
        <div className="px-4 pb-4">
          <CopyFeedbackForm
            clientName={clientName}
            autoFocus
            onSave={async text => {
              const error = await onFeedback(text, content)
              if (!error) { setGiving(false); setRemembered(true) }
              return error
            }}
          />
        </div>
      )}
    </div>
  )
}
